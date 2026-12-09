// Progress: a goal with its forecast, "what I did, what happened" (weekly
// clicks with every change, CTR test, brief and published post marked on it),
// and the brand search trend. Data: src/lib/server/progress.server.ts.
import { WorkPrompt } from "./WorkPrompt";
import { useConfirm } from "./ConfirmDialog";
import { useLeadRates } from "./Leads";
import { formatLeads, formatRate, leadsAt } from "../../lib/missed-leads";
import { fmtDate, fmtMonth } from "../../lib/format";
import { useRouter } from "@tanstack/react-router";
import { ArrowRight, Flag, Loader2, TrendingDown, TrendingUp } from "lucide-react";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { removeGoal, saveGoal } from "../../lib/progress-api";
import { weekOf, type EventKind, type Period } from "../../lib/progress";
import type { ProgressState } from "../../lib/server/progress.server";
import { measureViews, type MeasureKey, type SinceJoined } from "../../lib/since-joined";
import { Callout, InfoHint, StatTiles } from "./Patterns";

const num = (n: number) => Math.round(n).toLocaleString("en-GB");
const date = (iso: string, year = true) => fmtDate(iso, year);
const month = (iso: string) => fmtMonth(iso);
const signed = (v: number) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`;

const KIND: Record<EventKind, { label: string; dot: string; tag: string }> = {
  change: { label: "Page change", dot: "fill-brand-ink", tag: "border-foreground/30" },
  ctr_start: { label: "CTR rewrite", dot: "fill-brand-orange", tag: "border-brand-orange" },
  ctr_result: { label: "CTR result", dot: "fill-brand-ember", tag: "border-brand-ember" },
  brief: { label: "Brief", dot: "fill-brand-silver", tag: "border-foreground/20" },
  published: { label: "Published", dot: "fill-brand-olive", tag: "border-brand-olive" },
  done: { label: "Done", dot: "fill-foreground", tag: "border-foreground/60" },
  note: { label: "Logged work", dot: "fill-brand-silver", tag: "border-foreground/40" },
};

function Section({
  eyebrow,
  title,
  intro,
  children,
}: {
  eyebrow: string;
  title: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mt-12 border-t border-foreground/10 pt-8 first:mt-8 first:border-t-0 first:pt-0">
      <p className="text-xs font-bold uppercase text-brand-orange">{eyebrow}</p>
      <h3 className="mt-2 font-display text-2xl font-medium">{title}</h3>
      <p className="mt-2 text-base leading-7 text-muted-foreground">{intro}</p>
      {children}
    </section>
  );
}

// ---------- goal ----------

const MEASURE: Record<MeasureKey, { hint: string }> = {
  clicks: {
    hint: "Clicks in the latest 28 days, against the 28 days before you joined.",
  },
  impressions: {
    hint: "How often your pages were shown in Google in the latest 28 days, against the 28 days before you joined.",
  },
  bing_clicks: {
    hint: "Clicks from Bing in the latest 28 days, against the 28 days before you joined. Kept separate from Google.",
  },
  search_leads: {
    hint: "Visits from search with a key event in Google Analytics, in the latest full month against the last full month before you joined.",
  },
  page1: {
    hint: "Searches where your site ranks in the top 10, in the latest week against the last full week before you joined.",
  },
  ai_cited: {
    hint: "Questions you track where an AI answer cites your site, in the latest week against the first week of tracking.",
  },
  ai_visits: {
    hint: "Visits from ChatGPT, Gemini, Perplexity and other assistants in Google Analytics, in the latest 28 days against your first Analytics read.",
  },
  features: {
    hint: "Your top keywords where your site holds the featured snippet or is cited in the AI Overview, now against the first check.",
  },
};

/** What improved since the site was added. Gains lead; a fall is shown plainly, never hidden. */
function SinceJoinedCard({ data }: { data: SinceJoined }) {
  const since = new Map(data.measures.map((m) => [m.key, m.since]));
  const ordered = measureViews(data).map((v) => {
    const pct = v.pct !== null ? ` (${Math.abs(v.pct)}%)` : "";
    const change =
      v.diff === 0 ? (
        <span>Same as before ({v.was})</span>
      ) : v.diff > 0 ? (
        <span className="inline-flex items-center gap-1 font-semibold text-brand-olive">
          <TrendingUp size={15} aria-hidden /> Up {v.diff.toLocaleString("en-US")}
          {pct}, from {v.was}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1">
          <TrendingDown size={15} aria-hidden /> Down {(-v.diff).toLocaleString("en-US")}
          {pct}, from {v.was}
        </span>
      );
    const from = since.get(v.key);
    return {
      label: v.label,
      value: (
        <span className="inline-flex items-center gap-2">
          {v.value}
          <InfoHint label={v.label}>{MEASURE[v.key].hint}</InfoHint>
        </span>
      ),
      sub: (
        <>
          {change}
          {from && <span className="block text-xs">since {fmtDate(from)}</span>}
        </>
      ),
      gain: v.diff > 0,
    };
  });
  const tiles = ordered;
  const gains = tiles.filter((t) => t.gain).length;
  return (
    <div className="mt-10">
      <p className="flex items-center gap-1 text-xs font-bold uppercase text-brand-orange">
        Since you joined
        <InfoHint label="since you joined">
          Each number compares the same length of time before and now, so it shows what changed on
          your site since {fmtDate(data.joinedOn)}, whatever caused it.
        </InfoHint>
      </p>
      <h3 className="mt-2 font-display text-2xl font-medium">
        {ordered.length === 0
          ? "Your progress since you joined"
          : gains > 0
            ? `${gains} sign${gains === 1 ? "" : "s"} of progress since you joined on ${fmtDate(data.joinedOn)}`
            : `How your site has moved since you joined on ${fmtDate(data.joinedOn)}`}
      </h3>
      {ordered.length > 0 && <StatTiles items={ordered} className="mt-5" />}
      {data.measures.some((m) => (m.key === "clicks" || m.key === "page1") && m.now < m.before) && (
        <WorkPrompt id="progress" className="mt-4" title="Growth has stalled since you joined">
          A Growth Roadmap shows why, from your own data, and what to do in the next 90 days.
        </WorkPrompt>
      )}
      {data.firstCheckOn && (
        <Callout
          kind="note"
          className="mt-4"
          title={`Clicks and impressions compare from ${fmtDate(data.firstCheckOn)}`}
        >
          That is when 28 full days after you joined are in Search Console, so they can be set
          against the 28 days before.
        </Callout>
      )}
    </div>
  );
}

function sixMonths(): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() + 6);
  return d.toISOString().slice(0, 10);
}

function GoalForm({
  last28,
  onCancel,
}: {
  last28: NonNullable<ProgressState["last28"]>;
  onCancel?: (() => void) | undefined;
}) {
  const router = useRouter();
  const rates = useLeadRates();
  const [metric, setMetric] = useState<"clicks" | "impressions">("clicks");
  const [percent, setPercent] = useState(20);
  const [targetDate, setTargetDate] = useState(sixMonths());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = last28[metric];
  const target = Math.round(base * (1 + percent / 100));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await saveGoal({ data: { metric, target, targetDate } });
      if (!r.ok) setError(r.error);
      else await router.invalidate();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const field = "mt-1 w-full border border-foreground/25 bg-background px-3 py-2.5 text-base";
  return (
    <form onSubmit={submit} className="mt-6 border border-foreground/15 bg-background p-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="text-sm font-semibold">
          Grow
          <select
            value={metric}
            onChange={(e) => setMetric(e.target.value as "clicks" | "impressions")}
            className={field}
          >
            <option value="clicks">Clicks from Google</option>
            <option value="impressions">Impressions</option>
          </select>
        </label>
        <label className="text-sm font-semibold">
          By (%)
          <input
            type="number"
            min={1}
            max={1000}
            value={percent}
            onChange={(e) => setPercent(Math.max(1, Number(e.target.value) || 1))}
            className={field}
          />
        </label>
        <label className="text-sm font-semibold">
          By date
          <input
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className={field}
          />
        </label>
      </div>
      <p className="mt-4 text-base">
        From <span className="font-semibold">{num(base)}</span> to{" "}
        <span className="font-semibold">{num(target)}</span> {metric} in 28 days by{" "}
        {date(targetDate)}.
        {metric === "clicks" && rates && (
          <span className="text-muted-foreground">
            {" "}
            In leads: from about {formatLeads(leadsAt(rates, null, base))} to{" "}
            {formatLeads(leadsAt(rates, null, target))} a month, at the {formatRate(rates.siteRate)}{" "}
            of Google visits that convert.
          </span>
        )}
      </p>
      {error && <p className="mt-2 text-sm font-semibold text-brand-ember">{error}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-brand-ember disabled:opacity-60"
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Flag size={15} />} Set goal
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

const STATE = {
  reached: { label: "Reached", style: "border-brand-olive bg-brand-olive text-white" },
  on_track: { label: "On track", style: "border-brand-olive text-brand-olive" },
  behind: { label: "Behind", style: "border-brand-orange text-brand-orange" },
  missed: { label: "Date passed", style: "border-brand-ember text-brand-ember" },
} as const;

function GoalCard({ state }: { state: ProgressState }) {
  const rates = useLeadRates();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const goal = state.goal;
  if (!state.last28) return null;
  if (!goal || editing)
    return <GoalForm last28={state.last28} onCancel={goal ? () => setEditing(false) : undefined} />;
  const s = goal.status;
  const pct = Math.max(0, Math.min(1, s.progress));
  const needed = goal.target - s.current;
  async function remove() {
    if (
      !(await confirm({
        title: "Remove this goal?",
        body: "Its progress and forecast go with it. You can set a new goal at any time.",
        confirm: "Remove goal",
      }))
    )
      return;
    await removeGoal().catch(() => null);
    await router.invalidate();
  }
  return (
    <div className="mt-6 border border-foreground/15 bg-background p-5">
      {confirmDialog}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-display text-xl font-medium">
            {num(goal.target)} {goal.metric} in 28 days by {date(goal.targetDate)}
          </p>
          {goal.metric === "clicks" && rates && (
            <p className="mt-1 text-sm text-muted-foreground">
              About {formatLeads(leadsAt(rates, null, goal.target))} leads a month at the{" "}
              {formatRate(rates.siteRate)} of Google visits that convert, now about{" "}
              {formatLeads(leadsAt(rates, null, s.current))}.
            </p>
          )}
        </div>
        <span className={`border px-2.5 py-1 text-xs font-bold uppercase ${STATE[s.state].style}`}>
          {STATE[s.state].label}
        </span>
      </div>
      <div
        className="mt-4 h-3 w-full bg-foreground/10"
        role="progressbar"
        aria-valuenow={Math.round(pct * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Progress toward the goal"
      >
        <div
          className={`h-3 ${s.state === "behind" || s.state === "missed" ? "bg-brand-orange" : "bg-brand-olive"}`}
          style={{ width: `${pct * 100}%` }}
        />
      </div>
      <div className="mt-2 flex justify-between text-sm text-muted-foreground tabular-nums">
        <span>Start {num(goal.baseline)}</span>
        <span className="font-semibold text-foreground">Now {num(s.current)}</span>
        <span>Goal {num(goal.target)}</span>
      </div>
      <p className="mt-4 text-base leading-7">
        {s.state === "reached"
          ? `Goal reached: ${num(s.current)} ${goal.metric} in the last 28 days. Set a new one to keep going.`
          : s.state === "missed"
            ? `The date passed ${num(-s.daysLeft)} days ago, ${num(needed)} ${goal.metric} short. Set a new date or target.`
            : s.forecast
              ? `${num(needed)} more ${goal.metric} a month needed, ${num(s.daysLeft)} days left. At the trend of the last 12 weeks (${s.forecast.perWeek >= 0 ? "+" : ""}${num(s.forecast.perWeek)} a week) you would reach about ${num(s.forecast.projected)} by ${date(goal.targetDate)}${s.state === "on_track" ? ": on track." : ". Pick up the pace with the quick wins on the Opportunities tab."}`
              : `${num(needed)} more ${goal.metric} a month needed, ${num(s.daysLeft)} days left. A forecast shows once there are 6 weeks of data.`}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">Set on {date(goal.setOn)}.</p>
      <div className="mt-4 flex gap-5 text-sm font-semibold">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="text-brand-orange hover:text-brand-ember"
        >
          Change goal
        </button>
        <button
          type="button"
          onClick={() => void remove()}
          className="text-muted-foreground hover:text-foreground"
        >
          Remove
        </button>
      </div>
    </div>
  );
}

// ---------- timeline ----------

function TimelineChart({
  weeks,
  events,
  goal,
  updates = [],
}: {
  weeks: Period[];
  events: ProgressState["events"];
  goal: ProgressState["goal"];
  updates?: Array<{ title: string; begin: string }>;
}) {
  const W = 800;
  const H = 240;
  const P = { l: 52, r: 12, t: 28, b: 28 };
  const goalWeekly = goal?.metric === "clicks" ? goal.target / 4 : null;
  const max = Math.max(...weeks.map((w) => w.clicks), goalWeekly ?? 0, 1) * 1.1;
  const x = (i: number) => P.l + (i * (W - P.l - P.r)) / Math.max(1, weeks.length - 1);
  const y = (v: number) => H - P.b - (v / max) * (H - P.t - P.b);
  const index = new Map(weeks.map((w, i) => [w.start, i]));
  const byWeek = new Map<number, ProgressState["events"]>();
  for (const e of events) {
    const i = index.get(weekOf(e.on));
    if (i === undefined) continue;
    byWeek.set(i, [...(byWeek.get(i) ?? []), e]);
  }
  const line = weeks.map((w, i) => `${i ? "L" : "M"}${x(i)},${y(w.clicks)}`).join(" ");
  const ticks = weeks
    .map((w, i) => ({ w, i }))
    .filter(({ w, i }) => i === 0 || w.start.slice(5, 7) !== weeks[i - 1]!.start.slice(5, 7))
    .filter((_, k, all) => all.length <= 8 || k % 2 === 0);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-6 h-auto w-full"
      role="img"
      aria-label={`Weekly clicks from Google over ${weeks.length} weeks, with ${events.length} actions marked`}
    >
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line
            x1={P.l}
            x2={W - P.r}
            y1={y(max * f * 0.9)}
            y2={y(max * f * 0.9)}
            className="stroke-foreground/10"
          />
          <text
            x={P.l - 8}
            y={y(max * f * 0.9) + 4}
            textAnchor="end"
            className="fill-muted-foreground text-[11px]"
          >
            {num(max * f * 0.9)}
          </text>
        </g>
      ))}
      {goalWeekly !== null && (
        <g>
          <line
            x1={P.l}
            x2={W - P.r}
            y1={y(goalWeekly)}
            y2={y(goalWeekly)}
            strokeDasharray="5 4"
            className="stroke-brand-olive"
          />
          <text
            x={W - P.r}
            y={y(goalWeekly) - 5}
            textAnchor="end"
            className="fill-brand-olive text-[11px] font-semibold"
          >
            Goal pace {num(goalWeekly)} a week
          </text>
        </g>
      )}
      {updates.map((u) => {
        const i = index.get(weekOf(u.begin));
        if (i === undefined) return null;
        return (
          <g key={u.begin + u.title}>
            <line
              x1={x(i)}
              x2={x(i)}
              y1={P.t}
              y2={H - P.b}
              strokeDasharray="3 3"
              className="stroke-brand-orange/60"
            />
            <text
              x={x(i) + 3}
              y={H - P.b - 4}
              className="fill-brand-orange text-[10px] font-semibold"
            >
              <title>{`${u.title}, started ${date(u.begin)}`}</title>G
            </text>
          </g>
        );
      })}
      <path d={line} fill="none" strokeWidth={2} className="stroke-foreground" />
      {[...byWeek].map(([i, list]) => (
        <g key={i}>
          <line
            x1={x(i)}
            x2={x(i)}
            y1={P.t - 6}
            y2={y(weeks[i]!.clicks)}
            className="stroke-foreground/15"
          />
          <circle
            cx={x(i)}
            cy={P.t - 10}
            r={list.length > 1 ? 6 : 4.5}
            className={KIND[list[0]!.kind].dot}
          >
            <title>
              {`Week of ${date(weeks[i]!.start)}: ${num(weeks[i]!.clicks)} clicks\n${list
                .slice(0, 6)
                .map((e) => `• ${e.title}`)
                .join("\n")}${list.length > 6 ? `\n and ${list.length - 6} more` : ""}`}
            </title>
          </circle>
        </g>
      ))}
      {ticks.map(({ w, i }) => (
        <text
          key={w.start}
          x={x(i)}
          y={H - 8}
          textAnchor="middle"
          className="fill-muted-foreground text-[11px]"
        >
          {month(w.start)}
        </text>
      ))}
    </svg>
  );
}

function Timeline({ state }: { state: ProgressState }) {
  const [range, setRange] = useState<26 | 70>(26);
  const [kind, setKind] = useState<EventKind | "all">("all");
  const [showAll, setShowAll] = useState(false);
  const weeks = state.weekly.slice(-range);
  const from = weeks[0]?.start ?? "";
  const inRange = state.events.filter((e) => e.on >= from);
  const shown = inRange.filter((e) => kind === "all" || e.kind === kind);
  const counts = useMemo(() => {
    const c: Partial<Record<EventKind, number>> = {};
    for (const e of inRange) c[e.kind] = (c[e.kind] ?? 0) + 1;
    return c;
  }, [inRange]);
  if (weeks.length < 4)
    return (
      <p className="mt-6 border border-foreground/15 bg-background px-4 py-3 text-base">
        {state.updating
          ? "Weekly clicks are loading from Search Console. Refresh the page in a minute."
          : "Not enough weeks of Search Console data yet."}
      </p>
    );
  return (
    <>
      <div className="mt-6 flex flex-wrap items-center gap-2 text-sm">
        {([26, 70] as const).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRange(r)}
            aria-pressed={range === r}
            className={`border px-3 py-1.5 font-semibold ${range === r ? "border-foreground bg-foreground text-background" : "border-foreground/25"}`}
          >
            {r === 26 ? "6 months" : "16 months"}
          </button>
        ))}
        <span className="ml-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 border-l border-dashed border-brand-orange" aria-hidden />
            Google update
          </span>
          {(Object.keys(KIND) as EventKind[]).map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <svg width="10" height="10" aria-hidden>
                <circle cx="5" cy="5" r="4.5" className={KIND[k].dot} />
              </svg>
              {KIND[k].label}
            </span>
          ))}
        </span>
      </div>
      <TimelineChart weeks={weeks} events={inRange} goal={state.goal} updates={state.updates} />

      <div className="mt-6 flex flex-wrap gap-2 text-sm">
        {(["all", ...Object.keys(KIND)] as Array<EventKind | "all">).map((k) => {
          const n = k === "all" ? inRange.length : (counts[k] ?? 0);
          if (k !== "all" && !n) return null;
          return (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              aria-pressed={kind === k}
              className={`border px-3 py-1 font-semibold ${kind === k ? "border-brand-orange text-brand-orange" : "border-foreground/20 text-muted-foreground hover:text-foreground"}`}
            >
              {k === "all" ? "Everything" : KIND[k].label} {n}
            </button>
          );
        })}
      </div>
      {shown.length === 0 ? (
        <p className="mt-4 border border-foreground/15 bg-background px-4 py-3 text-base">
          Nothing logged in this period yet. Page changes are picked up by the weekly page check;
          CTR rewrites, briefs and posts marked Published in the content calendar show here as you
          make them.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15">
          {shown.slice(0, showAll ? shown.length : 15).map((e, i) => (
            <li
              key={`${e.on}-${e.kind}-${i}`}
              className="grid gap-2 px-4 py-3 md:grid-cols-[110px_1fr_260px] md:items-start"
            >
              <span className="text-sm text-muted-foreground tabular-nums">{date(e.on)}</span>
              <span className="min-w-0">
                <span
                  className={`mr-2 inline-block border px-1.5 py-0.5 text-xs font-bold uppercase ${KIND[e.kind].tag}`}
                >
                  {KIND[e.kind].label}
                </span>
                <span className="font-semibold">{e.title}</span>
                {e.detail && (
                  <span className="mt-0.5 block truncate text-sm text-muted-foreground">
                    {e.detail}
                  </span>
                )}
              </span>
              <span className="text-sm md:text-right">
                {e.effect ? (
                  <span
                    className={`inline-flex items-center gap-1.5 tabular-nums ${
                      e.effect.change === null
                        ? "text-muted-foreground"
                        : e.effect.change >= 0.05
                          ? "font-semibold text-brand-olive"
                          : e.effect.change <= -0.05
                            ? "font-semibold text-brand-orange"
                            : "text-muted-foreground"
                    }`}
                    title="Site clicks from Google in the 4 weeks before this week against the 4 weeks after it"
                  >
                    {e.effect.change !== null &&
                      (e.effect.change >= 0 ? (
                        <TrendingUp size={14} />
                      ) : (
                        <TrendingDown size={14} />
                      ))}
                    Site clicks {num(e.effect.before)} → {num(e.effect.after)}
                    {e.effect.change !== null && ` (${signed(e.effect.change)})`}
                  </span>
                ) : (
                  <span className="text-muted-foreground">Effect shows 4 weeks later</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {shown.length > 15 && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-3 text-sm font-semibold text-brand-orange hover:text-brand-ember"
        >
          {showAll ? "Show the latest 15" : `Show all ${shown.length}`}
        </button>
      )}
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        Each line compares your whole site&apos;s clicks in the 4 weeks before that week with the 4
        weeks after. Several things often happen at once, and seasons move clicks too, so read it as
        a pointer, not proof. The CTR Optimization and Changes tabs measure each page on its own.
      </p>
    </>
  );
}

// ---------- brand ----------

function BrandSection({ brand }: { brand: NonNullable<ProgressState["brand"]> }) {
  const change = brand.before.clicks > 0 ? brand.now.clicks / brand.before.clicks - 1 : null;
  const months = brand.months.slice(-16);
  const max = Math.max(...months.map((m) => m.clicks), 1);
  const full = months.filter((m) => m.days >= 28);
  const firstFull = full[0];
  const lastFull = full[full.length - 1];
  const yearChange =
    full.length >= 13 && full[full.length - 13]!.clicks > 0
      ? lastFull!.clicks / full[full.length - 13]!.clicks - 1
      : null;
  return (
    <>
      <dl className="mt-6 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-3">
        <div className="bg-background p-4">
          <dt className="text-xs font-bold uppercase text-muted-foreground">
            Brand clicks, last 28 days
          </dt>
          <dd className="mt-1 font-display text-2xl font-medium tabular-nums">
            {num(brand.now.clicks)}
            {change !== null && (
              <span
                className={`ml-2 text-base font-semibold ${change >= 0 ? "text-brand-olive" : "text-brand-orange"}`}
              >
                {signed(change)}
              </span>
            )}
          </dd>
        </div>
        <div className="bg-background p-4">
          <dt className="text-xs font-bold uppercase text-muted-foreground">
            Brand impressions, last 28 days
          </dt>
          <dd className="mt-1 font-display text-2xl font-medium tabular-nums">
            {num(brand.now.impressions)}
          </dd>
        </div>
        <div className="bg-background p-4">
          <dt className="text-xs font-bold uppercase text-muted-foreground">
            Share of all your clicks
          </dt>
          <dd className="mt-1 font-display text-2xl font-medium tabular-nums">
            {brand.share === null ? "None yet" : `${Math.round(brand.share * 100)}%`}
          </dd>
        </div>
      </dl>
      {months.length > 1 && (
        <div className="mt-6">
          <div className="flex h-40 items-end gap-1" role="img" aria-label="Brand clicks by month">
            {months.map((m) => (
              <div key={m.start} className="flex h-full flex-1 flex-col justify-end">
                <div
                  className={
                    m.days >= 28
                      ? "bg-brand-olive"
                      : "border-2 border-b-0 border-dashed border-brand-olive bg-brand-olive/10"
                  }
                  style={{ height: `${Math.max(1, (m.clicks / max) * 100)}%` }}
                  title={`${month(m.start)}: ${num(m.clicks)} brand clicks${m.days < 28 ? ` (${m.days} days only)` : ""}`}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-1 text-xs text-muted-foreground">
            {months.map((m, i) => (
              <span key={m.start} className="flex-1 text-center">
                {i % 2 === 0 || months.length <= 8 ? month(m.start) : ""}
                {m.days < 28 && months.length <= 8 && (
                  <span className="block">
                    {m.days} day{m.days === 1 ? "" : "s"}
                  </span>
                )}
              </span>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {yearChange !== null
              ? `Brand clicks ${yearChange >= 0 ? "grew" : "fell"} ${Math.abs(Math.round(yearChange * 100))}% from ${month(full[full.length - 13]!.start)} to ${month(lastFull!.start)}.`
              : firstFull && lastFull && firstFull !== lastFull
                ? `From ${num(firstFull.clicks)} brand clicks in ${month(firstFull.start)} to ${num(lastFull.clicks)} in ${month(lastFull.start)}.`
                : ""}{" "}
            Solid bars are whole months. Outlined bars are part months: the month still running, or
            the month your Search Console data starts in. Compare solid bars only.
          </p>
        </div>
      )}
      {brand.top.length > 0 && (
        <div className="mt-6 overflow-x-auto border border-foreground/15">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="bg-background text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Brand search</th>
                <th className="px-4 py-3 text-right">Clicks</th>
                <th className="px-4 py-3 text-right">28 days before</th>
                <th className="px-4 py-3 text-right">Impressions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/10">
              {brand.top.map((q) => (
                <tr key={q.query}>
                  <td className="px-4 py-3">{q.query}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {num(q.clicks)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">
                    {num(q.clicksBefore)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{num(q.impressions)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        Brand terms: {brand.terms.join(", ")}. Change them in the Visibility Gap settings. Google
        hides searches only a few people make, so these totals are a floor.
      </p>
    </>
  );
}

// ---------- panel ----------

export function ProgressPanel({
  state,
  onUpgrade,
  onConnect,
}: {
  state: ProgressState;
  onUpgrade: () => void;
  onConnect: () => void;
}) {
  const cta =
    "mt-6 inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-brand-ember";
  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
      <p className="text-xs font-bold uppercase text-brand-orange">Progress</p>
      <h2 className="mt-3 font-display text-3xl font-medium">What you did, and what happened</h2>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        Your goal, every change you made marked on your clicks from Google, and whether more people
        are searching for your brand.
      </p>
      {!state.available ? (
        <button type="button" onClick={onUpgrade} className={cta}>
          Available on Starter and above <ArrowRight size={16} />
        </button>
      ) : !state.connected ? (
        <button type="button" onClick={onConnect} className={cta}>
          Connect Search Console to track progress <ArrowRight size={16} />
        </button>
      ) : (
        <>
          {state.sinceJoined && <SinceJoinedCard data={state.sinceJoined} />}
          <Section
            eyebrow="Goal"
            title="Where you are heading"
            intro="Set a target for clicks or impressions over 28 days. The forecast draws a straight line through the last 12 weeks, so it moves as your work lands."
          >
            {state.last28 ? (
              <GoalCard state={state} />
            ) : (
              <p className="mt-6 border border-foreground/15 bg-background px-4 py-3 text-base">
                Search Console could not be read just now. Refresh the page in a minute.
              </p>
            )}
          </Section>
          <Section
            eyebrow="Timeline"
            title="What you did, what happened"
            intro="Weekly clicks from Google, with each page change, CTR rewrite and result, content brief and published post marked on the week it happened. Hover a dot for what happened that week."
          >
            <Timeline state={state} />
          </Section>
          <Section
            eyebrow="Brand"
            title="Is your brand growing?"
            intro="Searches that include your brand name. More people searching for you by name is one of the clearest signs a brand is growing, and Google and AI assistants notice it too."
          >
            {state.brand ? (
              <BrandSection brand={state.brand} />
            ) : (
              <p className="mt-6 border border-foreground/15 bg-background px-4 py-3 text-base">
                {state.updating
                  ? "Brand searches are loading from Search Console. Refresh the page in a minute."
                  : "Add your brand terms in the Visibility Gap settings to track brand searches."}
              </p>
            )}
          </Section>
        </>
      )}
    </section>
  );
}
