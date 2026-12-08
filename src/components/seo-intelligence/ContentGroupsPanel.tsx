// Content groups (8 December 2026): pages grouped by section and topic, and
// searches grouped by topic, each with clicks over the latest four weeks against
// the four before, a Growing and Decaying filter, what to do about each group,
// and the owner's own groups by address pattern. Files such as PDFs that earn
// clicks get a fix of their own, because those clicks cannot become leads.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ChevronDown, Loader2, Pencil, Plus, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import {
  deleteContentGroup,
  getContentGroups,
  saveContentGroup,
} from "../../lib/content-groups-api";
import type { ContentGroupsState } from "../../lib/server/content-groups.server";
import type { DecayMatrix, Group, GroupRule, ItemStat, Trend } from "../../lib/content-groups";
import { fmtDate, fmtMonth, fmtNum, plural } from "../../lib/format";
import { useConfirm } from "./ConfirmDialog";
import { Callout, ErrorMessage, InfoHint, MethodNotes } from "./Patterns";

const card = "border border-foreground/15 bg-card p-6 md:p-10";
const label = "text-xs font-bold uppercase text-brand-orange";
const primary =
  "inline-flex items-center justify-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";
const secondary =
  "inline-flex items-center gap-2 border border-foreground/25 px-4 py-2 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange";

type Filter = "all" | "growing" | "decaying";
const growing = (t: Trend) => t === "growing" || t === "new";

function path(url: string): string {
  try {
    const u = new URL(url);
    return decodeURIComponent(u.pathname + u.search) || "/";
  } catch {
    return url;
  }
}

function Change({ now, before, compared }: { now: number; before: number; compared: boolean }) {
  if (!compared) return null;
  if (!before) return now ? <span className="text-brand-olive">new</span> : null;
  const d = Math.round(((now - before) / before) * 100);
  if (!d) return <span className="text-muted-foreground">no change</span>;
  return (
    <span className={d > 0 ? "text-brand-olive" : "text-brand-orange"}>
      {d > 0 ? "+" : ""}
      {d}%
    </span>
  );
}

const KIND_TAG: Partial<Record<Group["kind"], string>> = {
  custom: "Your group",
  folder: "Section",
  topic: "Topic",
  brand: "Brand",
  files: "Files",
};

/** What to do about a group, in one or two sentences. */
function verdict(g: Group, of: "pages" | "searches"): string {
  if (g.kind === "files")
    return "Analytics cannot track a file, and a file has no menu, sign up or next step. Put each file on a page with a short summary and a download button, so these clicks land somewhere that can convert.";
  const lead = g.lead ? (of === "pages" ? path(g.lead) : `"${g.lead}"`) : null;
  if (g.trend === "decaying")
    return `Down ${fmtNum(-g.change)} clicks${g.changePct !== null ? ` (${Math.abs(g.changePct)}%)` : ""}.${
      lead
        ? of === "pages"
          ? ` ${lead} lost the most: refresh it first, then check its position and title in the Visibility Gap.`
          : ` ${lead} lost the most: check which page ranks for it and whether a competitor overtook it.`
        : ""
    }`;
  if (growing(g.trend))
    return `Up ${fmtNum(g.change)} clicks${g.changePct !== null ? ` (${g.changePct}%)` : ""}.${
      lead
        ? of === "pages"
          ? ` ${lead} is leading: link to it from the rest of this group and publish more on this topic.`
          : ` ${lead} grew most: make sure the page that ranks for it answers it fully, and cover the questions around it.`
        : ""
    }`;
  return "Holding steady over the last four weeks.";
}

function FilterButtons({
  groups,
  value,
  onChange,
  name,
}: {
  groups: Group[];
  value: Filter;
  onChange: (f: Filter) => void;
  name: string;
}) {
  const counts: Record<Filter, number> = {
    all: groups.length,
    growing: groups.filter((g) => growing(g.trend)).length,
    decaying: groups.filter((g) => g.trend === "decaying").length,
  };
  return (
    <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label={`Filter ${name}`}>
      {(["all", "growing", "decaying"] as const).map((f) => (
        <button
          key={f}
          type="button"
          aria-pressed={value === f}
          onClick={() => onChange(f)}
          className={`border px-3 py-1.5 text-sm transition-colors ${
            value === f
              ? "border-brand-orange bg-brand-orange/10 font-semibold"
              : "border-foreground/15 hover:border-brand-orange"
          }`}
        >
          {f === "all" ? "All" : f === "growing" ? "Growing" : "Decaying"} {counts[f]}
        </button>
      ))}
    </div>
  );
}

