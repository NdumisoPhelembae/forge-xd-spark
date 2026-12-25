import { useIsFree } from "./plan-context";
import { WorkPrompt } from "./WorkPrompt";
import { TopSpotCell, TopSpotError, TopSpotHeader, TopSpotsProvider } from "./TopSpot";
import { fmtDate, fmtNum } from "../../lib/format";
import { useRouter } from "@tanstack/react-router";
import type { SerpFeatures } from "../../lib/serp-features";
import { LastCheckNote } from "./LastCheckNote";
import { FeatureTags } from "./FeatureTags";
import {
  ArrowRight,
  Settings2,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  Download,
  Loader2,
  Printer,
} from "lucide-react";
import { PrintFooter, PrintHeader } from "./ReportBrand";
import { Callout, calloutAction, InfoHint, MethodNotes, StatTiles, Steps } from "./Patterns";
import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { downloadCsv, fileSafe } from "../../lib/csv";
import {
  getGapHistory,
  getGapReportById,
  saveGapSettings,
  setGapCpcCountry,
} from "../../lib/gap-report";
import { COUNTRIES } from "../../lib/matrix";
import type { HistoryPoint, StoredGapReport } from "../../lib/server/reports.server";
import {
  rewriteable,
  analyse,
  cpcFor,
  DEFAULT_MIN_IMPRESSIONS,
  MIN_KEYWORDS,
  type CpcMap,
  type Friction,
  type GapAnalysis,
  type Lens,
  type ScoredRow,
  type Verdict,
} from "../../lib/visibility-gap";
import { PERIODS, usd } from "../../lib/gap-format";
import { usd as moneyUsd, type Worth } from "../../lib/lead-worth";
import { Experimental } from "./Experimental";
import { UpdateKey, UpdateMarks, useUpdateDates } from "./UpdateMarks";
import {
  formatLeads,
  formatRate,
  MIN_PAGE_SESSIONS,
  type KeywordLeads,
  type MissedLeads,
} from "../../lib/missed-leads";

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const num = (n: number) => n.toLocaleString("en-US");

function periodLabel(months: number) {
  return PERIODS.find((p) => p.value === months)?.label ?? `${months} months`;
}

type SortKey = "query" | "position" | "impressions" | "ctr" | "expectedCtr" | "missedClicks";
type Sort = { key: SortKey; dir: "asc" | "desc" };

// Missed clicks, biggest first, is the SOP-001 priority order.
const DEFAULT_SORT: Sort = { key: "missedClicks", dir: "desc" };

function sortRows(rows: ScoredRow[], sort: Sort): ScoredRow[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const result =
      sort.key === "query" ? a.query.localeCompare(b.query) : a[sort.key] - b[sort.key];
    return result * sign || b.missedClicks - a.missedClicks;
  });
}

