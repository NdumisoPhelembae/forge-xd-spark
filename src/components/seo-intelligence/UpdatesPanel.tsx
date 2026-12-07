// Google updates tab: the site's search history with every Google update as a
// band (metrics toggled on and off, 3 to 36 months, daily or weekly), the
// update profile in plain sentences, and a card per update with what moved.
// Data: src/lib/server/updates-tab.server.ts. Logic: src/lib/google-updates.ts
// and src/lib/update-profile.ts.
import { useRouter } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Lock,
  Printer,
  StickyNote,
  Trash2,
} from "lucide-react";
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  change,
  EARLY_READ_DAYS,
  impactSentence,
  MIN_MOVER_CLICKS,
  seasonalChange,
  UPDATE_WINDOW_DAYS,
  updateWindows,
  verdictOf,
  type Mover,
  type Split,
  type UpdateImpact,
  type UpdateKind,
} from "../../lib/google-updates";
import { weekOf } from "../../lib/progress";
import { updateProfile, type UpdateProfile } from "../../lib/update-profile";
import { removeNote, saveNote } from "../../lib/updates-api";
import type { UpdatesTabState } from "../../lib/server/updates-tab.server";
import type { ArchiveDay } from "../../lib/server/gsc-archive.server";
import { AskAssistant } from "./AskAssistant";
import { Leads } from "./Leads";
import { PageLink } from "./PageProfile";
import { PrintFooter, PrintHeader } from "./ReportBrand";
import { StatTiles } from "./Patterns";

// ---------- formatting ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const num = (n: number) => Math.round(n).toLocaleString("en-GB");
function date(iso: string, year = true): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]}${year ? ` ${y}` : ""}`;
}
const monthLabel = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(2, 4)}`;
const pct = (v: number | null) =>
  v === null ? "new" : `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`;
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
const COUNTRY: Record<string, string> = {
  zaf: "South Africa",
  usa: "United States",
  gbr: "United Kingdom",
  ind: "India",
  nga: "Nigeria",
  ken: "Kenya",
  aus: "Australia",
  can: "Canada",
  deu: "Germany",
  phl: "Philippines",
  pak: "Pakistan",
  gha: "Ghana",
  zwe: "Zimbabwe",
  bwa: "Botswana",
  swz: "Eswatini",
};
const place = (item: string) =>
  COUNTRY[item] ??
  (item.length <= 4 ? item.toUpperCase() : item.charAt(0).toUpperCase() + item.slice(1));

const KIND_LABEL: Record<UpdateKind, string> = {
  core: "Core update",
  spam: "Spam update",
  reviews: "Reviews update",
  helpful: "Helpful content update",
  other: "Ranking update",
};
const BAND: Record<UpdateKind, string> = {
  core: "fill-brand-orange/15",
  spam: "fill-brand-ember/20",
  reviews: "fill-brand-olive/20",
  helpful: "fill-brand-olive/20",
  other: "fill-foreground/10",
};
const BAND_DOT: Record<UpdateKind, string> = {
  core: "bg-brand-orange/40",
  spam: "bg-brand-ember/50",
  reviews: "bg-brand-olive/50",
  helpful: "bg-brand-olive/50",
  other: "bg-foreground/20",
};

type Update = NonNullable<UpdatesTabState["updates"]>["updates"][number];

// ---------- graph ----------

type MetricKey = "clicks" | "impressions" | "ctr" | "position";
const METRICS: Array<{
  key: MetricKey;
  label: string;
  stroke: string;
  chip: string;
  dash?: string;
}> = [
  { key: "clicks", label: "Clicks", stroke: "stroke-brand-orange", chip: "bg-brand-orange" },
  {
    key: "impressions",
    label: "Impressions",
    stroke: "stroke-brand-olive",
    chip: "bg-brand-olive",
  },
  { key: "ctr", label: "CTR", stroke: "stroke-foreground", chip: "bg-foreground" },
  {
    key: "position",
    label: "Avg position",
    stroke: "stroke-brand-ember",
    chip: "bg-brand-ember",
    dash: "5 3",
  },
];
const RANGES = [3, 6, 12, 24, 36] as const;
type Point = { start: string; clicks: number; impressions: number; ctr: number; position: number };

/** Daily points, or whole weeks with CTR and position weighted by impressions. */
function points(list: ArchiveDay[], weekly: boolean): Point[] {
  if (!weekly)
    return list.map((d) => ({
      start: d.date,
      clicks: d.clicks,
      impressions: d.impressions,
      ctr: d.ctr,
      position: d.position,
    }));
  const map = new Map<string, Point & { n: number; pw: number }>();
  for (const d of list) {
    const k = weekOf(d.date);
    const p = map.get(k) ?? {
      start: k,
      clicks: 0,
      impressions: 0,
      ctr: 0,
      position: 0,
      n: 0,
      pw: 0,
    };
    p.clicks += d.clicks;
    p.impressions += d.impressions;
    p.pw += d.position * d.impressions;
    p.n += 1;
    map.set(k, p);
  }
  return [...map.values()]
    .filter((p) => p.n === 7)
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((p) => ({
      start: p.start,
      clicks: p.clicks,
      impressions: p.impressions,
      ctr: p.impressions ? p.clicks / p.impressions : 0,
      position: p.impressions ? p.pw / p.impressions : 0,
    }));
}

const format = (key: MetricKey, v: number) =>
  key === "ctr" ? `${(v * 100).toFixed(2)}%` : key === "position" ? v.toFixed(1) : num(v);

