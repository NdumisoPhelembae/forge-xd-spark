import { useRouter } from "@tanstack/react-router";
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Loader2 } from "lucide-react";
import { useId, useMemo, useState, type FormEvent } from "react";
import { saveGapSettings } from "../../lib/gap-report";
import type { StoredGapReport } from "../../lib/server/reports.server";
import {
  DEFAULT_MIN_IMPRESSIONS,
  MIN_KEYWORDS,
  type GapAnalysis,
  type ScoredRow,
} from "../../lib/visibility-gap";
import { PERIODS, usd } from "../../lib/gap-format";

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
        <Icon size={13} className={active ? "text-brand-orange" : "opacity-50"} aria-hidden />
      </button>
    </th>
  );
}

function GapTable({
  rows,
  cpc,
  months,
  onRewrite,
}: {
  rows: ScoredRow[];
  cpc: number;
  months: number;
  onRewrite?: ((keyword: string) => void) | undefined;
}) {
  const [showAll, setShowAll] = useState(false);
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const sorted = useMemo(() => sortRows(rows, sort), [rows, sort]);
  const visible = showAll ? sorted : sorted.slice(0, 25);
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
    <>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <p>
          {isDefault
            ? "Sorted by missed clicks, biggest gap first. Click a column to sort by it."
            : "Click a column again to reverse the order."}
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
      <div className="mt-3 max-h-[75vh] overflow-auto border border-foreground/15">
        <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left text-base">
          <thead className="text-xs font-bold uppercase text-muted-foreground">
            <tr>
              <SortHeader label="Keyword" column="query" align="left" {...header} />
              <SortHeader label="Position" column="position" {...header} />
              <SortHeader label="Impressions" column="impressions" {...header} />
              <SortHeader label="CTR" column="ctr" {...header} />
              <SortHeader label="Expected" column="expectedCtr" {...header} />
              <SortHeader label="Missed clicks a month" column="missedClicks" {...header} />
              {cpc > 0 && (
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
                  className="sticky top-0 z-10 border-b border-foreground/15 bg-background px-4 py-3"
                >
                  <span className="sr-only">Action</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const monthly = Math.round(row.missedClicks / months);
              const cell = "border-t border-foreground/10 px-4 py-3 [tr:first-child_&]:border-t-0";
              return (
                <tr key={row.query}>
                  <td className={`${cell} sticky left-0 bg-card`}>
                    {row.query}
                    {row.placeholder && (
                      <span className="ml-2 inline-block border border-foreground/20 px-2 py-0.5 text-xs text-muted-foreground">
                        2.5% placeholder
                      </span>
                    )}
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
                  {cpc > 0 && (
                    <td className={`${cell} text-right tabular-nums`}>{usd(monthly * cpc)}</td>
                  )}
                  {onRewrite && (
                    <td className={`${cell} text-right`}>
                      <button
                        type="button"
                        onClick={() => onRewrite(row.query)}
                        className="text-sm font-semibold text-brand-orange hover:text-brand-ember"
                      >
                        Rewrite
                      </button>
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
          className="mt-4 text-sm font-semibold text-brand-orange hover:text-brand-ember"
        >
          {showAll ? "Show the first 25" : `Show all ${rows.length} keywords`}
        </button>
      )}
    </>
  );
}

function SettingsForm({ report }: { report: StoredGapReport }) {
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
      <div>
        <label htmlFor={`${id}-cpc`} className="text-sm font-semibold">
          Average cost per click (USD)
        </label>
        <input
          id={`${id}-cpc`}
          name="cpc"
          type="number"
          min="0"
          step="0.01"
          inputMode="decimal"
          defaultValue={report.settings.cpc || ""}
          placeholder="1.50"
          className={field}
        />
      </div>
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

export function GapReport({
  report,
  analysis,
  onRewrite,
}: {
  report: StoredGapReport;
  analysis: GapAnalysis;
  onRewrite?: (keyword: string) => void;
}) {
  const { cpc, months } = report.settings;
  const rows = analysis.nonBranded.underperforming;
  const branded = analysis.branded.underperforming;
  const [brandedOpen, setBrandedOpen] = useState(false);

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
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
        {new Date(report.createdAt).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
        })}
      </p>

      <div className="mt-8 border-t border-foreground/10 pt-6">
        <SettingsForm report={report} />
      </div>

      <ul className="mt-8 space-y-3 text-base leading-7">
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
        {cpc <= 0 && (
          <li className="text-muted-foreground">
            Add your cost per click above to see what the missed clicks would cost in Google Ads.
          </li>
        )}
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

      {rows.length > 0 && <GapTable rows={rows} cpc={cpc} months={months} onRewrite={onRewrite} />}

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
          {brandedOpen && branded.length > 0 && <GapTable rows={branded} cpc={0} months={months} />}
        </div>
      )}
    </section>
  );
}