function SortHeader({
  label,
  column,
  sort,
  onSort,
  align = "right",
  hint,
}: {
  label: string;
  hint?: ReactNode;
  column: SortKey;
  sort: Sort;
  onSort: (key: SortKey) => void;
  align?: "left" | "right";
}) {
  const active = sort.key === column;
  const Icon = active ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
      className={`sticky top-0 z-10 bg-background px-4 py-3 border-b border-foreground/15 ${
        align === "left" ? "left-0 z-20 text-left" : "text-right"
      }`}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1.5 uppercase hover:text-foreground ${
          active ? "text-foreground" : ""
        }`}
      >
        {label}
        <Icon
          size={13}
          className={`print:hidden ${active ? "text-brand-orange" : "opacity-50"}`}
          aria-hidden
        />
      </button>
      {hint && <InfoHint label={label.toLowerCase()}>{hint}</InfoHint>}
    </th>
  );
}

const VERDICT: Partial<Record<Verdict, { label: string; detail: string; tone: string }>> = {
  fix_first: {
    label: "Fix first",
    detail: "Below the market and below what your own site usually earns at this position.",
    tone: "border-brand-orange text-brand-orange",
  },
  hidden_win: {
    label: "Hidden win",
    detail:
      "Fine against the market, but below what your own site usually earns at this position. Often a quick title win.",
    tone: "border-brand-olive text-brand-olive",
  },
  site_wide: {
    label: "Normal for your site",
    detail:
      "Below the market, but about what your site earns at this position. Usually the results page, your niche or brand recognition, more than this one title.",
    tone: "border-foreground/25 text-muted-foreground",
  },
};

const FRICTION: Record<Friction["level"], { label: string; detail: string; tone: string }> = {
  low: {
    label: "Clean results page",
    detail:
      "Nothing big takes clicks before the blue links. The best place for a title and description rewrite.",
    tone: "border-brand-olive/60 text-brand-olive",
  },
  moderate: {
    label: "Some friction",
    detail:
      "Ads, a featured snippet, People also ask or videos sit on the page. A rewrite still helps, with less upside.",
    tone: "border-foreground/25 text-muted-foreground",
  },
  high: {
    label: "Heavy friction",
    detail:
      "An AI Overview or a map pack takes clicks first, so a better title alone may not win them back.",
    tone: "border-brand-orange/60 text-brand-orange",
  },
};

/** Verdict, results page friction and a position check for one keyword. */
function RowSignals({ row, lens }: { row: ScoredRow; lens: Lens }) {
  const verdict = row.siteFallback ? undefined : VERDICT[row.verdict];
  const friction = row.friction ? FRICTION[row.friction.level] : undefined;
  const style = "whitespace-nowrap border px-1.5 py-0.5 text-sm font-semibold leading-5";
  if (!verdict && !friction && row.serpRank === null && !(lens === "site" && row.siteFallback))
    return null;
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      {verdict && (
        <span title={verdict.detail} className={`${style} ${verdict.tone}`}>
          {verdict.label}
        </span>
      )}
      {friction && (
        <span title={friction.detail} className={`${style} ${friction.tone}`}>
          {friction.label}
        </span>
      )}
      {row.serpRank !== null && (
        <span
          title="Search Console averages every search, device and day. At the last check of Google's results, your blue link sat here. An AI Overview citation can make Search Console's position look higher than the blue link."
          className={`${style} border-foreground/25 text-muted-foreground`}
        >
          On Google at the last check: {row.serpRank}
        </span>
      )}
      {lens === "site" && row.siteFallback && (
        <span
          title="Your site has too few keywords at this position to compare with, so the market standard is used for this one."
          className={`${style} border-foreground/15 text-muted-foreground`}
        >
          Market standard used
        </span>
      )}
    </span>
  );
}

function GapTable({
  rows,
  price,
  adsCpc,
  before,
  months,
  onRewrite,
  restLabel = "avg",
  serp,
  site = "",
  leads,
  caption,
  aside,
  lens = "market",
}: {
  /** Which benchmark the report is read against. */
  lens?: Lens;
  /** What the list shows, above the table on the left. */
  caption?: ReactNode;
  /** A link about rows left out, above the table on the right. */
  aside?: ReactNode;
  /** Missed leads a month by lower case keyword, when Google Analytics is connected. */
  leads?: Record<string, KeywordLeads> | undefined;
  /** Search features for top keywords, by lower case keyword. */
  serp?: Record<string, SerpFeatures> | undefined;
  site?: string;
  /** Label for prices that are not the keyword's own: avg (typed) or est (estimated). */
  restLabel?: string;
  rows: ScoredRow[];
  /** Cost per click for a keyword, or nothing when no price is known. */
  price?: ((query: string) => number) | undefined;
  /** Google Ads prices (paid plans): adds a CPC column. */
  adsCpc?: CpcMap | undefined;
  /** Earlier prices for keywords whose price changed at the last check. */
  before?: Record<string, { cpc: number; on: string }> | undefined;
  months: number;
  onRewrite?: ((keyword: string) => void) | undefined;
}) {
  const [showAll, setShowAll] = useState(false);
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const sorted = useMemo(() => sortRows(rows, sort), [rows, sort]);
  // Every row is rendered so a printed PDF has the full list; the screen shows 25 until asked.
  const isDefault = sort.key === DEFAULT_SORT.key && sort.dir === DEFAULT_SORT.dir;

  function onSort(key: SortKey) {
    setSort((current) =>
      current.key === key
        ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
        : // Text and position read best smallest first; the numbers biggest first.
          { key, dir: key === "query" || key === "position" ? "asc" : "desc" },
    );
  }

  const header = { sort, onSort };
  return (
    <TopSpotsProvider keywords={rows.map((r) => r.query)}>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground print:hidden">
        <p>
          {caption}
          {caption ? " · " : ""}
          {isDefault ? "most missed clicks first" : "click a column again to reverse the order"}
        </p>
        {isDefault && aside}
        {!isDefault && (
          <button
            type="button"
            onClick={() => setSort(DEFAULT_SORT)}
            className="font-semibold text-brand-orange hover:text-brand-ember"
          >
            Back to priority order
          </button>
        )}
      </div>
      <div className="mt-3 max-h-[75vh] overflow-auto border border-foreground/15 print:max-h-none print:overflow-visible print:border-0">
        <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left text-base print:min-w-0 print:text-xs">
          <thead className="t-label text-muted-foreground">
            <tr>
              <SortHeader label="Keyword" column="query" align="left" {...header} />
              <SortHeader label="Position" column="position" {...header} />
              <SortHeader label="Impressions" column="impressions" {...header} />
              <SortHeader
                label="Your CTR"
                column="ctr"
                hint="Click through rate: the share of people who saw your result in Google and clicked it."
                {...header}
              />
              <SortHeader
                label="Expected CTR"
                column="expectedCtr"
                hint={
                  lens === "site"
                    ? "What your own site usually earns at that position, from your other keywords. Keywords with an AI Overview are compared with your other AI Overview keywords."
                    : "What a result at that position typically earns across the market."
                }
                {...header}
              />
              <SortHeader
                label="Missed clicks a month"
                column="missedClicks"
                hint="The extra clicks a month this keyword would get if it earned the expected CTR at its position."
                {...header}
              />
              {leads && (
                <th
                  scope="col"
                  className="sticky top-0 z-10 bg-background px-4 py-3 text-right border-b border-foreground/15"
                >
                  Missed leads a month
                </th>
              )}
              <TopSpotHeader className="sticky top-0 z-10 border-b border-foreground/15 bg-background px-4 py-3" />
              {adsCpc && (
                <th
                  scope="col"
                  className="sticky top-0 z-10 bg-background px-4 py-3 text-right border-b border-foreground/15"
                >
                  CPC
                </th>
              )}
              {price && (
                <th
                  scope="col"
                  className="sticky top-0 z-10 bg-background px-4 py-3 text-right border-b border-foreground/15"
                >
                  Ad value a month
                </th>
              )}
              {onRewrite && (
                <th
                  scope="col"
                  className="sticky top-0 z-10 border-b border-foreground/15 bg-background px-4 py-3 print:hidden"
                >
                  <span className="sr-only">Action</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, index) => {
              const monthly = Math.round(row.missedClicks / months);
              const cell = "border-t border-foreground/10 px-4 py-3 [tr:first-child_&]:border-t-0";
              return (
                <tr
                  key={row.query}
                  className={!showAll && index >= 25 ? "hidden print:table-row" : undefined}
                >
                  <td className={`${cell} sticky left-0 bg-card`}>
                    {row.query}
                    {row.placeholder && (
                      <span className="ml-2 inline-block border border-foreground/20 px-2 py-0.5 text-sm text-muted-foreground">
                        2.5% placeholder
                      </span>
                    )}
                    <RowSignals row={row} lens={lens} />
                    <FeatureTags features={serp?.[row.query.toLowerCase()]} site={site} />
                  </td>
                  <td className={`${cell} text-right tabular-nums`}>{row.position.toFixed(1)}</td>
                  <td className={`${cell} text-right tabular-nums`}>{num(row.impressions)}</td>
                  <td className={`${cell} text-right tabular-nums`}>{pct(row.ctr)}</td>
                  <td className={`${cell} text-right tabular-nums text-muted-foreground`}>
                    {pct(row.expectedCtr)}
                  </td>
                  <td className={`${cell} text-right font-semibold tabular-nums`}>
                    {num(monthly)}
                  </td>
                  {leads && <LeadsCell value={leads[row.query.toLowerCase()]} className={cell} />}
                  <TopSpotCell keyword={row.query} className={cell} />
                  {adsCpc && (
                    <td
                      className={`${cell} whitespace-nowrap text-right tabular-nums ${
                        adsCpc[row.query.toLowerCase()] ? "" : "text-muted-foreground"
                      }`}
                      title={
                        adsCpc[row.query.toLowerCase()]
                          ? "Google Ads cost per click"
                          : "No Google Ads figure yet, so your average is used"
                      }
                    >
                      {adsCpc[row.query.toLowerCase()] ? (
                        <>
                          {usd(adsCpc[row.query.toLowerCase()]!)}
                          {before?.[row.query.toLowerCase()] && (
                            <span className="block text-sm text-muted-foreground">
                              was {usd(before[row.query.toLowerCase()]!.cpc)}
                            </span>
                          )}
                        </>
                      ) : price && price(row.query) > 0 ? (
                        `${usd(price(row.query))} ${restLabel}`
                      ) : (
                        ""
                      )}
                    </td>
                  )}
                  {price && (
                    <td className={`${cell} text-right tabular-nums`}>
                      {price(row.query) > 0 ? usd(monthly * price(row.query)) : ""}
                    </td>
                  )}
                  {onRewrite && (
                    <td className={`${cell} text-right print:hidden`}>
                      {rewriteable(row) ? (
                        <button
                          type="button"
                          onClick={() => onRewrite(row.query)}
                          className="text-sm font-semibold text-brand-orange hover:text-brand-ember"
                        >
                          Rewrite
                        </button>
                      ) : row.aiCited ? (
                        <span
                          className="whitespace-nowrap text-sm font-semibold text-brand-olive"
                          title="Google's AI answer already cites your page for this search."
                        >
                          Cited
                        </span>
                      ) : (
                        <a
                          href="/app#aigap"
                          className="whitespace-nowrap text-sm font-semibold text-muted-foreground hover:text-brand-orange"
                          title="Google shows an AI Overview for this search and does not cite you: a new title may not win these clicks back. See who it cites instead."
                        >
                          Get cited
                        </a>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 25 && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="print:hidden mt-4 text-sm font-semibold text-brand-orange hover:text-brand-ember"
        >
          {showAll ? "Show the first 25" : `Show all ${rows.length} keywords`}
        </button>
      )}
      <TopSpotError />
    </TopSpotsProvider>
  );
}

function LeadsCell({ value, className }: { value: KeywordLeads | undefined; className: string }) {
  if (!value) return <td className={className} />;
  const rate = formatRate(value.rate);
  return (
    <td
      className={`${className} whitespace-nowrap text-right tabular-nums`}
      title={
        value.page
          ? `${value.page} turns ${rate} of its visits from Google search into a lead (a visit with a key event)`
          : `Your site turns ${rate} of visits from Google search into a lead. The page ranking for this keyword has too few visits for a rate of its own.`
      }
    >
      <span className="font-semibold">{formatLeads(value.leads)}</span>
      <span className="block text-sm text-muted-foreground">
        at {rate} {value.page ? "page rate" : "site rate"}
      </span>
    </td>
  );
}

/** Key events counted as leads, as a short readable list. */
function eventList(names: string[] | undefined): string {
  if (!names?.length) return "";
  const shown = names.slice(0, 4).join(", ");
  return names.length > 4 ? `${shown} and ${names.length - 4} more` : shown;
}

/** What the missed clicks are worth in leads, from Google Analytics. */
/** What the missed leads need from the user, if anything. Worked out leads show as a number. */
function LeadsCallout({ leads }: { leads: MissedLeads }) {
  const window = `${shortDate(leads.start)} to ${shortDate(leads.end)}`;
  const events = eventList(leads.keyEventNames);
  const analyticsSteps = [
    "Open Google Analytics for this site.",
    <>
      Go to <strong>Admin</strong>, then <strong>Data display</strong>, then <strong>Events</strong>
      , and open the <strong>Key events</strong> tab. A filled star means it counts as a lead; click
      the star to switch it off or on.
    </>,
  ];
  if (leads.status === "no_key_events")
    return (
      <Callout
        kind="fix"
        title="Set up key events to see missed leads"
        details={
          <Steps
            items={[
              ...analyticsSteps,
              "Mark your form submissions, enquiries or purchases as key events.",
              "Missed leads show here after the next update.",
            ]}
          />
        }
      >
        Analytics is connected, but this property has no key events, so missed clicks cannot be
        turned into missed leads.
      </Callout>
    );
  if (leads.status === "suspect")
    return (
      <Callout
        kind="fix"
        title="Missed leads are hidden"
        details={
          <Steps
            items={[
              ...analyticsSteps,
              <>
                Switch off every key event that is not a sign up, enquiry or purchase.
                {events && (
                  <span className="block text-muted-foreground">
                    Yours now: <strong className="text-foreground">{events}</strong>
                  </span>
                )}
              </>,
              "Missed leads show here after the next update.",
            ]}
          />
        }
      >
        <strong className="text-foreground">{formatRate(leads.siteRate)}</strong> of visits from
        Google trigger a key event ({window}), so at least one fires on ordinary visits and cannot
        tell a lead from a visit.
      </Callout>
    );
  if (leads.status === "few_visits")
    return (
      <Callout kind="note" title="Too few visits to work out missed leads">
        Analytics shows <strong className="text-foreground">{num(leads.sessions)}</strong> visits
        from Google search ({window}), not enough for a reliable lead rate.
      </Callout>
    );
  if (leads.status === "updating")
    return (
      <Callout kind="note" title="Working out missed leads">
        <span className="inline-flex items-center gap-2">
          <Loader2 size={15} className="animate-spin" /> Refresh the page in a minute.
        </span>
      </Callout>
    );
  return null;
}

/** Experimental: missed leads as a careful range, in money when a lead's value is known. */
function MissedWorth({ worth }: { worth: Worth }) {
  const leads = `${formatLeads(worth.leadsLow)} to ${formatLeads(worth.leadsHigh)} leads a month`;
  return (
    <p className="t-body mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
      <span>
        Fixing these keywords could be worth{" "}
        <strong className="text-foreground">
          {worth.low !== null && worth.high !== null
            ? `${moneyUsd(worth.low)} to ${moneyUsd(worth.high)} a month`
            : leads}
        </strong>
        {worth.low !== null ? ` (${leads})` : ""}.{" "}
        {worth.basis === "revenue"
          ? `Priced at your revenue per lead from search, ${moneyUsd(worth.valuePerLead ?? 0)}.`
          : worth.basis === "entered"
            ? `Priced at your lead value of ${moneyUsd(worth.valuePerLead ?? 0)}.`
            : ""}{" "}
        The range allows for how much your conversion rate could vary.
      </span>
      <Experimental />
    </p>
  );
}

/** How missed leads are worked out, for the closed method section. */
function leadsMethod(leads: MissedLeads): ReactNode {
  if (leads.status !== "ok") return null;
  const events = eventList(leads.keyEventNames);
  const window = `${shortDate(leads.start)} to ${shortDate(leads.end)}`;
  return (
    <>
      A lead is a visit from Google search that triggers one of your key events
      {events ? ` (${events})` : ""}. Each keyword uses the lead rate of the page that ranks for it
      ({window}); a page with fewer than {MIN_PAGE_SESSIONS} visits uses your site rate of{" "}
      {formatRate(leads.siteRate)}.{" "}
      {leads.mapped === 0
        ? "The ranking pages are still loading, so for now every keyword uses the site rate."
        : `${num(leads.fromPage)} keyword${leads.fromPage === 1 ? " uses its" : "s use their"} own page rate.`}
    </>
  );
}

function shortDate(iso: string) {
  return fmtDate(iso, false);
}

function SettingsForm({ report }: { report: StoredGapReport }) {
  const free = useIsFree();
  const router = useRouter();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field =
    "mt-2 w-full border border-foreground/20 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const result = await saveGapSettings({
      data: {
        brandTerms: String(form.get("brandTerms") ?? ""),
        cpc: Number(form.get("cpc") || 0),
        months: Number(form.get("months") || 3),
        minImpressions: Number(form.get("minImpressions") ?? DEFAULT_MIN_IMPRESSIONS),
      },
    });
    setBusy(false);
    if (!result.ok) setError(result.error);
    else await router.invalidate();
  }

  return (
    <form
      onSubmit={submit}
      className="grid gap-5 md:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] md:items-end"
    >
      <div>
        <label htmlFor={`${id}-brand`} className="text-sm font-semibold">
          Brand names
        </label>
        <input
          id={`${id}-brand`}
          name="brandTerms"
          defaultValue={report.settings.brandTerms.join(", ")}
          className={field}
        />
      </div>
      {!free && (
        <div>
          <label htmlFor={`${id}-cpc`} className="text-sm font-semibold">
            {report.cpc?.available && report.cpc.location !== null
              ? "Your cost per click for keywords without one (USD)"
              : "Your average cost per click (USD), optional"}
          </label>
          <input
            id={`${id}-cpc`}
            name="cpc"
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            defaultValue={report.settings.cpc || ""}
            placeholder={
              report.cpc?.estimate?.cpc
                ? `${report.cpc.estimate.cpc.toFixed(2)} (estimated)`
                : "1.50"
            }
            className={field}
          />
        </div>
      )}
      <div>
        <label htmlFor={`${id}-months`} className="text-sm font-semibold">
          Date range
        </label>
        {report.source === "search_console" ? (
          <>
            {/* Live reports always cover the last 90 days. */}
            <input type="hidden" name="months" value={3} />
            <p id={`${id}-months`} className={`${field} text-muted-foreground`}>
              Last 90 days
            </p>
          </>
        ) : (
          <select
            id={`${id}-months`}
            name="months"
            defaultValue={report.settings.months}
            className={field}
          >
            {PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        )}
      </div>
      <div>
        <label htmlFor={`${id}-min`} className="text-sm font-semibold">
          Minimum impressions
        </label>
        <input
          id={`${id}-min`}
          name="minImpressions"
          type="number"
          min="0"
          step="10"
          inputMode="numeric"
          defaultValue={report.settings.minImpressions ?? DEFAULT_MIN_IMPRESSIONS}
          className={field}
        />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="inline-flex items-center justify-center gap-2 border border-foreground/25 px-5 py-3 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange disabled:opacity-60"
      >
        {busy && <Loader2 size={15} className="animate-spin" />} Update report
      </button>
      {error && (
        <p role="alert" className="text-base text-brand-orange md:col-span-2 lg:col-span-5">
          {error}
        </p>
      )}
    </form>
  );
}

const countryName = (code: number | null) =>
  COUNTRIES.find((c) => c.code === code)?.name ?? "your country";

function EstimateLine({
  estimate,
  country,
  rest = false,
}: {
  estimate: NonNullable<NonNullable<StoredGapReport["cpc"]>["estimate"]>;
  country: string;
  rest?: boolean;
}) {
  return (
    <>
      {rest ? "The rest are" : "So the ad value uses"} an estimate of{" "}
      <strong className="text-foreground">${estimate.cpc!.toFixed(2)}</strong> a click: what
      advertisers typically pay on {estimate.sample} other searches your site ranks for in {country}
      {estimate.examples.length > 0 &&
        ` (such as ${estimate.examples
          .slice(0, 2)
          .map((e) => e.keyword)
          .join(" and ")})`}
      . You can set your own figure in the report settings.{" "}
    </>
  );
}

/** Paid plans: which country prices come from, and how many keywords have one. */
function CpcNotice({ report, analysis }: { report: StoredGapReport; analysis: GapAnalysis }) {
  const estimate = report.cpc?.estimate ?? null;
  const router = useRouter();
  const state = report.cpc!;
  const [location, setLocation] = useState<number>(
    state.location ?? state.suggested ?? COUNTRIES[0].code,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(state.location === null);
  const listed = analysis.nonBranded.underperforming.length;

  async function save() {
    setBusy(true);
    setError(null);
    const result = await setGapCpcCountry({ data: { location } });
    setBusy(false);
    if (!result.ok) setError(result.error);
    else {
      setEditing(false);
      await router.invalidate();
    }
  }

  const country = countryName(state.location);
  const n = Math.min(10, listed);
  const none = state.waiting === 0 && analysis.cpcFromAds === 0;
  const change = (
    <button type="button" onClick={() => setEditing(true)} className={calloutAction}>
      Change country
    </button>
  );
  const rest =
    report.settings.cpc > 0 ? (
      "The rest use your average cost per click from the report settings. "
    ) : estimate?.cpc ? (
      <EstimateLine estimate={estimate} country={country} rest={!none} />
    ) : estimate ? (
      `Your site does not rank for searches advertisers bid on in ${country}, so there is no price to estimate from. Add an average cost per click in the report settings. `
    ) : (
      "A price is being estimated from searches your site ranks for that advertisers bid on. Refresh the page in a minute. "
    );

  if (editing)
    return (
      <Callout kind="note" title="Price your top keywords with Google Ads" className="print:hidden">
        Choose the country your customers search from. Your top 10 keywords by missed clicks get
        their own cost per click.
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <select
            value={location}
            onChange={(e) => setLocation(Number(e.target.value))}
            aria-label="Country for cost per click"
            className="min-h-11 border border-foreground/20 bg-card px-3 text-sm text-foreground outline-none focus:border-brand-orange"
          >
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy}
            className={`${calloutAction} text-foreground disabled:opacity-50`}
          >
            {busy && <Loader2 size={15} className="animate-spin" />} Price my keywords
          </button>
          {state.location !== null && (
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="min-h-11 text-sm font-semibold hover:text-foreground"
            >
              Cancel
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-2 text-destructive">
            {error}
          </p>
        )}
      </Callout>
    );

  return (
    <Callout
      kind="note"
      className="print:hidden"
      action={change}
      title={
        none ? (
          <>
            No advertisers bid on your top {n} keyword{n === 1 ? "" : "s"} in {country}
          </>
        ) : (
          <>
            Top {n} keyword{n === 1 ? "" : "s"} priced with Google Ads in {country}
          </>
        )
      }
    >
      {none
        ? "That is normal for questions and for niches where Google limits ads, like trading. "
        : analysis.cpcFromAds < n && state.waiting === 0
          ? `${analysis.cpcFromAds} had a Google Ads figure; the others have no bidders. `
          : ""}
      {!none &&
        (state.waiting > 0
          ? `Prices for ${state.waiting} are on their way and usually arrive within a few hours. `
          : "Prices are rechecked every 3 months. ")}
      {(none || listed > analysis.cpcFromAds) && rest}
    </Callout>
  );
}

/** Market or your own site: the same keywords, read against two benchmarks. */
function LensSwitch({
  lens,
  onLens,
  analysis,
}: {
  lens: Lens;
  onLens: (lens: Lens) => void;
  analysis: GapAnalysis;
}) {
  const options: Array<{ id: Lens; label: string; detail: string }> = [
    {
      id: "market",
      label: "Against the market",
      detail: "What a result at each position typically earns across the market.",
    },
    {
      id: "site",
      label: "Against your own site",
      detail: "What your own site usually earns at each position, from your other keywords.",
    },
  ];
  const { own, fallback } = analysis.siteCoverage;
  return (
    <div className="mt-8 print:hidden">
      <div role="radiogroup" aria-label="Compare against" className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={lens === o.id}
            onClick={() => onLens(o.id)}
            className={`min-h-11 border px-4 text-left text-sm font-semibold ${
              lens === o.id
                ? "border-foreground bg-foreground text-background"
                : "border-foreground/20 text-muted-foreground hover:text-foreground"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {options.find((o) => o.id === lens)!.detail}{" "}
        {lens === "site" &&
          (own === 0
            ? "Your site has too few keywords at these positions to compare with yet, so every keyword uses the market standard."
            : fallback > 0
              ? `${num(fallback)} keyword${fallback === 1 ? " has" : "s have"} too few others at the same position, so ${fallback === 1 ? "it uses" : "they use"} the market standard.`
              : "")}
      </p>
    </div>
  );
}

