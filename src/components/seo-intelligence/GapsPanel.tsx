// Gap tracker and content calendar (SOP-002 Social Listening for SEO).
// Listening log, gap shortlist (10 and above), content calendar and the
// monthly results check, all for the active site.
import { fmtDate, fmtNum } from "../../lib/format";
import { useRouter } from "@tanstack/react-router";
import { ArrowRight, Download, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  CALENDAR_COLUMNS,
  CONTENT_TYPES,
  FORMATS,
  GAP_TYPES,
  LOG_TYPES,
  PLATFORM_SUGGESTIONS,
  PRIORITIES,
  SHORTLIST_SCORE,
  SOURCES,
  STATUSES,
  calendarRows,
  duplicateKeywords,
  gapScore,
  shortlist,
  type CalendarItem,
  type LogEntry,
  type LogType,
} from "../../lib/gaps";
import {
  getPublishedResults,
  removeCalendarItem,
  removeLogEntry,
  rereadSitemap,
  saveCalendarItem,
  saveLogEntry,
  type GapsState,
} from "../../lib/gaps-api";
import { downloadCsv, fileSafe } from "../../lib/csv";
import type { PageResult } from "../../lib/server/gaps.server";

type View = "log" | "shortlist" | "calendar";

const INPUT =
  "w-full border border-foreground/20 bg-background px-3 py-2.5 text-base outline-none focus:border-brand-orange";
const PRIMARY =
  "inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";
const SECONDARY =
  "inline-flex items-center gap-2 border border-foreground/25 px-4 py-2.5 text-sm font-semibold transition-colors hover:border-foreground";

const SCORE_LABELS = {
  volume: {
    label: "Search volume potential",
    hint: "Estimated. 5 = lots of people search for this.",
  },
  pain: {
    label: "Audience pain level",
    hint: "How often the question comes up across platforms. 5 = everywhere.",
  },
  coverage: {
    label: "Competitor coverage",
    hint: "Low coverage is a bigger opportunity. 5 = competitors barely cover it.",
  },
} as const;

function today() {
  return new Date().toISOString().slice(0, 10);
}

function shortDate(iso: string | null) {
  return fmtDate(iso);
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold">{label}</span>
      {hint && <span className="mt-0.5 block text-sm text-muted-foreground">{hint}</span>}
      <span className="mt-2 block">{children}</span>
    </label>
  );
}

function Select<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className={INPUT}
    >
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}

function Notice({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "warn" }) {
  return (
    <div
      role={tone === "warn" ? "alert" : undefined}
      className={`border-l-2 bg-background px-4 py-3 text-base leading-7 ${
        tone === "warn" ? "border-brand-orange" : "border-foreground/30"
      }`}
    >
      {children}
    </div>
  );
}

// ---------- listening log ----------

type LogDraft = {
  id: number;
  loggedOn: string;
  type: LogType;
  platform: string;
  source: string;
  topic: string;
  angle: string;
  volume: string;
  pain: string;
  coverage: string;
};

const blankLog = (): LogDraft => ({
  id: 0,
  loggedOn: today(),
  type: "Gap",
  platform: "",
  source: "",
  topic: "",
  angle: "",
  volume: "",
  pain: "",
  coverage: "",
});

