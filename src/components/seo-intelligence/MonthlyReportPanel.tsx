// The monthly client report: pick a month, read it, print it as a PDF.
// Where you were, what we did, what happened, Google updates, what's next.
import { ArrowRight, Download, Link2, Loader2, Lock, Mail } from "lucide-react";
import { useContext, useEffect, useState, type FormEvent } from "react";
import { getMonthlyReport } from "../../lib/monthly-report-api";
import { getReportSummary } from "../../lib/ai-layer-api";
import type { ReportSummary } from "../../lib/ai-layer";
import { ReportSummaryBox } from "./AiReads";
import { useAiOn } from "./useAiOn";
import { saveNote } from "../../lib/updates-api";
import { monthName, periodName } from "../../lib/report-period";
import {
  emailReportShare,
  listReportShares,
  shareReport,
  stopReportShare,
} from "../../lib/report-share-api";
import type { ShareRow } from "../../lib/server/report-share.server";
import { useConfirm } from "./ConfirmDialog";
import { PlanContext } from "./plan-context";
import type { MonthTotals, MonthlyReport, PageMove } from "../../lib/server/monthly-report.server";
import { fmtDate, fmtNum } from "../../lib/format";
import { PrintHeader } from "./ReportBrand";
import { Leads } from "./Leads";
import { PageLink } from "./PageProfile";

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

function change(now: number, was: number | undefined): string | null {
  if (was === undefined || !was) return null;
  const c = Math.round(((now - was) / was) * 100);
  return `${c >= 0 ? "+" : ""}${c}%`;
}

/** "the month before" or "the 3 months before", for a report's comparison period. */
const before = (r: MonthlyReport) =>
  r.span === 1 ? "the month before" : `the ${r.span} months before`;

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

const SECONDARY_BTN =
  "inline-flex items-center gap-2 border border-foreground/25 px-4 py-2 text-sm font-semibold hover:border-foreground/60 disabled:opacity-60";

function sinceText(iso: string | null): string {
  if (!iso) return "Not opened yet";
  return `Last opened ${fmtDate(iso)}`;
}

