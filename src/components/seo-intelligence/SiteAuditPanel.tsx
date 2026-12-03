// Site audit and SEO Audit Action Memo (ForgeXD SEO Audit SOP). Starts a
// background crawl, shows progress, and renders the memo for screen and print.
import { PageLink } from "./PageProfile";
import { fmtDate } from "../../lib/format";
import { useRouter } from "@tanstack/react-router";
import { ArrowRight, Download, Loader2, Printer, Radar } from "lucide-react";
import { useEffect, useState } from "react";
import {
  ERROR_LOG_COLUMNS,
  LCP_LIMIT,
  actionPlan,
  errorLogRows,
  type IssueGroup,
  type Severity,
} from "../../lib/site-audit";
import { getCrawlProgress, startSiteCrawl } from "../../lib/site-audit-api";
import type { AuditState, CrawlSummary, StoredAudit } from "../../lib/server/site-audit.server";
import { downloadCsv, fileSafe } from "../../lib/csv";
import { siteHealth } from "../../lib/seo-insights";
import { PrintFooter, PrintHeader } from "./ReportBrand";

const PRIMARY =
  "inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";
const SECONDARY =
  "inline-flex items-center gap-2 border border-foreground/25 px-4 py-2.5 text-sm font-semibold transition-colors hover:border-foreground";

const SEVERITY_STYLE: Record<Severity, string> = {
  Critical: "border-brand-orange bg-brand-orange text-primary-foreground",
  High: "border-brand-orange text-brand-orange",
  Medium: "border-foreground/40 text-foreground",
};

function SeverityTag({ severity }: { severity: Severity }) {
  return (
    <span
      className={`inline-block shrink-0 border px-2.5 py-1 text-xs font-bold uppercase ${SEVERITY_STYLE[severity]}`}
    >
      {severity}
    </span>
  );
}

function longDate(iso: string) {
  return fmtDate(iso);
}

