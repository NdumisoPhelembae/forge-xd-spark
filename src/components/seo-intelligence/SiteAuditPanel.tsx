// Site audit and SEO Audit Action Memo (ForgeXD SEO Audit SOP). Starts a
// background crawl, shows progress, and renders the memo for screen and print.
import { WorkPrompt } from "./WorkPrompt";
import { BingCrawlCard } from "./BingCrawlCard";
import { PageLink } from "./PageProfile";
import { fmtDate } from "../../lib/format";
import { useRouter } from "@tanstack/react-router";
import { ArrowRight, Check, Download, Loader2, Printer, Radar, X } from "lucide-react";
import { useEffect, useState } from "react";
import { getPageChecks } from "../../lib/page-checks-api";
import type { PageCheck } from "../../lib/server/page-checks.server";
import {
  ERROR_LOG_COLUMNS,
  LCP_LIMIT,
  actionPlan,
  errorLogRows,
  skipChoices,
  type AuditSummary,
  type IssueGroup,
  type Severity,
} from "../../lib/site-audit";
import { getCrawlProgress, setAuditSkip, startSiteCrawl } from "../../lib/site-audit-api";
import type { AuditState, CrawlSummary, StoredAudit } from "../../lib/server/site-audit.server";
import { downloadCsv, fileSafe } from "../../lib/csv";
import { siteHealth } from "../../lib/seo-insights";
import { PrintFooter, PrintHeader } from "./ReportBrand";
import { Callout, calloutAction, ErrorMessage, InfoHint, MethodNotes, SplitBar } from "./Patterns";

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
      className={`t-label inline-block shrink-0 border px-2.5 py-1 ${SEVERITY_STYLE[severity]}`}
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

/**
 * "Not for search": leaves a page, or every page like it, out of this site's
 * audits. The choice is remembered, so the next crawls skip them too.
 */
function SkipButton({ url }: { url: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { exact, like } = skipChoices(url);
  async function skip(pattern: string) {
    setBusy(true);
    setError(null);
    const r = await setAuditSkip({ data: { pattern } }).catch(() => ({
      ok: false as const,
      error: "That did not work. Please try again.",
    }));
    setBusy(false);
    if (!r.ok) setError(r.error);
    else await router.invalidate();
  }
  const choice =
    "inline-flex min-h-9 items-center border border-foreground/25 bg-card px-3 text-sm font-semibold hover:border-foreground/60 disabled:opacity-50";
  return (
    <span className="print:hidden">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-sm font-semibold text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Not for search?
        </button>
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          {busy && <Loader2 size={14} className="animate-spin" />}
          <button type="button" disabled={busy} onClick={() => void skip(exact)} className={choice}>
            Skip this page
          </button>
          {like && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void skip(like)}
              className={choice}
            >
              Skip all like {like}
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
        </span>
      )}
      {error && <ErrorMessage className="mt-2">{error}</ErrorMessage>}
    </span>
  );
}

/** The pages left out as not meant for search, and the user's own skips with a way back. */
function SkippedNote({ skipped }: { skipped: NonNullable<AuditSummary["skipped"]> }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const total = skipped.pagination + skipped.utility + skipped.yours;
  if (!total && !skipped.patterns.length) return null;
  async function bringBack(pattern: string) {
    setBusy(pattern);
    await setAuditSkip({ data: { pattern, remove: true } }).catch(() => null);
    setBusy(null);
    await router.invalidate();
  }
  const parts = [
    skipped.pagination ? `${skipped.pagination} paginated archive pages` : "",
    skipped.utility ? `${skipped.utility} cart, checkout, account and certificate pages` : "",
    skipped.yours ? `${skipped.yours} you marked` : "",
  ].filter(Boolean);
  return (
    <Callout
      kind="note"
      title={`${total} page${total === 1 ? "" : "s"} left out as not meant for search`}
      details={
        skipped.patterns.length ? (
          <ul className="space-y-2">
            {skipped.patterns.map((p) => (
              <li key={p} className="flex flex-wrap items-center justify-between gap-3">
                <code className="break-all text-sm">{p}</code>
                <button
                  type="button"
                  disabled={busy === p}
                  onClick={() => void bringBack(p)}
                  className="text-sm font-semibold text-brand-orange hover:text-brand-ember disabled:opacity-50"
                >
                  {busy === p ? "Bringing back" : "Check these again"}
                </button>
              </li>
            ))}
          </ul>
        ) : undefined
      }
      detailsLabel="Your skipped pages"
    >
      {parts.join(", ")}. They are not checked for titles, descriptions or duplicates, and links
      only they carry are not counted. Mark any other page with &ldquo;Not for search?&rdquo;.
    </Callout>
  );
}