function ItemRows({
  items,
  of,
  analytics,
  compared,
}: {
  items: ItemStat[];
  of: "pages" | "searches";
  analytics: boolean;
  compared: boolean;
}) {
  return (
    <table className="w-full min-w-[640px] text-left text-sm">
      <thead className="text-xs font-bold uppercase text-muted-foreground">
        <tr>
          <th className="px-4 py-2">{of === "pages" ? "Page" : "Search"}</th>
          <th className="px-4 py-2 text-right">Clicks</th>
          <th className="px-4 py-2 text-right">Impressions</th>
          <th className="px-4 py-2 text-right">Position</th>
          {analytics && <th className="px-4 py-2 text-right">Visits</th>}
          {analytics && <th className="px-4 py-2 text-right">Key events</th>}
        </tr>
      </thead>
      <tbody>
        {items.slice(0, 20).map((i) => (
          <tr key={i.key} className="border-t border-foreground/10">
            <td className="max-w-[28rem] break-words px-4 py-2">
              {of === "pages" ? (
                <a
                  href={i.key}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-brand-orange"
                >
                  {path(i.key)}
                </a>
              ) : (
                i.key
              )}
            </td>
            <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">
              {fmtNum(i.now.clicks)}{" "}
              <span className="text-xs">
                <Change now={i.now.clicks} before={i.prev.clicks} compared={compared} />
              </span>
            </td>
            <td className="px-4 py-2 text-right tabular-nums">{fmtNum(i.now.impressions)}</td>
            <td className="px-4 py-2 text-right tabular-nums">
              {i.now.impressions ? i.now.position.toFixed(1) : "None"}
            </td>
            {analytics && (
              <td className="px-4 py-2 text-right tabular-nums">
                {i.sessions === undefined ? "Not tracked" : fmtNum(i.sessions)}
              </td>
            )}
            {analytics && (
              <td className="px-4 py-2 text-right tabular-nums">
                {i.keyEvents === undefined ? "Not tracked" : fmtNum(i.keyEvents)}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function GroupTable({
  groups,
  of,
  analytics,
  compared,
}: {
  groups: Group[];
  of: "pages" | "searches";
  analytics: boolean;
  compared: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (!groups.length)
    return (
      <p className="mt-6 border border-foreground/15 bg-background px-4 py-3 text-base">
        No groups match this filter.
      </p>
    );
  const cols = analytics ? 6 : 4;
  return (
    <div className="mt-4 overflow-x-auto border border-foreground/15">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="bg-background text-xs font-bold uppercase text-muted-foreground">
          <tr>
            <th className="px-4 py-3">Group</th>
            <th className="px-4 py-3 text-right">Clicks</th>
            <th className="px-4 py-3 text-right">Impressions</th>
            <th className="px-4 py-3 text-right">Position</th>
            {analytics && <th className="px-4 py-3 text-right">Visits</th>}
            {analytics && <th className="px-4 py-3 text-right">Key events</th>}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const id = `${g.kind}:${g.name}`;
            const isOpen = open === id;
            return [
              <tr key={id} className="border-t border-foreground/10">
                <td className="px-4 py-3">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : id)}
                    className="flex min-h-11 items-center gap-2 text-left font-semibold hover:text-brand-orange"
                  >
                    <ChevronDown
                      size={16}
                      aria-hidden
                      className={`shrink-0 transition-transform ${isOpen ? "" : "-rotate-90"}`}
                    />
                    <span>
                      {g.name}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {KIND_TAG[g.kind] ? `${KIND_TAG[g.kind]}, ` : ""}
                        {plural(
                          g.count,
                          of === "pages" ? "page" : "search",
                          of === "pages" ? "pages" : "searches",
                        )}
                      </span>
                    </span>
                  </button>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                  {g.trend === "decaying" ? (
                    <TrendingDown size={14} aria-hidden className="mr-1 inline text-brand-orange" />
                  ) : growing(g.trend) ? (
                    <TrendingUp size={14} aria-hidden className="mr-1 inline text-brand-olive" />
                  ) : null}
                  {fmtNum(g.now.clicks)}{" "}
                  <span className="text-xs">
                    <Change now={g.now.clicks} before={g.prev.clicks} compared={compared} />
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                  {fmtNum(g.now.impressions)}{" "}
                  <span className="text-xs">
                    <Change
                      now={g.now.impressions}
                      before={g.prev.impressions}
                      compared={compared}
                    />
                  </span>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {g.now.impressions ? g.now.position.toFixed(1) : "None"}
                </td>
                {analytics && (
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                    {g.sessions === null ? (
                      "Not tracked"
                    ) : (
                      <>
                        {fmtNum(g.sessions)}{" "}
                        <span className="text-xs">
                          <Change now={g.sessions} before={g.prevSessions ?? 0} compared />
                        </span>
                      </>
                    )}
                  </td>
                )}
                {analytics && (
                  <td className="px-4 py-3 text-right tabular-nums">
                    {g.keyEvents === null ? "Not tracked" : fmtNum(g.keyEvents)}
                  </td>
                )}
              </tr>,
              isOpen && (
                <tr key={`${id}:open`} className="bg-background">
                  <td colSpan={cols} className="px-4 pb-5 pt-2">
                    <p className="max-w-4xl text-base leading-7">{verdict(g, of)}</p>
                    {g.count ? (
                      <div className="mt-3 overflow-x-auto border border-foreground/10 bg-card">
                        <ItemRows
                          items={g.items}
                          of={of}
                          analytics={analytics}
                          compared={compared}
                        />
                      </div>
                    ) : (
                      <p className="mt-3 text-base text-muted-foreground">
                        No {of} matched this group in the last eight weeks.
                      </p>
                    )}
                    {g.count > 20 && (
                      <p className="mt-2 text-sm text-muted-foreground">
                        Showing the top 20 of {fmtNum(g.count)}.
                      </p>
                    )}
                  </td>
                </tr>
              ),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}

const monthLabel = (m: string) => fmtMonth(`${m}-01T00:00:00Z`);

/**
 * Content decay: each page's clicks by month, shaded against its own best
 * month, so a page that is fading shows as a row getting lighter. The pages
 * that lost the most lead the "Refresh first" list.
 */
function DecayHeatmap({ decay }: { decay: DecayMatrix }) {
  const [order, setOrder] = useState<"clicks" | "decay">("clicks");
  const [all, setAll] = useState(false);
  const rows = [...decay.rows].sort((a, b) =>
    order === "decay"
      ? Number(b.decaying) - Number(a.decaying) || b.drop - a.drop
      : b.total - a.total,
  );
  const shown = all ? rows : rows.slice(0, 25);
  const refresh = decay.rows
    .filter((r) => r.decaying)
    .sort((a, b) => b.bestAvg - b.recentAvg - (a.bestAvg - a.recentAvg))
    .slice(0, 5);
  const tooFew = decay.months.length < 4;
  return (
    <div className={card}>
      <p className={label}>Content decay</p>
      <h2 className="mt-4 flex items-center gap-1 font-display text-2xl font-medium md:text-3xl">
        Which pages are fading over time
        <InfoHint label="content decay">
          Each square is a page's clicks in one month, shaded against that page's own best month:
          dark is its best, light is far below it. A row that gets lighter towards the right is a
          page losing ground.
        </InfoHint>
      </h2>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        Your top pages by month since {monthLabel(decay.months[0]!)}. Pages rarely fall overnight;
        they fade as newer, fuller pages overtake them, and a refresh usually wins the clicks back.
      </p>
      {tooFew ? (
        <Callout kind="note" className="mt-6">
          Decay shows once there are four full months of data. It fills in automatically.
        </Callout>
      ) : (
        <>
          {refresh.length > 0 && (
            <Callout
              kind="fix"
              className="mt-6"
              title={`Refresh first: ${plural(refresh.length, "page")} lost at least 40% of their best clicks`}
            >
              <ul className="mt-1 space-y-1">
                {refresh.map((r) => (
                  <li key={r.page}>
                    <a
                      href={r.page}
                      target="_blank"
                      rel="noreferrer"
                      className="break-all font-semibold hover:text-brand-orange"
                    >
                      {path(r.page)}
                    </a>
                    : {fmtNum(r.recentAvg)} clicks a month now, {fmtNum(r.bestAvg)} at its best (to{" "}
                    {monthLabel(r.bestEnded!)}).
                  </li>
                ))}
              </ul>
              <p className="mt-2">
                Update the facts and examples, answer the questions people now ask, and check the
                title in the Visibility Gap. Changes are tracked, so the result shows here.
              </p>
            </Callout>
          )}
          <div
            className="mt-6 flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Order pages"
          >
            {(["clicks", "decay"] as const).map((o) => (
              <button
                key={o}
                type="button"
                aria-pressed={order === o}
                onClick={() => setOrder(o)}
                className={`border px-3 py-1.5 text-sm transition-colors ${
                  order === o
                    ? "border-brand-orange bg-brand-orange/10 font-semibold"
                    : "border-foreground/15 hover:border-brand-orange"
                }`}
              >
                {o === "clicks" ? "Most clicks" : "Most faded"}
              </button>
            ))}
            <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
              Below its best
              {[10, 35, 60, 85, 100].map((pct) => (
                <span
                  key={pct}
                  aria-hidden
                  className="inline-block h-4 w-4 border border-foreground/10"
                  style={{
                    backgroundColor: `color-mix(in oklch, var(--brand-olive) ${pct}%, transparent)`,
                  }}
                />
              ))}
              Its best month
            </span>
          </div>
          <div className="mt-4 overflow-x-auto border border-foreground/15">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-background text-xs font-bold uppercase text-muted-foreground">
                <tr>
                  <th className="sticky left-0 z-10 bg-background px-4 py-3">Page</th>
                  {decay.months.map((m) => (
                    <th
                      key={m}
                      className="whitespace-nowrap px-0.5 py-3 text-center font-normal normal-case"
                    >
                      {monthLabel(m)}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right">Now against best</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const peak = Math.max(...r.clicks);
                  return (
                    <tr key={r.page} className="border-t border-foreground/10">
                      <td className="sticky left-0 z-10 max-w-[20rem] truncate bg-card px-4 py-2">
                        <a
                          href={r.page}
                          target="_blank"
                          rel="noreferrer"
                          title={path(r.page)}
                          className="hover:text-brand-orange"
                        >
                          {path(r.page)}
                        </a>
                      </td>
                      {r.clicks.map((c, i) => {
                        const share = peak ? Math.round((c / peak) * 100) : 0;
                        const text = `${path(r.page)}, ${monthLabel(decay.months[i]!)}: ${fmtNum(c)} clicks`;
                        return (
                          <td key={i} className="px-0.5 py-1">
                            <span
                              role="img"
                              aria-label={text}
                              title={text}
                              className="block h-6 min-w-6 border border-foreground/5"
                              style={{
                                backgroundColor: c
                                  ? `color-mix(in oklch, var(--brand-olive) ${Math.max(share, 8)}%, transparent)`
                                  : undefined,
                              }}
                            />
                          </td>
                        );
                      })}
                      <td
                        className={`whitespace-nowrap px-4 py-2 text-right tabular-nums ${
                          r.decaying ? "font-semibold text-brand-orange" : ""
                        }`}
                      >
                        {r.drop > 0 ? `${Math.round(r.drop * 100)}% below` : "At its best"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length > 25 && (
            <button type="button" onClick={() => setAll(!all)} className={`mt-4 ${secondary}`}>
              {all ? "Show the top 25" : `Show all ${fmtNum(rows.length)} pages`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function RuleForm({
  rule,
  onDone,
  onCancel,
}: {
  rule: GroupRule | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(rule?.name ?? "");
  const [patterns, setPatterns] = useState((rule?.patterns ?? []).join("\n"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await saveContentGroup({
      data: { ...(rule?.id ? { id: rule.id } : {}), name, patterns: patterns.split("\n") },
    }).catch(() => ({ ok: false as const, error: "The group could not be saved. Try again." }));
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.error);
  };
  return (
    <form onSubmit={submit} className="mt-4 border border-foreground/15 bg-background p-5">
      <label className="block text-sm font-semibold" htmlFor="group-name">
        Group name
      </label>
      <input
        id="group-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={60}
        placeholder="Courses"
        className="mt-2 w-full border border-foreground/25 bg-card px-4 py-3 text-base outline-none focus:border-brand-orange"
      />
      <label className="mt-4 block text-sm font-semibold" htmlFor="group-patterns">
        Pages in this group, one pattern per line
      </label>
      <p className="mt-1 text-sm text-muted-foreground">
        An address with * for any text, such as /courses/*, or a word the address contains, such as
        order-block.
      </p>
      <textarea
        id="group-patterns"
        value={patterns}
        onChange={(e) => setPatterns(e.target.value)}
        rows={4}
        placeholder={"/courses/*\norder-block"}
        className="mt-2 w-full border border-foreground/25 bg-card px-4 py-3 font-mono text-sm outline-none focus:border-brand-orange"
      />
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={primary}>
          {busy && <Loader2 size={15} className="animate-spin" />}{" "}
          {rule ? "Save group" : "Add group"}
        </button>
        <button type="button" onClick={onCancel} className={secondary}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function YourGroups({ rules, reload }: { rules: GroupRule[]; reload: () => void }) {
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState<GroupRule | "new" | null>(null);
  const remove = async (r: GroupRule) => {
    if (!r.id) return;
    const ok = await confirm({
      title: `Delete the group "${r.name}"?`,
      body: "Its pages go back into the suggested groups. Nothing on your site changes.",
      confirm: "Delete group",
    });
    if (!ok) return;
    await deleteContentGroup({ data: { id: r.id } }).catch(() => undefined);
    reload();
  };
  return (
    <div className={card}>
      {confirmDialog}
      <p className={label}>Your groups</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">Group pages your way</h2>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        Suggested groups come from your addresses and the words in them. Add your own for the parts
        of the site you plan and report on, such as a product line or a campaign. Your groups come
        first, and a page is only ever in one group.
      </p>
      {rules.length > 0 && (
        <ul className="mt-6 divide-y divide-foreground/10 border border-foreground/15">
          {rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <span>
                <span className="font-semibold">{r.name}</span>
                <span className="ml-2 font-mono text-sm text-muted-foreground">
                  {r.patterns.join(", ")}
                </span>
              </span>
              <span className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(r)}
                  className={secondary}
                  aria-label={`Edit ${r.name}`}
                >
                  <Pencil size={14} aria-hidden /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => void remove(r)}
                  className={secondary}
                  aria-label={`Delete ${r.name}`}
                >
                  <Trash2 size={14} aria-hidden /> Delete
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <RuleForm
          key={editing === "new" ? "new" : editing.id}
          rule={editing === "new" ? null : editing}
          onCancel={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : (
        <button type="button" onClick={() => setEditing("new")} className={`mt-6 ${primary}`}>
          <Plus size={16} aria-hidden /> Add a group
        </button>
      )}
    </div>
  );
}

export function ContentGroupsPanel({ onConnect }: { onConnect: () => void }) {
  const [state, setState] = useState<ContentGroupsState | null | undefined>(undefined);
  const [pageFilter, setPageFilter] = useState<Filter>("all");
  const [searchFilter, setSearchFilter] = useState<Filter>("all");
  const load = useCallback(() => {
    getContentGroups()
      .then((s) => setState(s))
      .catch(() => setState(null));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (state === undefined)
    return (
      <section className={`mt-10 ${card}`}>
        <p className="flex items-center gap-2 text-base text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Loading content groups
        </p>
      </section>
    );
  if (!state) return null;

  const w = state.windows;
  const compared = Boolean(w?.prev);
  const show = (groups: Group[], f: Filter) =>
    f === "all"
      ? groups
      : groups.filter((g) => (f === "growing" ? growing(g.trend) : g.trend === "decaying"));

  return (
    <section className="mt-10 space-y-6">
      <div className={card}>
        <p className={label}>Content groups</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          Which parts of your site are growing, and which are fading
        </h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Your pages grouped by section and topic, and your searches grouped by topic, so you can
          see where to publish more and what to refresh first.
          {w &&
            ` The latest four weeks (${fmtDate(w.now[0], false)} to ${fmtDate(w.now[1])})${
              w.prev
                ? ` against the four before (${fmtDate(w.prev[0], false)} to ${fmtDate(w.prev[1])}).`
                : "."
            }`}
        </p>
        {!w && (
          <Callout
            kind="note"
            className="mt-6"
            title="Groups appear once Search Console has a few weeks of data"
            action={
              <button type="button" onClick={onConnect} className={secondary}>
                Check the Search Console connection
              </button>
            }
          >
            Weekly data is saved automatically after you connect. Growing and decaying show once
            there are eight weeks to compare.
          </Callout>
        )}
        {w && !compared && (
          <Callout kind="note" className="mt-6">
            Growing and decaying show once there are eight weeks of data to compare.
          </Callout>
        )}
        {state.files && (
          <Callout
            kind="fix"
            className="mt-6"
            title={`${plural(state.files.count, "file")} earned ${plural(state.files.clicks, "click")} in four weeks that cannot turn into leads`}
            details={
              <ul className="space-y-1">
                {state.files.top.map((f) => (
                  <li key={f.url} className="flex justify-between gap-4">
                    <a
                      href={f.url}
                      target="_blank"
                      rel="noreferrer"
                      className="break-all hover:text-brand-orange"
                    >
                      {path(f.url)}
                    </a>
                    <span className="shrink-0 tabular-nums">{fmtNum(f.clicks)} clicks</span>
                  </li>
                ))}
              </ul>
            }
            detailsLabel="Show the files"
          >
            People who click a PDF or document in Google land on the file itself: no menu, no sign
            up and no next step, and Analytics cannot record the visit. Put each file on a page with
            a short summary and a download button, then link that page where the file was linked.
            The clicks then land somewhere that can convert.
          </Callout>
        )}
      </div>

      {w && (
        <div className={card}>
          <p className={label}>Pages</p>
          <h2 className="mt-4 flex items-center gap-1 font-display text-2xl font-medium md:text-3xl">
            Pages by section and topic
            <InfoHint label="page groups">
              Your own groups first, then the homepage, files, sections that share the start of
              their address, and topics shared by three or more page addresses. Open a group for its
              pages and what to do.
            </InfoHint>
          </h2>
          {!state.analytics && (
            <p className="mt-3 text-base text-muted-foreground">
              Connect Google Analytics in the Landing pages tab to add visits and key events to each
              group.
            </p>
          )}
          <FilterButtons
            groups={state.pages}
            value={pageFilter}
            onChange={setPageFilter}
            name="page groups"
          />
          <GroupTable
            groups={show(state.pages, pageFilter)}
            of="pages"
            analytics={state.analytics}
            compared={compared}
          />
        </div>
      )}

      {w && state.searches.length > 0 && (
        <div className={card}>
          <p className={label}>Searches</p>
          <h2 className="mt-4 flex items-center gap-1 font-display text-2xl font-medium md:text-3xl">
            Searches by topic
            <InfoHint label="search topics">
              Searches for your brand first, then topics shared by three or more searches. A word
              found in more than half of all searches is too general to be a topic.
            </InfoHint>
          </h2>
          <FilterButtons
            groups={state.searches}
            value={searchFilter}
            onChange={setSearchFilter}
            name="search topics"
          />
          <GroupTable
            groups={show(state.searches, searchFilter)}
            of="searches"
            analytics={false}
            compared={compared}
          />
        </div>
      )}

      {state.decay && <DecayHeatmap decay={state.decay} />}

      <YourGroups rules={state.rules} reload={load} />

      <MethodNotes
        items={[
          "Clicks, impressions and position come from Search Console, for your top 2,000 searches and top pages each week.",
          "A group is growing or decaying when its clicks change by at least 10% and at least 5 clicks; smaller moves count as steady.",
          state.analytics &&
            "Visits and key events come from your latest Google Analytics read for visits from search, over its own 28 days.",
          "Position is the average weighted by impressions, so pages seen more often count more.",
          "Content decay counts each week in the month it starts. A page is fading when its best three months in a row averaged 20 clicks or more, ended before the last three months, and the last three months are at least 40% lower.",
        ]}
      />
    </section>
  );
}