function path(url: string) {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}` || "/";
  } catch {
    return url;
  }
}

const SHOW = 10;

function Group({ group, earnings = {} }: { group: IssueGroup; earnings?: Record<string, number> }) {
  const [all, setAll] = useState(false);
  // Pages that earn the most first, so a fix that costs clicks is never buried.
  const issues = [...group.issues].sort((a, b) => (earnings[b.url] ?? 0) - (earnings[a.url] ?? 0));
  const earned = group.issues.reduce((s, i) => s + (earnings[i.url] ?? 0), 0);
  return (
    <section className="break-inside-avoid-page border border-foreground/15 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h4 className="font-display text-xl font-medium">{group.title}</h4>
          <p className="mt-1 text-sm text-muted-foreground">
            {group.issues.length} affected · fix in week {group.week}
            {earned > 0 && (
              <span className="font-semibold text-foreground">
                {" "}
                · pages earning {earned.toLocaleString("en-GB")} clicks a month
              </span>
            )}
          </p>
        </div>
        <SeverityTag severity={group.severity} />
      </div>
      <p className="mt-4 text-base leading-7">
        <span className="font-semibold">Impact: </span>
        {group.impact}
      </p>
      <div className="mt-4">
        <p className="text-sm font-semibold">How to fix it</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-base leading-7">
          {group.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </div>
      <ul className="mt-5 divide-y divide-foreground/10 border-t border-foreground/10">
        {issues.map((i, n) => (
          <li
            key={`${i.url}-${n}`}
            className={`py-3 text-sm leading-6 ${!all && n >= SHOW ? "hidden print:block" : ""}`}
          >
            <PageLink url={i.url} className="break-all font-semibold">
              {i.url}
            </PageLink>
            {earnings[i.url] ? (
              <p className="font-semibold text-brand-orange">
                Earns {earnings[i.url]!.toLocaleString("en-GB")} clicks a month
              </p>
            ) : null}
            <p className="text-muted-foreground">{i.detail}</p>
            {i.linkedFrom && i.linkedFrom.length > 0 && (
              <p className="break-all text-muted-foreground">
                {group.type.startsWith("duplicate") ? "Same as: " : "Linked from: "}
                {i.linkedFrom.map(path).join(", ")}
              </p>
            )}
          </li>
        ))}
      </ul>
      {group.issues.length > SHOW && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="mt-2 text-sm font-semibold text-brand-orange print:hidden"
        >
          {all ? "Show fewer" : `Show all ${group.issues.length}`}
        </button>
      )}
    </section>
  );
}

function Memo({
  audit,
  history,
  earnings,
}: {
  audit: StoredAudit;
  history: AuditState["history"];
  earnings?: Record<string, number> | undefined;
}) {
  const r = audit.result;
  const plan = actionPlan(r);
  const total = r.summary.counts.Critical + r.summary.counts.High + r.summary.counts.Medium;
  const earlier = history.filter((h) => h.id !== audit.id);
  const health = siteHealth(r);
  const ai = r.summary.ai;
  return (
    <div className="mt-10 border-t border-foreground/10 pt-8 print:mt-0 print:border-0 print:pt-0">
      <PrintHeader title="SEO Audit Action Memo" subtitle={audit.siteUrl} />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase text-brand-orange">SEO Audit Action Memo</p>
          <h3 className="mt-2 font-display text-3xl font-medium">{audit.siteUrl}</h3>
          <p className="mt-2 text-base text-muted-foreground">
            Crawled {longDate(audit.finishedAt ?? audit.createdAt)} · {r.summary.pagesCrawled}{" "}
            addresses checked, {r.summary.htmlPages} pages read · {r.summary.sitemapPages} in the
            sitemap
          </p>
        </div>
        <div className="flex flex-wrap gap-3 print:hidden">
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `seo-error-log-${fileSafe(audit.siteUrl)}-${(audit.finishedAt ?? audit.createdAt).slice(0, 10)}.csv`,
                ERROR_LOG_COLUMNS,
                errorLogRows(r),
              )
            }
            className={SECONDARY}
          >
            <Download size={16} /> Error log CSV
          </button>
          <button type="button" onClick={() => window.print()} className={SECONDARY}>
            <Printer size={16} /> Save as PDF
          </button>
        </div>
      </div>

      <p className="mt-6 border-l-2 border-brand-orange bg-background px-4 py-3 text-lg leading-8">
        {total === 0
          ? "No technical errors found on the pages checked. Keep crawling monthly to catch new ones early."
          : `${total} issue${total === 1 ? "" : "s"} found: ${r.summary.counts.Critical} Critical, ${r.summary.counts.High} High and ${r.summary.counts.Medium} Medium. Fix them in the order below: Critical errors block indexing or cause 404s, High ones affect rankings, Medium ones affect clicks or the visitor's experience.`}
      </p>
      {(r.summary.limitReached || r.summary.robotsNote) && (
        <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
          {r.summary.limitReached && (
            <li>
              The crawl reached its page limit, so some pages were not checked. The sitemap and
              homepage links were crawled first.
            </li>
          )}
          <li>{r.summary.robotsNote}</li>
        </ul>
      )}

      <div className="mt-6 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-4">
        <div className="bg-card p-5">
          <p className="text-xs font-bold uppercase text-muted-foreground">Site Health</p>
          <p
            className={`mt-3 font-display text-4xl font-medium ${
              health.score >= 80
                ? "text-brand-olive"
                : health.score >= 60
                  ? ""
                  : "text-brand-orange"
            }`}
          >
            {health.score}%
          </p>
        </div>
        {(["Critical", "High", "Medium"] as const).map((s) => (
          <div key={s} className="bg-card p-5">
            <SeverityTag severity={s} />
            <p className="mt-3 font-display text-4xl font-medium">{r.summary.counts[s]}</p>
          </div>
        ))}
      </div>

      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        Site Health is 100% minus points for each failing check: up to 20 for a Critical one, 8 for
        High and 3 for Medium. A check found on one page costs 40% of its points and one found on a
        fifth of your pages or more costs all of them, so fixing every page of a check gives back
        its whole cost.
        {health.costs.length > 0 &&
          ` Biggest costs: ${health.costs
            .slice(0, 3)
            .map((c) => `${c.title} (${c.points} points)`)
            .join(", ")}.`}
      </p>
      {ai && (
        <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
          <li>
            AI search crawlers:{" "}
            {ai.blocked.length
              ? `blocked in robots.txt: ${ai.blocked.join(", ")}.`
              : "none of the AI search crawlers are blocked in robots.txt."}
          </li>
          <li>
            llms.txt:{" "}
            {ai.llmsTxt === null
              ? "could not be checked."
              : ai.llmsTxt
                ? "found."
                : "not found. Google does not use it; some AI tools read it as a short guide to your site. Optional."}
          </li>
          {r.summary.schema && (
            <li>
              Structured data: on {r.summary.schema.withSchema} of {r.summary.schema.pages} pages
              {Object.keys(r.summary.schema.types).length
                ? ` (${Object.entries(r.summary.schema.types)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 6)
                    .map(([t, n]) => `${t} ${n}`)
                    .join(", ")})`
                : ""}
              . It tells Google and AI assistants what each page is and who is behind it.
            </li>
          )}
        </ul>
      )}

      <section className="mt-10 break-inside-avoid-page">
        <h4 className="text-xs font-bold uppercase text-brand-orange">Priority action plan</h4>
        <div className="mt-4 overflow-x-auto border border-foreground/15">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-background text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Week</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Errors addressed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/10">
              {plan.map((p) => (
                <tr key={p.week} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 font-semibold">{p.week}</td>
                  <td className="px-4 py-3">{p.action}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {p.addresses || "Nothing this week"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {r.groups.length > 0 && (
        <section className="mt-10">
          <h4 className="text-xs font-bold uppercase text-brand-orange">
            Errors, their impact and how to fix them
          </h4>
          <div className="mt-4 space-y-4">
            {r.groups.map((g) => (
              <Group key={g.type} group={g} earnings={earnings ?? {}} />
            ))}
          </div>
        </section>
      )}

      <section className="mt-10 break-inside-avoid-page">
        <h4 className="text-xs font-bold uppercase text-brand-orange">Core Web Vitals</h4>
        <p className="mt-2 text-sm text-muted-foreground">{r.speedNote}</p>
        {r.speed.length > 0 && (
          <div className="mt-4 overflow-x-auto border border-foreground/15">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-background text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Page</th>
                  <th className="px-4 py-3 text-right">LCP</th>
                  <th className="px-4 py-3 text-right">FCP</th>
                  <th className="px-4 py-3 text-right">CLS</th>
                  <th className="px-4 py-3">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/10">
                {r.speed.map((s) => (
                  <tr key={s.url}>
                    <td className="break-all px-4 py-3">{path(s.url)}</td>
                    <td
                      className={`px-4 py-3 text-right ${s.lcp !== null && s.lcp > LCP_LIMIT ? "font-semibold text-brand-orange" : ""}`}
                    >
                      {s.lcp !== null ? `${s.lcp.toFixed(1)} s` : ""}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {s.fcp !== null ? `${s.fcp.toFixed(1)} s` : ""}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {s.cls !== null ? s.cls.toFixed(2) : ""}
                    </td>
                    <td className="px-4 py-3">
                      {s.source === "field" ? "Real visitors" : "Lab test"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {r.cannibalisation && (
        <p className="mt-8 border-l-2 border-foreground/30 bg-background px-4 py-3 text-base leading-7">
          Keyphrase cannibalisation:{" "}
          {r.cannibalisation.count === 0
            ? "no searches split between pages"
            : `${r.cannibalisation.count} search${r.cannibalisation.count === 1 ? "" : "es"} split between pages`}{" "}
          in the last check ({longDate(r.cannibalisation.checkedAt)}). The Cannibalisation tab lists
          them with fixes. Resolve these before optimising the pages involved.
        </p>
      )}

      {earlier.length > 0 && (
        <section className="mt-10 print:hidden">
          <h4 className="text-xs font-bold uppercase text-muted-foreground">Earlier crawls</h4>
          <ul className="mt-3 space-y-2 text-sm">
            {earlier.map((h) => (
              <li
                key={h.id}
                className="flex flex-wrap justify-between gap-4 border-b border-foreground/10 pb-2"
              >
                <span>{longDate(h.finishedAt ?? h.createdAt)}</span>
                <span className="text-muted-foreground">
                  {h.counts
                    ? `${h.counts.Critical} Critical · ${h.counts.High} High · ${h.counts.Medium} Medium`
                    : `${h.pagesDone} pages`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <PrintFooter />
    </div>
  );
}

/** Google's index status for the site's important pages, from Search Console. */
function Indexing({ data }: { data: NonNullable<AuditState["indexing"]> }) {
  const [showAll, setShowAll] = useState(false);
  const groups = new Map<string, { label: string; fix: string; serious: boolean; n: number }>();
  for (const p of data.problems) {
    const g = groups.get(p.issue.key) ?? { ...p.issue, n: 0 };
    g.n += 1;
    groups.set(p.issue.key, g);
  }
  const list = showAll ? data.problems : data.problems.slice(0, 15);
  const change =
    data.previousNotIndexed === null ? null : data.notIndexed - data.previousNotIndexed;
  return (
    <div className="mt-10 border-t border-foreground/10 pt-8 print:hidden">
      <p className="text-xs font-bold uppercase text-brand-orange">Indexing</p>
      <h3 className="mt-2 font-display text-2xl font-medium">Is Google indexing your pages?</h3>
      <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">
        Google's own answer from Search Console, checked weekly for your most important pages: pages
        with no impressions in 28 days first, then your top pages and quick win pages. A page Google
        has not indexed cannot rank. Checked {longDate(data.checkedOn)}.
      </p>
      <div className="mt-5 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-3">
        <div className="bg-card p-5">
          <p className="text-xs font-bold uppercase text-muted-foreground">Pages checked</p>
          <p className="mt-2 font-display text-3xl font-medium">{data.checked}</p>
        </div>
        <div className="bg-card p-5">
          <p className="text-xs font-bold uppercase text-muted-foreground">Indexed</p>
          <p className="mt-2 font-display text-3xl font-medium text-brand-olive">{data.indexed}</p>
        </div>
        <div className="bg-card p-5">
          <p className="text-xs font-bold uppercase text-muted-foreground">Not indexed</p>
          <p
            className={`mt-2 font-display text-3xl font-medium ${data.notIndexed ? "text-brand-orange" : ""}`}
          >
            {data.notIndexed}
          </p>
          {change !== null && change !== 0 && (
            <p className={`mt-1 text-sm ${change > 0 ? "text-brand-orange" : "text-brand-olive"}`}>
              {change > 0 ? "+" : ""}
              {change} since last week
            </p>
          )}
        </div>
      </div>
      {groups.size > 0 && (
        <ul className="mt-6 space-y-3">
          {[...groups.values()]
            .sort((a, b) => Number(b.serious) - Number(a.serious) || b.n - a.n)
            .map((g) => (
              <li key={g.label} className="border-l-2 border-brand-orange bg-background px-4 py-3">
                <p className="font-semibold">
                  {g.label}: {g.n} page{g.n === 1 ? "" : "s"}
                </p>
                <p className="mt-1 text-base leading-7 text-muted-foreground">{g.fix}</p>
              </li>
            ))}
        </ul>
      )}
      {data.problems.length > 0 && (
        <div className="mt-6 overflow-x-auto border border-foreground/15">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-background text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Page</th>
                <th className="px-4 py-3">Google says</th>
                <th className="px-4 py-3">Last crawled</th>
                <th className="px-4 py-3">Google's chosen page</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/10">
              {list.map((p) => (
                <tr key={p.url} className="align-top">
                  <td className="max-w-[320px] break-all px-4 py-3">
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-brand-orange"
                    >
                      {p.url}
                    </a>
                  </td>
                  <td className="px-4 py-3">{p.coverage || p.issue.label}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {p.lastCrawl ? longDate(p.lastCrawl) : "Never"}
                  </td>
                  <td className="max-w-[240px] break-all px-4 py-3 text-muted-foreground">
                    {p.googleCanonical && p.googleCanonical !== p.url ? p.googleCanonical : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.problems.length > 15 && !showAll && (
        <button type="button" onClick={() => setShowAll(true)} className="mt-3 text-sm underline">
          Show all {data.problems.length}
        </button>
      )}
      {data.problems.length === 0 && (
        <p className="mt-6 border border-foreground/15 bg-background px-4 py-3 text-base">
          Every page checked is in Google's index.
        </p>
      )}
    </div>
  );
}

export function SiteAuditPanel({ state, onUpgrade }: { state: AuditState; onUpgrade: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<CrawlSummary | null>(state.current);

  const current = state.current;
  useEffect(() => setProgress(current), [current]);

  const watching =
    progress && (progress.status === "queued" || progress.status === "running")
      ? progress.id
      : null;
  useEffect(() => {
    if (watching === null) return;
    const timer = setInterval(async () => {
      const next = await getCrawlProgress().catch(() => null);
      if (!next) return;
      setProgress(next);
      if (next.status === "done" || next.status === "failed") {
        clearInterval(timer);
        if (next.status === "failed") setError(next.error ?? "The crawl failed. Please try again.");
        await router.invalidate();
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [watching, router]);

  if (!state.available) {
    return (
      <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
        <p className="text-xs font-bold uppercase text-brand-orange">Site audit</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          Find what is holding the whole site back
        </h2>
        <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
          A crawl of up to 500 pages that finds broken pages, broken and redirected internal links,
          missing titles and descriptions, and slow pages, then turns them into the ForgeXD SEO
          Audit Action Memo with a four week fix plan.
        </p>
        <button type="button" onClick={onUpgrade} className={`mt-6 ${PRIMARY}`}>
          See Pro <ArrowRight size={16} />
        </button>
      </section>
    );
  }
  if (!state.siteUrl) {
    return (
      <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
        <p className="text-lg">Add a site above to run the site audit.</p>
      </section>
    );
  }

  const running = progress && (progress.status === "queued" || progress.status === "running");
  const left = Math.max(0, state.limit - state.used);

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10 print:border-0 print:p-0">
      <div className="print:hidden">
        <p className="text-xs font-bold uppercase text-brand-orange">Site audit</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          Technical audit of {state.siteUrl}
        </h2>
        <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
          Crawls up to {state.pageLimit} pages, starting with your homepage and sitemap, and checks
          page speed on your most visited pages. A crawl takes a few minutes; you can leave this
          page while it runs.
        </p>

        {running ? (
          <div className="mt-8 border border-foreground/15 bg-background p-5" aria-live="polite">
            <p className="flex items-center gap-3 font-semibold">
              <Loader2 size={18} className="animate-spin text-brand-orange" />
              {progress.status === "queued"
                ? "Waiting to start"
                : `Crawling: ${progress.pagesDone} of up to ${progress.pageLimit} pages`}
            </p>
            <div className="mt-4 h-2 bg-foreground/10">
              <div
                className="h-2 bg-brand-orange transition-all"
                style={{
                  width: `${Math.min(100, Math.max(3, (progress.pagesDone / progress.pageLimit) * 100))}%`,
                }}
              />
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              Page speed is checked after the crawl, which can add a minute or two.
            </p>
          </div>
        ) : (
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={busy || left === 0}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  const r = await startSiteCrawl();
                  if (!r.ok) setError(r.error);
                  else {
                    setProgress(await getCrawlProgress().catch(() => null));
                    await router.invalidate();
                  }
                } catch {
                  setError("Something went wrong. Please try again.");
                } finally {
                  setBusy(false);
                }
              }}
              className={PRIMARY}
            >
              {busy ? <Loader2 size={17} className="animate-spin" /> : <Radar size={17} />}
              {state.latest ? "Run a new crawl" : "Crawl my site"}
            </button>
            <p className="text-sm text-muted-foreground">
              {left} of {state.limit} crawls left for this site this month.
            </p>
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

      {state.latest && (
        <Memo audit={state.latest} history={state.history} earnings={state.earnings} />
      )}
      {state.indexing && <Indexing data={state.indexing} />}
    </section>
  );
}
