import { fmtDate } from "../../lib/format";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { runCannibal, type CannibalState } from "../../lib/cannibal";
import { downloadCsv, fileSafe } from "../../lib/csv";
import { VERDICT_ORDER, type CannibalGroup, type Verdict } from "../../lib/cannibalisation";
import { FILE_RE } from "../../lib/content-groups";
import { getWatchReads } from "../../lib/ai-layer-api";
import type { WatchRead } from "../../lib/ai-layer";
import { WatchReadBox } from "./AiReads";
import { useAiOn } from "./useAiOn";
import { Callout, ErrorMessage, InfoHint, calloutAction } from "./Patterns";

const num = (n: number) => n.toLocaleString("en-US");
const date = (iso: string) => fmtDate(iso);

const primary =
  "inline-flex items-center justify-center gap-3 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50";

function path(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search || "/";
  } catch {
    return url;
  }
}

const VERDICTS: Record<Verdict, { label: string; tab: string; badge: string; empty: string }> = {
  competing: {
    label: "Competing",
    tab: "Competing",
    badge: "border-brand-orange text-brand-orange",
    empty: "No pages are competing for the same search.",
  },
  watch: {
    label: "Watch",
    tab: "Watch",
    badge: "border-foreground/40 text-foreground",
    empty: "Nothing to watch right now.",
  },
  different: {
    label: "Different intent",
    tab: "Different intent",
    badge: "border-brand-olive text-brand-olive",
    empty: "No searches where the pages answer different questions.",
  },
  low: {
    label: "Not competing",
    tab: "Not competing",
    badge: "border-foreground/25 text-muted-foreground",
    empty: "Nothing here.",
  },
};

const INTENT: Record<string, string> = {
  informational: "Informational",
  navigational: "Navigational",
  commercial: "Commercial",
  transactional: "Transactional",
};

function Action({ group, read }: { group: CannibalGroup; read?: WatchRead | null | undefined }) {
  const main = group.pages.find((p) => p.main);
  const others = group.pages.filter((p) => !p.main);
  if (!main) return null;
  const one = others.length === 1;
  // A file (a PDF, say) ranking next to a page is a clear case whatever Google's
  // results say: a file cannot be improved, linked well or convert, so the page owns the search.
  const files = group.pages.filter((p) => FILE_RE.test(path(p.page)));
  const owner = group.pages
    .filter((p) => !FILE_RE.test(path(p.page)))
    .sort((a, b) => b.share - a.share || a.position - b.position)[0];
  if (files.length && owner && group.verdict !== "low")
    return (
      <>
        Let <strong className="font-semibold">{path(owner.page)}</strong> own this search.{" "}
        {files.length === 1 ? "The file" : "The files"}{" "}
        {files.map((f, i) => (
          <span key={f.page}>
            {i > 0 && ", "}
            <strong className="font-semibold">{path(f.page)}</strong>
          </span>
        ))}{" "}
        {files.length === 1 ? "takes" : "take"} impressions a file cannot turn into leads. Keep the
        file for readers and link to it from that page, but stop Google showing it in search: send a{" "}
        <strong className="font-semibold">noindex</strong> instruction for it (an X-Robots-Tag
        header, set on your server or by your SEO plugin), or point its canonical to the page. Do
        not delete it without a 301.
      </>
    );
  if (group.verdict === "competing")
    return (
      <>
        Make <strong className="font-semibold">{path(main.page)}</strong> the only page for this
        search. If {one ? "the other page adds" : "the other pages add"} nothing new, merge{" "}
        {one ? "it" : "them"} into the main page with a 301 redirect. If{" "}
        {one ? "it covers" : "they cover"} something different, rewrite {one ? "its" : "their"}{" "}
        title and headings to target that search instead, and link to the main page with "
        {group.query}" as the link text. Never remove a page without a 301.
      </>
    );
  if (group.verdict === "different")
    return (
      <>
        Leave both pages. Link each one to the other, so Google sees how they relate, and keep each
        title focused on its own question.
      </>
    );
  if (group.verdict === "watch")
    return read ? (
      <>
        Google&apos;s results have not confirmed this yet, so treat the AI read below as the guide
        for now. The check runs again with next week&apos;s update.
      </>
    ) : (
      <>
        Waiting for Google&apos;s results to confirm whether these pages compete. Read both pages
        with AI below for a view now, or check again next week.
      </>
    );
  return <>Nothing to do. The lower page is not taking clicks from the main one.</>;
}

