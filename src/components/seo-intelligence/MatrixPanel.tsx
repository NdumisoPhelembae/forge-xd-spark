// Competitor Keyword Matrix (ForgeXD Competitor Keyword Matrix). Weekly
// positions for you and up to 3 competitors, gap type, priority and strategy,
// with saved history so any week can be compared with months before.
import { fmtDate, fmtNum } from "../../lib/format";
import { useRouter } from "@tanstack/react-router";
import { FeatureTags } from "./FeatureTags";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Download,
  History,
  Loader2,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { matrixVisibility } from "../../lib/seo-insights";
import {
  COUNTRIES,
  GAP_TYPES,
  INTENTS,
  STRATEGY,
  MEANING,
  gapExplained,
  matrixCsv,
  movement,
  positionBand,
  type Device,
  type GapType,
  type MatrixRow,
  type Priority,
} from "../../lib/matrix";
import { LastCheckNote } from "./LastCheckNote";
import { MatrixIdeas } from "./MatrixIdeas";
import {
  addMatrixKeywords,
  getKeywordSerp,
  getKeywordHistory,
  getMatrixState,
  refreshMatrixKeyword,
  removeMatrixKeyword,
  saveMatrixSettings,
  setMatrixIntent,
  suggestMatrixCompetitors,
} from "../../lib/matrix-api";
import type { MatrixState } from "../../lib/server/matrix.server";
import { downloadCsv, fileSafe } from "../../lib/csv";
import { Callout, ErrorMessage } from "./Patterns";

const INPUT =
  "w-full border border-foreground/20 bg-background px-3 py-2.5 text-base outline-none focus:border-brand-orange";
const PRIMARY =
  "inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";
const SECONDARY =
  "inline-flex items-center gap-2 border border-foreground/25 px-4 py-2.5 text-sm font-semibold transition-colors hover:border-foreground disabled:opacity-60";

const GAP_STYLE: Record<GapType, string> = {
  Dominated: "border-brand-orange bg-brand-orange text-primary-foreground",
  Untapped: "border-brand-olive text-brand-olive",
  Defend: "border-brand-olive bg-brand-olive text-primary-foreground",
  Contest: "border-foreground/40 text-foreground",
};
const PRIORITY_RANK: Record<Priority, number> = { High: 0, Mid: 1, Low: 2 };

function Tag({ children, style }: { children: ReactNode; style: string }) {
  return (
    <span className={`t-label inline-block whitespace-nowrap border px-2 py-0.5 ${style}`}>
      {children}
    </span>
  );
}