function LogForm({
  draft,
  setDraft,
  busy,
  onSubmit,
  onCancel,
}: {
  draft: LogDraft;
  setDraft: (d: LogDraft) => void;
  busy: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const set = <K extends keyof LogDraft>(k: K, v: LogDraft[K]) => setDraft({ ...draft, [k]: v });
  const total =
    draft.volume && draft.pain && draft.coverage
      ? Number(draft.volume) + Number(draft.pain) + Number(draft.coverage)
      : null;
  return (
    <form onSubmit={onSubmit} className="mt-6 border border-foreground/15 bg-background p-5 md:p-6">
      <p className="font-display text-xl font-medium">
        {draft.id ? "Edit entry" : "Log a finding"}
      </p>
      <div className="mt-5 grid gap-5 md:grid-cols-3">
        <Field label="Date">
          <input
            type="date"
            value={draft.loggedOn}
            onChange={(e) => set("loggedOn", e.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Type">
          <Select
            label="Type"
            value={draft.type}
            options={LOG_TYPES}
            onChange={(v) => set("type", v)}
          />
        </Field>
        <Field label="Platform">
          <input
            list="gap-platforms"
            value={draft.platform}
            onChange={(e) => set("platform", e.target.value)}
            placeholder="Reddit"
            className={INPUT}
          />
          <datalist id="gap-platforms">
            {PLATFORM_SUGGESTIONS.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </Field>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <Field
          label={
            draft.type === "Brand" || draft.type === "Competitor" ? "Mention" : "Topic or question"
          }
        >
          <input
            required
            value={draft.topic}
            onChange={(e) => set("topic", e.target.value)}
            placeholder="How much money do you need to start forex trading?"
            className={INPUT}
          />
        </Field>
        <Field label="Where you saw it" hint="A link to the thread, post or alert. Optional.">
          <input
            value={draft.source}
            onChange={(e) => set("source", e.target.value)}
            placeholder="https://www.reddit.com/r/..."
            className={INPUT}
          />
        </Field>
      </div>
      <div className="mt-5">
        <Field
          label={draft.type === "Gap" ? "Angle" : "Note"}
          hint={
            draft.type === "Gap"
              ? "Audience, pain point and the honest answer competitors avoid, in one line."
              : undefined
          }
        >
          <input
            value={draft.angle}
            onChange={(e) => set("angle", e.target.value)}
            className={INPUT}
          />
        </Field>
      </div>
      {draft.type === "Gap" && (
        <div className="mt-6">
          <p className="text-sm font-semibold">
            Gap Identification score{" "}
            <span className="font-normal text-muted-foreground">
              (each 1 to 5; {SHORTLIST_SCORE} and above goes on the shortlist)
            </span>
          </p>
          <div className="mt-3 grid gap-5 md:grid-cols-3">
            {(Object.keys(SCORE_LABELS) as Array<keyof typeof SCORE_LABELS>).map((k) => (
              <Field key={k} label={SCORE_LABELS[k].label} hint={SCORE_LABELS[k].hint}>
                <select value={draft[k]} onChange={(e) => set(k, e.target.value)} className={INPUT}>
                  <option value="">Score later</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
          </div>
          {total !== null && (
            <p className="mt-3 text-base">
              Total: <span className="font-semibold">{total} / 15</span>
              {total >= SHORTLIST_SCORE
                ? " · goes on the shortlist"
                : " · below the shortlist line"}
            </p>
          )}
        </div>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={PRIMARY}>
          {busy && <Loader2 size={16} className="animate-spin" />}
          {draft.id ? "Save changes" : "Add to log"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 text-sm font-semibold text-muted-foreground hover:text-foreground"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

// ---------- calendar ----------

type CalDraft = Omit<CalendarItem, "gapScore" | "logId" | "gapType" | "publishOn"> & {
  logId: number | null;
  gapScore: number | null;
  gapType: string;
  publishOn: string;
};

const blankCal = (): CalDraft => ({
  id: 0,
  logId: null,
  headline: "",
  contentType: "Informational",
  source: "Social listening gap",
  gapType: "",
  gapScore: null,
  focusKeyword: "",
  feedsInto: "",
  format: "Long-form blog",
  priority: "Long-term",
  sprint: "",
  publishOn: "",
  status: "Idea",
  angle: "",
  url: "",
  clusterId: null,
});

function toDraft(i: CalendarItem): CalDraft {
  return { ...i, gapType: i.gapType ?? "", publishOn: i.publishOn ?? "" };
}

function CalendarForm({
  draft,
  setDraft,
  busy,
  duplicate,
  onSubmit,
  onCancel,
  clusters,
}: {
  draft: CalDraft;
  setDraft: (d: CalDraft) => void;
  busy: boolean;
  duplicate: boolean;
  clusters: GapsState["clusters"];
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const set = <K extends keyof CalDraft>(k: K, v: CalDraft[K]) => setDraft({ ...draft, [k]: v });
  return (
    <form onSubmit={onSubmit} className="mt-6 border border-foreground/15 bg-background p-5 md:p-6">
      <p className="font-display text-xl font-medium">
        {draft.id
          ? "Edit calendar item"
          : draft.logId
            ? "Add the gap to the calendar"
            : "Add to the calendar"}
      </p>
      {draft.gapScore !== null && (
        <p className="mt-1 text-sm text-muted-foreground">Gap score {draft.gapScore} / 15</p>
      )}
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <Field label="Working headline">
          <input
            required
            value={draft.headline}
            onChange={(e) => set("headline", e.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Focus keyword" hint="One keyphrase per page, never repeated across the site.">
          <input
            value={draft.focusKeyword}
            onChange={(e) => set("focusKeyword", e.target.value)}
            className={INPUT}
          />
        </Field>
      </div>
      {duplicate && (
        <div className="mt-3">
          <Notice tone="warn">
            Another calendar item already targets this keyword. Two pages on one keyword compete
            with each other; pick a more specific angle.
          </Notice>
        </div>
      )}
      <div className="mt-5">
        <Field
          label="Angle"
          hint="One line: who it is for and the honest answer competitors avoid."
        >
          <input
            value={draft.angle}
            onChange={(e) => set("angle", e.target.value)}
            className={INPUT}
          />
        </Field>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-4">
        <Field label="Content type">
          <Select
            label="Content type"
            value={draft.contentType}
            options={CONTENT_TYPES}
            onChange={(v) => set("contentType", v)}
          />
        </Field>
        <Field label="Source">
          <Select
            label="Source"
            value={draft.source}
            options={SOURCES}
            onChange={(v) => set("source", v)}
          />
        </Field>
        <Field label="Gap type">
          <select
            aria-label="Gap type"
            value={draft.gapType}
            onChange={(e) => set("gapType", e.target.value)}
            className={INPUT}
          >
            <option value="">Not set</option>
            {GAP_TYPES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Format">
          <Select
            label="Format"
            value={draft.format}
            options={FORMATS}
            onChange={(v) => set("format", v)}
          />
        </Field>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-4">
        <Field label="Feeds into" hint="The page this content sends readers to.">
          <input
            value={draft.feedsInto}
            onChange={(e) => set("feedsInto", e.target.value)}
            placeholder="SEO Services Page"
            className={INPUT}
          />
        </Field>
        <Field label="Priority">
          <Select
            label="Priority"
            value={draft.priority}
            options={PRIORITIES}
            onChange={(v) => set("priority", v)}
          />
        </Field>
        <Field label="Sprint">
          <input
            value={draft.sprint}
            onChange={(e) => set("sprint", e.target.value)}
            placeholder="Sprint 1"
            className={INPUT}
          />
        </Field>
        <Field label="Publish date">
          <input
            type="date"
            value={draft.publishOn}
            onChange={(e) => set("publishOn", e.target.value)}
            className={INPUT}
          />
        </Field>
      </div>
      {clusters.length > 0 && (
        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <Field
            label="Topic cluster"
            hint="The cluster this piece adds to, from the Clusters tab."
          >
            <select
              aria-label="Topic cluster"
              value={draft.clusterId ?? ""}
              onChange={(e) => set("clusterId", e.target.value ? Number(e.target.value) : null)}
              className={INPUT}
            >
              <option value="">No cluster</option>
              {clusters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
      <div className="mt-5 grid gap-5 md:grid-cols-[220px_1fr]">
        <Field label="Status">
          <Select
            label="Status"
            value={draft.status}
            options={STATUSES}
            onChange={(v) => set("status", v)}
          />
        </Field>
        <Field
          label="Published address"
          hint="Add it once it is live, to see its results in the monthly review."
        >
          <input
            value={draft.url}
            onChange={(e) => set("url", e.target.value)}
            placeholder="https://..."
            className={INPUT}
          />
        </Field>
      </div>
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={PRIMARY}>
          {busy && <Loader2 size={16} className="animate-spin" />}
          {draft.id ? "Save changes" : "Add to calendar"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 text-sm font-semibold text-muted-foreground hover:text-foreground"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

// ---------- panel ----------

/**
 * Ndumiso, 4 December 2026: the Listening Log and Gap Shortlist live under
 * Social listening ("listening"); the content calendar stays under Content
 * ("calendar"). One panel, two modes, so both share the same data and forms.
 */
export function GapsPanel({
  state,
  onUpgrade,
  mode = "calendar",
}: {
  state: GapsState;
  onUpgrade: () => void;
  mode?: "listening" | "calendar";
}) {
  const router = useRouter();
  const clusterName = new Map((state.clusters ?? []).map((c) => [c.id, c.name]));
  const [view, setView] = useState<View>(mode === "calendar" ? "calendar" : "log");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [logDraft, setLogDraft] = useState<LogDraft | null>(null);
  const [calDraft, setCalDraft] = useState<CalDraft | null>(null);
  const [filter, setFilter] = useState<LogType | "All">("All");
  const [results, setResults] = useState<{
    startDate: string;
    endDate: string;
    results: Record<number, PageResult | null>;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const short = useMemo(() => shortlist(state.log), [state.log]);
  const unscored = state.log.filter((e) => e.type === "Gap" && gapScore(e) === null).length;
  const dupes = useMemo(() => duplicateKeywords(state.calendar), [state.calendar]);
  const shownLog = filter === "All" ? state.log : state.log.filter((e) => e.type === filter);

  if (!state.available) {
    return (
      <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
        <p className="text-xs font-bold uppercase text-brand-orange">
          Gap tracker and content calendar
        </p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          Turn what your audience asks into what you publish
        </h2>
        <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
          The ForgeXD social listening process: log brand mentions, competitor moves and audience
          questions, check each one against your existing content, score the gaps and move the best
          ones straight into your content calendar.
        </p>
        <button type="button" onClick={onUpgrade} className={`mt-6 ${PRIMARY} py-4`}>
          See Pro <ArrowRight size={16} />
        </button>
      </section>
    );
  }

  if (!state.siteUrl) {
    return (
      <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
        <p className="text-lg">Add a site above to start the gap tracker.</p>
      </section>
    );
  }

  async function act<T extends { ok: boolean; error?: string }>(
    task: () => Promise<T>,
  ): Promise<T | null> {
    setBusy(true);
    setError(null);
    try {
      const r = await task();
      if (!r.ok) {
        setError(r.error ?? "Something went wrong.");
        return null;
      }
      await router.invalidate();
      return r;
    } catch {
      setError("Something went wrong. Please try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function submitLog(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!logDraft) return;
    const { id, ...rest } = logDraft;
    const r = await act(() => saveLogEntry({ data: { id, entry: rest } }));
    if (!r) return;
    const entry = "entry" in r ? (r.entry as LogEntry | undefined) : undefined;
    setLogDraft(null);
    if (entry?.coveredBy.length) {
      setNotice(
        <Notice tone="warn">
          <p className="font-semibold">This may already be covered on your site</p>
          <ul className="mt-2 list-disc pl-5">
            {entry.coveredBy.map((c) => (
              <li key={c} className="break-all">
                {c}
              </li>
            ))}
          </ul>
          <p className="mt-2">
            If a page already covers it, skip it. Delete the entry, or keep it if your angle is
            genuinely different.
          </p>
        </Notice>,
      );
    } else if (entry) {
      setNotice(<Notice>Logged. Nothing on your site covers it yet.</Notice>);
    } else setNotice(null);
  }

  async function submitCal(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!calDraft) return;
    const { id, ...rest } = calDraft;
    const r = await act(() =>
      saveCalendarItem({ data: { id, entry: { ...rest, gapType: rest.gapType || null } } }),
    );
    if (r) {
      setCalDraft(null);
      setNotice(null);
      if (!id) {
        if (mode === "calendar") setView("calendar");
        else
          setNotice(
            <Notice>Added to your content calendar. You will find it under Content.</Notice>,
          );
      }
    }
  }

  const draftDuplicate =
    !!calDraft?.focusKeyword.trim() &&
    state.calendar.some(
      (i) => i.id !== calDraft.id && i.focusKeyword === calDraft.focusKeyword.trim().toLowerCase(),
    );

  const tabs: Array<{ id: View; label: string }> =
    mode === "listening"
      ? [
          { id: "log", label: `Listening log (${state.log.length})` },
          { id: "shortlist", label: `Gap shortlist (${short.length})` },
        ]
      : [{ id: "calendar", label: `Content calendar (${state.calendar.length})` }];

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
      <p className="text-xs font-bold uppercase text-brand-orange">
        {mode === "listening" ? "Listening log and gap shortlist" : "Content calendar"}
      </p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        {mode === "listening"
          ? `What your audience asks, scored for ${state.siteUrl}`
          : `What ${state.siteUrl} publishes next`}
      </h2>
      <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
        {mode === "listening"
          ? "Your weekly listening routine: mentions and forum questions are logged for you each week, and you add what you find by hand. Score each idea out of 15, and the best ones move into the content calendar."
          : "Ideas from the gap shortlist, content briefs, clusters and AI answers, planned and tracked here until they are published, with their results after."}
      </p>
      {mode === "listening" && (
        <div className="mt-6 grid gap-px border border-foreground/15 bg-foreground/15 md:grid-cols-3">
          {[
            [
              "Monday",
              "Brand and competitor check: new web mentions are logged for you. Add what you see on Reddit, Facebook groups and other communities.",
            ],
            [
              "Wednesday",
              "Audience question harvest: forum questions on your topics are logged for you, minus ones your site already covers. Add Reddit, Quora and AlsoAsked finds by hand.",
            ],
            [
              "Friday",
              `Score the gaps and move everything at ${SHORTLIST_SCORE} or more into the calendar with a one line angle.`,
            ],
          ].map(([dayName, text]) => (
            <div key={dayName} className="bg-card p-4">
              <p className="text-sm font-semibold">{dayName}</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{text}</p>
            </div>
          ))}
        </div>
      )}

      <div
        role="tablist"
        aria-label="Gap tracker views"
        className="mt-8 flex gap-6 overflow-x-auto whitespace-nowrap border-b border-foreground/15"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={view === t.id}
            onClick={() => {
              setView(t.id);
              setError(null);
              setNotice(null);
            }}
            className={`-mb-px border-b-2 pb-3 text-sm font-semibold ${
              view === t.id
                ? "border-brand-orange text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-6">
          <Notice tone="warn">{error}</Notice>
        </div>
      )}
      {notice && <div className="mt-6">{notice}</div>}

      {view === "log" && (
        <div className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap gap-2">
              {(["All", ...LOG_TYPES] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setFilter(t)}
                  className={`border px-3 py-1.5 text-sm ${filter === t ? "border-brand-orange font-semibold" : "border-foreground/15 text-muted-foreground"}`}
                >
                  {t}
                </button>
              ))}
            </div>
            {!logDraft && (
              <button type="button" onClick={() => setLogDraft(blankLog())} className={PRIMARY}>
                <Plus size={16} /> Log a finding
              </button>
            )}
          </div>
          <p className="mt-4 text-sm leading-6 text-muted-foreground">
            New gaps and questions are checked against{" "}
            {state.inventory.fetchedAt ? state.inventory.note.replace(/\.$/, "") : "your sitemap"}{" "}
            and the searches you already rank for.{" "}
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                const r = await act(() => rereadSitemap());
                if (r && "note" in r) setNotice(<Notice>{String(r.note)}</Notice>);
              }}
              className="font-semibold text-brand-orange underline underline-offset-4"
            >
              Read the sitemap again
            </button>
          </p>
          {logDraft && (
            <LogForm
              draft={logDraft}
              setDraft={setLogDraft}
              busy={busy}
              onSubmit={submitLog}
              onCancel={() => setLogDraft(null)}
            />
          )}
          {shownLog.length === 0 ? (
            <p className="mt-8 text-base text-muted-foreground">
              Nothing logged yet. Start with this week's questions from Reddit or your alerts.
            </p>
          ) : (
            <div className="mt-6 overflow-x-auto border border-foreground/15">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="bg-background text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Platform</th>
                    <th className="px-4 py-3">Topic</th>
                    <th className="px-4 py-3 text-right">Score</th>
                    <th className="px-4 py-3" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-foreground/10">
                  {shownLog.map((e) => {
                    const s = gapScore(e);
                    const key = `log-${e.id}`;
                    return (
                      <tr key={e.id} className="align-top">
                        <td className="whitespace-nowrap px-4 py-3">{shortDate(e.loggedOn)}</td>
                        <td className="px-4 py-3">{e.type}</td>
                        <td className="px-4 py-3">{e.platform}</td>
                        <td className="px-4 py-3">
                          <p className="text-base font-semibold">
                            {e.source ? (
                              <a
                                href={e.source}
                                target="_blank"
                                rel="noreferrer nofollow"
                                className="underline underline-offset-4 hover:text-brand-orange"
                              >
                                {e.topic}
                              </a>
                            ) : (
                              e.topic
                            )}
                          </p>
                          {e.angle && <p className="mt-1 text-muted-foreground">{e.angle}</p>}
                          {e.coveredBy.length > 0 && (
                            <p className="mt-1 text-brand-orange">
                              May be covered: {e.coveredBy[0]}
                            </p>
                          )}
                          {e.calendarId && (
                            <p className="mt-1 font-semibold text-brand-olive">In the calendar</p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {e.type !== "Gap" ? (
                            ""
                          ) : s === null ? (
                            <span className="text-muted-foreground">Not scored</span>
                          ) : (
                            <span className={s >= SHORTLIST_SCORE ? "font-semibold" : ""}>
                              {s} / 15
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {confirmDelete === key ? (
                            <span className="inline-flex gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  await act(() => removeLogEntry({ data: { id: e.id } }));
                                  setConfirmDelete(null);
                                }}
                                className="font-semibold text-destructive"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(null)}
                                className="text-muted-foreground"
                              >
                                Keep
                              </button>
                            </span>
                          ) : (
                            <span className="inline-flex gap-3">
                              <button
                                type="button"
                                aria-label={`Edit ${e.topic}`}
                                onClick={() =>
                                  setLogDraft({
                                    id: e.id,
                                    loggedOn: e.loggedOn,
                                    type: e.type,
                                    platform: e.platform,
                                    source: e.source,
                                    topic: e.topic,
                                    angle: e.angle,
                                    volume: e.volume?.toString() ?? "",
                                    pain: e.pain?.toString() ?? "",
                                    coverage: e.coverage?.toString() ?? "",
                                  })
                                }
                              >
                                <Pencil size={16} />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${e.topic}`}
                                onClick={() => setConfirmDelete(key)}
                              >
                                <Trash2 size={16} />
                              </button>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {view === "shortlist" && (
        <div className="mt-6">
          <p className="max-w-3xl text-base leading-7 text-muted-foreground">
            Gaps scoring {SHORTLIST_SCORE} or more out of 15, highest first. These are ready for the
            next content sprint.
            {unscored > 0 && ` ${unscored} gap${unscored === 1 ? " is" : "s are"} not scored yet.`}
          </p>
          {calDraft && (
            <CalendarForm
              draft={calDraft}
              setDraft={setCalDraft}
              busy={busy}
              duplicate={draftDuplicate}
              onSubmit={submitCal}
              onCancel={() => setCalDraft(null)}
              clusters={state.clusters ?? []}
            />
          )}
          {short.length === 0 ? (
            <p className="mt-8 text-base text-muted-foreground">
              No gaps at {SHORTLIST_SCORE} or above yet. Score your logged gaps on Friday.
            </p>
          ) : (
            <ol className="mt-6 space-y-3">
              {short.map((e) => (
                <li
                  key={e.id}
                  className="grid gap-4 border border-foreground/15 bg-background p-5 md:grid-cols-[1fr_auto]"
                >
                  <div>
                    <p className="text-lg font-semibold">{e.topic}</p>
                    {e.angle && <p className="mt-1 text-base text-muted-foreground">{e.angle}</p>}
                    <p className="mt-2 text-sm text-muted-foreground">
                      Volume {e.volume} · Pain {e.pain} · Coverage {e.coverage} ·{" "}
                      {e.platform || "No platform"} · {shortDate(e.loggedOn)}
                    </p>
                    {e.coveredBy.length > 0 && (
                      <p className="mt-1 text-sm text-brand-orange">
                        May be covered: {e.coveredBy.join(" · ")}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col items-start gap-3 md:items-end">
                    <p className="font-display text-3xl font-medium">
                      <span className="block text-xs font-bold uppercase text-muted-foreground">
                        Gap score
                      </span>
                      {gapScore(e)}
                      <span className="text-base text-muted-foreground"> / 15</span>
                    </p>
                    {e.calendarId ? (
                      <span className="text-sm font-semibold text-brand-olive">
                        In the calendar
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setCalDraft({
                            ...blankCal(),
                            logId: e.id,
                            headline: e.topic,
                            angle: e.angle,
                            gapScore: gapScore(e),
                            priority: (gapScore(e) ?? 0) >= 13 ? "Quick win" : "Long-term",
                          })
                        }
                        className={SECONDARY}
                      >
                        Add to calendar
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {view === "calendar" && (
        <div className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-2xl text-base leading-7 text-muted-foreground">
              Same columns as the ForgeXD SEO Content Calendar. Export it to share with writers.
            </p>
            <div className="flex flex-wrap gap-3">
              {state.calendar.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      `content-calendar-${fileSafe(state.siteUrl ?? "site")}.csv`,
                      CALENDAR_COLUMNS,
                      calendarRows(state.calendar),
                    )
                  }
                  className={SECONDARY}
                >
                  <Download size={16} /> Export CSV
                </button>
              )}
              {!calDraft && (
                <button type="button" onClick={() => setCalDraft(blankCal())} className={PRIMARY}>
                  <Plus size={16} /> Add an item
                </button>
              )}
            </div>
          </div>
          {calDraft && (
            <CalendarForm
              draft={calDraft}
              setDraft={setCalDraft}
              busy={busy}
              duplicate={draftDuplicate}
              onSubmit={submitCal}
              onCancel={() => setCalDraft(null)}
              clusters={state.clusters ?? []}
            />
          )}
          {state.calendar.length === 0 ? (
            <p className="mt-8 text-base text-muted-foreground">
              The calendar is empty. Add gaps from the shortlist, or add an item yourself.
            </p>
          ) : (
            <div className="mt-6 overflow-x-auto border border-foreground/15">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead className="bg-background text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Working headline</th>
                    <th className="px-4 py-3">Focus keyword</th>
                    <th className="px-4 py-3">Gap</th>
                    <th className="px-4 py-3">Format</th>
                    <th className="px-4 py-3">Sprint / date</th>
                    <th className="px-4 py-3">Status</th>
                    {results && <th className="px-4 py-3 text-right">Last 28 days</th>}
                    <th className="px-4 py-3" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-foreground/10">
                  {state.calendar.map((i) => {
                    const key = `cal-${i.id}`;
                    const r = results?.results[i.id];
                    return (
                      <tr key={i.id} className="align-top">
                        <td className="px-4 py-3">
                          <p className="text-base font-semibold">
                            {i.url ? (
                              <a
                                href={i.url}
                                target="_blank"
                                rel="noreferrer"
                                className="underline underline-offset-4 hover:text-brand-orange"
                              >
                                {i.headline}
                              </a>
                            ) : (
                              i.headline
                            )}
                          </p>
                          {i.angle && <p className="mt-1 text-muted-foreground">{i.angle}</p>}
                          <p className="mt-1 text-xs text-muted-foreground">
                            {i.contentType} · {i.source} · {i.priority}
                            {i.feedsInto && ` · feeds ${i.feedsInto}`}
                          </p>
                          {(clusterName.get(i.clusterId ?? 0) ||
                            (state.briefs ?? {})[i.focusKeyword]) && (
                            <p className="mt-2 flex flex-wrap gap-2 text-xs">
                              {clusterName.get(i.clusterId ?? 0) && (
                                <a
                                  href="#clusters"
                                  className="border border-foreground/20 px-2 py-0.5 font-semibold hover:text-brand-orange"
                                >
                                  Cluster: {clusterName.get(i.clusterId ?? 0)}
                                </a>
                              )}
                              {(state.briefs ?? {})[i.focusKeyword] && (
                                <a
                                  href="#opportunities"
                                  className="border border-brand-orange/40 px-2 py-0.5 font-semibold text-brand-orange"
                                >
                                  Brief ready
                                </a>
                              )}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {i.focusKeyword}
                          {dupes.has(i.focusKeyword) && (
                            <p className="mt-1 text-brand-orange">Used twice</p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {[i.gapType, i.gapScore !== null ? `${i.gapScore} / 15` : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </td>
                        <td className="px-4 py-3">{i.format}</td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {[i.sprint, shortDate(i.publishOn)].filter(Boolean).join(" · ")}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label={`Status of ${i.headline}`}
                            value={i.status}
                            disabled={busy}
                            onChange={(ev) =>
                              act(() =>
                                saveCalendarItem({
                                  data: { id: i.id, entry: { ...i, status: ev.target.value } },
                                }),
                              )
                            }
                            className="border border-foreground/20 bg-background px-2 py-1.5 text-sm"
                          >
                            {STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </td>
                        {results && (
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            {i.status !== "Published" || !i.url ? (
                              ""
                            ) : r ? (
                              <>
                                <p className="font-semibold">{fmtNum(r.clicks)} clicks</p>
                                <p className="text-muted-foreground">
                                  {fmtNum(r.impressions)} impressions · position{" "}
                                  {r.position.toFixed(1)}
                                </p>
                                {i.focusKeyword && (
                                  <p className="mt-1 text-muted-foreground">
                                    {r.keyword ? (
                                      <>
                                        <span className="font-semibold text-foreground">
                                          Position {r.keyword.position.toFixed(1)}
                                        </span>{" "}
                                        for {i.focusKeyword}, {fmtNum(r.keyword.clicks)} clicks
                                      </>
                                    ) : (
                                      `Not showing for ${i.focusKeyword} yet`
                                    )}
                                  </p>
                                )}
                              </>
                            ) : (
                              <span className="text-muted-foreground">No search data yet</span>
                            )}
                          </td>
                        )}
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {confirmDelete === key ? (
                            <span className="inline-flex gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  await act(() => removeCalendarItem({ data: { id: i.id } }));
                                  setConfirmDelete(null);
                                }}
                                className="font-semibold text-destructive"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(null)}
                                className="text-muted-foreground"
                              >
                                Keep
                              </button>
                            </span>
                          ) : (
                            <span className="inline-flex gap-3">
                              <button
                                type="button"
                                aria-label={`Edit ${i.headline}`}
                                onClick={() => setCalDraft(toDraft(i))}
                              >
                                <Pencil size={16} />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${i.headline}`}
                                onClick={() => setConfirmDelete(key)}
                              >
                                <Trash2 size={16} />
                              </button>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-10 border-t border-foreground/10 pt-6">
            <p className="text-xs font-bold uppercase text-brand-orange">Monthly review</p>
            <p className="mt-2 max-w-3xl text-base leading-7">
              Which published topics are earning clicks? Use this to keep the alert terms and
              platforms that surface real value, and drop the noise.
            </p>
            {state.liveConnected ? (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const r = await act(() => getPublishedResults());
                  if (r && "results" in r) setResults(r as unknown as NonNullable<typeof results>);
                }}
                className={`mt-4 ${SECONDARY}`}
              >
                {busy && <Loader2 size={16} className="animate-spin" />}
                Show results for published items
              </button>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                Connect Search Console for this site on the Visibility Gap tab to see clicks and
                impressions for published items.
              </p>
            )}
            {results && (
              <p className="mt-3 text-sm text-muted-foreground">
                Search Console, {shortDate(results.startDate)} to {shortDate(results.endDate)}.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