function Group({
  group,
  read,
  onRead,
}: {
  group: CannibalGroup;
  read?: { value: WatchRead | null | undefined; loading: boolean };
  onRead?: () => void;
}) {
  const others = group.pages.filter((p) => !p.main);
  const v = VERDICTS[group.verdict ?? "watch"];
  const intents = Object.entries(group.intents ?? {});
  return (
    <li className="border border-foreground/15 bg-card">
      <div className="flex flex-wrap items-start justify-between gap-4 p-5">
        <div>
          <p className="font-semibold">{group.query}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {num(group.impressions)} impressions · {num(group.clicks)}{" "}
            {group.clicks === 1 ? "click" : "clicks"} in 90 days · {num(group.splitImpressions)}{" "}
            impressions went to the {others.length === 1 ? "other page" : "other pages"}
          </p>
        </div>
        <span className={`border px-2.5 py-1 text-xs font-bold uppercase ${v.badge}`}>
          {v.label}
        </span>
      </div>
      {group.reason && (
        <p className="border-t border-foreground/10 px-5 py-3 text-base leading-7">
          {group.reason}
        </p>
      )}
      {intents.length > 0 && (
        <p className="flex flex-wrap gap-2 px-5 pb-3 text-xs text-muted-foreground">
          {intents.map(([q, label]) => (
            <span key={q} className="border border-foreground/15 px-2 py-1">
              {q}: <span className="font-semibold text-foreground">{INTENT[label] ?? label}</span>
            </span>
          ))}
        </p>
      )}
      <div className="overflow-x-auto border-t border-foreground/10">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="text-xs font-bold uppercase text-muted-foreground">
            <tr>
              <th className="px-5 py-2">Page</th>
              <th className="px-5 py-2">Earns most from</th>
              <th className="px-5 py-2 text-right">Share of impressions</th>
              <th className="px-5 py-2 text-right">Clicks</th>
              <th className="px-5 py-2 text-right">Position</th>
            </tr>
          </thead>
          <tbody>
            {group.pages.map((p) => (
              <tr key={p.page} className="border-t border-foreground/10">
                <td className="px-5 py-3">
                  <a
                    href={p.page}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all hover:text-brand-orange"
                  >
                    {path(p.page)}
                  </a>
                  {p.main && (
                    <span className="ml-2 inline-block bg-brand-olive px-2 py-0.5 text-xs font-bold uppercase text-primary-foreground">
                      Main page
                    </span>
                  )}
                </td>
                <td className="px-5 py-3 text-muted-foreground">{p.mainQuery ?? "Not known"}</td>
                <td className="px-5 py-3 text-right">
                  <span className="inline-flex items-center gap-3">
                    <span className="hidden h-1.5 w-24 bg-foreground/10 sm:inline-block">
                      <span
                        className={`block h-full ${p.main ? "bg-brand-olive" : "bg-brand-orange"}`}
                        style={{ width: `${Math.round(p.share * 100)}%` }}
                      />
                    </span>
                    <span className="tabular-nums">{Math.round(p.share * 100)}%</span>
                  </span>
                </td>
                <td className="px-5 py-3 text-right tabular-nums">{num(p.clicks)}</td>
                <td className="px-5 py-3 text-right tabular-nums">{p.position.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-foreground/10 px-5 py-4 text-base leading-7">
        <span className="font-semibold">What to do: </span>
        <Action group={group} read={read?.value} />
      </p>
      {read && onRead && <WatchReadBox read={read.value} loading={read.loading} onRead={onRead} />}
    </li>
  );
}

export function CannibalPanel({
  state,
  onUpgrade,
  onConnect,
}: {
  state: CannibalState;
  onUpgrade: () => void;
  onConnect: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const latest = state.latest;
  const all = latest?.groups ?? [];
  const counts = Object.fromEntries(
    VERDICT_ORDER.map((v) => [v, all.filter((g) => (g.verdict ?? "watch") === v).length]),
  ) as Record<Verdict, number>;
  const [tab, setTab] = useState<Verdict>(
    () => VERDICT_ORDER.find((v) => counts[v] > 0) ?? "competing",
  );

  async function run() {
    setBusy(true);
    setError(null);
    const result = await runCannibal().catch(() => ({
      ok: false as const,
      error: "Search Console could not be reached. Please try again later.",
    }));
    if (result.ok) window.location.replace("/app#cannibal");
    else {
      setBusy(false);
      setError(result.error);
    }
  }

  // The first visit runs the check straight away.
  useEffect(() => {
    if (state.available && state.connected && !latest) void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups = all.filter((g) => (g.verdict ?? "watch") === tab);
  const visible = showAll ? groups : groups.slice(0, 20);

  // AI reads for searches on Watch: the first five load on their own, the rest on request.
  const aiOn = useAiOn();
  const [reads, setReads] = useState<Record<string, WatchRead | null>>({});
  const [reading, setReading] = useState<Set<string>>(new Set());
  async function readPages(queries: string[]) {
    const want = queries
      .map((q) => q.toLowerCase())
      .filter((q) => !(q in reads) && !reading.has(q));
    if (!want.length) return;
    setReading((r) => new Set([...r, ...want]));
    const res = await getWatchReads({ data: { queries: want } }).catch(() => null);
    setReading((r) => new Set([...r].filter((q) => !want.includes(q))));
    setReads((old) => {
      const next = { ...old };
      for (const q of want) next[q] = res?.reads[q] ?? null;
      return next;
    });
  }
  useEffect(() => {
    if (aiOn && tab === "watch") void readPages(groups.slice(0, 5).map((g) => g.query));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiOn, tab]);
  const competing = latest?.competing ?? 0;

  return (
    <section className="mt-10 space-y-6">
      <div className="border border-foreground/15 bg-card p-6 md:p-10">
        <p className="text-xs font-bold uppercase text-brand-orange">Cannibalisation</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          {latest
            ? competing
              ? `${num(competing)} search${competing === 1 ? " has" : "es have"} pages competing for it`
              : "No pages are competing for the same search"
            : "Find pages competing for the same search"}
        </h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Pages compete when Google treats them as answers to one question. Pages that answer
          different questions are left alone.
          <InfoHint label="competing">
            Two pages compete when they earn most from the same search, when Google keeps swapping
            them, or when Google shows mostly the same results for each page&apos;s main search.
          </InfoHint>
        </p>

        {!state.available ? (
          <div className="mt-8 border border-brand-orange/40 bg-background p-6">
            <p className="font-display text-xl font-medium">
              The cannibalisation finder is on Starter
            </p>
            <p className="mt-2 text-base leading-7 text-muted-foreground">
              Starter adds live Search Console data, the CTR Optimization log and this finder.
            </p>
            <button type="button" onClick={onUpgrade} className={`${primary} mt-5`}>
              See Starter
            </button>
          </div>
        ) : !state.connected ? (
          <div className="mt-8 border border-foreground/15 bg-background p-6">
            <p className="font-display text-xl font-medium">Connect Search Console first</p>
            <p className="mt-2 text-base leading-7 text-muted-foreground">
              The finder needs to see which pages rank for each search, which only Search Console
              knows.
            </p>
            <button type="button" onClick={onConnect} className={`${primary} mt-5`}>
              Go to Search Console connection
            </button>
          </div>
        ) : (
          <div className="mt-8 flex flex-wrap items-center gap-5">
            {latest && (
              <p className="text-base text-muted-foreground">
                {latest.siteUrl} · last 90 days · checked {date(latest.createdAt)} ·{" "}
                {num(latest.total)} search{latest.total === 1 ? "" : "es"} with{" "}
                {num(latest.minImpressions)}+ impressions showing more than one page, brand searches
                left out
              </p>
            )}
            {state.canRefresh ? (
              <button
                type="button"
                onClick={run}
                disabled={busy}
                className="inline-flex items-center gap-2 border border-foreground/25 px-5 py-3 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange disabled:opacity-50"
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                {busy ? "Checking every search and page" : latest ? "Check again" : "Run the check"}
              </button>
            ) : (
              <p className="text-sm text-muted-foreground">
                Checked again automatically every week. You can check by hand again tomorrow.
              </p>
            )}
            {latest && all.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `cannibalisation-${fileSafe(latest.siteUrl)}-${latest.createdAt.slice(0, 10)}.csv`,
                    [
                      "Search",
                      "Verdict",
                      "Why",
                      "Page",
                      "Main page",
                      "Earns most from",
                      "Share of impressions",
                      "Impressions",
                      "Clicks",
                      "Position",
                    ],
                    all.flatMap((g) =>
                      g.pages.map((p) => [
                        g.query,
                        VERDICTS[g.verdict ?? "watch"].label,
                        g.reason ?? "",
                        p.page,
                        p.main ? "Yes" : "",
                        p.mainQuery ?? "",
                        `${Math.round(p.share * 100)}%`,
                        p.impressions,
                        p.clicks,
                        p.position.toFixed(1),
                      ]),
                    ),
                  )
                }
                className="inline-flex items-center gap-2 border border-foreground/25 px-5 py-3 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange"
              >
                <Download size={16} /> Download CSV
              </button>
            )}
          </div>
        )}

        {error && <ErrorMessage className="mt-4">{error}</ErrorMessage>}
      </div>

      {latest && all.length > 0 && !latest.country && (
        <Callout
          kind="fix"
          title="Choose your country so Google's results can be compared"
          action={
            <a href="/app#gap" className={calloutAction}>
              Open Visibility Gap
            </a>
          }
        >
          Set it in the Visibility Gap report. Until then, searches without other evidence stay
          under Watch.
        </Callout>
      )}
      {latest && latest.country && latest.pending > 0 && (
        <Callout
          kind="note"
          title={`Comparing Google's results for ${num(latest.pending)} search${latest.pending === 1 ? "" : "es"}`}
        >
          This usually takes a few minutes; reload the page to see them.
        </Callout>
      )}
      {latest && latest.country && counts.watch > latest.pending && (
        <Callout
          kind="note"
          title={`${num(counts.watch - latest.pending)} search${counts.watch - latest.pending === 1 ? " is" : "es are"} on Watch`}
        >
          Each check compares up to your plan&apos;s monthly allowance; the rest follow with the
          next weekly update.
        </Callout>
      )}

      {all.length > 0 && (
        <div role="tablist" className="flex flex-wrap gap-2">
          {VERDICT_ORDER.map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={tab === v}
              onClick={() => {
                setTab(v);
                setShowAll(false);
              }}
              className={`border px-4 py-2 text-sm font-semibold transition-colors ${
                tab === v
                  ? "border-brand-orange bg-brand-orange text-primary-foreground"
                  : "border-foreground/25 hover:border-brand-orange hover:text-brand-orange"
              }`}
            >
              {VERDICTS[v].tab} ({num(counts[v])})
            </button>
          ))}
        </div>
      )}
      {all.length > 0 && visible.length === 0 && (
        <p className="text-base text-muted-foreground">{VERDICTS[tab].empty}</p>
      )}

      {visible.length > 0 && (
        <>
          <ul className="space-y-4">
            {visible.map((group) => {
              const q = group.query.toLowerCase();
              const watch = aiOn && group.verdict === "watch";
              return (
                <Group
                  key={group.query}
                  group={group}
                  {...(watch
                    ? {
                        read: { value: reads[q], loading: reading.has(q) },
                        onRead: () => void readPages([group.query]),
                      }
                    : {})}
                />
              );
            })}
          </ul>
          {groups.length > 20 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="text-sm font-semibold text-brand-orange hover:text-brand-ember"
            >
              {showAll ? "Show the top 20" : `Show all ${num(groups.length)}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