function Graph({
  data,
  on,
  updates,
  notes,
  weekly,
  onBand,
}: {
  data: Point[];
  on: Set<MetricKey>;
  updates: Update[];
  notes: UpdatesTabState["notes"];
  weekly: boolean;
  onBand: (id: string) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const W = 960;
  const H = 300;
  const P = { l: 12, r: 12, t: 26, b: 30 };
  if (data.length < 2) return null;
  const DAY = 86_400_000;
  const first = data[0]!.start;
  // A weekly point covers its whole week, so the axis runs to the week's last day and each
  // point sits mid week. Otherwise an update that starts inside the last week is left off.
  const last = weekly
    ? new Date(Date.parse(data[data.length - 1]!.start) + 6 * DAY).toISOString().slice(0, 10)
    : data[data.length - 1]!.start;
  const t0 = Date.parse(first);
  const span = Math.max(1, Date.parse(last) - t0);
  const xAt = (iso: string) => P.l + ((Date.parse(iso) - t0) / span) * (W - P.l - P.r);
  const xOf = (p: Point) =>
    weekly ? P.l + ((Date.parse(p.start) + 3 * DAY - t0) / span) * (W - P.l - P.r) : xAt(p.start);
  const scales = new Map(
    METRICS.map((m) => {
      const vals = data.map((p) => p[m.key]).filter((v) => v > 0);
      const lo = Math.min(...vals, Infinity);
      const hi = Math.max(...vals, 0);
      const pad = (hi - lo) * 0.08 || hi * 0.1 || 1;
      const min = m.key === "position" ? lo - pad : 0;
      const max = hi + pad;
      // Position: smaller is better, so it is drawn upside down.
      const y = (v: number) =>
        m.key === "position"
          ? P.t + ((v - min) / (max - min || 1)) * (H - P.t - P.b)
          : H - P.b - ((v - min) / (max - min || 1)) * (H - P.t - P.b);
      return [m.key, y] as const;
    }),
  );
  const ticks = data.filter(
    (p, i) => i === 0 || p.start.slice(5, 7) !== data[i - 1]!.start.slice(5, 7),
  );
  const every = Math.max(1, Math.ceil(ticks.length / 12));
  function move(event: React.MouseEvent<SVGSVGElement>) {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const x = ((event.clientX - box.left) / box.width) * W;
    let best = 0;
    let gap = Infinity;
    data.forEach((p, i) => {
      const d = Math.abs(xOf(p) - x);
      if (d < gap) {
        gap = d;
        best = i;
      }
    });
    setHover(best);
  }
  const h = hover === null ? null : data[hover]!;
  return (
    <div className="relative mt-4">
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-none"
        role="img"
        aria-label="Search performance over time with Google updates shaded"
        onMouseMove={move}
        onMouseLeave={() => setHover(null)}
      >
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1={P.l}
            x2={W - P.r}
            y1={P.t + f * (H - P.t - P.b)}
            y2={P.t + f * (H - P.t - P.b)}
            className="stroke-foreground/10"
          />
        ))}
        <defs>
          {/* Still rolling out: striped, so it reads as unfinished and apart from its neighbour. */}
          <pattern
            id="rolling-out"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="3" height="6" className="fill-brand-orange/25" />
          </pattern>
        </defs>
        {(() => {
          const shown = updates
            .filter((u) => (u.end ?? last) >= first && u.begin <= last)
            .sort((a, b) => a.begin.localeCompare(b.begin));
          let lastLabelX = -Infinity;
          return shown.map((u) => {
            const end = u.end ?? last;
            const x1 = xAt(u.begin < first ? first : u.begin);
            const x2 = Math.max(x1 + 3, xAt(end > last ? last : end));
            const kind = u.kind === "core" ? "Core" : u.kind === "spam" ? "Spam" : "Update";
            // Google's own name ("December 2026 core update" can start in November).
            const named = u.title.match(
              /^(January|February|March|April|May|June|July|August|September|October|November|December)\b/,
            )?.[1];
            const month = (
              named ??
              new Date(`${u.begin}T00:00:00Z`).toLocaleString("en-GB", {
                month: "long",
                timeZone: "UTC",
              })
            ).slice(0, 3);
            // Name each band with its month, and drop to a second line when labels would touch.
            const label = `${kind} ${month}`;
            // Near the right edge the label is drawn ending at the edge, on the second line.
            const edge = x1 > W - P.r - label.length * 6;
            const low = edge || x1 - lastLabelX < label.length * 6;
            lastLabelX = low ? lastLabelX : x1;
            return (
              <g key={u.id} className="cursor-pointer" onClick={() => onBand(u.id)}>
                <rect
                  x={x1}
                  y={P.t - 18}
                  width={x2 - x1}
                  height={H - P.b - P.t + 18}
                  className={BAND[u.kind]}
                  fill={u.end ? undefined : "url(#rolling-out)"}
                >
                  <title>{`${u.title}: ${date(u.begin)}${u.end ? ` to ${date(u.end)}` : ", still rolling out"}. Click to see how you did.`}</title>
                </rect>
                {/* A start line, so updates that follow straight on from each other stay apart. */}
                <line
                  x1={x1}
                  x2={x1}
                  y1={P.t - 18}
                  y2={H - P.b}
                  className="stroke-brand-orange/50"
                  strokeWidth={1}
                />
                <text
                  x={edge ? W - P.r - 2 : x1 + 3}
                  y={low ? P.t + 6 : P.t - 6}
                  textAnchor={edge ? "end" : "start"}
                  className="fill-foreground/70 text-[10px] font-semibold"
                >
                  {label}
                </text>
              </g>
            );
          });
        })()}
        {METRICS.filter((m) => on.has(m.key)).map((m) => {
          const y = scales.get(m.key)!;
          const d = data
            .map((p, i) => `${i ? "L" : "M"}${xOf(p).toFixed(1)},${y(p[m.key]).toFixed(1)}`)
            .join(" ");
          return (
            <path
              key={m.key}
              d={d}
              fill="none"
              strokeWidth={weekly ? 2 : 1.4}
              strokeDasharray={m.dash}
              className={m.stroke}
            />
          );
        })}
        {notes.map((n) =>
          n.on >= first && n.on <= last ? (
            <g key={n.id}>
              <line
                x1={xAt(n.on)}
                x2={xAt(n.on)}
                y1={H - P.b - 8}
                y2={H - P.b}
                className="stroke-foreground"
              />
              <circle cx={xAt(n.on)} cy={H - P.b - 10} r={4} className="fill-foreground">
                <title>{`${date(n.on)}: ${n.text}`}</title>
              </circle>
            </g>
          ) : null,
        )}
        {h && (
          <line x1={xOf(h)} x2={xOf(h)} y1={P.t} y2={H - P.b} className="stroke-foreground/40" />
        )}
        {ticks.map((p, i) =>
          i % every === 0 ? (
            <text
              key={p.start}
              x={xAt(p.start)}
              y={H - 10}
              textAnchor={xAt(p.start) < 40 ? "start" : xAt(p.start) > W - 40 ? "end" : "middle"}
              className="fill-muted-foreground text-[11px]"
            >
              {monthLabel(p.start)}
            </text>
          ) : null,
        )}
      </svg>
      {h && (
        <div
          className="pointer-events-none absolute top-8 z-10 min-w-[11rem] border border-foreground/15 bg-card px-3 py-2 text-xs shadow-sm"
          style={{
            left: `${(xOf(h) / W) * 100}%`,
            transform: xOf(h) > W / 2 ? "translateX(calc(-100% - 10px))" : "translateX(10px)",
          }}
        >
          <p className="font-semibold">{weekly ? `Week of ${date(h.start)}` : date(h.start)}</p>
          {METRICS.filter((m) => on.has(m.key)).map((m) => (
            <p key={m.key} className="mt-0.5 flex items-center justify-between gap-3 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${m.chip}`} />
                {m.label}
              </span>
              {format(m.key, h[m.key])}
            </p>
          ))}
          {updates
            .filter(
              (u) =>
                u.begin <= h.start && (u.end ?? "9999") >= (weekly ? weekOf(h.start) : h.start),
            )
            .map((u) => (
              <p key={u.id} className="mt-1 font-semibold text-brand-orange">
                {u.title}
              </p>
            ))}
        </div>
      )}
    </div>
  );
}