/** Position colour: green in the top 3, amber on page one (4 to 10), red past it or absent. */
function Rank({ value, top }: { value: number | null; top: number | null }) {
  const band = positionBand(value);
  return (
    <span
      className={`inline-flex items-center gap-1.5 ${value === null ? "text-muted-foreground" : "font-semibold"}`}
      title={BAND_LABEL[band]}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${BAND_DOT[band]}`} aria-hidden />
      {value === null ? `Not in top ${top || 20}` : value}
    </span>
  );
}

const BAND_DOT = { top3: "bg-brand-olive", page1: "bg-amber-500", beyond: "bg-brand-orange" };
const BAND_LABEL = {
  top3: "Top 3: most of the clicks",
  page1: "Page one, positions 4 to 10",
  beyond: "Past page one, or not ranking",
};

function Move({ now, before }: { now: number | null; before: number | null | undefined }) {
  if (before === undefined) return null;
  const m = movement(now, before);
  if (m === null || m === 0)
    return <span className="ml-1 text-sm text-muted-foreground">no change</span>;
  return m > 0 ? (
    <span className="ml-1 inline-flex items-center text-sm font-semibold text-brand-olive">
      <ArrowUp size={12} />
      {before === null ? "new" : m}
    </span>
  ) : (
    <span className="ml-1 inline-flex items-center text-sm font-semibold text-brand-orange">
      <ArrowDown size={12} />
      {now === null ? "out" : -m}
    </span>
  );
}

type Point = {
  on: string;
  you: number | null;
  competitors: Array<{ domain: string; rank: number | null }>;
};

function HistoryChart({ points, domains }: { points: Point[]; domains: string[] }) {
  if (points.length < 2)
    return (
      <p className="text-sm text-muted-foreground">
        History builds up week by week. Check back after the next weekly refresh.
      </p>
    );
  const W = 640;
  const H = 180;
  const pad = 28;
  const y = (r: number | null) => pad + (((r ?? 21) - 1) / 20) * (H - pad * 2);
  const x = (i: number) => pad + (i / (points.length - 1)) * (W - pad * 2);
  const series = [
    { name: "You", color: "var(--color-brand-orange)", values: points.map((p) => p.you) },
    ...domains.map((d, i) => ({
      name: d,
      color: ["var(--color-foreground)", "var(--color-brand-olive)", "#8a8a8a"][i] ?? "#8a8a8a",
      values: points.map((p) => p.competitors.find((c) => c.domain === d)?.rank ?? null),
    })),
  ];
  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full max-w-3xl"
        role="img"
        aria-label="Position history"
      >
        {[1, 5, 10, 20].map((r) => (
          <g key={r}>
            <line
              x1={pad}
              x2={W - pad}
              y1={y(r)}
              y2={y(r)}
              stroke="currentColor"
              strokeOpacity="0.1"
            />
            <text x={4} y={y(r) + 4} fontSize="10" fill="currentColor" opacity="0.6">
              {r}
            </text>
          </g>
        ))}
        {series.map((s) => (
          <polyline
            key={s.name}
            fill="none"
            stroke={s.color}
            strokeWidth={s.name === "You" ? 2.5 : 1.5}
            points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
          />
        ))}
        <text x={pad} y={H - 6} fontSize="10" fill="currentColor" opacity="0.6">
          {points[0]!.on}
        </text>
        <text
          x={W - pad}
          y={H - 6}
          fontSize="10"
          textAnchor="end"
          fill="currentColor"
          opacity="0.6"
        >
          {points[points.length - 1]!.on}
        </text>
      </svg>
      <p className="mt-1 flex flex-wrap gap-4 text-sm text-muted-foreground">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4" style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
        <span>Lower line is better; the bottom edge means not in the top 20.</span>
      </p>
    </div>
  );
}

type SerpView = {
  fetchedAt: string;
  items: Array<{ rank: number; domain: string; url: string; title: string }>;
  info: { organic: number; types: string[]; seResults: number | null } | null;
};

function SerpList({
  serp,
  you,
  domains,
}: {
  serp: SerpView | null;
  you: string;
  domains: string[];
}) {
  if (!serp)
    return <p className="text-sm text-muted-foreground">No stored results for this search yet.</p>;
  const host = (d: string) =>
    d
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0]!;
  const mine = host(you);
  const theirs = domains.map(host);
  const owner = (d: string) => {
    const h = host(d);
    if (h === mine || h.endsWith(`.${mine}`)) return "you";
    const i = theirs.findIndex((t) => h === t || h.endsWith(`.${t}`));
    return i >= 0 ? String.fromCharCode(65 + i) : null;
  };
  return (
    <div>
      <p className="t-label text-muted-foreground">Top 20 checked {fmtDate(serp.fetchedAt)}</p>
      {serp.items.length === 0 ? (
        <p className="mt-2 text-sm text-brand-orange">
          The search came back with no organic results
          {serp.info?.types.length ? ` (it returned: ${serp.info.types.join(", ")})` : ""}. It is
          checked again tomorrow.
        </p>
      ) : (
        <ol className="mt-2 max-h-72 space-y-1 overflow-y-auto text-sm">
          {serp.items.map((i) => {
            const who = owner(i.domain);
            return (
              <li key={`${i.rank}-${i.url}`} className={`flex gap-2 ${who ? "font-semibold" : ""}`}>
                <span className="w-6 shrink-0 text-right text-muted-foreground">{i.rank}</span>
                <a
                  href={i.url}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate hover:text-brand-orange"
                  title={i.title}
                >
                  {i.domain}
                </a>
                {who && <span className="text-brand-orange">{who === "you" ? "You" : who}</span>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function Setup({
  state,
  busy,
  onSave,
  onCancel,
}: {
  state: MatrixState;
  busy: boolean;
  onSave: (v: {
    location: number;
    device: Device;
    competitors: string[];
    extraLocations: number[];
  }) => void;
  onCancel: (() => void) | null;
}) {
  const [location, setLocation] = useState(
    state.settings?.location ?? state.suggestedLocation ?? COUNTRIES[0].code,
  );
  const [device, setDevice] = useState<Device>(state.settings?.device ?? "mobile");
  const [extras, setExtras] = useState<number[]>(state.settings?.extraLocations ?? []);
  const keywordCount = state.rows.length;
  const [competitors, setCompetitors] = useState<string[]>(() => {
    const list = [...(state.settings?.competitors ?? [])];
    while (list.length < state.limits.competitors) list.push("");
    return list;
  });
  const [found, setFound] = useState<Array<{
    domain: string;
    shared: number;
    avgPosition: number | null;
  }> | null>(null);
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const addCompetitor = (d: string) => {
    const i = competitors.findIndex((c) => !c.trim());
    if (i >= 0 && !competitors.includes(d))
      setCompetitors(competitors.map((c, j) => (j === i ? d : c)));
  };
  return (
    <div className="mt-8 border border-foreground/15 bg-background p-5 md:p-6">
      <p className="t-sub">Where you compete, and against whom</p>
      <div className="mt-5 grid gap-5 md:grid-cols-[1fr_1fr]">
        <label className="block">
          <span className="text-sm font-semibold">Country</span>
          <select
            value={location}
            onChange={(e) => setLocation(Number(e.target.value))}
            className={`mt-2 ${INPUT}`}
          >
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend className="text-sm font-semibold">Device</legend>
          <div className="mt-2 flex gap-3">
            {(["mobile", "desktop"] as const).map((d) => (
              <label
                key={d}
                className={`flex cursor-pointer items-center gap-2 border px-4 py-2.5 text-base ${device === d ? "border-brand-orange" : "border-foreground/15"}`}
              >
                <input
                  type="radio"
                  name="device"
                  checked={device === d}
                  onChange={() => setDevice(d)}
                />
                {d === "mobile" ? "Mobile" : "Desktop"}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="mt-5">
        <p className="text-sm font-semibold">
          More countries{" "}
          <span className="font-normal text-muted-foreground">
            {state.extraCountries
              ? `(up to ${state.extraCountries} beside your main one)`
              : "(on Pro and Agency)"}
          </span>
        </p>
        {state.extraCountries > 0 ? (
          <>
            <div className="mt-2 flex flex-wrap gap-2">
              {extras.map((code) => (
                <span
                  key={code}
                  className="inline-flex items-center gap-2 border border-foreground/15 px-3 py-1.5 text-sm"
                >
                  {COUNTRIES.find((c) => c.code === code)?.name}
                  <button
                    type="button"
                    aria-label={`Stop tracking ${COUNTRIES.find((c) => c.code === code)?.name}`}
                    onClick={() => setExtras(extras.filter((x) => x !== code))}
                    className="font-semibold text-muted-foreground hover:text-foreground"
                  >
                    ×
                  </button>
                </span>
              ))}
              {extras.length < state.extraCountries && (
                <select
                  aria-label="Add a country"
                  value=""
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v && !extras.includes(v)) setExtras([...extras, v]);
                  }}
                  className={`${INPUT} w-auto`}
                >
                  <option value="">Add a country</option>
                  {COUNTRIES.filter((c) => c.code !== location && !extras.includes(c.code)).map(
                    (c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ),
                  )}
                </select>
              )}
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Each keyword counts once per country.
              {keywordCount > 0 &&
                ` Your ${keywordCount} keyword${keywordCount === 1 ? "" : "s"} would use ${keywordCount * (1 + extras.length)} of your allowance.`}
            </p>
          </>
        ) : null}
      </div>
      <div className="mt-5">
        <p className="text-sm font-semibold">Competitors (up to {state.limits.competitors})</p>
        <div className="mt-2 grid gap-3 md:grid-cols-3">
          {competitors.map((c, i) => (
            <input
              key={i}
              aria-label={`Competitor ${i + 1}`}
              value={c}
              placeholder="competitor.com"
              onChange={(e) =>
                setCompetitors(competitors.map((x, j) => (j === i ? e.target.value : x)))
              }
              className={INPUT}
            />
          ))}
        </div>
        {state.settings && (
          <button
            type="button"
            disabled={finding}
            onClick={async () => {
              setFinding(true);
              setError(null);
              const r = await suggestMatrixCompetitors().catch(() => null);
              setFinding(false);
              if (!r) setError("Something went wrong. Please try again.");
              else if (!r.ok) setError(r.error);
              else setFound(r.found);
            }}
            className="mt-3 text-sm font-semibold text-brand-orange underline underline-offset-4"
          >
            {finding
              ? "Finding the sites you share searches with…"
              : "Suggest competitors from your rankings"}
          </button>
        )}
        {found && (
          <ul className="mt-3 divide-y divide-foreground/10 border border-foreground/15 text-sm">
            {found.length === 0 && (
              <li className="p-3 text-muted-foreground">
                No clear competitors found yet in this country.
              </li>
            )}
            {found.map((f) => (
              <li key={f.domain} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <span>
                  <span className="font-semibold">{f.domain}</span>{" "}
                  <span className="text-muted-foreground">
                    · {f.shared} shared searches
                    {f.avgPosition !== null && ` · average position ${f.avgPosition}`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => addCompetitor(f.domain)}
                  className="font-semibold text-brand-orange"
                >
                  Add
                </button>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="mt-2 text-sm text-brand-orange">{error}</p>}
      </div>
      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            onSave({
              location,
              device,
              competitors: competitors.map((c) => c.trim()).filter(Boolean),
              extraLocations: extras.filter((x) => x !== location),
            })
          }
          className={PRIMARY}
        >
          {busy && <Loader2 size={16} className="animate-spin" />} Save
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-3 text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

export function MatrixPanel({
  state: initial,
  onUpgrade,
}: {
  state: MatrixState;
  onUpgrade: () => void;
}) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(!initial.settings);
  const [keywords, setKeywords] = useState("");
  const [gapFilter, setGapFilter] = useState<GapType | "All">("All");
  const [openHistory, setOpenHistory] = useState<number | null>(null);
  const [history, setHistory] = useState<Record<number, Point[]>>({});
  const [serps, setSerps] = useState<Record<number, SerpView | null>>({});

  useEffect(() => setState(initial), [initial]);

  const reload = async (months = state.compare.months, country = state.viewing) => {
    const next = await getMatrixState({ data: { months, country } }).catch(() => null);
    if (next) {
      setState(next);
      if (country !== state.viewing) {
        setHistory({});
        setSerps({});
        setOpenHistory(null);
      }
    }
  };

  const waiting = state.waiting;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void reload(), 30_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  const act = async <T extends { ok: boolean; error?: string }>(
    key: string,
    task: () => Promise<T>,
  ) => {
    setBusy(key);
    setError(null);
    try {
      const r = await task();
      if (!r.ok) {
        setError(r.error ?? "Something went wrong.");
        return null;
      }
      await reload();
      await router.invalidate();
      return r;
    } catch {
      setError("Something went wrong. Please try again.");
      return null;
    } finally {
      setBusy(null);
    }
  };

  const sorted = useMemo(
    () =>
      [...state.rows]
        .filter((r) => gapFilter === "All" || r.gap === gapFilter)
        .sort(
          (a, b) =>
            (a.priority ? PRIORITY_RANK[a.priority] : 3) -
              (b.priority ? PRIORITY_RANK[b.priority] : 3) || (b.volume ?? -1) - (a.volume ?? -1),
        ),
    [state.rows, gapFilter],
  );
  const counts = Object.fromEntries(
    GAP_TYPES.map((g) => [g, state.rows.filter((r) => r.gap === g).length]),
  ) as Record<GapType, number>;
  const compared = state.rows.filter((r) => r.before);
  const up = compared.filter((r) => (movement(r.you, r.before!.you) ?? 0) > 0).length;
  const down = compared.filter((r) => (movement(r.you, r.before!.you) ?? 0) < 0).length;

  const shell = (children: ReactNode) => (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">{children}</section>
  );

  if (!state.available)
    return shell(
      <>
        <p className="t-label text-brand-orange">Competitor Keyword Matrix</p>
        <h2 className="t-page mt-4">Where competitors beat you, and where nobody is winning yet</h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Weekly positions for your keywords against up to 3 competitors, each labelled Dominated,
          Untapped, Defend or Contest with a priority and a strategy, and saved so you can see how
          you have moved over the months.
        </p>
        <button type="button" onClick={onUpgrade} className={`mt-6 ${PRIMARY} py-4`}>
          See Pro <ArrowRight size={16} />
        </button>
      </>,
    );
  if (!state.siteUrl)
    return shell(<p className="text-lg">Add a site above to start the matrix.</p>);
  if (!state.configured)
    return shell(
      <p className="text-lg">Competitor data is being set up. Please check back soon.</p>,
    );

  const comps = state.settings?.competitors ?? [];

  return shell(
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="t-label text-brand-orange">Competitor Keyword Matrix</p>
          <h2 className="t-page mt-4">{state.siteUrl} against its competitors</h2>
          {state.settings && !editing && (
            <p className="mt-2 text-base text-muted-foreground">
              {[state.settings.location, ...state.settings.extraLocations]
                .map((code) => COUNTRIES.find((c) => c.code === code)?.name)
                .join(", ")}{" "}
              · {state.settings.device === "mobile" ? "Mobile" : "Desktop"} · top 20 results,
              checked weekly · {comps.length ? comps.join(", ") : "no competitors yet"} ·{" "}
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="font-semibold text-brand-orange underline underline-offset-4"
              >
                Change
              </button>
            </p>
          )}
        </div>
        {state.rows.length > 0 && (
          <button
            type="button"
            onClick={() => {
              const csv = matrixCsv(sorted, comps);
              downloadCsv(
                `competitor-matrix-${fileSafe(state.siteUrl ?? "site")}.csv`,
                csv.header,
                csv.rows,
              );
            }}
            className={SECONDARY}
          >
            <Download size={16} /> Export CSV
          </button>
        )}
      </div>

      {editing && (
        <Setup
          state={state}
          busy={busy === "settings"}
          onCancel={state.settings ? () => setEditing(false) : null}
          onSave={async (v) => {
            if (await act("settings", () => saveMatrixSettings({ data: v }))) setEditing(false);
          }}
        />
      )}

      {error && <ErrorMessage className="mt-6">{error}</ErrorMessage>}
      {notice && (
        <Callout kind="note" className="mt-6">
          {notice}
        </Callout>
      )}

      {state.settings && (
        <form
          className="mt-8"
          onSubmit={async (e) => {
            e.preventDefault();
            const list = keywords
              .split(/\n|,/)
              .map((k) => k.trim())
              .filter(Boolean);
            if (!list.length) return;
            const r = await act("add", () => addMatrixKeywords({ data: { keywords: list } }));
            if (r && "added" in r) {
              setKeywords("");
              setNotice(
                `${r.added} keyword${r.added === 1 ? "" : "s"} added. Positions usually arrive within a few minutes; search volume and CPC within a day.`,
              );
            }
          }}
        >
          <label className="block">
            <span className="text-sm font-semibold">Add keywords</span>
            <span className="mt-0.5 block text-sm text-muted-foreground">
              One per line. {state.rows.length} of {state.limits.keywords} used for this site.
            </span>
            <textarea
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              rows={3}
              placeholder={"best forex broker south africa\nprop firm challenge"}
              className={`mt-2 ${INPUT}`}
            />
          </label>
          <button
            type="submit"
            disabled={busy === "add" || !keywords.trim()}
            className={`mt-3 ${SECONDARY}`}
          >
            {busy === "add" ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}{" "}
            Add keywords
          </button>
        </form>
      )}

      {state.settings && state.rows.length === 0 && (
        <MatrixIdeas
          competitors={comps}
          room={state.limits.keywords}
          onTrack={async (list) =>
            Boolean(await act("add", () => addMatrixKeywords({ data: { keywords: list } })))
          }
        />
      )}
      <LastCheckNote check={state.lastCheck} />
      {state.waiting > 0 && (
        <p
          className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"
          aria-live="polite"
        >
          <Loader2 size={14} className="animate-spin" /> Waiting for results on {state.waiting}{" "}
          keyword
          {state.waiting === 1 ? "" : "s"}. This page updates on its own.
        </p>
      )}

      {state.rows.length > 0 && (
        <>
          {state.settings && state.settings.extraLocations.length > 0 && (
            <div className="mt-8 flex flex-wrap gap-2" role="group" aria-label="Country shown">
              {[state.settings.location, ...state.settings.extraLocations].map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={state.viewing === code}
                  disabled={busy === "country"}
                  onClick={async () => {
                    if (code === state.viewing) return;
                    setBusy("country");
                    await reload(state.compare.months, code);
                    setBusy(null);
                  }}
                  className={`border px-4 py-2 text-sm font-semibold ${state.viewing === code ? "border-brand-orange text-foreground" : "border-foreground/15 text-muted-foreground hover:text-foreground"}`}
                >
                  {COUNTRIES.find((c) => c.code === code)?.name}
                </button>
              ))}
            </div>
          )}
          {(() => {
            const vis = matrixVisibility(state.rows, comps);
            if (!vis) return null;
            const bars = [
              { name: `${state.siteUrl ?? "You"} (you)`, pct: vis.you, you: true },
              ...vis.competitors.map((c) => ({ name: c.domain, pct: c.pct, you: false })),
            ].sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
            return (
              <div className="mt-8 border border-foreground/15 bg-card p-5">
                <p className="t-label text-muted-foreground">Visibility</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  The share of clicks each site's positions earn on these keywords, based on the
                  click rate at each position. 100% means first for every keyword.
                </p>
                <ul className="mt-4 space-y-3">
                  {bars.map((b) => (
                    <li
                      key={b.name}
                      className="grid grid-cols-[minmax(0,220px)_1fr_64px] items-center gap-3"
                    >
                      <span className={`truncate text-sm ${b.you ? "font-semibold" : ""}`}>
                        {b.name}
                      </span>
                      <span className="h-2 bg-foreground/10">
                        <span
                          className={`block h-2 ${b.you ? "bg-brand-orange" : "bg-foreground/40"}`}
                          style={{ width: `${Math.min(100, b.pct ?? 0)}%` }}
                        />
                      </span>
                      <span className="text-right text-sm tabular-nums">
                        {b.pct === null ? "None" : `${b.pct}%`}
                      </span>
                    </li>
                  ))}
                </ul>
                {vis.competitors.length > 0 && (
                  <HeadToHead
                    rows={state.rows}
                    competitors={comps}
                    you={vis.you}
                    theirs={vis.competitors.map((c) => c.pct)}
                    siteUrl={state.siteUrl}
                  />
                )}
              </div>
            );
          })()}
          <div className="mt-8 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-2 lg:grid-cols-4">
            {GAP_TYPES.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGapFilter(gapFilter === g ? "All" : g)}
                className={`bg-card p-5 text-left ${gapFilter === g ? "outline outline-2 outline-brand-orange" : ""}`}
              >
                <Tag style={GAP_STYLE[g]}>{g}</Tag>
                <p className="t-number mt-3">{counts[g]}</p>
                <p className="mt-1 text-sm font-semibold">{MEANING[g]}</p>
                <p className="mt-1 text-sm text-muted-foreground">{STRATEGY[g].strategy}</p>
              </button>
            ))}
          </div>

          {state.compare.options.length > 0 && (
            <div className="mt-6 flex flex-wrap items-center gap-3 text-sm">
              <History size={16} />
              <span className="font-semibold">Compare with</span>
              <select
                aria-label="Compare with"
                value={state.compare.months}
                onChange={(e) => void reload(Number(e.target.value))}
                className="border border-foreground/20 bg-background px-2 py-1.5"
              >
                {state.compare.options.map((m) => (
                  <option key={m} value={m}>
                    {m} month{m === 1 ? "" : "s"} ago
                  </option>
                ))}
              </select>
              <span className="text-muted-foreground">
                {compared.length
                  ? `${up} up, ${down} down, ${compared.length - up - down} unchanged across ${compared.length} keyword${compared.length === 1 ? "" : "s"} with history that far back.`
                  : "No saved positions that far back yet. History builds up from your first week."}
              </span>
            </div>
          )}

          <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
            {(["top3", "page1", "beyond"] as const).map((b) => (
              <span key={b} className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${BAND_DOT[b]}`} aria-hidden />
                {BAND_LABEL[b]}
              </span>
            ))}
          </p>
          <div className="mt-3 overflow-x-auto border border-foreground/15">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="t-label bg-background text-muted-foreground">
                <tr>
                  <th className="px-3 py-3">Keyword</th>
                  <th className="px-3 py-3">You</th>
                  {comps.map((c, i) => (
                    <th key={c} className="px-3 py-3" title={c}>
                      {String.fromCharCode(65 + i)}: {c}
                    </th>
                  ))}
                  <th className="px-3 py-3 text-right">Volume</th>
                  <th className="px-3 py-3 text-right">CPC</th>
                  <th className="px-3 py-3">Intent</th>
                  <th className="px-3 py-3">Gap</th>
                  <th className="px-3 py-3">Priority</th>
                  <th className="px-3 py-3" aria-label="Actions" />
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/10">
                {sorted.map((r: MatrixRow) => (
                  <Fragment key={r.keywordId}>
                    <tr className="align-top">
                      <td className="px-3 py-3">
                        <p className="font-semibold">{r.keyword}</p>
                        <FeatureTags
                          features={r.features}
                          site={state.siteUrl ?? ""}
                          competitors={comps}
                        />
                        {r.gap && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            {gapExplained(r, comps)?.detail}
                          </p>
                        )}
                        {r.yourUrl && (
                          <a
                            href={r.yourUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 block max-w-xs truncate text-sm text-muted-foreground hover:text-brand-orange"
                          >
                            {r.yourUrl}
                          </a>
                        )}
                        {!r.checkedOn && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            Waiting for the first check
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {r.checkedOn && <Rank value={r.you} top={r.checkedTop} />}
                        {r.checkedOn && (
                          <Move now={r.you} before={r.before ? r.before.you : undefined} />
                        )}
                      </td>
                      {comps.map((c, i) => (
                        <td key={c} className="whitespace-nowrap px-3 py-3">
                          {r.checkedOn && (
                            <Rank value={r.competitors[i] ?? null} top={r.checkedTop} />
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-3 text-right">
                        {r.volume !== null && r.volume !== undefined ? fmtNum(r.volume) : "…"}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {r.cpc !== null ? (
                          `$${r.cpc.toFixed(2)}`
                        ) : r.volume !== null ? (
                          <span
                            className="text-muted-foreground"
                            title="Nobody bids on this search in Google Ads"
                          >
                            None
                          </span>
                        ) : (
                          "…"
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <select
                          aria-label={`Intent of ${r.keyword}`}
                          value={r.intent}
                          onChange={(e) =>
                            act(`intent-${r.keywordId}`, () =>
                              setMatrixIntent({
                                data: { id: r.keywordId, intent: e.target.value },
                              }),
                            )
                          }
                          className="border border-foreground/20 bg-background px-2 py-1 text-sm"
                        >
                          {INTENTS.map((i) => (
                            <option key={i} value={i}>
                              {i}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-3">
                        {r.gap && (
                          <span title={MEANING[r.gap]} className="whitespace-nowrap">
                            <Tag style={GAP_STYLE[r.gap]}>{gapExplained(r, comps)?.badge}</Tag>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-semibold">{r.priority ?? ""}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right">
                        <span className="inline-flex gap-3">
                          <button
                            type="button"
                            aria-label={`History of ${r.keyword}`}
                            onClick={async () => {
                              if (openHistory === r.keywordId) return setOpenHistory(null);
                              setOpenHistory(r.keywordId);
                              if (!history[r.keywordId]) {
                                const [h, sp] = await Promise.all([
                                  getKeywordHistory({
                                    data: { id: r.keywordId, country: state.viewing },
                                  }).catch(() => null),
                                  getKeywordSerp({
                                    data: { id: r.keywordId, country: state.viewing },
                                  }).catch(() => null),
                                ]);
                                if (h?.ok) setHistory((x) => ({ ...x, [r.keywordId]: h.history }));
                                if (sp?.ok)
                                  setSerps((x) => ({
                                    ...x,
                                    [r.keywordId]: sp.serp as SerpView | null,
                                  }));
                              }
                            }}
                          >
                            <History size={16} />
                          </button>
                          {state.limits.manual && (
                            <button
                              type="button"
                              aria-label={`Check ${r.keyword} now`}
                              disabled={busy === `refresh-${r.keywordId}`}
                              onClick={async () => {
                                if (
                                  await act(`refresh-${r.keywordId}`, () =>
                                    refreshMatrixKeyword({ data: { id: r.keywordId } }),
                                  )
                                )
                                  setNotice(
                                    `"${r.keyword}" is being checked. The result arrives within a few minutes.`,
                                  );
                              }}
                            >
                              <RefreshCw size={16} />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Stop tracking ${r.keyword}`}
                            onClick={() =>
                              act(`remove-${r.keywordId}`, () =>
                                removeMatrixKeyword({ data: { id: r.keywordId } }),
                              )
                            }
                          >
                            <X size={16} />
                          </button>
                        </span>
                      </td>
                    </tr>
                    {openHistory === r.keywordId && (
                      <tr>
                        <td colSpan={8 + comps.length} className="bg-background px-3 py-4">
                          {history[r.keywordId] ? (
                            <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
                              <HistoryChart points={history[r.keywordId]!} domains={comps} />
                              <SerpList
                                serp={serps[r.keywordId] ?? null}
                                you={state.siteUrl ?? ""}
                                domains={comps}
                              />
                            </div>
                          ) : (
                            <Loader2 size={16} className="animate-spin" />
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <MatrixIdeas
            competitors={comps}
            room={Math.max(0, state.limits.keywords - state.rows.length)}
            onTrack={async (list) =>
              Boolean(await act("add", () => addMatrixKeywords({ data: { keywords: list } })))
            }
          />
          <p className="mt-3 text-sm text-muted-foreground">
            Competitor data allowance used this month:{" "}
            {Math.min(100, Math.round((state.spend.month / state.spend.budget) * 100))}%. Positions
            refresh weekly; each week is saved, so the history grows with every check.
          </p>
        </>
      )}
    </>,
  );
}

/**
 * You against one competitor, measure by measure (9 December 2026): each bar
 * splits the total between the two sites, so the gap is felt before it is read.
 * Starts on the competitor with the highest visibility.
 */
function HeadToHead({
  rows,
  competitors,
  you,
  theirs,
  siteUrl,
}: {
  rows: Array<{ you: number | null; competitors: Array<number | null>; checkedOn: string | null }>;
  competitors: string[];
  you: number | null;
  theirs: Array<number | null>;
  siteUrl: string | null;
}) {
  const leader = theirs.reduce<number>(
    (best, pct, i) => ((pct ?? -1) > (theirs[best] ?? -1) ? i : best),
    0,
  );
  const [pick, setPick] = useState(leader);
  const i = Math.min(pick, competitors.length - 1);
  const checked = rows.filter((r) => r.checkedOn);
  const count = (get: (r: (typeof checked)[number]) => number | null, max: number) =>
    checked.filter((r) => {
      const p = get(r);
      return p !== null && p > 0 && p <= max;
    }).length;
  const mine = (r: (typeof checked)[number]) => r.you;
  const them = (r: (typeof checked)[number]) => r.competitors[i] ?? null;
  const measures = [
    { label: "Visibility", a: you ?? 0, b: theirs[i] ?? 0, fmt: (n: number) => `${n}%` },
    { label: "Keywords in the top 3", a: count(mine, 3), b: count(them, 3), fmt: String },
    { label: "Keywords on page one", a: count(mine, 10), b: count(them, 10), fmt: String },
    // Checks cover the top 20 results, so nothing beyond that is counted.
    { label: "Keywords in the top 20", a: count(mine, 20), b: count(them, 20), fmt: String },
  ];
  const name = (url: string | null) =>
    (url ?? "You").replace(/^https?:\/\//, "").replace(/\/$/, "");
  return (
    <div className="mt-6 border-t border-foreground/10 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="t-sub">You against one competitor</p>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Compare with</span>
          <select
            value={i}
            onChange={(e) => setPick(Number(e.target.value))}
            className="border border-foreground/20 bg-background px-2 py-1.5"
          >
            {competitors.map((c, k) => (
              <option key={c} value={k}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-2 flex flex-wrap gap-4 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 bg-brand-orange" aria-hidden /> {name(siteUrl)} (you)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 bg-foreground/40" aria-hidden /> {competitors[i]}
        </span>
      </p>
      <dl className="mt-4 space-y-4">
        {measures.map((m) => {
          const total = m.a + m.b;
          const share = total > 0 ? (m.a / total) * 100 : 50;
          return (
            <div key={m.label}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <dt className="font-semibold">{m.label}</dt>
                <dd className="tabular-nums">
                  <span className="font-semibold">{m.fmt(m.a)}</span>
                  <span className="text-muted-foreground"> against {m.fmt(m.b)}</span>
                </dd>
              </div>
              <div
                className="mt-1.5 flex h-2.5 gap-0.5"
                role="img"
                aria-label={`${m.label}: you ${m.fmt(m.a)}, ${competitors[i]} ${m.fmt(m.b)}`}
              >
                {total > 0 ? (
                  <>
                    <span className="bg-brand-orange" style={{ width: `${share}%` }} />
                    <span className="flex-1 bg-foreground/40" />
                  </>
                ) : (
                  <span className="flex-1 bg-foreground/10" />
                )}
              </div>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
