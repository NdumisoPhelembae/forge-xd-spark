import { Download, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { runCannibal, type CannibalState } from "../../lib/cannibal";
import { downloadCsv, fileSafe } from "../../lib/csv";
import type { CannibalGroup } from "../../lib/cannibalisation";

const num = (n: number) => n.toLocaleString("en-US");
const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const primary =
  "inline-flex items-center justify-center gap-3 bg-brand-orange px-6 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50";

function path(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search || "/";
  } catch {
    return url;
  }
}

function Group({ group }: { group: CannibalGroup }) {
  const main = group.pages.find((p) => p.main);
  const others = group.pages.filter((p) => !p.main);
  return (
    <li className="border border-foreground/15 bg-card">
      <div className="flex flex-wrap items-start justify-between gap-4 p-5">
        <div>
          <p className="font-semibold">{group.query}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {num(group.impressions)} impressions · {num(group.clicks)} clicks in 90 days ·{" "}
            {num(group.splitImpressions)} impressions on the second{" "}
            {others.length === 1 ? "page" : "pages"}
          </p>
        </div>
        <span
          className={`border px-2.5 py-1 text-xs font-bold uppercase ${
            group.severity === "high"
              ? "border-brand-orange text-brand-orange"
              : "border-foreground/40 text-foreground"
          }`}
        >
          {group.severity === "high" ? "Strong split" : "Some overlap"}
        </span>
      </div>
      <div className="overflow-x-auto border-t border-foreground/10">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-xs font-bold uppercase text-muted-foreground">
            <tr>
              <th className="px-5 py-2">Page</th>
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
      {main && (
        <p className="border-t border-foreground/10 px-5 py-4 text-base leading-7">
          Make <strong className="font-semibold">{path(main.page)}</strong> the only page for this
          search. Link {others.length === 1 ? "the other page" : "the other pages"} to it with "
          {group.query}" as the link text, and refocus {others.length === 1 ? "it" : "them"} on a
          different keyword. If a page adds nothing new, merge it into the main page with a 301
          redirect. Never remove a page without one.
        </p>
      )}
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

  const groups = latest?.groups ?? [];
  const visible = showAll ? groups : groups.slice(0, 20);
  const split = groups.reduce((sum, g) => sum + g.splitImpressions, 0);

  return (
    <section className="mt-10 space-y-6">
      <div className="border border-foreground/15 bg-card p-6 md:p-10">
        <p className="text-xs font-bold uppercase text-brand-orange">
          Cannibalisation finder · Keyword Mapping Playbook
        </p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          {latest
            ? groups.length
              ? `${num(latest.total)} search${latest.total === 1 ? " is" : "es are"} split between pages`
              : "No searches are split between pages"
            : "Find pages competing for the same search"}
        </h2>
        <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
          One keyword, one page. When two pages rank for the same search, Google splits the clicks
          and the authority between them, and both rank lower than one strong page would.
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
                {latest.siteUrl} · last 90 days · checked {date(latest.createdAt)} · searches with{" "}
                {num(latest.minImpressions)}+ impressions, brand searches left out
                {groups.length > 0 && ` · ${num(split)} impressions on second pages`}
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
            {latest && groups.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `cannibalisation-${fileSafe(latest.siteUrl)}-${latest.createdAt.slice(0, 10)}.csv`,
                    [
                      "Search",
                      "Split",
                      "Page",
                      "Main page",
                      "Share of impressions",
                      "Impressions",
                      "Clicks",
                      "Position",
                    ],
                    groups.flatMap((g) =>
                      g.pages.map((p) => [
                        g.query,
                        g.severity === "high" ? "Strong split" : "Some overlap",
                        p.page,
                        p.main ? "Yes" : "",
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

        {error && (
          <p
            role="alert"
            className="mt-4 border-l-2 border-brand-orange bg-background px-4 py-3 text-base"
          >
            {error}
          </p>
        )}
      </div>

      {visible.length > 0 && (
        <>
          <ul className="space-y-4">
            {visible.map((group) => (
              <Group key={group.query} group={group} />
            ))}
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