// ---------- notes ----------

function Notes({ notes }: { notes: UpdatesTabState["notes"] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(new Date().toISOString().slice(0, 10));
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function add(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const r = await saveNote({ data: { on, text } }).catch(() => ({
      ok: false as const,
      error: "Something went wrong. Please try again.",
    }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setText("");
    await router.invalidate();
  }
  async function remove(id: number) {
    await removeNote({ data: { id } }).catch(() => null);
    await router.invalidate();
  }
  return (
    <div className="mt-3 print:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground"
      >
        <StickyNote size={15} /> Notes on the graph ({notes.length})
        <ChevronDown size={14} className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <div className="mt-3 border border-foreground/15 bg-background p-4">
          <p className="text-sm text-muted-foreground">
            Mark things the tool cannot see, such as a site move, a redesign or a campaign. They
            show as black dots on the graph.
          </p>
          <form onSubmit={add} className="mt-3 flex flex-wrap gap-2">
            <input
              type="date"
              value={on}
              onChange={(e) => setOn(e.target.value)}
              className="border border-foreground/25 bg-card px-2 py-2 text-sm"
              aria-label="Date"
            />
            <input
              value={text}
              maxLength={200}
              onChange={(e) => setText(e.target.value)}
              placeholder="Moved to new hosting"
              className="min-w-[14rem] flex-1 border border-foreground/25 bg-card px-3 py-2 text-sm"
              aria-label="What happened"
            />
            <button
              type="submit"
              disabled={busy}
              className="bg-foreground px-4 py-2 text-sm font-semibold text-background disabled:opacity-60"
            >
              Add note
            </button>
          </form>
          {error && <p className="mt-2 text-sm font-semibold text-brand-ember">{error}</p>}
          {notes.length > 0 && (
            <ul className="mt-3 divide-y divide-foreground/10 text-sm">
              {notes.map((n) => (
                <li key={n.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <span className="tabular-nums text-muted-foreground">{date(n.on)}</span> ·{" "}
                    {n.text}
                  </span>
                  <button
                    type="button"
                    onClick={() => void remove(n.id)}
                    aria-label={`Remove the note from ${date(n.on)}`}
                    className="text-muted-foreground hover:text-brand-ember"
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- profile ----------

/** "Show N more" under a list cut to its first three. */
function ShowMore({
  open,
  onToggle,
  more,
  noun,
}: {
  open: boolean;
  onToggle: () => void;
  more: number;
  noun: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-orange hover:text-brand-ember print:hidden"
    >
      {open ? "Show fewer" : `Show ${more} more ${noun}${more === 1 ? "" : "s"}`}
      <ChevronDown size={15} className={open ? "rotate-180" : ""} />
    </button>
  );
}

function Profile({
  profile,
  site,
  months,
}: {
  profile: UpdateProfile;
  site: string;
  months: number;
}) {
  const card = "border border-foreground/15 bg-background p-5";
  return (
    <div className="mt-6 space-y-4">
      <div className={card}>
        <p className="font-display text-xl font-medium leading-8">{profile.record}</p>
        {profile.extremes.length > 0 && (
          <p className="mt-2 text-base leading-7">{profile.extremes.join(" ")}</p>
        )}
        {profile.overall && (
          <StatTiles
            className="mt-4"
            items={[
              {
                label: `Clicks, 28 days before ${date(profile.overall.since)}`,
                value: num(profile.overall.from),
              },
              { label: "Clicks, last 28 days", value: num(profile.overall.to) },
              {
                label: "Change",
                value: pct(change(profile.overall.from, profile.overall.to)),
                sub: "Everything, not only the updates",
              },
            ]}
          />
        )}
        {profile.seasonalCount > 0 && (
          <p className="mt-2 text-sm text-muted-foreground">
            {profile.seasonalCount} of these allow for the season, against the same weeks a year
            earlier.
          </p>
        )}
        {profile.brandShield && <p className="mt-3 text-base leading-7">{profile.brandShield}</p>}
      </div>
      {profile.byKind.length > 0 && (
        <div className={card}>
          <p className="text-xs font-bold uppercase text-muted-foreground">By kind of update</p>
          <ul className="mt-3 space-y-3">
            {profile.byKind.map((k) => (
              <li key={k.kind}>
                <p className="text-base font-semibold">{k.sentence}</p>
                {k.advice && (
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    <strong className="text-foreground">What to check:</strong> {k.advice}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {profile.sections.length > 0 && (
          <div className={card}>
            <p className="text-xs font-bold uppercase text-muted-foreground">
              Sections of your site
            </p>
            <ul className="mt-3 space-y-1.5 text-sm">
              {profile.sections.map((s) => (
                <li key={s.section} className="flex items-start gap-2">
                  {s.gained > s.lost ? (
                    <ArrowUp size={14} className="mt-1 shrink-0 text-brand-olive" />
                  ) : s.lost > s.gained ? (
                    <ArrowDown size={14} className="mt-1 shrink-0 text-brand-orange" />
                  ) : (
                    <span className="mt-1 w-3.5 shrink-0" />
                  )}
                  {s.sentence}
                </li>
              ))}
            </ul>
          </div>
        )}
        {profile.recovery.length > 0 && (
          <div className={card}>
            <p className="text-xs font-bold uppercase text-muted-foreground">Recovery</p>
            <ul className="mt-3 space-y-1.5 text-sm leading-6">
              {profile.recovery.map((r) => (
                <li key={r.id}>{r.sentence}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {profile.boosted.length > 0 && (
        <div className={card}>
          <p className="text-xs font-bold uppercase text-brand-olive">
            Pages Google keeps rewarding: gained in two or more updates
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Study what these do well and bring it to the pages at risk.
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {profile.boosted.slice(0, 8).map((p) => (
              <li key={p.page} className="break-all">
                <PageLink url={p.page} />{" "}
                <span className="text-muted-foreground">({p.times} updates)</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="print:hidden">
        <AskAssistant
          label="Ask your assistant for a full analysis"
          question={`Using my ForgeXD MCP Connector, call google_updates for ${site} and analyse how Google updates have affected the site over the last ${months} months: which kinds hurt or helped, which sections and pages, whether it looks like content quality or spam signals, and what to fix first.`}
        />
      </div>
    </div>
  );
}

/** Pages that lost clicks in two or more updates: the last section of the tab. */
function PagesAtRisk({ profile, site }: { profile: UpdateProfile; site: string }) {
  const [riskOpen, setRiskOpen] = useState(false);
  const card = "border border-foreground/15 bg-background p-5";
  if (!profile.atRisk.length)
    return (
      <p className="mt-6 border border-foreground/15 bg-background px-4 py-3 text-base">
        No page lost clicks in two or more updates in this period.
      </p>
    );
  return (
    <div className="mt-6">
      <div className={card}>
        <ul className="divide-y divide-foreground/10 text-sm">
          {profile.atRisk.slice(0, riskOpen ? 25 : 3).map((p) => (
            <li key={p.page} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                <PageLink url={p.page} className="break-all font-semibold" />
                <span className="block text-xs text-muted-foreground">
                  Lost in {p.times} updates: {p.updates.join(", ")}
                </span>
              </span>
              <AskAssistant
                label="Plan a refresh"
                question={`Using my ForgeXD MCP Connector for ${site}: the page ${p.page} lost clicks in ${p.times} Google updates (${p.updates.join(", ")}). Look at its searches, its title and meta, and what moved in those updates, and give me a refresh plan for it.`}
              />
            </li>
          ))}
        </ul>
        {profile.atRisk.length > 3 && (
          <ShowMore
            open={riskOpen}
            onToggle={() => setRiskOpen((v) => !v)}
            more={Math.min(25, profile.atRisk.length) - 3}
            noun="page"
          />
        )}
      </div>
    </div>
  );
}

// ---------- update cards ----------

function Delta({
  before,
  after,
  kind,
}: {
  before: number;
  after: number;
  kind: "count" | "ctr" | "position";
}) {
  let text: string;
  let good: boolean | null;
  if (kind === "position") {
    const d = after - before;
    good = Math.abs(d) < 0.05 ? null : d < 0;
    text = good === null ? "same" : `${good ? "up" : "down"} ${Math.abs(d).toFixed(1)}`;
  } else if (kind === "ctr") {
    const d = (after - before) * 100;
    good = Math.abs(d) < 0.05 ? null : d > 0;
    text = good === null ? "same" : `${d > 0 ? "+" : ""}${d.toFixed(1)} pts`;
  } else {
    const c = change(before, after);
    good = c === null || Math.abs(c) < 0.005 ? null : c > 0;
    text = c === null ? "new" : good === null ? "same" : pct(c);
  }
  const shown = (v: number) =>
    kind === "ctr" ? `${(v * 100).toFixed(1)}%` : kind === "position" ? v.toFixed(1) : num(v);
  return (
    <span className="grid grid-cols-[1fr_auto_1fr_4.5rem] items-baseline gap-2 tabular-nums">
      <span className="text-right text-muted-foreground">{shown(before)}</span>
      <ArrowRight size={12} className="text-muted-foreground" />
      <span className="font-semibold">{shown(after)}</span>
      <span
        className={`text-right text-xs font-semibold ${
          good === null ? "text-muted-foreground" : good ? "text-brand-olive" : "text-brand-orange"
        }`}
      >
        {text}
      </span>
    </span>
  );
}

function Spark({ data, begin, verdict }: { data: Point[]; begin: string; verdict: string }) {
  const weeks = data;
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
  const label = (key: string) =>
    kind === "search" ? key : key.replace(/^https?:\/\/[^/]+/, "") || "/";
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
        <table className="mt-2 w-full table-fixed text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1 pr-2 font-semibold">{kind === "page" ? "Page" : "Search"}</th>
              <th className="w-28 py-1 pr-2 text-right font-semibold">Clicks</th>
              <th className="w-28 py-1 text-right font-semibold">Position</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-foreground/10">
            {list.map((m) => (
              <tr key={m.key}>
                <td className="truncate py-1.5 pr-2" title={m.key}>
                  {kind === "page" ? <PageLink url={m.key} /> : label(m.key)}
                </td>
                <td className="whitespace-nowrap py-1.5 pr-2 text-right tabular-nums">
                  {num(m.clicksBefore)} →{" "}
                  <span className="font-semibold">{num(m.clicksAfter)}</span>
                  {kind === "page" && (
                    <Leads page={m.key} clicks={m.clicksAfter - m.clicksBefore} change />
                  )}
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

function SplitLine({
  label,
  list,
  name,
}: {
  label: string;
  list: Split[];
  name: (s: string) => string;
}) {
  if (!list.length) return null;
  return (
    <li>
      <span className="font-semibold">{label}: </span>
      {list
        .map(
          (s) =>
            `${name(s.item)} ${num(s.before)} → ${num(s.after)} (${pct(change(s.before, s.after))})`,
        )
        .join(", ")}
      .
    </li>
  );
}

function Detail({ impact }: { impact: UpdateImpact }) {
  const nb = change(impact.nonBrand.before, impact.nonBrand.after);
  const b = change(impact.brand.before, impact.brand.after);
  const seasonal = seasonalChange(impact);
  const ao = impact.aiOverview;
  return (
    <div className="border-t border-foreground/10 bg-background px-5 py-5">
      <ul className="space-y-1.5 text-sm leading-6">
        {impact.lastYear !== undefined && (
          <li>
            <span className="font-semibold">Allowing for the season: </span>
            {seasonal === null
              ? "not yet possible. It needs the same weeks a year earlier, which the tool is now saving."
              : `clicks ${pct(seasonal)}. Over the same weeks a year earlier clicks went ${num(impact.lastYear!.before)} → ${num(impact.lastYear!.after)} (${pct(change(impact.lastYear!.before, impact.lastYear!.after))}), so that much of the change is the time of year.`}
          </li>
        )}
        <li>
          <span className="font-semibold">Brand and non brand: </span>
          non brand clicks {num(impact.nonBrand.before)} → {num(impact.nonBrand.after)} ({pct(nb)}),
          brand clicks {num(impact.brand.before)} → {num(impact.brand.after)} ({pct(b)}).
        </li>
        <SplitLine label="Devices" list={impact.devices ?? []} name={place} />
        <SplitLine label="Countries" list={impact.countries ?? []} name={place} />
        <li>
          <span className="font-semibold">Pages: </span>
          {num(impact.newPages)} page{impact.newPages === 1 ? "" : "s"} started showing in Google
          and {num(impact.lostPages)} stopped showing after the update.
        </li>
        {impact.competitors && impact.competitors.length > 0 && (
          <li>
            <span className="font-semibold">Was it just you? </span>
            On your tracked keywords:{" "}
            {impact.competitors
              .slice(0, 5)
              .map((c) => `${c.you ? "you" : c.domain} moved up on ${c.up} and down on ${c.down}`)
              .join("; ")}
            .
          </li>
        )}
        {ao && (
          <li>
            <span className="font-semibold">AI Overviews: </span>
            on {ao.keywords} tracked keyword{ao.keywords === 1 ? "" : "s"}, Google showed an AI
            Overview on {ao.withOverviewBefore} before and {ao.withOverviewAfter} after; it cited
            you on {ao.citedBefore} before and {ao.citedAfter} after.
          </li>
        )}
        <li>
          <span className="font-semibold">AI assistants: </span>
          {impact.ai
            ? `visits ${num(impact.ai.before)} → ${num(impact.ai.after)} (${pct(change(impact.ai.before, impact.ai.after))})${
                impact.ai.byAssistant.length
                  ? `: ${impact.ai.byAssistant
                      .slice(0, 5)
                      .map((a) => `${a.name} ${num(a.before)} → ${num(a.after)}`)
                      .join(", ")}`
                  : ""
              }. From Google Analytics.`
            : "connect Google Analytics to see visits from ChatGPT, Perplexity, Gemini and others before and after."}{" "}
          Google counts AI Overview and AI Mode impressions inside the impressions above and does
          not report them apart.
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
  locked,
  onUpgrade,
  print,
  dataFrom,
}: {
  u: Update;
  weeks: Point[];
  locked: boolean;
  onUpgrade: () => void;
  print: boolean;
  /** Set when the site's Search Console data starts after the days this update is compared with. */
  dataFrom: string | null;
}) {
  const [open, setOpen] = useState(false);
  const impact = u.impact?.impact ?? null;
  const v = impact ? verdictOf(impact) : null;
  const w = impact?.windows;
  const rollout = u.end
    ? `Rolled out ${date(u.begin, u.begin.slice(0, 4) !== u.end.slice(0, 4))} to ${date(u.end)}`
    : `Rolling out since ${date(u.begin)}`;
  const firstRead = u.daysToFinal - (UPDATE_WINDOW_DAYS - EARLY_READ_DAYS);
  return (
    <li
      id={`update-${u.id}`}
      className="scroll-mt-24 border border-foreground/15 bg-card break-inside-avoid"
    >
      <div className="grid gap-4 p-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_180px_minmax(0,1.4fr)] lg:items-center">
        <div className="min-w-0">
          <p className="inline-flex flex-wrap items-center gap-2 font-semibold">
            <span className={`h-2.5 w-2.5 shrink-0 ${BAND_DOT[u.kind]}`} aria-hidden />
            {u.title}
            {!u.end ? (
              <span
                className="border border-brand-orange/50 bg-brand-orange/10 px-2 py-0.5 text-xs font-bold uppercase text-brand-orange"
                title="Google is still rolling this update out. The numbers will change until it finishes."
              >
                Rolling out
              </span>
            ) : !w?.final ? (
              <span
                className="border border-foreground/25 px-2 py-0.5 text-xs font-bold uppercase text-muted-foreground"
                title={`Finished rolling out. The full ${UPDATE_WINDOW_DAYS} days after it are not in yet.`}
              >
                Still measuring
              </span>
            ) : null}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {KIND_LABEL[u.kind]} · {rollout}
          </p>
        </div>
        <div className="text-sm">
          {locked ? (
            <button
              type="button"
              onClick={onUpgrade}
              className="inline-flex items-center gap-1.5 font-semibold text-brand-orange hover:text-brand-ember"
            >
              <Lock size={14} /> See how you did on Starter
            </button>
          ) : w ? (
            <>
              <p className="text-muted-foreground tabular-nums">
                Before: {date(w.before.start, false)} to {date(w.before.end, false)}
                <span className="block">
                  After: {date(w.after.start, false)} to {date(w.after.end, false)}
                </span>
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
                {v === "no_data" ? "No data saved from before it, so it cannot be judged" : null}
                {v === "no_data" ? null : w.final ? "" : "So far: "}
                {v === "no_data"
                  ? null
                  : v === "gained"
                    ? w.final
                      ? "You gained clicks"
                      : "gaining clicks"
                    : v === "lost"
                      ? w.final
                        ? "You lost clicks"
                        : "losing clicks"
                      : w.final
                        ? "Clicks held steady"
                        : "clicks steady"}
              </p>
              {!w.final && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Early read: {w.days} of {UPDATE_WINDOW_DAYS} days. Full read in{" "}
                  {days(u.daysToFinal)}.
                </p>
              )}
            </>
          ) : (
            <p className="text-muted-foreground">
              {dataFrom
                ? `Your Search Console data for this site starts on ${date(dataFrom)}, after the days this update is compared with, so it cannot be measured.`
                : firstRead > 0
                  ? `First read in ${days(firstRead)}, once a week of data has settled.`
                  : "Measuring now. Refresh the page in a minute."}
            </p>
          )}
        </div>
        <div>
          {impact && !locked && (
            <Spark
              data={weeks}
              begin={u.begin}
              verdict={v === null || v === "no_data" ? "held" : v}
            />
          )}
        </div>
        <div className="space-y-1 text-sm">
          {impact && !locked && (
            <>
              {(
                [
                  ["Clicks", impact.before.clicks, impact.after.clicks, "count"],
                  ["Impressions", impact.before.impressions, impact.after.impressions, "count"],
                  ["CTR", impact.before.ctr, impact.after.ctr, "ctr"],
                  ["Avg position", impact.before.position, impact.after.position, "position"],
                ] as const
              ).map(([label, b, a, k]) => (
                <div key={label} className="grid grid-cols-[6.5rem_1fr] items-baseline gap-2">
                  <span className="text-muted-foreground">{label}</span>
                  <Delta before={b} after={a} kind={k} />
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      {impact && !locked && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-foreground/10 px-5 py-3">
            <p className="text-sm text-muted-foreground">{impactSentence(impact)}</p>
            <button
              type="button"
              onClick={() => setOpen((x) => !x)}
              aria-expanded={open}
              className="inline-flex items-center gap-1 text-sm font-semibold text-brand-orange hover:text-brand-ember print:hidden"
            >
              What moved <ChevronDown size={15} className={open ? "rotate-180" : ""} />
            </button>
          </div>
          {(open || print) && <Detail impact={impact} />}
        </>
      )}
    </li>
  );
}

// ---------- panel ----------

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
    <section className="mt-12 border-t border-foreground/10 pt-8 break-inside-avoid-page">
      <p className="text-xs font-bold uppercase text-brand-orange">{eyebrow}</p>
      <h3 className="mt-2 font-display text-2xl font-medium">{title}</h3>
      <p className="mt-2 text-base leading-7 text-muted-foreground">{intro}</p>
      {children}
    </section>
  );
}

export function UpdatesPanel({
  state,
  onUpgrade,
  onConnect,
}: {
  state: UpdatesTabState;
  onUpgrade: () => void;
  onConnect: () => void;
}) {
  const full = state.access === "full";
  const [months, setMonths] = useState<number>(full ? 12 : 6);
  const [weekly, setWeekly] = useState(true);
  const [on, setOn] = useState<Set<MetricKey>>(new Set(["clicks", "impressions"]));
  const [kinds, setKinds] = useState<Set<UpdateKind>>(new Set());
  const [year, setYear] = useState<string>("all");
  const [print, setPrint] = useState(false);
  const [cardsOpen, setCardsOpen] = useState(false);
  const all = state.updates?.updates ?? [];
  const lastDay = state.days[state.days.length - 1]?.date ?? new Date().toISOString().slice(0, 10);
  const from = useMemo(() => {
    const d = new Date(`${lastDay}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - months);
    return d.toISOString().slice(0, 10);
  }, [lastDay, months]);
  const shown = state.days.filter((d) => d.date >= from);
  // Under 8 weeks of data, weekly points are too few to read: draw days instead.
  const fewWeeks = weekly && points(shown, true).length < 8;
  const byWeek = weekly && !fewWeeks;
  const data = useMemo(() => points(shown, byWeek), [shown, byWeek]);
  const lastSettled = state.updates?.lastSettled ?? lastDay;
  /** The data start date, when it is after the days an update is compared with. */
  const noData = (u: Update): string | null => {
    if (u.impact || !state.archiveFrom) return null;
    const w = updateWindows(u.begin, lastSettled);
    return w && w.before.start < state.archiveFrom ? state.archiveFrom : null;
  };
  const allWeeks = useMemo(() => points(state.days, true), [state.days]);
  const typeOk = (u: Update) => kinds.size === 0 || kinds.has(u.kind);
  const bandUpdates = all.filter(typeOk);
  const profile = useMemo(
    () =>
      updateProfile(
        all.filter(typeOk).map((u) => ({ ...u, impact: u.impact?.impact ?? null })),
        allWeeks.map((p) => ({ start: p.start, clicks: p.clicks, impressions: p.impressions })),
        from,
        `Last ${months} months`,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, allWeeks, from, months, kinds],
  );
  const archiveMonths = state.archiveFrom
    ? (Date.parse(lastDay) - Date.parse(state.archiveFrom)) / (30.4 * 86_400_000)
    : 0;
  const years = [...new Set(all.map((u) => u.begin.slice(0, 4)))];
  const cards = all.filter((u) => typeOk(u) && (year === "all" || u.begin.startsWith(year)));
  const site = state.siteUrl?.replace(/^https?:\/\//, "").replace(/\/$/, "") ?? "my site";
  const kindsPresent = [...new Set(all.map((u) => u.kind))];

  function jump(id: string) {
    setYear("all");
    setCardsOpen(true);
    requestAnimationFrame(() =>
      document
        .getElementById(`update-${id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }
  function toggle(key: MetricKey) {
    setOn((s) => {
      const next = new Set(s);
      if (next.has(key)) {
        if (next.size > 1) next.delete(key);
      } else next.add(key);
      return next;
    });
  }
  function report() {
    setPrint(true);
    setTimeout(() => {
      window.print();
      setPrint(false);
    }, 150);
  }

  const chip = (active: boolean) =>
    `border px-3 py-1.5 text-sm font-semibold ${active ? "border-foreground bg-foreground text-background" : "border-foreground/25 hover:border-foreground/60"}`;
  const cta =
    "mt-6 inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-brand-ember";

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10 print:mt-0 print:border-0 print:p-0">
      <PrintHeader title="Google updates report" subtitle={site} />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase text-brand-orange">Google updates</p>
          <h2 className="mt-3 font-display text-3xl font-medium">
            How Google&apos;s updates have treated you
          </h2>
          <p className="mt-3 text-lg leading-8 text-muted-foreground">
            Your clicks over time with every Google update shaded where it rolled out, what the
            updates add up to for your site, and each update in detail.
          </p>
        </div>
        {state.connected && (
          <button
            type="button"
            onClick={state.report ? report : onUpgrade}
            className="inline-flex items-center gap-2 border border-foreground/25 px-4 py-2 text-sm font-semibold hover:border-foreground/60 print:hidden"
          >
            {state.report ? <Printer size={15} /> : <Lock size={15} />} Client report (PDF)
            {!state.report && <span className="text-xs text-muted-foreground">Pro</span>}
          </button>
        )}
      </div>

      {!state.connected ? (
        <button type="button" onClick={onConnect} className={cta}>
          Connect Search Console to see your history <ArrowRight size={16} />
        </button>
      ) : (
        <>
          {/* ---------- graph ---------- */}
          <div className="mt-8 flex flex-wrap items-center gap-2 print:hidden">
            {METRICS.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => toggle(m.key)}
                aria-pressed={on.has(m.key)}
                className={`inline-flex items-center gap-2 border px-3 py-1.5 text-sm font-semibold ${
                  on.has(m.key)
                    ? "border-foreground/60"
                    : "border-foreground/15 text-muted-foreground"
                }`}
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full ${on.has(m.key) ? m.chip : "bg-foreground/15"}`}
                />
                {m.label}
              </button>
            ))}
            <span className="mx-1 h-6 border-l border-foreground/15" aria-hidden />
            <button
              type="button"
              onClick={() => setWeekly(false)}
              className={chip(!weekly)}
              aria-pressed={!weekly}
            >
              Daily
            </button>
            <button
              type="button"
              onClick={() => setWeekly(true)}
              className={chip(weekly)}
              aria-pressed={weekly}
            >
              Weekly
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 print:hidden">
            {RANGES.map((r) => {
              const allowed = full ? r <= (state.maxMonths ?? Infinity) : r <= 6;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => (allowed ? setMonths(r) : onUpgrade())}
                  aria-pressed={months === r}
                  className={chip(months === r)}
                  title={
                    allowed && r > archiveMonths + 1
                      ? `${Math.max(1, Math.round(archiveMonths))} month${Math.max(1, Math.round(archiveMonths)) === 1 ? "" : "s"} saved so far; this fills in as the tool keeps saving`
                      : undefined
                  }
                >
                  {!allowed && <Lock size={12} className="mr-1 inline" />}
                  {r} months
                </button>
              );
            })}
            {kindsPresent.length > 1 && (
              <>
                <span className="mx-1 h-6 border-l border-foreground/15" aria-hidden />
                {kindsPresent.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() =>
                      setKinds((s) => {
                        const next = new Set(s);
                        if (next.has(k)) next.delete(k);
                        else next.add(k);
                        return next;
                      })
                    }
                    aria-pressed={kinds.has(k)}
                    className={`inline-flex items-center gap-1.5 ${chip(kinds.has(k))}`}
                  >
                    <span className={`h-2.5 w-2.5 ${BAND_DOT[k]}`} aria-hidden />
                    {KIND_LABEL[k].replace(" update", "")}
                  </button>
                ))}
              </>
            )}
          </div>
          {state.loading && !state.days.length ? (
            <p className="mt-6 border border-foreground/15 bg-background px-4 py-3 text-base">
              Saving your Search Console history for the first time. Refresh the page in a minute.
            </p>
          ) : (
            <>
              <Graph
                data={data}
                on={on}
                updates={bandUpdates}
                notes={state.notes}
                weekly={byWeek}
                onBand={jump}
              />
              <p className="text-xs leading-5 text-muted-foreground">
                Each line has its own scale so they can be compared; hover for the numbers. Position
                is drawn upside down, so up is better.{" "}
                {months > archiveMonths + 1 &&
                  state.archiveFrom &&
                  `Search Console has data for this site from ${date(state.archiveFrom)}, so that is all the graph can show. The tool saves your data every day, so longer views fill in over time.`}
                {fewWeeks && " Shown by day until there are 8 weeks of data."}
              </p>
              {full && <Notes notes={state.notes} />}
            </>
          )}

          {/* ---------- profile ---------- */}
          <Section
            eyebrow="Your update profile"
            title={`What Google's updates add up to, last ${months} months`}
            intro="Your record across every update in the period, which kinds help or hurt you and what to check, the sections and pages that keep reacting, and how long you took to recover."
          >
            {full ? (
              <Profile profile={profile} site={site} months={months} />
            ) : (
              <div className="relative mt-6">
                <div className="pointer-events-none select-none space-y-3 blur-sm" aria-hidden>
                  <div className="h-20 border border-foreground/15 bg-background" />
                  <div className="h-28 border border-foreground/15 bg-background" />
                </div>
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                  {state.teaser && (
                    <p className="font-display text-xl font-medium">{state.teaser}</p>
                  )}
                  <button type="button" onClick={onUpgrade} className={cta}>
                    See your full update profile on Starter <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </Section>

          {/* ---------- cards ---------- */}
          <Section
            eyebrow="Every update"
            title="How you did in each one"
            intro={`Each update compares the ${UPDATE_WINDOW_DAYS} days after it started with the ${UPDATE_WINDOW_DAYS} days up to its start. Gained or lost means clicks moved 5% or more. Open What moved for the pages and searches behind it.`}
          >
            {years.length > 1 && (
              <div className="mt-5 flex flex-wrap gap-2 print:hidden">
                {["all", ...years].map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => setYear(y)}
                    aria-pressed={year === y}
                    className={chip(year === y)}
                  >
                    {y === "all" ? "All years" : y}
                  </button>
                ))}
              </div>
            )}
            {cards.length === 0 ? (
              <p className="mt-6 border border-foreground/15 bg-background px-4 py-3 text-base">
                Google&apos;s update list is loading. Refresh the page in a minute.
              </p>
            ) : (
              <ul className="mt-6 space-y-3">
                {cards.slice(0, cardsOpen || print ? cards.length : 3).map((u) => (
                  <UpdateCard
                    key={u.id}
                    u={u}
                    weeks={allWeeks}
                    locked={
                      !full &&
                      !u.impact &&
                      Boolean(u.daysToFinal < UPDATE_WINDOW_DAYS - EARLY_READ_DAYS)
                    }
                    onUpgrade={onUpgrade}
                    print={print}
                    dataFrom={noData(u)}
                  />
                ))}
              </ul>
            )}
            {cards.length > 3 && (
              <ShowMore
                open={cardsOpen}
                onToggle={() => setCardsOpen((v) => !v)}
                more={cards.length - 3}
                noun="update"
              />
            )}
          </Section>

          {/* ---------- pages at risk ---------- */}
          {full && (
            <Section
              eyebrow="Pages at risk"
              title="Pages that lost clicks in two or more updates"
              intro={`In the last ${months} months. Pages Google keeps marking down are the ones to refresh first; each has a ready question for your assistant.`}
            >
              <PagesAtRisk profile={profile} site={site} />
            </Section>
          )}
        </>
      )}
      <PrintFooter />
    </section>
  );
}
