// Progress: a goal with its forecast, "what I did, what happened" (weekly
// clicks with every change, CTR test, brief and published post marked on it),
// and the brand search trend. Data: src/lib/server/progress.server.ts.
import { useRouter } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Flag,
  Loader2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { removeGoal, saveGoal } from "../../lib/progress-api";
import { weekOf, type EventKind, type Period } from "../../lib/progress";
import {
  change,
  EARLY_READ_DAYS,
  impactSentence,
  MIN_MOVER_CLICKS,
  UPDATE_WINDOW_DAYS,
  verdictOf,
  type Mover,
  type UpdateImpact,
} from "../../lib/google-updates";
import type { ProgressState } from "../../lib/server/progress.server";

const num = (n: number) => Math.round(n).toLocaleString("en-GB");
const date = (iso: string, year = true) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
const month = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
const signed = (v: number) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`;

const KIND: Record<EventKind, { label: string; dot: string; tag: string }> = {
  change: { label: "Page change", dot: "fill-brand-ink", tag: "border-foreground/30" },
  ctr_start: { label: "CTR rewrite", dot: "fill-brand-orange", tag: "border-brand-orange" },
  ctr_result: { label: "CTR result", dot: "fill-brand-ember", tag: "border-brand-ember" },
  brief: { label: "Brief", dot: "fill-brand-silver", tag: "border-foreground/20" },
  published: { label: "Published", dot: "fill-brand-olive", tag: "border-brand-olive" },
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
      <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">{intro}</p>
      {children}
    </section>
  );
}

// ---------- goal ----------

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
    <form
      onSubmit={submit}
      className="mt-6 max-w-3xl border border-foreground/15 bg-background p-5"
    >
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
      </p>
      {error && <p className="mt-2 text-sm font-semibold text-brand-ember">{error}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-2 bg-brand-orange px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-brand-ember disabled:opacity-60"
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
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const goal = state.goal;
  if (!state.last28) return null;
  if (!goal || editing)
    return <GoalForm last28={state.last28} onCancel={goal ? () => setEditing(false) : undefined} />;
  const s = goal.status;
  const pct = Math.max(0, Math.min(1, s.progress));
  const needed = goal.target - s.current;
  async function remove() {
    if (!window.confirm("Remove this goal?")) return;
    await removeGoal().catch(() => null);
    await router.invalidate();
  }
  return (
    <div className="mt-6 max-w-3xl border border-foreground/15 bg-background p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="font-display text-xl font-medium">
          {num(goal.target)} {goal.metric} in 28 days by {date(goal.targetDate)}
        </p>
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
      <TimelineChart
        weeks={weeks}
        events={inRange}
        goal={state.goal}
        updates={state.updates?.updates ?? []}
      />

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
                  className={`mr-2 inline-block border px-1.5 py-0.5 text-[11px] font-bold uppercase ${KIND[e.kind].tag}`}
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
                  className={m.days >= 28 ? "bg-brand-olive" : "bg-brand-olive/40"}
                  style={{ height: `${Math.max(1, (m.clicks / max) * 100)}%` }}
                  title={`${month(m.start)}: ${num(m.clicks)} brand clicks${m.days < 28 ? ` (${m.days} days only)` : ""}`}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-1 text-[11px] text-muted-foreground">
            {months.map((m, i) => (
              <span key={m.start} className="flex-1 text-center">
                {i % 2 === 0 || months.length <= 8 ? month(m.start) : ""}
              </span>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {yearChange !== null
              ? `Brand clicks ${yearChange >= 0 ? "grew" : "fell"} ${Math.abs(Math.round(yearChange * 100))}% from ${month(full[full.length - 13]!.start)} to ${month(lastFull!.start)}.`
              : firstFull && lastFull && firstFull !== lastFull
                ? `From ${num(firstFull.clicks)} brand clicks in ${month(firstFull.start)} to ${num(lastFull.clicks)} in ${month(lastFull.start)}.`
                : ""}{" "}
            Lighter bars are part months.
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

// ---------- Google updates ----------

const KIND_LABEL: Record<string, string> = {
  core: "Core update",
  spam: "Spam update",
  reviews: "Reviews update",
  helpful: "Helpful content update",
  other: "Ranking update",
};

function Delta({
  before,
  after,
  invert = false,
  format,
}: {
  before: number;
  after: number;
  invert?: boolean;
  format: (v: number) => string;
}) {
  const c = change(before, after);
  const good = c === null ? null : invert ? c < 0 : c > 0;
  const flat = c !== null && Math.abs(c) < 0.005;
  return (
    <span className="grid grid-cols-[1fr_auto_1fr_auto] items-baseline gap-2 tabular-nums">
      <span className="text-right text-muted-foreground">{format(before)}</span>
      <ArrowRight size={12} className="text-muted-foreground" />
      <span className="font-semibold">{format(after)}</span>
      <span
        className={`min-w-[3.5rem] text-right text-xs font-semibold ${
          c === null || flat
            ? "text-muted-foreground"
            : good
              ? "text-brand-olive"
              : "text-brand-orange"
        }`}
      >
        {c === null ? "" : flat ? "same" : `${c > 0 ? "+" : ""}${Math.round(c * 100)}%`}
      </span>
    </span>
  );
}

function Spark({ weeks, begin, verdict }: { weeks: Period[]; begin: string; verdict: string }) {
  const i = weeks.findIndex((w) => w.start === weekOf(begin));
  if (i < 0) return null;
  const slice = weeks.slice(Math.max(0, i - 8), i + 9);
  const at = slice.findIndex((w) => w.start === weekOf(begin));
  const W = 180;
  const H = 56;
  const max = Math.max(...slice.map((w) => w.clicks), 1);
  const x = (k: number) => (k * W) / Math.max(1, slice.length - 1);
  const y = (v: number) => H - 4 - (v / max) * (H - 8);
  const path = (from: number, to: number) =>
    slice
      .slice(from, to + 1)
      .map((w, k) => `${k ? "L" : "M"}${x(from + k)},${y(w.clicks)}`)
      .join(" ");
  const tone =
    verdict === "gained"
      ? "stroke-brand-olive"
      : verdict === "lost"
        ? "stroke-brand-orange"
        : "stroke-foreground";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-14 w-[180px]" aria-hidden>
      <line
        x1={x(at)}
        x2={x(at)}
        y1={0}
        y2={H}
        strokeDasharray="3 3"
        className="stroke-foreground/30"
      />
      <path d={path(0, at)} fill="none" strokeWidth={1.5} className="stroke-foreground/50" />
      <path d={path(at, slice.length - 1)} fill="none" strokeWidth={1.8} className={tone} />
    </svg>
  );
}

function MoverTable({
  title,
  list,
  kind,
  up,
}: {
  title: string;
  list: Mover[];
  kind: "page" | "search";
  up: boolean;
}) {
  const label = (key: string) => {
    if (kind === "search") return key;
    try {
      const u = new URL(key);
      return u.pathname + u.search || "/";
    } catch {
      return key;
    }
  };
  return (
    <div className="min-w-0">
      <p className={`text-xs font-bold uppercase ${up ? "text-brand-olive" : "text-brand-orange"}`}>
        {title}
      </p>
      {list.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          None with {MIN_MOVER_CLICKS} or more clicks in either period.
        </p>
      ) : (
        <table className="mt-2 w-full text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1 pr-2 font-semibold">{kind === "page" ? "Page" : "Search"}</th>
              <th className="py-1 pr-2 text-right font-semibold">Clicks</th>
              <th className="py-1 text-right font-semibold">Position</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-foreground/10">
            {list.map((m) => (
              <tr key={m.key}>
                <td className="max-w-0 truncate py-1.5 pr-2" title={m.key}>
                  {label(m.key)}
                </td>
                <td className="whitespace-nowrap py-1.5 pr-2 text-right tabular-nums">
                  {num(m.clicksBefore)} →{" "}
                  <span className="font-semibold">{num(m.clicksAfter)}</span>
                </td>
                <td className="whitespace-nowrap py-1.5 text-right tabular-nums text-muted-foreground">
                  {m.positionBefore === null ? "new" : m.positionBefore.toFixed(1)} →{" "}
                  {m.positionAfter === null ? "gone" : m.positionAfter.toFixed(1)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ImpactDetail({ impact }: { impact: UpdateImpact }) {
  const nb = change(impact.nonBrand.before, impact.nonBrand.after);
  const b = change(impact.brand.before, impact.brand.after);
  const pct = (v: number | null) =>
    v === null ? "new" : `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`;
  return (
    <div className="border-t border-foreground/10 bg-background px-5 py-5">
      <ul className="space-y-1.5 text-sm leading-6">
        <li>
          <span className="font-semibold">Brand and non brand: </span>
          non brand clicks {num(impact.nonBrand.before)} → {num(impact.nonBrand.after)} ({pct(nb)}),
          brand clicks {num(impact.brand.before)} → {num(impact.brand.after)} ({pct(b)}).{" "}
          {nb !== null && b !== null && nb < -0.05 && b > -0.05
            ? "Your brand held while generic searches dropped: the update judged your content, not your reputation."
            : nb !== null && nb > 0.05
              ? "Generic searches grew, which is where an update shows most."
              : ""}
        </li>
        <li>
          <span className="font-semibold">Pages: </span>
          {num(impact.newPages)} page{impact.newPages === 1 ? "" : "s"} started showing in Google
          and {num(impact.lostPages)} stopped showing after the update.
        </li>
        <li>
          <span className="font-semibold">AI assistants: </span>
          {impact.ai
            ? `visits from AI assistants ${num(impact.ai.before)} → ${num(impact.ai.after)} (${pct(change(impact.ai.before, impact.ai.after))})${
                impact.ai.byAssistant.length
                  ? `: ${impact.ai.byAssistant
                      .slice(0, 5)
                      .map((a) => `${a.name} ${num(a.before)} → ${num(a.after)}`)
                      .join(", ")}`
                  : ""
              }. From Google Analytics.`
            : "connect Google Analytics to see visits from ChatGPT, Perplexity, Gemini and others before and after."}{" "}
          Google counts AI Overview and AI Mode impressions inside the impressions above and does
          not report them apart, so no tool can split them out yet.
        </li>
      </ul>
      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <MoverTable title="Pages that gained clicks" list={impact.pagesUp} kind="page" up />
        <MoverTable title="Pages that lost clicks" list={impact.pagesDown} kind="page" up={false} />
        <MoverTable
          title="Searches that gained (non brand)"
          list={impact.searchesUp}
          kind="search"
          up
        />
        <MoverTable
          title="Searches that lost (non brand)"
          list={impact.searchesDown}
          kind="search"
          up={false}
        />
      </div>
    </div>
  );
}

function UpdateCard({
  u,
  weeks,
}: {
  u: NonNullable<ProgressState["updates"]>["updates"][number];
  weeks: Period[];
}) {
  const [open, setOpen] = useState(false);
  const impact = u.impact?.impact ?? null;
  const v = impact ? verdictOf(impact) : null;
  const w = impact?.windows;
  const rollout = u.end
    ? `Rolled out ${date(u.begin, false)} to ${date(u.end)}`
    : `Rolling out since ${date(u.begin)}`;
  return (
    <li className="border border-foreground/15 bg-card">
      <div className="grid gap-4 p-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_180px_minmax(0,1.3fr)] lg:items-center">
        <div className="min-w-0">
          <p className="font-semibold">{u.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {KIND_LABEL[u.kind] ?? "Ranking update"} · {rollout}
          </p>
        </div>
        <div className="text-sm">
          {w ? (
            <>
              <p className="text-muted-foreground tabular-nums">
                {date(w.before.start, false)} to {date(w.before.end, false)} →{" "}
                {date(w.after.start, false)} to {date(w.after.end, false)}
              </p>
              <p
                className={`mt-1 inline-flex items-center gap-1 font-semibold ${
                  v === "gained"
                    ? "text-brand-olive"
                    : v === "lost"
                      ? "text-brand-orange"
                      : "text-muted-foreground"
                }`}
              >
                {v === "gained" ? (
                  <ArrowUp size={14} />
                ) : v === "lost" ? (
                  <ArrowDown size={14} />
                ) : null}
                {v === "gained"
                  ? "You gained clicks"
                  : v === "lost"
                    ? "You lost clicks"
                    : "Clicks held steady"}
              </p>
              {!w.final && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Early read: {w.days} of {UPDATE_WINDOW_DAYS} days. Full read in {u.daysToFinal}{" "}
                  days.
                </p>
              )}
            </>
          ) : (
            <p className="text-muted-foreground">
              {u.daysToFinal > UPDATE_WINDOW_DAYS - EARLY_READ_DAYS
                ? `First read in ${u.daysToFinal - (UPDATE_WINDOW_DAYS - EARLY_READ_DAYS)} days, once a week of data has settled.`
                : "Measuring now. Refresh the page in a minute."}
            </p>
          )}
        </div>
        <div>{impact && <Spark weeks={weeks} begin={u.begin} verdict={v ?? "held"} />}</div>
        <div className="space-y-1 text-sm">
          {impact && (
            <>
              <div className="grid grid-cols-[6.5rem_1fr] items-baseline gap-2">
                <span className="text-muted-foreground">Clicks</span>
                <Delta before={impact.before.clicks} after={impact.after.clicks} format={num} />
              </div>
              <div className="grid grid-cols-[6.5rem_1fr] items-baseline gap-2">
                <span className="text-muted-foreground">Impressions</span>
                <Delta
                  before={impact.before.impressions}
                  after={impact.after.impressions}
                  format={num}
                />
              </div>
              <div className="grid grid-cols-[6.5rem_1fr] items-baseline gap-2">
                <span className="text-muted-foreground">CTR</span>
                <Delta
                  before={impact.before.ctr}
                  after={impact.after.ctr}
                  format={(x) => `${(x * 100).toFixed(1)}%`}
                />
              </div>
              <div className="grid grid-cols-[6.5rem_1fr] items-baseline gap-2">
                <span className="text-muted-foreground">Avg position</span>
                <Delta
                  before={impact.before.position}
                  after={impact.after.position}
                  invert
                  format={(x) => x.toFixed(1)}
                />
              </div>
            </>
          )}
        </div>
      </div>
      {impact && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-foreground/10 px-5 py-3">
            <p className="text-sm text-muted-foreground">{impactSentence(impact)}</p>
            <button
              type="button"
              onClick={() => setOpen((x) => !x)}
              aria-expanded={open}
              className="inline-flex items-center gap-1 text-sm font-semibold text-brand-orange hover:text-brand-ember"
            >
              What moved <ChevronDown size={15} className={open ? "rotate-180" : ""} />
            </button>
          </div>
          {open && <ImpactDetail impact={impact} />}
        </>
      )}
    </li>
  );
}

function UpdatesSection({ state }: { state: ProgressState }) {
  const list = state.updates?.updates ?? [];
  if (!list.length)
    return (
      <p className="mt-6 border border-foreground/15 bg-background px-4 py-3 text-base">
        Google&apos;s update list is loading. Refresh the page in a minute.
      </p>
    );
  return (
    <>
      <ul className="mt-6 space-y-3">
        {list.map((u) => (
          <UpdateCard key={u.id} u={u} weeks={state.weekly} />
        ))}
      </ul>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        Each update compares the {UPDATE_WINDOW_DAYS} days after it started with the{" "}
        {UPDATE_WINDOW_DAYS} days up to its start, using Search Console. Gained or lost means clicks
        moved 5% or more. Seasons and your own changes move numbers too, so check the timeline above
        for anything you did in the same weeks.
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
      <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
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
            eyebrow="Google updates"
            title="How you did after each Google update"
            intro="Google's own list of ranking updates, updated automatically. For each one: your clicks, impressions, click through rate and position before and after, the pages and searches that won or lost, brand against non brand, and visits from AI assistants."
          >
            <UpdatesSection state={state} />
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