/** Share a frozen copy by link (views counted) or by email, and see who opened what. */
function ShareBar({ month, span }: { month: string; span: number }) {
  const [shares, setShares] = useState<ShareRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [emailFor, setEmailFor] = useState<number | null>(null);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [ask, confirmDialog] = useConfirm();
  const load = () =>
    listReportShares()
      .then(setShares)
      .catch(() => setShares([]));
  useEffect(() => {
    void load();
  }, []);

  async function newShare(): Promise<ShareRow | null> {
    setBusy("share");
    setError(null);
    const r = await shareReport({ data: { month, span } }).catch(() => null);
    setBusy(null);
    if (!r?.ok) {
      setError(r && !r.ok ? r.error : "Something went wrong. Please try again.");
      return null;
    }
    await load();
    return r.share;
  }
  async function copyLink() {
    const share = await newShare();
    if (!share) return;
    try {
      await navigator.clipboard.writeText(share.url);
      setNotice(
        "Link copied. It shows this report as it is now, and counts each time it is opened.",
      );
    } catch {
      setNotice(`Link ready: ${share.url}`);
    }
  }
  async function startEmail() {
    const share = await newShare();
    if (share) {
      setEmailFor(share.id);
      setNotice(null);
    }
  }
  async function send() {
    if (!emailFor) return;
    setBusy("email");
    setError(null);
    const r = await emailReportShare({ data: { id: emailFor, to, note } }).catch(() => null);
    setBusy(null);
    if (!r?.ok) {
      setError(r && !r.ok ? r.error : "Something went wrong. Please try again.");
      return;
    }
    setNotice(
      `Sent to ${r.sent} ${r.sent === 1 ? "person" : "people"}. Opens show in the list below.`,
    );
    setEmailFor(null);
    setTo("");
    setNote("");
    await load();
  }
  const label = (s: ShareRow) =>
    `${s.span === 1 ? "Monthly" : `${s.span} months`} to ${new Date(`${s.month}-01T00:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}`;

  return (
    <div className="mt-8 border border-foreground/15 bg-background p-5 print:hidden">
      {confirmDialog}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">Send this report</p>
          <p className="mt-1 text-sm text-muted-foreground">
            A private link to a copy of this report as it is now, with your branding. You see each
            time it is opened.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={copyLink}
            disabled={busy !== null}
            className={SECONDARY_BTN}
          >
            {busy === "share" ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Link2 size={15} />
            )}
            Copy share link
          </button>
          <button
            type="button"
            onClick={startEmail}
            disabled={busy !== null}
            className={SECONDARY_BTN}
          >
            <Mail size={15} /> Email it
          </button>
        </div>
      </div>
      {emailFor && (
        <div className="mt-4 grid gap-3 border-t border-foreground/10 pt-4">
          <label className="text-sm font-semibold" htmlFor="share-to">
            To (up to 5, separated by commas)
          </label>
          <input
            id="share-to"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="client@example.com"
            className="border border-foreground/20 bg-background px-3 py-2 text-sm"
          />
          <label className="text-sm font-semibold" htmlFor="share-note">
            A short note (optional)
          </label>
          <textarea
            id="share-note"
            value={note}
            maxLength={600}
            rows={3}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Here is how the site did this month. Happy to talk it through."
            className="border border-foreground/20 bg-background px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={send}
              disabled={busy !== null || !to.trim()}
              className="inline-flex items-center gap-2 bg-brand-orange px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-brand-ember disabled:opacity-60"
            >
              {busy === "email" && <Loader2 size={15} className="animate-spin" />} Send
            </button>
            <button
              type="button"
              onClick={() => setEmailFor(null)}
              className="text-sm font-semibold"
            >
              Cancel
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            The email carries the link, not the report. Replies go to your sign in email.
          </p>
        </div>
      )}
      {notice && <p className="mt-3 text-sm font-semibold text-brand-olive">{notice}</p>}
      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-destructive">
          {error}
        </p>
      )}
      {shares && shares.length > 0 && (
        <div className="mt-5 border-t border-foreground/10 pt-4">
          <p className="text-xs font-bold uppercase text-muted-foreground">Shared reports</p>
          <ul className="mt-2 divide-y divide-foreground/10 text-sm">
            {shares.map((sh) => (
              <li key={sh.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="font-semibold">{label(sh)}</span>
                  <span className="block text-muted-foreground">
                    Shared {fmtDate(sh.createdAt)}
                    {sh.emailed > 0 && ` · emailed to ${sh.emailed}`} · {sh.views}{" "}
                    {sh.views === 1 ? "view" : "views"} · {sinceText(sh.lastViewedAt)}
                  </span>
                </span>
                <span className="flex gap-4">
                  <a
                    href={sh.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold hover:text-brand-orange"
                  >
                    Open
                  </a>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(sh.url);
                        setNotice("Link copied.");
                      } catch {
                        setNotice(sh.url);
                      }
                    }}
                    className="font-semibold hover:text-brand-orange"
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (
                        await ask({
                          title: "Stop sharing this report?",
                          body: "The link stops working for everyone who has it. You can share the report again with a new link.",
                          confirm: "Stop sharing",
                        })
                      ) {
                        await stopReportShare({ data: { id: sh.id } }).catch(() => null);
                        await load();
                      }
                    }}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    Stop sharing
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The report itself: shared by the Reports tab and the shared link page. */
export function ReportBody({
  r,
  onLogged,
  summary,
}: {
  r: MonthlyReport;
  /** Shows "Log work" (the tab only, never on a shared link). */
  onLogged?: () => void;
  /** The AI summary in the tab ("loading" while it is written); shared copies carry their own. */
  summary?: ReportSummary | null | "loading" | undefined;
}) {
  if (!r.now) return null;
  const shown = summary === undefined ? (r.summary ?? null) : summary;
  return (
    <>
      {shown && <ReportSummaryBox summary={shown === "loading" ? undefined : shown} />}
      <h3 className={H}>Where you were, {periodName(r)}</h3>
      <p className="mt-2 text-sm text-muted-foreground">
        Google search only, {r.now.days} days of saved Search Console data.
      </p>
      <Totals r={r} />

      <h3 className={H}>What we did</h3>
      {r.did.length === 0 ? (
        <p className="mt-2 text-base text-muted-foreground">
          {onLogged
            ? "Nothing was recorded in this period. Changes the tool sees on your pages, CTR tests, briefs, published content, actions marked done and work you log below show here."
            : "Nothing was recorded in this period."}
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

      {onLogged && <LogWork onSaved={onLogged} />}

      <h3 className={H}>What happened to your pages</h3>
      <p className="mt-2 text-sm text-muted-foreground">
        Clicks a month{r.span > 1 ? " on average" : ""} against {before(r)}, pages with 10 or more
        either way.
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

      {r.ai && (
        <>
          <h3 className={H}>AI answers</h3>
          <p className="mt-2 text-base">
            ChatGPT, Gemini and Google AI Mode cited your site in{" "}
            <span className="font-semibold">
              {r.ai.now.cited} of {r.ai.now.answers}
            </span>{" "}
            answers to the questions you track
            {r.ai.before.answers > 0
              ? `, against ${r.ai.before.cited} of ${r.ai.before.answers} ${before(r)}.`
              : ". There is nothing to compare with yet."}
          </p>
        </>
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
              {a.detail && <span className="block text-sm text-muted-foreground">{a.detail}</span>}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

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
  const plan = useContext(PlanContext);
  const free = plan === "free";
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

  // The AI summary, loaded after the report so the report never waits for it.
  const aiOn = useAiOn();
  const [summaries, setSummaries] = useState<Record<string, ReportSummary | null>>({});
  const key = r?.month ? `${r.span}:${r.month}` : null;
  useEffect(() => {
    if (!aiOn || !key || key in summaries || !r) return;
    let live = true;
    getReportSummary({ data: { month: r.month, span: r.span } })
      .then((s) => live && setSummaries((m) => ({ ...m, [key]: s.summary })))
      .catch(() => live && setSummaries((m) => ({ ...m, [key]: null })));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiOn, key]);
  const summaryFor = (rep: MonthlyReport): ReportSummary | null | "loading" => {
    if (!aiOn || !rep.month) return null;
    const k = `${rep.span}:${rep.month}`;
    return k in summaries ? summaries[k]! : "loading";
  };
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
            comes next.{" "}
            {free
              ? "Pick a month and download it as a PDF."
              : "SEO is a long game, so pick a month, 3, 6 or 12 months, then download it as a PDF."}
          </p>
        </div>
        {r?.available && r.months.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            {!free && (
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
            )}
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
              <Download size={15} /> Download PDF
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
        <>
          {/* Sharing by link and email is on Pro and above. */}
          {(plan === "pro" || plan === "agency" || plan === "enterprise") && (
            <ShareBar month={r.month} span={r.span} />
          )}
          <div className={loading ? "opacity-60" : ""}>
            <ReportBody r={r} onLogged={() => setVersion((v) => v + 1)} summary={summaryFor(r)} />
          </div>
        </>
      )}
    </section>
  );
}