function Group({
  group,
  earnings = {},
  canSkip = false,
}: {
  group: IssueGroup;
  earnings?: Record<string, number>;
  canSkip?: boolean;
}) {
  const [all, setAll] = useState(false);
  // Pages that earn the most first, so a fix that costs clicks is never buried.
  const issues = [...group.issues].sort((a, b) => (earnings[b.url] ?? 0) - (earnings[a.url] ?? 0));
  const earned = group.issues.reduce((s, i) => s + (earnings[i.url] ?? 0), 0);
  return (
    <section className="break-inside-avoid-page border border-foreground/15 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h4 className="t-section">{group.title}</h4>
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
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <PageLink url={i.url} className="break-all font-semibold">
                {i.url}
              </PageLink>
              {canSkip && <SkipButton url={i.url} />}
            </div>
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
          <p className="t-label text-brand-orange">SEO Audit Action Memo</p>
          <h3 className="t-section mt-2">{audit.siteUrl}</h3>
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

      <div className="mt-6 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-4">
        <div className="bg-card p-5">
          <p className="t-label flex items-center gap-1 text-muted-foreground">
            Site Health
            <InfoHint label="site health">
              Site Health starts at 100% and loses points for each kind of problem: more for
              Critical ones, and more when a problem is on many pages. Fix every page with a problem
              to win its points back.
            </InfoHint>
          </p>
          <p
            className={`t-number mt-3 ${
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
            <p className="t-number mt-3">{r.summary.counts[s]}</p>
          </div>
        ))}
      </div>

      <PageSplit result={r} />

      {health.costs.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-semibold">Costing you the most health</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {health.costs.slice(0, 3).map((c) => (
              <li
                key={c.title}
                className="inline-flex items-center gap-2 border border-foreground/15 bg-background px-3 py-1.5 text-sm"
              >
                {c.title}
                <strong className="tabular-nums">−{c.points} pts</strong>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 space-y-3">
        {total === 0 ? (
          <Callout kind="insight" title="No technical errors on the pages checked">
            Keep crawling monthly to catch new ones early.
          </Callout>
        ) : (
          <Callout
            kind={r.summary.counts.Critical > 0 ? "fix" : "note"}
            title={
              r.summary.counts.Critical > 0
                ? `Start with the ${r.summary.counts.Critical} Critical error${r.summary.counts.Critical === 1 ? "" : "s"}`
                : `Start with the ${r.summary.counts.High} High error${r.summary.counts.High === 1 ? "" : "s"}`
            }
            action={
              <a href="#audit-plan" className={calloutAction}>
                See the plan <ArrowRight size={15} aria-hidden />
              </a>
            }
          >
            Critical errors block indexing or cause 404s. High ones affect rankings. Medium ones
            affect clicks and the visitor's experience.
          </Callout>
        )}
        {r.summary.counts.Critical + r.summary.counts.High >= 10 && (
          <WorkPrompt id="audit" className="mt-0" title="Want these fixed for you?">
            {r.summary.counts.Critical + r.summary.counts.High} Critical and High errors hold the
            whole site back. ForgeXD can prioritise them and fix them with you or for you.
          </WorkPrompt>
        )}
        {r.summary.skipped && <SkippedNote skipped={r.summary.skipped} />}
        {r.summary.limitReached && (
          <Callout kind="caution" title="Some pages were not checked">
            {r.summary.stopReason === "time"
              ? "The crawl ran out of time before reaching its page limit, because the site answered slowly."
              : "The crawl reached its page limit."}{" "}
            Your sitemap and homepage links were crawled first.
          </Callout>
        )}
        {r.summary.slowed && !r.summary.limitReached && (
          <Callout kind="note" title="Your site answered slowly during the crawl">
            We slowed down so the crawl would not add load to your server. If this happens on every
            audit, your hosting may struggle at busy times too.
          </Callout>
        )}
        {r.cannibalisation && r.cannibalisation.count > 0 && (
          <Callout
            kind="note"
            title={`${r.cannibalisation.count} search${r.cannibalisation.count === 1 ? " has" : "es have"} pages competing for it`}
            action={
              <a href="/app#cannibal" className={calloutAction}>
                Open Cannibalisation <ArrowRight size={15} aria-hidden />
              </a>
            }
          >
            Resolve these before optimising the pages involved. Last checked{" "}
            {longDate(r.cannibalisation.checkedAt)}.
          </Callout>
        )}
      </div>

      {ai && (
        <section className="mt-10 break-inside-avoid-page">
          <h4 className="t-label text-brand-orange">AI search readiness</h4>
          <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15">
            <ReadyRow
              ok={ai.blocked.length === 0}
              label="AI search crawlers"
              value={ai.blocked.length ? `Blocked: ${ai.blocked.join(", ")}` : "All allowed"}
              hint="Read from your robots.txt on every crawl. Blocked crawlers cannot read your pages to cite them."
            />
            <ReadyRow
              ok={ai.llmsTxt === null ? null : ai.llmsTxt}
              optional
              label="llms.txt"
              value={
                ai.llmsTxt === null ? "Could not be checked" : ai.llmsTxt ? "Found" : "Not found"
              }
              hint="A short guide to your site that some AI tools read. Google does not use it, so it is optional."
            />
            {r.summary.schema && (
              <ReadyRow
                ok={r.summary.schema.withSchema > 0}
                label="Structured data"
                value={`On ${r.summary.schema.withSchema} of ${r.summary.schema.pages} pages`}
                sub={
                  Object.keys(r.summary.schema.types).length
                    ? Object.entries(r.summary.schema.types)
                        .sort((x, y) => y[1] - x[1])
                        .slice(0, 6)
                        .map(([t, n]) => `${t} ${n}`)
                        .join(" · ")
                    : undefined
                }
                hint="It tells Google and AI assistants what each page is and who is behind it."
              />
            )}
          </ul>
        </section>
      )}

      <section id="audit-plan" className="mt-10 scroll-mt-24 break-inside-avoid-page">
        <h4 className="t-label text-brand-orange">Priority action plan</h4>
        <div className="mt-4 overflow-x-auto border border-foreground/15">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="t-label bg-background text-muted-foreground">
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
          <h4 className="t-label text-brand-orange">Errors, their impact and how to fix them</h4>
          <div className="mt-4 space-y-4">
            {r.groups.map((g) => (
              <Group
                key={g.type}
                group={g}
                earnings={earnings ?? {}}
                canSkip={!["robots_blocked", "ai_search_blocked", "slow_lcp"].includes(g.type)}
              />
            ))}
          </div>
        </section>
      )}

      <section className="mt-10 break-inside-avoid-page">
        <h4 className="t-label text-brand-orange">Core Web Vitals</h4>
        <p className="mt-2 text-sm text-muted-foreground">{r.speedNote}</p>
        {r.speed.length > 0 && (
          <div className="mt-4 overflow-x-auto border border-foreground/15">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="t-label bg-background text-muted-foreground">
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

      {earlier.length > 0 && (
        <section className="mt-10 print:hidden">
          <h4 className="t-label text-muted-foreground">Earlier crawls</h4>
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
      <MethodNotes
        items={[
          `${r.summary.pagesCrawled} addresses were checked and ${r.summary.htmlPages} pages read, starting with your homepage and the ${r.summary.sitemapPages} pages in your sitemap.`,
          r.summary.robotsNote,
          "Site Health starts at 100% and loses points for each kind of problem: more for Critical ones, and more when a problem is on many pages.",
          r.cannibalisation && r.cannibalisation.count === 0
            ? `No pages were competing for the same search at the last check (${longDate(r.cannibalisation.checkedAt)}).`
            : null,
        ]}
      />
      <PrintFooter />
    </div>
  );
}

/** One line of AI search readiness: what it is, its state, and a definition behind an icon. */
function ReadyRow({
  ok,
  label,
  value,
  sub,
  hint,
  optional = false,
}: {
  ok: boolean | null;
  label: string;
  value: string;
  sub?: string | undefined;
  hint: string;
  optional?: boolean;
}) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 px-4 py-3">
      <span className="flex items-center gap-1 font-semibold">
        {label}
        <InfoHint label={label}>{hint}</InfoHint>
      </span>
      <span className="text-right">
        <span
          className={`inline-flex items-center gap-1.5 font-semibold ${
            ok === null
              ? "text-muted-foreground"
              : ok
                ? "text-brand-olive"
                : optional
                  ? "text-muted-foreground"
                  : "text-brand-ember"
          }`}
        >
          {ok ? <Check size={16} aria-hidden /> : ok === false ? <X size={16} aria-hidden /> : null}
          {value}
          {optional && ok === false ? " · optional" : ""}
        </span>
        {sub && <span className="block text-sm text-muted-foreground">{sub}</span>}
      </span>
    </li>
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
      <p className="t-label text-brand-orange">Indexing</p>
      <h3 className="t-section mt-2">Is Google indexing your pages?</h3>
      <p className="mt-2 flex items-center gap-1 text-base text-muted-foreground">
        Google's own answer from Search Console · checked {longDate(data.checkedOn)}
        <InfoHint label="this check">
          Checked weekly for your most important pages: pages with no impressions in 28 days first,
          then your top pages and quick win pages. A page Google has not indexed cannot rank.
        </InfoHint>
      </p>
      <div className="mt-5 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-3">
        <div className="bg-card p-5">
          <p className="t-label text-muted-foreground">Pages checked</p>
          <p className="t-number mt-2">{data.checked}</p>
        </div>
        <div className="bg-card p-5">
          <p className="t-label text-muted-foreground">Indexed</p>
          <p className="t-number mt-2 text-brand-olive">{data.indexed}</p>
        </div>
        <div className="bg-card p-5">
          <p className="t-label text-muted-foreground">Not indexed</p>
          <p className={`t-number mt-2 ${data.notIndexed ? "text-brand-orange" : ""}`}>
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
              <li key={g.label}>
                <Callout
                  kind={g.serious ? "fix" : "note"}
                  title={
                    <>
                      {g.label}: {g.n} page{g.n === 1 ? "" : "s"}
                    </>
                  }
                >
                  {g.fix}
                </Callout>
              </li>
            ))}
        </ul>
      )}
      {data.problems.length > 0 && (
        <div className="mt-6 overflow-x-auto border border-foreground/15">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="t-label bg-background text-muted-foreground">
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
        <Callout kind="insight" className="mt-6" title="Every page checked is in Google's index" />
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
        <p className="t-label text-brand-orange">Site audit</p>
        <h2 className="t-page mt-4">Find what is holding the whole site back</h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          A crawl of up to 2,000 pages that finds broken pages, broken and redirected internal
          links, missing titles and descriptions, and slow pages, then turns them into the ForgeXD
          SEO Audit Action Memo with a four week fix plan.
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
        <p className="t-label text-brand-orange">Site audit</p>
        <h2 className="t-page mt-4">Technical audit of {state.siteUrl}</h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Crawls up to <strong className="text-foreground">{state.pageLimit}</strong> pages and
          checks page speed on your most visited ones. It takes a few minutes; you can leave this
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
              <strong className="text-foreground">{left}</strong> of {state.limit} crawls left for
              this site this month
            </p>
          </div>
        )}
        {error && (
          <p
            role="alert"
            className="mt-4 border border-destructive/40 bg-destructive/5 px-4 py-3 text-base text-destructive"
          >
            {error}
          </p>
        )}
      </div>

      {state.latest && (
        <Memo audit={state.latest} history={state.history} earnings={state.earnings} />
      )}
      <PageChecks />
      {state.indexing && <Indexing data={state.indexing} />}
      <BingCrawlCard />
    </section>
  );
}

/** Addresses checked in this audit by their worst problem: one bar for the state of the whole site. */
function PageSplit({ result }: { result: StoredAudit["result"] }) {
  const worst = new Map<string, "Critical" | "High" | "Medium">();
  const rank = { Critical: 3, High: 2, Medium: 1 } as const;
  for (const g of result.groups)
    for (const i of g.issues) {
      const seen = worst.get(i.url);
      if (!seen || rank[i.severity] > rank[seen]) worst.set(i.url, i.severity);
    }
  const n = (s: "Critical" | "High" | "Medium") =>
    [...worst.values()].filter((v) => v === s).length;
  // Problems sit on every address checked (a broken link's target too), so the
  // whole is the addresses checked, not only the pages read.
  const clean = Math.max(0, result.summary.pagesCrawled - worst.size);
  return (
    <div className="mt-4">
      <p className="text-sm font-semibold">
        {result.summary.pagesCrawled.toLocaleString("en-GB")} addresses by their worst problem
      </p>
      <SplitBar
        className="mt-2"
        label="Addresses by their worst problem"
        parts={[
          { label: "No problems", value: clean, color: "bg-brand-olive" },
          { label: "Medium", value: n("Medium"), color: "bg-foreground/30" },
          { label: "High", value: n("High"), color: "bg-brand-orange/45" },
          { label: "Critical", value: n("Critical"), color: "bg-brand-orange" },
        ]}
      />
    </div>
  );
}

/** Single pages checked for one search: for now the free audit run before signing up. */
function PageChecks() {
  const [checks, setChecks] = useState<PageCheck[]>([]);
  useEffect(() => {
    let live = true;
    getPageChecks()
      .then((c) => live && setChecks(c))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!checks.length) return null;
  return (
    <section className="mt-10 border-t border-foreground/10 pt-8">
      <p className="t-label text-brand-orange">Page checks</p>
      <h3 className="t-section mt-2">Single pages checked for one search</h3>
      <ul className="mt-5 space-y-4">
        {checks.map((c) => (
          <li key={c.id} className="border border-foreground/15 bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <a
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  className="t-body break-all font-semibold hover:text-brand-orange"
                >
                  {c.url.replace(/^https?:\/\//, "")}
                </a>
                <p className="mt-1 text-sm text-muted-foreground">
                  Checked for &ldquo;{c.keyphrase}&rdquo; on {fmtDate(c.checkedAt)}
                  {c.source === "free_audit" ? " with the free on-page audit" : ""}
                </p>
              </div>
              <div className="text-right">
                <p className="t-number">{c.score}</p>
                <p className="text-sm text-muted-foreground">{c.band}</p>
              </div>
            </div>
            {c.fixes.length > 0 && (
              <div className="mt-4 border-t border-foreground/10 pt-4">
                <p className="text-sm font-semibold">Fix these first</p>
                <ol className="t-body t-measure mt-2 list-decimal space-y-1 pl-5">
                  {c.fixes.map((f) => (
                    <li key={f.title}>
                      <span className="font-semibold">{f.title}.</span>{" "}
                      <span className="text-muted-foreground">{f.message}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
