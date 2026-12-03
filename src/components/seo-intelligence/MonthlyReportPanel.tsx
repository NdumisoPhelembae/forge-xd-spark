// The monthly client report: pick a month, read it, print it as a PDF.
// Where you were, what we did, what happened, Google updates, what's next.
import { ArrowRight, Loader2, Lock, Printer } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { getMonthlyReport } from "../../lib/monthly-report-api";
import { saveNote } from "../../lib/updates-api";
import type { MonthTotals, MonthlyReport, PageMove } from "../../lib/server/monthly-report.server";
import { fmtDate, fmtNum } from "../../lib/format";
import { PrintHeader } from "./ReportBrand";
import { Leads } from "./Leads";
import { PageLink } from "./PageProfile";

/** "November 2026", the same on every computer. */
const monthName = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

function change(now: number, was: number | undefined): string | null {
  if (was === undefined || !was) return null;
  const c = Math.round(((now - was) / was) * 100);
  return `${c >= 0 ? "+" : ""}${c}%`;
}

/** "the month before" or "the 3 months before", for a report's comparison period. */
const before = (r: MonthlyReport) =>
  r.span === 1 ? "the month before" : `the ${r.span} months before`;

/** "November 2026" or "September to November 2026". */
function periodName(r: MonthlyReport): string {
  if (!r.month) return "";
  if (r.span === 1 || !r.from) return monthName(r.month);
  const [fy] = r.from.split("-");
  const [ty] = r.month.split("-");
  const start = new Date(`${r.from}-01T00:00:00Z`).toLocaleString("en-GB", {
    month: "long",
    timeZone: "UTC",
  });
  return fy === ty
    ? `${start} to ${monthName(r.month)}`
    : `${monthName(r.from)} to ${monthName(r.month)}`;
}

const SPAN_LABEL: Record<number, string> = {
  1: "Monthly",
  3: "3 months",
  6: "6 months",
  12: "12 months",
};

function Totals({ r }: { r: MonthlyReport }) {
  const n = r.now!;
  const cells: Array<{
    label: string;
    value: string;
    key: keyof MonthTotals;
    lowerBetter?: boolean;
  }> = [
    { label: "Clicks", value: fmtNum(n.clicks), key: "clicks" },
    { label: "Impressions", value: fmtNum(n.impressions), key: "impressions" },
    { label: "CTR", value: pct(n.ctr), key: "ctr" },
    { label: "Average position", value: n.position.toFixed(1), key: "position", lowerBetter: true },
  ];
  return (
    <div className="mt-4 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4">
      {cells.map((c) => {
        // Rates and positions read best as "was", counts as a percentage change.
        const counted = c.key === "clicks" || c.key === "impressions";
        const show = (t: MonthTotals | null) =>
          t ? (c.key === "ctr" ? pct(t.ctr) : t.position.toFixed(1)) : null;
        const vsPrev = counted ? change(n[c.key], r.previous?.[c.key]) : null;
        const vsYear = counted ? change(n[c.key], r.lastYear?.[c.key]) : null;
        return (
          <div key={c.key} className="bg-background p-4">
            <p className="text-xs font-bold uppercase text-muted-foreground">{c.label}</p>
            <p className="mt-1 font-display text-2xl font-medium">{c.value}</p>
            {c.key === "clicks" && <Leads page={null} clicks={n.clicks} />}
            <p className="mt-1 text-xs text-muted-foreground">
              {counted
                ? vsPrev
                  ? `${vsPrev} on ${before(r)}`
                  : `Not enough saved for ${before(r)}`
                : r.previous
                  ? `Was ${show(r.previous)} ${before(r)}`
                  : `Not enough saved for ${before(r)}`}
              {counted && vsYear && <span className="block">{vsYear} on a year ago</span>}
              {!counted && r.lastYear && (
                <span className="block">{show(r.lastYear)} a year ago</span>
              )}
            </p>
            {c.lowerBetter && <p className="text-xs text-muted-foreground">Lower is better</p>}
          </div>
        );
      })}
    </div>
  );
}