function GapReportBody({
  report,
  analysis,
  onRewrite,
  isPast,
  toolbar,
  lens,
  onLens,
}: {
  report: StoredGapReport;
  analysis: GapAnalysis;
  onRewrite?: ((keyword: string) => void) | undefined;
  isPast: boolean;
  toolbar: ReactNode;
  lens: Lens;
  onLens: (lens: Lens) => void;
}) {
  const { months } = report.settings;
  const rows = analysis.nonBranded.underperforming;
  const price = analysis.hasCpc
    ? (query: string) => cpcFor(query, report.settings, report.cpcs)
    : undefined;
  const adsCpc =
    report.cpc?.available && report.cpc.location !== null ? (report.cpcs ?? {}) : undefined;
  const branded = analysis.branded.underperforming;
  const [brandedOpen, setBrandedOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // With leads from Google Analytics, leads lead and the Google Ads pricing waits behind a toggle.
  const leadsOk = report.leads?.status === "ok";
  const free = useIsFree();
  const [money, setMoney] = useState(!leadsOk && !free);
  const minImpressions = report.settings.minImpressions ?? DEFAULT_MIN_IMPRESSIONS;
  const aiMissed = Math.round(analysis.nonBranded.aiMissedClicks / (months || 1));
  const frictionMissed = Math.round(analysis.nonBranded.frictionMissedClicks / (months || 1));
  const hidden = analysis.nonBranded.belowMinimum;

  function openSettings() {
    setSettingsOpen(true);
    requestAnimationFrame(() =>
      document
        .getElementById("gap-settings")
        ?.scrollIntoView({ behavior: "smooth", block: "center" }),
    );
  }

  const stats = [
    { label: "Missed clicks a month", value: num(analysis.missedClicksPerMonth) },
    ...(leadsOk && report.leads?.status === "ok"
      ? [{ label: "Missed leads a month", value: formatLeads(report.leads.perMonth) }]
      : []),
    ...(free
      ? []
      : [
          {
            label: "Ad value a month",
            value: analysis.hasCpc ? usd(analysis.adValuePerMonth) : "Not priced",
          },
        ]),
    { label: "Keywords to fix", value: num(rows.length) },
    ...(frictionMissed > 0 && !leadsOk
      ? [{ label: "Heavy friction", value: num(frictionMissed), sub: "missed clicks a month" }]
      : []),
  ].slice(0, 4);

  const leadsCallout = report.leads ? <LeadsCallout leads={report.leads} /> : null;
  const pricing =
    money &&
    (report.cpc?.available && !isPast ? (
      <CpcNotice report={report} analysis={analysis} />
    ) : (
      !analysis.hasCpc &&
      !free && (
        <Callout
          kind="note"
          title="Ad value is not priced yet"
          action={
            !isPast && (
              <button type="button" onClick={openSettings} className={calloutAction}>
                Add a cost per click
              </button>
            )
          }
        >
          Add your average cost per click to see what the missed clicks would cost in Google Ads.
        </Callout>
      )
    ));

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10 print:mt-0 print:border-0 print:p-0">
      <PrintHeader title="Visibility Gap report" subtitle={report.site.url} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="t-label text-brand-orange">Visibility Gap report</p>
        {report.source === "search_console" ? (
          <span className="t-label inline-flex items-center gap-2 border border-brand-olive px-3 py-1 text-brand-olive">
            <span className="h-2 w-2 rounded-full bg-brand-olive" aria-hidden /> Live from Search
            Console
          </span>
        ) : (
          <span className="t-label inline-flex items-center gap-2 border border-foreground/25 px-3 py-1 text-muted-foreground">
            From your uploaded export
          </span>
        )}
      </div>
      <h2 className="t-page mt-4">
        {rows.length
          ? `${rows.length} keyword${rows.length === 1 ? "" : "s"} in your top five are earning fewer clicks than they should`
          : "Your top five rankings are earning the clicks they should"}
      </h2>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-base text-muted-foreground">
          {report.site.url} ·{" "}
          {report.source === "search_console"
            ? "last 90 days from Search Console · updated"
            : `${periodLabel(months)} · uploaded`}{" "}
          {fmtDate(report.createdAt)}
        </p>
        {!isPast && (
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            aria-expanded={settingsOpen}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-orange hover:text-brand-ember print:hidden"
          >
            <Settings2 size={16} aria-hidden /> Report settings
            <ChevronDown
              size={15}
              className={`transition-transform ${settingsOpen ? "rotate-180" : ""}`}
              aria-hidden
            />
          </button>
        )}
      </div>

      {!isPast && settingsOpen && (
        <div
          id="gap-settings"
          className="mt-4 border border-foreground/15 bg-background p-5 print:hidden"
        >
          <SettingsForm report={report} />
        </div>
      )}

      <LensSwitch lens={lens} onLens={onLens} analysis={analysis} />
      <StatTiles items={stats} />
      <p className="mt-3 text-sm text-muted-foreground">
        {free
          ? "Google's results pages are checked weekly on paid plans, to show what takes clicks before your listing."
          : analysis.checked > 0
            ? `Google's results page was checked for ${num(analysis.checked)} of the ${num(rows.length)} listed keywords this month. The rest are not assumed either way.`
            : "Google's results pages have not been checked for these keywords yet. They are checked weekly."}
      </p>
      {!isPast && <LastCheckNote check={report.lastCheck} />}
      {report.leads?.status === "ok" && report.leads.worth && (
        <MissedWorth worth={report.leads.worth} />
      )}
      {!isPast &&
        (analysis.hasCpc
          ? analysis.adValuePerMonth >= 1000
          : analysis.missedClicksPerMonth >= 300) && (
          <WorkPrompt id="gap" title="Want a plan to recover these clicks?">
            {analysis.hasCpc
              ? `These missed clicks are worth about ${usd(analysis.adValuePerMonth)} a month in Google Ads.`
              : `That is about ${num(analysis.missedClicksPerMonth)} clicks a month going to other sites.`}{" "}
            ForgeXD can turn this list into a 90 day plan and do the work with you.
          </WorkPrompt>
        )}

      {toolbar}

      {(leadsCallout ||
        aiMissed > 0 ||
        analysis.fewKeywords ||
        analysis.placeholders > 0 ||
        pricing) && (
        <div className="mt-8 space-y-3">
          {leadsCallout}
          {aiMissed > 0 && (
            <Callout
              kind="insight"
              title={
                <>
                  {num(aiMissed)} missed click{aiMissed === 1 ? "" : "s"} a month sit under an AI
                  Overview
                </>
              }
              action={
                <a href="/app#aigap" className={calloutAction}>
                  Open AI visibility gap <ArrowRight size={15} aria-hidden />
                </a>
              }
            >
              A new title may not win these back. Getting cited in the AI Overview can. They are
              marked in the list below.
            </Callout>
          )}
          {analysis.fewKeywords && (
            <Callout kind="caution" title="Few keywords to judge from">
              Fewer than {MIN_KEYWORDS} non brand keywords rank in the top five, so treat these
              numbers as a starting point.
            </Callout>
          )}
          {analysis.placeholders > 0 && (
            <Callout
              kind="caution"
              title={`${analysis.placeholders} keyword${analysis.placeholders === 1 ? " shows" : "s show"} exactly 2.5% CTR`}
            >
              Search Console often uses 2.5% as a placeholder, so check{" "}
              {analysis.placeholders === 1 ? "it" : "them"} before acting. They are tagged in the
              list.
            </Callout>
          )}
          {pricing}
        </div>
      )}

      {rows.length > 0 && leadsOk && !free && (
        <div className="mt-6 flex flex-wrap items-center gap-3 text-sm print:hidden">
          <button
            type="button"
            onClick={() => setMoney((v) => !v)}
            aria-pressed={money}
            className="inline-flex min-h-11 items-center gap-2 border border-foreground/25 px-3 font-semibold hover:border-foreground/60"
          >
            <span
              className={`relative h-4 w-7 rounded-full transition-colors ${money ? "bg-brand-orange" : "bg-foreground/25"}`}
              aria-hidden
            >
              <span
                className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${money ? "left-3.5" : "left-0.5"}`}
              />
            </span>
            Show Google Ads value
          </button>
          <span className="text-muted-foreground">
            {money
              ? "Cost per click and ad value are shown in the list."
              : `Ad value a month: ${analysis.hasCpc ? usd(analysis.adValuePerMonth) : "not priced yet"}.`}
          </span>
        </div>
      )}

      {rows.length > 0 && (
        <GapTable
          rows={rows}
          price={money ? price : undefined}
          adsCpc={money ? adsCpc : undefined}
          months={months}
          onRewrite={onRewrite}
          restLabel={report.settings.cpc > 0 ? "avg" : "est"}
          serp={free ? undefined : report.serp}
          site={report.site.url}
          lens={lens}
          leads={report.leads?.status === "ok" ? report.leads.byKeyword : undefined}
          caption={
            <>
              <strong className="text-foreground">{num(rows.length)}</strong> keyword
              {rows.length === 1 ? "" : "s"}
              {minImpressions > 0 ? ` with ${num(minImpressions)}+ impressions` : ""}
            </>
          }
          aside={
            hidden > 0 && !isPast ? (
              <button
                type="button"
                onClick={openSettings}
                className="min-h-11 font-semibold text-brand-orange hover:text-brand-ember"
              >
                Show {num(hidden)} smaller keyword{hidden === 1 ? "" : "s"}
              </button>
            ) : null
          }
        />
      )}

      {analysis.branded.scored.length > 0 && (
        <div className="mt-10 border-t border-foreground/10 pt-6">
          <button
            type="button"
            onClick={() => setBrandedOpen((v) => !v)}
            aria-expanded={brandedOpen}
            className="flex w-full items-center justify-between gap-4 text-left"
          >
            <span>
              <span className="t-sub block">Brand searches</span>
              <span className="mt-1 block text-base text-muted-foreground">
                <strong className="text-foreground">{analysis.branded.scored.length}</strong> brand
                keyword{analysis.branded.scored.length === 1 ? "" : "s"},{" "}
                <strong className="text-foreground">{branded.length}</strong> below expected. Kept
                apart because brand searches click far more at the same position.
              </span>
            </span>
            <ChevronDown
              size={20}
              className={`shrink-0 transition-transform ${brandedOpen ? "rotate-180" : ""}`}
            />
          </button>
          {brandedOpen && <BrandTable rows={analysis.branded.scored} months={months} />}
        </div>
      )}

      <MethodNotes
        items={[
          "CTR (click through rate) is the share of people who saw your result in Google and clicked it.",
          "Expected CTR is what a result at that position typically earns, adjusted to how searches like yours behave today, including searches where Google shows an AI answer. Missed clicks are the difference between the two, spread over a month.",
          <>
            {num(analysis.inScope)} of {num(analysis.totalQueries)} keywords rank in positions 1 to
            5. The other {num(analysis.outOfScope)} need a better ranking before click through rate
            matters, so they are left out.
          </>,
          hidden > 0 ? (
            <>
              {num(hidden)} keyword{hidden === 1 ? "" : "s"} with fewer than {num(minImpressions)}{" "}
              impressions {hidden === 1 ? "is" : "are"} not listed, so the list shows what is worth
              rewriting for. Their{" "}
              {num(Math.round(analysis.nonBranded.belowMinimumMissedClicks / months))} missed clicks
              a month still count in the totals.
            </>
          ) : null,
          report.leads ? leadsMethod(report.leads) : null,
          "Brand searches are kept apart, because people searching for your name click far more at the same position.",
        ]}
      />
      <PrintFooter />
    </section>
  );
}

/** Every brand keyword in positions 1 to 5, with its status, most impressions first. */
function BrandTable({ rows, months }: { rows: ScoredRow[]; months: number }) {
  const sorted = [...rows].sort((a, b) => b.impressions - a.impressions);
  if (!sorted.length) return null;
  return (
    <div className="mt-5 overflow-x-auto border border-foreground/15 bg-background">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="t-label border-b border-foreground/15 text-muted-foreground">
          <tr>
            <th className="px-4 py-3 font-semibold">Keyword</th>
            <th className="px-4 py-3 text-right font-semibold">Position</th>
            <th className="px-4 py-3 text-right font-semibold">Impressions</th>
            <th className="px-4 py-3 text-right font-semibold">Clicks</th>
            <th className="px-4 py-3 text-right font-semibold">CTR</th>
            <th className="px-4 py-3 text-right font-semibold">Expected CTR</th>
            <th className="px-4 py-3 font-semibold">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-foreground/10">
          {sorted.map((r) => (
            <tr key={r.query}>
              <td className="px-4 py-3 font-medium">{r.query}</td>
              <td className="px-4 py-3 text-right tabular-nums">{r.position.toFixed(1)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{fmtNum(r.impressions)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{fmtNum(r.clicks)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{pct(r.ctr)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{pct(r.expectedCtr)}</td>
              <td className="px-4 py-3">
                {r.status === "on-track" ? (
                  <span className="text-brand-olive">On track</span>
                ) : (
                  <span className="text-brand-orange">
                    Below benchmark, {Math.round(r.missedClicks / Math.max(1, months))} missed
                    clicks a month
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TrendChart({ points }: { points: HistoryPoint[] }) {
  const updates = useUpdateDates();
  // Oldest on the left.
  const data = [...points].reverse();
  const width = 1200;
  const height = 160;
  const pad = 24;
  const max = Math.max(...data.map((p) => p.missedClicksPerMonth), 1);
  const x = (i: number) => pad + (i * (width - pad * 2)) / Math.max(1, data.length - 1);
  const y = (v: number) => height - pad - (v / max) * (height - pad * 2);
  const line = data.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.missedClicksPerMonth)}`).join(" ");
  const first = data[0]!;
  const last = data[data.length - 1]!;
  const change = last.missedClicksPerMonth - first.missedClicksPerMonth;
  const short = (iso: string) => fmtDate(iso, false);
  return (
    <div className="mt-8 border border-foreground/15 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <p className="t-label flex flex-wrap items-center gap-3 text-muted-foreground">
          How your missed clicks changed
        </p>
        <p className="text-sm">
          {change === 0
            ? "No change since the first report"
            : `${change < 0 ? "Down" : "Up"} ${num(Math.abs(change))} since ${short(first.createdAt)}`}
        </p>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-3 h-36 w-full"
        role="img"
        aria-label={`Missed clicks a month went from ${first.missedClicksPerMonth} to ${last.missedClicksPerMonth}`}
      >
        <line
          x1={pad}
          x2={width - pad}
          y1={height - pad}
          y2={height - pad}
          className="stroke-foreground/15"
        />
        {/* Reports are evenly spaced; updates sit between the two reports either side of them. */}
        <UpdateMarks
          updates={updates}
          xFor={(d) => {
            const t = Date.parse(d);
            const i = data.findIndex((p) => Date.parse(p.createdAt) >= t);
            if (i <= 0) return null;
            const a = Date.parse(data[i - 1]!.createdAt);
            const b = Date.parse(data[i]!.createdAt);
            return x(i - 1) + ((t - a) / Math.max(1, b - a)) * (x(i) - x(i - 1));
          }}
          top={pad / 2}
          bottom={height - pad}
        />
        <path d={line} fill="none" strokeWidth={2.5} className="stroke-foreground" />
        {data.map((p, i) => (
          <circle
            key={p.id}
            cx={x(i)}
            cy={y(p.missedClicksPerMonth)}
            r={3.5}
            className="fill-brand-orange"
          >
            <title>{`${short(p.createdAt)}: ${num(p.missedClicksPerMonth)} missed clicks a month, ${num(p.keywordsToFix)} keywords to fix`}</title>
          </circle>
        ))}
        <text x={pad} y={height - 6} className="fill-muted-foreground text-xs">
          {short(first.createdAt)}
        </text>
        <text
          x={width - pad}
          y={height - 6}
          textAnchor="end"
          className="fill-muted-foreground text-xs"
        >
          {short(last.createdAt)}
        </text>
      </svg>
      {updates.length > 0 && (
        <p className="mt-2">
          <UpdateKey />
        </p>
      )}
    </div>
  );
}

/** The report with its history, trend and exports (paid plans). */
export function GapReport({
  report,
  analysis,
  onRewrite,
  canExport,
  canPdf,
  keepsHistory,
  onUpgrade,
}: {
  report: StoredGapReport;
  analysis: GapAnalysis;
  onRewrite?: (keyword: string) => void;
  canExport: boolean;
  canPdf: boolean;
  keepsHistory: boolean;
  onUpgrade: () => void;
}) {
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [viewing, setViewing] = useState<StoredGapReport | null>(null);
  const [loading, setLoading] = useState(false);
  // Two ways to read the same keywords (Ndumiso, 24 December 2026): against the
  // market, the original method, or against the site's own other keywords.
  const [lens, setLens] = useState<Lens>("market");

  useEffect(() => {
    if (!keepsHistory) return;
    getGapHistory()
      .then(setHistory)
      .catch(() => setHistory([]));
  }, [keepsHistory, report.id]);

  const shown = viewing ?? report;
  const shownAnalysis = useMemo(
    () =>
      viewing || lens === "site"
        ? analyse(shown.rows, shown.settings, shown.cpcs, shown.serp, {
            lens,
            siteUrl: shown.site.url,
          })
        : analysis,
    [viewing, analysis, lens, shown],
  );

  async function pick(id: number) {
    if (id === report.id) return setViewing(null);
    setLoading(true);
    const past = await getGapReportById({ data: { id } }).catch(() => null);
    setLoading(false);
    if (past) setViewing(past);
  }

  function exportCsv() {
    const months = shown.settings.months || 1;
    const priced = shownAnalysis.hasCpc;
    const ads = shown.cpcs && Object.keys(shown.cpcs).length ? shown.cpcs : null;
    const day = shown.createdAt.slice(0, 10);
    const leads = shown.leads?.status === "ok" ? shown.leads.byKeyword : null;
    downloadCsv(
      `visibility-gap-${fileSafe(shown.site.url)}-${day}.csv`,
      [
        "Keyword",
        "Position",
        "Impressions",
        "Clicks",
        "CTR",
        "Expected CTR",
        "Missed clicks a month",
        ...(ads ? ["Google Ads CPC (USD)"] : []),
        ...(priced ? ["Ad value a month (USD)"] : []),
        ...(leads ? ["Missed leads a month"] : []),
        "Compared with",
        "Verdict",
        "Results page",
        "2.5% placeholder",
      ],
      shownAnalysis.nonBranded.underperforming.map((row) => {
        const monthly = Math.round(row.missedClicks / months);
        return [
          row.query,
          row.position.toFixed(1),
          row.impressions,
          row.clicks,
          (row.ctr * 100).toFixed(2) + "%",
          (row.expectedCtr * 100).toFixed(0) + "%",
          monthly,
          ...(ads ? [ads[row.query.toLowerCase()]?.toFixed(2) ?? ""] : []),
          ...(priced ? [(monthly * cpcFor(row.query, shown.settings, shown.cpcs)).toFixed(2)] : []),
          ...(leads ? [leads[row.query.toLowerCase()]?.leads.toFixed(1) ?? ""] : []),
          lens === "site" && !row.siteFallback ? "Your own site" : "The market",
          row.siteFallback ? "" : (VERDICT[row.verdict]?.label ?? ""),
          row.friction ? FRICTION[row.friction.level].label : "Not checked",
          row.placeholder ? "Yes" : "",
        ];
      }),
    );
  }

  const short = (iso: string) => fmtDate(iso);

  const button =
    "inline-flex items-center gap-2 border border-foreground/25 px-4 py-2.5 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange disabled:opacity-50";

  const toolbar = (
    <div className="mt-6 print:hidden">
      <div className="flex flex-wrap items-center gap-3">
        {history.length > 1 && (
          <label className="flex items-center gap-3 text-sm font-semibold">
            Show the report from
            <select
              value={shown.id}
              onChange={(e) => void pick(Number(e.target.value))}
              disabled={loading}
              className="border border-foreground/20 bg-background px-3 py-2.5 text-sm font-normal outline-none focus:border-brand-orange"
            >
              {history.map((h) => (
                <option key={h.id} value={h.id}>
                  {short(h.createdAt)} ·{" "}
                  {h.source === "search_console" ? "from Search Console" : "from an upload"}
                  {h.id === report.id ? " (latest)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        {canExport && (
          <button type="button" onClick={exportCsv} className={button}>
            <Download size={16} /> Download CSV
          </button>
        )}
        {canPdf && (
          <button type="button" onClick={() => window.print()} className={button}>
            <Printer size={16} /> Save as PDF
          </button>
        )}
        {!canExport && (
          <p className="text-sm text-muted-foreground">
            CSV export and 12 months of history come with Starter.{" "}
            <button
              type="button"
              onClick={onUpgrade}
              className="font-semibold text-brand-orange hover:text-brand-ember"
            >
              See Starter
            </button>
          </p>
        )}
        {loading && <Loader2 size={16} className="animate-spin text-muted-foreground" />}
      </div>
      {viewing && (
        <Callout
          kind="note"
          className="mt-4"
          title={`You are viewing the report from ${short(viewing.createdAt)}`}
          action={
            <button type="button" onClick={() => setViewing(null)} className={calloutAction}>
              Back to the latest
            </button>
          }
        />
      )}
      {history.length > 1 && !viewing && <TrendChart points={history} />}
    </div>
  );

  return (
    <GapReportBody
      report={shown}
      analysis={shownAnalysis}
      onRewrite={viewing ? undefined : onRewrite}
      isPast={Boolean(viewing)}
      toolbar={toolbar}
      lens={lens}
      onLens={setLens}
    />
  );
}
