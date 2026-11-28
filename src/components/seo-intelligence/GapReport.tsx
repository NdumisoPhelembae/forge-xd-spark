import { useRouter } from "@tanstack/react-router";
import { AlertTriangle, ChevronDown, Loader2 } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { saveGapSettings } from "../../lib/gap-report";
import type { StoredGapReport } from "../../lib/server/reports.server";
import { MIN_KEYWORDS, type GapAnalysis, type ScoredRow } from "../../lib/visibility-gap";
import { PERIODS, usd } from "../../lib/gap-format";

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const num = (n: number) => n.toLocaleString("en-US");

function periodLabel(months: number) {
  return PERIODS.find((p) => p.value === months)?.label ?? `${months} months`;
}

function GapTable({ rows, cpc, months }: { rows: ScoredRow[]; cpc: number; months: number }) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? rows : rows.slice(0, 25);
  return (
    <>
      <div className="mt-6 overflow-x-auto border border-foreground/15">
        <table className="w-full min-w-[720px] text-left text-base">
          <thead className="bg-background text-xs font-bold uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Keyword</th>
              <th className="px-4 py-3 text-right">Position</th>
              <th className="px-4 py-3 text-right">Impressions</th>
              <th className="px-4 py-3 text-right">CTR</th>
              <th className="px-4 py-3 text-right">Expected</th>
              <th className="px-4 py-3 text-right">Missed clicks a month</th>
              {cpc > 0 && <th className="px-4 py-3 text-right">Ad value a month</th>}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const monthly = Math.round(row.missedClicks / months);
              return (
                <tr key={row.query} className="border-t border-foreground/10">
                  <td className="px-4 py-3">
                    {row.query}
                    {row.placeholder && (
                      <span className="ml-2 inline-block border border-foreground/20 px-2 py-0.5 text-xs text-muted-foreground">
                        2.5% placeholder
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{row.position.toFixed(1)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{num(row.impressions)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{pct(row.ctr)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">
                    {pct(row.expectedCtr)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {num(monthly)}
                  </td>
                  {cpc > 0 && (
                    <td className="px-4 py-3 text-right tabular-nums">{usd(monthly * cpc)}</td>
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
          {showAll ? "Show the top 25" : `Show all ${rows.length} keywords`}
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
      },
    });
    setBusy(false);
    if (!result.ok) setError(result.error);
    else await router.invalidate();
  }

  return (
    <form onSubmit={submit} className="grid gap-5 md:grid-cols-[2fr_1fr_1fr_auto] md:items-end">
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
          Cost per click (USD)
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
      </div>
      <button
        type="submit"
        disabled={busy}
        className="inline-flex items-center justify-center gap-2 border border-foreground/25 px-5 py-3 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange disabled:opacity-60"
      >
        {busy && <Loader2 size={15} className="animate-spin" />} Update report
      </button>
      {error && (
        <p role="alert" className="text-base text-brand-orange md:col-span-4">
          {error}
        </p>
      )}
    </form>
  );
}

export function GapReport({
  report,
  analysis,
}: {
  report: StoredGapReport;
  analysis: GapAnalysis;
}) {
  const { cpc, months } = report.settings;
  const rows = analysis.nonBranded.underperforming;
  const branded = analysis.branded.underperforming;
  const [brandedOpen, setBrandedOpen] = useState(false);

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
      <p className="text-xs font-bold uppercase text-brand-orange">Visibility Gap report</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        {rows.length
          ? `${rows.length} keyword${rows.length === 1 ? "" : "s"} in your top five are earning fewer clicks than they should`
          : "Your top five rankings are earning the clicks they should"}
      </h2>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        {report.site.url} · {periodLabel(months)} · uploaded{" "}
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
      </ul>

      {rows.length > 0 && <GapTable rows={rows} cpc={cpc} months={months} />}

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