function Moves({ title, list, up }: { title: string; list: PageMove[]; up: boolean }) {
  return (
    <div className="min-w-0">
      <p className={`text-xs font-bold uppercase ${up ? "text-brand-olive" : "text-brand-orange"}`}>
        {title}
      </p>
      {list.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">None moved by 10 clicks or more.</p>
      ) : (
        <ul className="mt-2 divide-y divide-foreground/10 text-sm">
          {list.map((m) => (
            <li key={m.page} className="flex items-baseline justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate" title={m.page}>
                <PageLink url={m.page} />
              </span>
              <span className="shrink-0 whitespace-nowrap tabular-nums">
                {fmtNum(m.before)} → <span className="font-semibold">{fmtNum(m.after)}</span>
                <Leads page={m.page} clicks={m.after - m.before} change />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LogWork({ onSaved }: { onSaved: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [on, setOn] = useState(today);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await saveNote({ data: { on, text } }).catch(() => null);
    setBusy(false);
    if (!r?.ok) {
      setError(r && !r.ok ? r.error : "Something went wrong. Please try again.");
      return;
    }
    setText("");
    onSaved();
  }
  return (
    <form
      onSubmit={submit}
      className="mt-4 border border-foreground/15 bg-background p-4 print:hidden"
    >
      <p className="text-sm font-semibold">Log work the tool cannot see</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Links built, posts written, technical fixes, a new host. It shows here, on the Progress
        timeline and on the Google updates graph.
      </p>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row">
        <input
          type="date"
          aria-label="Date"
          value={on}
          max={today}
          onChange={(e) => setOn(e.target.value)}
          className="border border-foreground/20 bg-background px-3 py-2 text-sm"
        />
        <input
          aria-label="What was done"
          value={text}
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
          placeholder="Built 3 links to the lot size calculator"
          className="min-w-0 flex-1 border border-foreground/20 bg-background px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="inline-flex items-center justify-center gap-2 bg-brand-orange px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-brand-ember disabled:opacity-60"
        >
          {busy && <Loader2 size={14} className="animate-spin" />} Log it
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm font-semibold text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

const H = "mt-10 font-display text-2xl font-medium print:mt-8 print:break-after-avoid";

export function MonthlyReportPanel({
  onUpgrade,
  onConnect,
}: {
  onUpgrade: () => void;
  onConnect: () => void;
}) {
  const [month, setMonth] = useState<string | null>(null);
  const [span, setSpan] = useState<1 | 3 | 6 | 12>(1);
  const [version, setVersion] = useState(0);
  const [r, setR] = useState<MonthlyReport | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    setLoading(true);
    getMonthlyReport({ data: { month, span } })
      .then((d) => {
        if (live) setR(d);
      })
      .catch(() => undefined)
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [month, span, version]);
  const site = r?.siteUrl?.replace(/^https?:\/\//, "").replace(/\/$/, "") ?? "";
  const cta =
    "mt-6 inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-brand-ember";

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10 print:mt-0 print:border-0 print:p-0">
      {r?.month && (
        <PrintHeader
          title={`${r.span === 1 ? "Monthly" : `${r.span} month`} SEO report, ${periodName(r)}`}
          subtitle={site}
        />
      )}
      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          <p className="text-xs font-bold uppercase text-brand-orange">Reports</p>
          <h2 className="mt-3 font-display text-3xl font-medium">Your SEO in one report</h2>
          <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
            Where the site was, what was done, what happened to its pages, Google updates and what
            comes next. SEO is a long game, so pick a month, 3, 6 or 12 months, and print it as a
            PDF for a client or your team.
          </p>
        </div>
        {r?.available && r.months.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap gap-1" role="group" aria-label="Report length">
              {([1, 3, 6, 12] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={span === n}
                  onClick={() => setSpan(n)}
                  className={`border px-3 py-1.5 text-sm font-semibold ${
                    span === n
                      ? "border-foreground bg-foreground text-background"
                      : "border-foreground/25 hover:border-foreground/60"
                  }`}
                >
                  {SPAN_LABEL[n]}
                </button>
              ))}
            </div>
            <label className="text-sm font-semibold" htmlFor="report-month">
              {span === 1 ? "Month" : "Ending"}
            </label>
            <select
              id="report-month"
              value={r.month ?? ""}
              onChange={(e) => setMonth(e.target.value)}
              className="border border-foreground/20 bg-background px-3 py-2 text-sm"
            >
              {r.months.map((m) => (
                <option key={m} value={m}>
                  {monthName(m)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 border border-foreground/25 px-4 py-2 text-sm font-semibold hover:border-foreground/60"
            >
              <Printer size={15} /> Print or save as PDF
            </button>
          </div>
        )}
      </div>

      {loading && !r ? (
        <p className="mt-8 flex items-center gap-2 text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Building the report
        </p>
      ) : !r ? (
        <p className="mt-8 text-muted-foreground">
          The report could not be built. Please try again.
        </p>
      ) : !r.available ? (
        <button type="button" onClick={onUpgrade} className={cta}>
          <Lock size={16} /> Reports are on Pro and above
        </button>
      ) : !r.siteUrl ? (
        <button type="button" onClick={onConnect} className={cta}>
          Connect Search Console to build reports <ArrowRight size={16} />
        </button>
      ) : !r.month || !r.now ? (
        <p className="mt-8 max-w-3xl text-base leading-7 text-muted-foreground">
          The first report shows once a whole month of Search Console data is saved. Saving starts
          when a site is connected and goes back up to 16 months.
        </p>
      ) : (
        <div className={loading ? "opacity-60" : ""}>
          <h3 className={H}>Where you were, {periodName(r)}</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Google search only, {r.now.days} days of saved Search Console data.
          </p>
          <Totals r={r} />

          <h3 className={H}>What we did</h3>
          {r.did.length === 0 ? (
            <p className="mt-2 text-base text-muted-foreground">
              Nothing was recorded in this period. Changes the tool sees on your pages, CTR tests,
              briefs, published content, actions marked done and work you log below show here.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-foreground/10 border-y border-foreground/10">
              {r.did.map((e, i) => (
                <li key={`${e.on}-${i}`} className="flex gap-4 py-2 text-sm">
                  <span className="w-24 shrink-0 text-muted-foreground">{fmtDate(e.on)}</span>
                  <span className="min-w-0">
                    <span className="font-semibold">{e.title}</span>
                    {e.detail && <span className="block text-muted-foreground">{e.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <LogWork onSaved={() => setVersion((v) => v + 1)} />

          <h3 className={H}>What happened to your pages</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Clicks a month{r.span > 1 ? " on average" : ""} against {before(r)}, pages with 10 or
            more either way.
          </p>
          {r.gained.length || r.lost.length ? (
            <div className="mt-4 grid gap-8 md:grid-cols-2 print:grid-cols-2">
              <Moves title="Gained most" list={r.gained} up />
              <Moves title="Lost most" list={r.lost} up={false} />
            </div>
          ) : (
            <p className="mt-2 text-base text-muted-foreground">
              Page history for this period and {before(r)} is not saved yet.
            </p>
          )}

          <h3 className={H}>Google updates</h3>
          {r.updates.length === 0 ? (
            <p className="mt-2 text-base text-muted-foreground">
              Google started no ranking updates in this period.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {r.updates.map((u) => (
                <li key={`${u.title}-${u.begin}`} className="text-base">
                  <span className="font-semibold">{u.title}</span>{" "}
                  <span className="text-muted-foreground">from {fmtDate(u.begin)}</span>
                  <span className="block text-muted-foreground">
                    {u.sentence ?? "Its effect on your site is measured once a week has settled."}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <h3 className={H}>What&apos;s next</h3>
          {r.next.length === 0 ? (
            <p className="mt-2 text-base text-muted-foreground">
              Nothing urgent on the list this week.
            </p>
          ) : (
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-base">
              {r.next.map((a) => (
                <li key={a.title}>
                  <span className="font-semibold">{a.title}</span>
                  <span className="text-muted-foreground"> · {a.valueLabel}</span>
                  {a.detail && (
                    <span className="block text-sm text-muted-foreground">{a.detail}</span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
