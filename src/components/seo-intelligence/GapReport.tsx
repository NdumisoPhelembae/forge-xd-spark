import { useIsFree } from "./plan-context";
import { TopSpotCell, TopSpotError, TopSpotHeader, TopSpotsProvider } from "./TopSpot";
import { fmtDate, fmtNum } from "../../lib/format";
import { useRouter } from "@tanstack/react-router";
import type { SerpFeatures } from "../../lib/serp-features";
import { FeatureTags } from "./FeatureTags";
import {
  Sparkles,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  Download,
  Loader2,
  Printer,
  Target,
} from "lucide-react";
import { PrintFooter, PrintHeader } from "./ReportBrand";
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
  SITE_WEIGHT_MAX,
  analyse,
  cpcFor,
  DEFAULT_MIN_IMPRESSIONS,
  MIN_KEYWORDS,
  type CpcMap,
  type GapAnalysis,
  type ScoredRow,
} from "../../lib/visibility-gap";
import { PERIODS, usd } from "../../lib/gap-format";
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
}: {
  label: string;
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
    </th>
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
}: {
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
          {isDefault
            ? "CTR (click through rate) is the share of people who saw your result and clicked it. Expected CTR is what a result at that position usually gets. Sorted by missed clicks; click a column to sort by it."
            : "CTR is the share of people who saw your result and clicked it. Click a column again to reverse the order."}
        </p>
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
          <thead className="text-xs font-bold uppercase text-muted-foreground">
            <tr>
              <SortHeader label="Keyword" column="query" align="left" {...header} />
              <SortHeader label="Position" column="position" {...header} />
              <SortHeader label="Impressions" column="impressions" {...header} />
              <SortHeader label="Your CTR" column="ctr" {...header} />
              <SortHeader label="Expected CTR" column="expectedCtr" {...header} />
              <SortHeader label="Missed clicks a month" column="missedClicks" {...header} />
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
                      <span className="ml-2 inline-block border border-foreground/20 px-2 py-0.5 text-xs text-muted-foreground">
                        2.5% placeholder
                      </span>
                    )}
                    <FeatureTags features={serp?.[row.query.toLowerCase()]} site={site} />
                    {row.aiAnswer && !serp?.[row.query.toLowerCase()]?.aiOverview && (
                      <span
                        className="ml-2 inline-block border border-brand-orange/50 px-2 py-0.5 text-xs text-brand-orange"
                        title="A question search at the top of Google: these usually show an AI answer, which takes clicks a title cannot win back."
                      >
                        {row.aiAnswer === "seen" ? "AI answer" : "Likely AI answer"}
                      </span>
                    )}
                  </td>
                  <td className={`${cell} text-right tabular-nums`}>{row.position.toFixed(1)}</td>
                  <td className={`${cell} text-right tabular-nums`}>{num(row.impressions)}</td>
                  <td className={`${cell} text-right tabular-nums`}>{pct(row.ctr)}</td>
                  <td
                    className={`${cell} text-right tabular-nums text-muted-foreground`}
                    title={
                      row.siteCtr === null
                        ? `ForgeXD benchmark for this position: ${pct(row.sopCtr)}`
                        : `${Math.round(row.siteWeight * 100)}% your site's ${row.question ? "question searches" : "searches"} at this position (${pct(row.siteCtr)}), ${100 - Math.round(row.siteWeight * 100)}% ForgeXD benchmark (${pct(row.sopCtr)})`
                    }
                  >
                    {pct(row.expectedCtr)}
                    {row.siteCtr !== null && (
                      <span className="block text-xs">
                        site {pct(row.siteCtr)} · SOP {pct(row.sopCtr)}
                      </span>
                    )}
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
                            <span className="block text-xs text-muted-foreground">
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
                      ) : (
                        <a
                          href="/app#aianswers"
                          className="whitespace-nowrap text-sm font-semibold text-muted-foreground hover:text-brand-orange"
                          title="Google shows an AI answer for this search: a new title may not win these clicks back. Work on being cited instead."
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
      <span className="block text-xs text-muted-foreground">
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
function LeadsNotice({ leads }: { leads: MissedLeads }) {
  const window = `${shortDate(leads.start)} to ${shortDate(leads.end)}`;
  const events = eventList(leads.keyEventNames);
  if (leads.status === "no_key_events")
    return (
      <li className="text-muted-foreground">
        Google Analytics is connected, but the property has no key events yet, so missed clicks
        cannot be turned into missed leads. Mark your form submissions or purchases as key events in
        Analytics (Admin, then Key events) and the next update fills this in.
      </li>
    );
  if (leads.status === "few_visits")
    return (
      <li className="text-muted-foreground">
        Google Analytics shows {num(leads.sessions)} visits from Google search ({window}), too few
        to work out a reliable conversion rate for missed leads.
      </li>
    );
  if (leads.status === "updating")
    return (
      <li className="flex gap-3 text-muted-foreground">
        <Loader2 size={18} className="mt-1 shrink-0 animate-spin" />
        Missed leads are being worked out from Google Analytics. Refresh the page in a minute.
      </li>
    );
  if (leads.status === "suspect")
    return (
      <li className="flex gap-3">
        <AlertTriangle size={18} className="mt-1 shrink-0 text-brand-orange" />
        <span>
          Missed leads are hidden because your key events are not leads yet:{" "}
          {formatRate(leads.siteRate)} of visits from Google trigger one ({window}), so at least one
          fires on ordinary visits.{" "}
          {events ? (
            <>
              Your key events are <span className="font-semibold">{events}</span>.{" "}
            </>
          ) : null}
          To fix it, open Google Analytics, then Admin, then Key events, and switch off every one
          that is not a sign up, enquiry or purchase. Missed leads show after the next update.
        </span>
      </li>
    );
  const pending = leads.mapped === 0;
  return (
    <li className="flex gap-3">
      <Target size={18} className="mt-1 shrink-0 text-brand-olive" />
      <span>
        The missed clicks are worth about{" "}
        <span className="font-semibold">
          {formatLeads(leads.perMonth)} missed lead{leads.perMonth === 1 ? "" : "s"} a month
        </span>
        . A lead is a visit from Google search that triggers one of your Google Analytics key events
        {events ? ` (${events})` : ""}. Each keyword uses the lead rate of the page that ranks for
        it ({window}); a page with fewer than {MIN_PAGE_SESSIONS} visits uses your site rate of{" "}
        {formatRate(leads.siteRate)}.{" "}
        {pending
          ? "The page ranking for each keyword is being loaded, so for now every keyword uses the site rate."
          : `${num(leads.fromPage)} keyword${leads.fromPage === 1 ? " uses its" : "s use their"} own page rate.`}
      </span>
    </li>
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
      <strong>${estimate.cpc!.toFixed(2)}</strong> a click: what advertisers typically pay on{" "}
      {estimate.sample} other searches your site ranks for in {country}
      {estimate.examples.length > 0 &&
        ` (such as ${estimate.examples
          .slice(0, 2)
          .map((e) => e.keyword)
          .join(" and ")})`}
      . Type your own figure above to use it instead.{" "}
    </>
  );
}

/** Paid plans: which country prices come from, and how many keywords have one. */
function CpcNotice({ report, analysis }: { report: StoredGapReport; analysis: GapAnalysis }) {
  const estimate = report.cpc?.estimate ?? null;
  const router = useRouter();
  const state = report.cpc!;
  const [location, setLocation] = useState<number>(state.location ?? COUNTRIES[0].code);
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

  return (
    <li className="border-l-2 border-brand-orange bg-background px-4 py-3 print:hidden">
      {editing ? (
        <>
          <p>
            Your top 10 keywords by missed clicks can be priced with their own Google Ads cost per
            click. Choose the country your customers search from.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <select
              value={location}
              onChange={(e) => setLocation(Number(e.target.value))}
              aria-label="Country for cost per click"
              className="border border-foreground/20 bg-card px-3 py-2.5 text-sm outline-none focus:border-brand-orange"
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
              className="inline-flex items-center gap-2 border border-foreground/25 px-4 py-2.5 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange disabled:opacity-50"
            >
              {busy && <Loader2 size={15} className="animate-spin" />} Price my keywords
            </button>
            {state.location !== null && (
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="text-sm font-semibold text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-2 text-brand-orange">
              {error}
            </p>
          )}
        </>
      ) : (
        <p>
          {state.waiting === 0 && analysis.cpcFromAds === 0 ? (
            <>
              Nobody advertises on your top {Math.min(10, listed)} keyword
              {Math.min(10, listed) === 1 ? "" : "s"} in {countryName(state.location)}, which is
              normal for questions and for niches where Google limits ads, like trading.{" "}
              {report.settings.cpc > 0 ? (
                "Your average cost per click is used instead. "
              ) : estimate?.cpc ? (
                <EstimateLine estimate={estimate} country={countryName(state.location)} />
              ) : estimate ? (
                `Your site does not rank for searches advertisers bid on in ${countryName(state.location)} either, so there is no price to estimate from. Add an average cost per click above to see the ad value. `
              ) : (
                "We are estimating a price from the searches your site ranks for that advertisers do bid on. It usually appears within a minute; refresh the page. "
              )}
            </>
          ) : (
            <>
              Your top {Math.min(10, listed)} keyword{Math.min(10, listed) === 1 ? "" : "s"} by
              missed clicks {Math.min(10, listed) === 1 ? "is" : "are"} priced with Google Ads cost
              per click in {countryName(state.location)}
              {analysis.cpcFromAds < Math.min(10, listed) && state.waiting === 0
                ? ` (${analysis.cpcFromAds} had a Google Ads figure; the others have no bidders)`
                : ""}
              .{" "}
              {state.waiting > 0
                ? `Prices for ${state.waiting} are on their way from Google Ads data and usually arrive within a few hours. `
                : "Cost per click is rechecked every 3 months. "}
              {listed > analysis.cpcFromAds ? (
                report.settings.cpc > 0 ? (
                  "The rest use your average cost per click. "
                ) : estimate?.cpc ? (
                  <EstimateLine estimate={estimate} country={countryName(state.location)} rest />
                ) : (
                  "Add an average cost per click above to price the rest. "
                )
              ) : (
                ""
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="font-semibold text-brand-orange hover:text-brand-ember"
          >
            Change country
          </button>
        </p>
      )}
    </li>
  );
}

/** How expected CTR is worked out for this site (Ndumiso, 7 December 2026). */
function BenchmarkNote({ analysis }: { analysis: GapAnalysis }) {
  const used = [
    ...analysis.curve.question.map((c, i) => ({ ...c, i, kind: "question" as const })),
    ...analysis.curve.other.map((c, i) => ({ ...c, i, kind: "other" as const })),
  ].filter((c) => c.ctr !== null);
  if (!used.length)
    return (
      <li className="text-muted-foreground">
        Expected CTR uses the ForgeXD benchmark for each position. Once enough of your keywords rank
        at a position, your site&apos;s own click through rate there is mixed in, so the benchmark
        reflects searches where AI answers take clicks.
      </li>
    );
  const at = (kind: "question" | "other", i: number) => {
    const c = analysis.curve[kind][i];
    return c?.ctr === null || c === undefined ? null : c.ctr;
  };
  const q1 = at("question", 0);
  const o1 = at("other", 0);
  return (
    <li className="text-muted-foreground">
      Expected CTR mixes your site&apos;s own click through rate at each position (last period,
      brand searches left out) with the ForgeXD benchmark, up to {Math.round(SITE_WEIGHT_MAX * 100)}
      % your site. Question searches, where AI answers take the most clicks, are measured on their
      own
      {q1 !== null && o1 !== null
        ? `: at position 1 your question searches typically get ${pct(q1)}, the rest ${pct(o1)}`
        : ""}
      . Hover an expected CTR to see how it was worked out.
    </li>
  );
}

function GapReportBody({
  report,
  analysis,
  onRewrite,
  isPast,
  toolbar,
}: {
  report: StoredGapReport;
  analysis: GapAnalysis;
  onRewrite?: ((keyword: string) => void) | undefined;
  isPast: boolean;
  toolbar: ReactNode;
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
  // With leads from Google Analytics, leads lead and the Google Ads pricing waits behind a toggle.
  const leadsOk = report.leads?.status === "ok";
  const free = useIsFree();
  const [money, setMoney] = useState(!leadsOk && !free);

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10 print:mt-0 print:border-0 print:p-0">
      <PrintHeader title="Visibility Gap report" subtitle={report.site.url} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-bold uppercase text-brand-orange">Visibility Gap report</p>
        {report.source === "search_console" ? (
          <span className="inline-flex items-center gap-2 border border-brand-olive px-3 py-1 text-xs font-bold uppercase text-brand-olive">
            <span className="h-2 w-2 rounded-full bg-brand-olive" aria-hidden /> Live from Search
            Console
          </span>
        ) : (
          <span className="inline-flex items-center gap-2 border border-foreground/25 px-3 py-1 text-xs font-bold uppercase text-muted-foreground">
            From your uploaded export
          </span>
        )}
      </div>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        {rows.length
          ? `${rows.length} keyword${rows.length === 1 ? "" : "s"} in your top five are earning fewer clicks than they should`
          : "Your top five rankings are earning the clicks they should"}
      </h2>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        {report.site.url} ·{" "}
        {report.source === "search_console"
          ? "last 90 days from Search Console · updated"
          : `${periodLabel(months)} · uploaded`}{" "}
        {fmtDate(report.createdAt)}
      </p>

      <dl className="mt-6 hidden grid-cols-4 gap-px border border-foreground/20 bg-foreground/20 print:grid">
        {[
          ["Missed clicks a month", num(analysis.missedClicksPerMonth)],
          ...(free
            ? []
            : [
                ["Ad value a month", analysis.hasCpc ? usd(analysis.adValuePerMonth) : "Add a CPC"],
              ]),
          ["Keywords to fix", num(analysis.nonBranded.underperforming.length)],
          ...(report.leads?.status === "ok"
            ? [["Missed leads a month", formatLeads(report.leads.perMonth)]]
            : []),
        ].map(([label, value]) => (
          <div key={label} className="bg-white p-4">
            <dt className="text-xs font-bold uppercase text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-display text-2xl font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      {toolbar}

      {!isPast && (
        <div className="mt-8 border-t border-foreground/10 pt-6 print:hidden">
          <SettingsForm report={report} />
        </div>
      )}

      <ul className="mt-8 space-y-3 text-base leading-7">
        <BenchmarkNote analysis={analysis} />
        {analysis.nonBranded.aiMissedClicks > 0 && (
          <li className="flex gap-3">
            <Sparkles size={18} className="mt-1 shrink-0 text-brand-orange" />
            <span>
              {num(Math.round(analysis.nonBranded.aiMissedClicks / (months || 1)))} of the missed
              clicks a month are on keywords under an AI answer, marked below. A new title may not
              win those back; being cited in the answer can. See the AI search tab.
            </span>
          </li>
        )}
        <li className="text-muted-foreground">
          {num(analysis.inScope)} of {num(analysis.totalQueries)} keywords rank in positions 1 to 5.{" "}
          {analysis.outOfScope === 1
            ? "The other one needs a better ranking before click through rate matters, so it is left out."
            : `The other ${num(analysis.outOfScope)} need better rankings before click through rate matters, so they are left out.`}
        </li>
        {analysis.fewKeywords && (
          <li className="flex gap-3">
            <AlertTriangle size={18} className="mt-1 shrink-0 text-brand-orange" />
            Fewer than {MIN_KEYWORDS} non brand keywords rank in the top five. Treat these numbers
            as a starting point, and use a longer date range if you can.
          </li>
        )}
        {analysis.placeholders > 0 && (
          <li className="flex gap-3">
            <AlertTriangle size={18} className="mt-1 shrink-0 text-brand-orange" />
            {analysis.placeholders} keyword{analysis.placeholders === 1 ? " shows" : "s show"}{" "}
            exactly 2.5% CTR. Search Console often uses that as a placeholder, so check{" "}
            {analysis.placeholders === 1 ? "it" : "them"} before acting.
          </li>
        )}
        {report.leads && <LeadsNotice leads={report.leads} />}
        {money &&
          (report.cpc?.available && !isPast ? (
            <CpcNotice report={report} analysis={analysis} />
          ) : (
            !analysis.hasCpc && (
              <li className="text-muted-foreground">
                Add your cost per click above to see what the missed clicks would cost in Google
                Ads.
              </li>
            )
          ))}
        {analysis.nonBranded.belowMinimum > 0 && (
          <li className="text-muted-foreground">
            {num(analysis.nonBranded.belowMinimum)} smaller keyword
            {analysis.nonBranded.belowMinimum === 1 ? "" : "s"} with fewer than{" "}
            {num(report.settings.minImpressions ?? DEFAULT_MIN_IMPRESSIONS)} impressions{" "}
            {analysis.nonBranded.belowMinimum === 1 ? "is" : "are"} not listed, so the list shows
            what is worth rewriting for. Their{" "}
            {num(Math.round(analysis.nonBranded.belowMinimumMissedClicks / months))} missed clicks a
            month still count in the totals above. Lower the minimum impressions to see them.
          </li>
        )}
      </ul>

      {rows.length > 0 && leadsOk && !free && (
        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-foreground/10 pt-4 text-sm print:hidden">
          <button
            type="button"
            onClick={() => setMoney((v) => !v)}
            aria-pressed={money}
            className="inline-flex items-center gap-2 border border-foreground/25 px-3 py-1.5 font-semibold hover:border-foreground/60"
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
              ? "Cost per click and ad value are shown: what the missed clicks would cost to buy."
              : `Ad value a month: ${analysis.hasCpc ? usd(analysis.adValuePerMonth) : "not priced yet"}. Switch on to see cost per click by keyword.`}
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
          leads={report.leads?.status === "ok" ? report.leads.byKeyword : undefined}
        />
      )}

      {analysis.branded.scored.length > 0 && (
        <div className="mt-10 border-t border-foreground/10 pt-6">
          <button
            type="button"
            onClick={() => setBrandedOpen((v) => !v)}
            aria-expanded={brandedOpen}
            className="flex w-full items-center justify-between text-left"
          >
            <span>
              <span className="block font-display text-xl font-medium">Brand searches</span>
              <span className="mt-1 block text-base text-muted-foreground">
                {analysis.branded.scored.length} brand keyword
                {analysis.branded.scored.length === 1 ? "" : "s"}, {branded.length} below benchmark.
                Kept apart because brand searches click far more at the same position.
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
        <thead className="border-b border-foreground/15 text-xs uppercase text-muted-foreground">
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
        <p className="text-xs font-bold uppercase text-muted-foreground">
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
        <path d={line} fill="none" strokeWidth={2.5} className="stroke-brand-orange" />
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
        <text x={pad} y={height - 6} className="fill-muted-foreground text-[11px]">
          {short(first.createdAt)}
        </text>
        <text
          x={width - pad}
          y={height - 6}
          textAnchor="end"
          className="fill-muted-foreground text-[11px]"
        >
          {short(last.createdAt)}
        </text>
      </svg>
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

  useEffect(() => {
    if (!keepsHistory) return;
    getGapHistory()
      .then(setHistory)
      .catch(() => setHistory([]));
  }, [keepsHistory, report.id]);

  const shown = viewing ?? report;
  const shownAnalysis = useMemo(
    () =>
      viewing ? analyse(viewing.rows, viewing.settings, viewing.cpcs, viewing.serp) : analysis,
    [viewing, analysis],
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
        <p className="mt-4 flex flex-wrap items-center gap-3 border-l-2 border-brand-orange bg-background px-4 py-3 text-base">
          You are viewing the report from {short(viewing.createdAt)}.
          <button
            type="button"
            onClick={() => setViewing(null)}
            className="text-sm font-semibold text-brand-orange hover:text-brand-ember"
          >
            Back to the latest
          </button>
        </p>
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
    />
  );
}
