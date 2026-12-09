// Google Analytics in three places: the connection (account menu), AI visits
// (AI search) and Landing pages (Rankings), from the user's Google Analytics 4
// property, next to the page changes the tool has tracked.
import { useConfirm } from "./ConfirmDialog";
import { PageLink } from "./PageProfile";
import { fmtDate } from "../../lib/format";
import { useEffect, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { BarChart3, CheckCircle2, Loader2, RefreshCw, Unplug } from "lucide-react";
import { FIELD_LABEL, type ChangeField } from "../../lib/page-changes";
import { conversionRate, type Assistant } from "../../lib/ai-referrals";
import type { AnalyticsState } from "../../lib/server/analytics.server";
import {
  chooseAnalyticsProperty,
  disconnectAnalytics,
  listAnalyticsProperties,
  updateAnalytics,
} from "../../lib/analytics-api";
import { Callout, ErrorMessage, Steps } from "./Patterns";

const INPUT =
  "w-full border border-foreground/20 bg-background px-3 py-2.5 text-base outline-none focus:border-brand-orange";
const PRIMARY =
  "inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";
const SECONDARY =
  "inline-flex items-center gap-2 border border-foreground/25 px-4 py-2.5 text-sm font-semibold transition-colors hover:border-foreground disabled:opacity-60";

const fmt = (n: number) => n.toLocaleString("en-GB");
const pct = (r: number | null) => (r === null ? "n/a" : `${(r * 100).toFixed(r < 0.1 ? 1 : 0)}%`);
const date = (iso: string) => fmtDate(iso);

function Change({ now, before }: { now: number; before: number }) {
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

function Stat({ label, value, sub }: { label: string; value: string; sub: React.ReactNode }) {
  return (
    <div className="bg-card p-5">
      <p className="text-xs font-bold uppercase text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-3xl font-medium tabular-nums">{value}</p>
      <p className="mt-1 text-sm text-muted-foreground">{sub}</p>
    </div>
  );
}

export type AnalyticsView = "settings" | "ai" | "landing";

const COPY: Record<AnalyticsView, { eyebrow: string; title: string; intro: string }> = {
  settings: {
    eyebrow: "Google Analytics",
    title: "Your Google Analytics connection",
    intro:
      "Read only. Once connected, AI visits (in AI search) and Landing pages (in Rankings) fill in from your Google Analytics 4 property, and missed clicks in the Visibility Gap are priced in leads. Nothing is ever changed in Analytics.",
  },
  ai: {
    eyebrow: "AI visits",
    title: "Which pages AI assistants send visitors to",
    intro:
      "Visits from ChatGPT, Claude, Gemini, Perplexity and other assistants, page by page, over the last 28 days against the 28 before. Pages you changed recently are marked, so you can see what happened after.",
  },
  landing: {
    eyebrow: "Landing pages",
    title: "What your Google visitors do on each page",
    intro:
      "Visits from Google search by the page they land on, how many engage, and how many go on to a key event such as an enquiry, sign up or purchase. A page with plenty of visits and few key events needs a clearer next step, not more traffic.",
  },
};

export function AnalyticsPanel({
  state,
  notice,
  view = "settings",
  onSettings,
}: {
  state: AnalyticsState;
  notice: string | null;
  view?: AnalyticsView;
  /** Opens the Google Analytics connection settings. */
  onSettings?: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const [properties, setProperties] = useState<Array<{
    property: string;
    name: string;
    account: string;
  }> | null>(null);
  const [choice, setChoice] = useState("");
  const [showAll, setShowAll] = useState(false);

  const act = async (key: string, task: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(key);
    setError(null);
    try {
      const r = await task();
      if (!r.ok) setError(r.error ?? "Something went wrong.");
      else await router.invalidate();
      return r.ok;
    } catch {
      setError("Something went wrong. Please try again.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const loadProperties = async () => {
    setBusy("list");
    setError(null);
    const r = await listAnalyticsProperties().catch(() => null);
    setBusy(null);
    if (!r) return setError("Something went wrong. Please try again.");
    if (!r.ok) return setError(r.error);
    setProperties(r.properties);
    setChoice(r.properties.find((p) => p.property === state.property?.id)?.property ?? "");
  };

  // Connected with no property yet: show the list straight away, not a button that loads it.
  useEffect(() => {
    if (state.connected && !state.property && properties === null) void loadProperties();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.connected, state.property]);

  const r = state.report;
  const [assistant, setAssistant] = useState<Assistant | null>(null);
  // Per assistant visits come with reports pulled from 1 December 2026.
  const exact = Boolean(r?.ai.pages.some((p) => p.byAssistant));
  const aiPages = !r
    ? []
    : !assistant
      ? r.ai.pages
      : r.ai.pages
          .filter((p) => p.assistants.includes(assistant) || p.byAssistant?.[assistant])
          .map((p) => {
            const own = p.byAssistant?.[assistant];
            return own
              ? {
                  ...p,
                  sessions: own.sessions,
                  prevSessions: own.prevSessions,
                  keyEvents: own.keyEvents,
                }
              : p;
          })
          .filter((p) => p.sessions || p.prevSessions)
          .sort((x, y) => y.sessions - x.sessions || y.prevSessions - x.prevSessions);
  const pageUrl = (page: string) =>
    state.siteUrl && page.startsWith("/") ? `${state.siteUrl.replace(/\/+$/, "")}${page}` : null;
  const organicPages = r ? (showAll ? r.organic.pages : r.organic.pages.slice(0, 25)) : [];

  const picker = (
    <div className="mt-6 max-w-2xl">
      {properties === null ? (
        <button
          type="button"
          onClick={loadProperties}
          disabled={busy === "list"}
          className={PRIMARY}
        >
          {busy === "list" && <Loader2 size={16} className="animate-spin" />}
          {state.property ? "Change property" : "Choose your Analytics property"}
        </button>
      ) : properties.length === 0 ? (
        <Callout kind="fix" title="This Google account has no Analytics 4 properties">
          Sign in to Analytics with the account that owns your site&apos;s property, or ask its
          owner to give this account Viewer access.
        </Callout>
      ) : (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              choice &&
              (await act("choose", () => chooseAnalyticsProperty({ data: { property: choice } })))
            )
              setProperties(null);
          }}
        >
          <label className="block min-w-[280px] flex-1">
            <span className="text-sm font-semibold">Analytics property for {state.siteUrl}</span>
            <select
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              className={`mt-2 ${INPUT}`}
            >
              <option value="">Choose a property</option>
              {properties.map((p) => (
                <option key={p.property} value={p.property}>
                  {p.name}
                  {p.account ? ` (${p.account})` : ""}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={!choice || busy === "choose"} className={PRIMARY}>
            {busy === "choose" && <Loader2 size={16} className="animate-spin" />} Save and read
          </button>
          {state.property && (
            <button type="button" onClick={() => setProperties(null)} className={SECONDARY}>
              Cancel
            </button>
          )}
        </form>
      )}
    </div>
  );

  const copy = COPY[view];
  const notReady = !state.connected || !state.property;
  const compact = state.property && r && (
    <p className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <CheckCircle2 size={15} className="text-brand-olive" />
      From Google Analytics · {state.property.name} · {date(r.start)} to {date(r.end)}
      {onSettings && (
        <button
          type="button"
          onClick={onSettings}
          className="font-semibold text-foreground underline underline-offset-4 hover:text-brand-orange"
        >
          Manage connection
        </button>
      )}
    </p>
  );

  return (
    <section className="border border-foreground/15 bg-card p-6 md:p-10">
      {confirmDialog}
      <p className="text-xs font-bold uppercase text-brand-orange">{copy.eyebrow}</p>
      <h2 className="mt-3 font-display text-3xl font-medium leading-tight">{copy.title}</h2>
      <p className="mt-4 text-base leading-7 text-muted-foreground">{copy.intro}</p>

      {notice && view === "settings" && state.connected && !state.property && (
        <p role="status" className="mt-6 flex items-start gap-2 text-base leading-7">
          <CheckCircle2 size={18} className="mt-1 shrink-0 text-brand-olive" /> {notice}
        </p>
      )}
      {error && <ErrorMessage className="mt-6">{error}</ErrorMessage>}

      {view !== "settings" ? (
        !state.siteUrl ? (
          <p className="mt-8 text-lg">Add a site above first.</p>
        ) : notReady ? (
          <div className="mt-8 border border-foreground/15 bg-background p-6">
            <p className="font-display text-xl">
              {state.connected ? "Choose your Analytics property" : "Connect Google Analytics"}
            </p>
            <p className="mt-2 text-base text-muted-foreground">
              {view === "ai"
                ? "AI visits come from your Google Analytics 4 property."
                : "Landing pages come from your Google Analytics 4 property."}{" "}
              {state.canConnect
                ? "It takes a minute, and it is read only."
                : "The account owner connects it."}
            </p>
            {state.canConnect && onSettings && (
              <button type="button" onClick={onSettings} className={`mt-5 ${PRIMARY}`}>
                <BarChart3 size={16} />{" "}
                {state.connected ? "Choose the property" : "Connect Google Analytics"}
              </button>
            )}
          </div>
        ) : !r ? (
          <p className="mt-8 flex items-center gap-2 text-base">
            <Loader2 size={16} className="animate-spin" /> Reading your Analytics data. Refresh this
            page in a minute.
          </p>
        ) : view === "ai" ? (
          <>
            {compact}
            <div className="mt-6 max-w-sm border border-foreground/15">
              <Stat
                label="AI assistant visits"
                value={fmt(r.ai.sessions)}
                sub={
                  <>
                    <Change now={r.ai.sessions} before={r.ai.prevSessions} /> against{" "}
                    {fmt(r.ai.prevSessions)} the 28 days before
                  </>
                }
              />
            </div>

            <p className="mt-2 text-sm text-muted-foreground">
              A floor, not the full picture: visits from an assistant's app or a copied link often
              arrive with no referrer and count as Direct, and clicks from Google's AI Overviews
              count as Google organic.
            </p>
            {r.ai.byAssistant.length > 0 && (
              <div
                className="mt-4 flex flex-wrap gap-2"
                role="group"
                aria-label="Filter by assistant"
              >
                {r.ai.byAssistant.map((a) => {
                  const on = assistant === a.assistant;
                  return (
                    <button
                      key={a.assistant}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setAssistant(on ? null : a.assistant)}
                      className={`border px-3 py-1.5 text-sm transition-colors ${
                        on
                          ? "border-brand-orange bg-brand-orange/10"
                          : "border-foreground/15 hover:border-brand-orange"
                      }`}
                    >
                      <span className="font-semibold">{a.assistant}</span> {fmt(a.sessions)}{" "}
                      <span className="text-xs">
                        <Change now={a.sessions} before={a.prevSessions} />
                      </span>
                    </button>
                  );
                })}
                {assistant && (
                  <button
                    type="button"
                    onClick={() => setAssistant(null)}
                    className="px-2 py-1.5 text-sm underline underline-offset-4"
                  >
                    Show all
                  </button>
                )}
              </div>
            )}
            {assistant && !exact && (
              <p className="mt-3 text-sm text-muted-foreground">
                Showing pages {assistant} sent visitors to. Visits are for all assistants until the
                next update, which splits them by assistant.
              </p>
            )}
            {aiPages.length === 0 ? (
              <div className="mt-6 border border-dashed border-foreground/20 px-6 py-8 text-center">
                <p className="font-display text-lg">
                  No visits from AI assistants in these 56 days
                </p>
                <p className="mx-auto mt-2 text-base text-muted-foreground">
                  The GEO page check shows what makes a page easier for assistants to cite.
                </p>
              </div>
            ) : (
              <div className="mt-6 overflow-x-auto border border-foreground/15">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-background text-xs font-bold uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3">Page</th>
                      <th className="px-4 py-3 text-right">Visits</th>
                      <th className="px-4 py-3 text-right">Key events</th>
                      <th className="px-4 py-3">From</th>
                      <th className="px-4 py-3">Your last change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {aiPages.slice(0, 50).map((p) => {
                      const c = state.changes[p.page];
                      const url = pageUrl(p.page);
                      return (
                        <tr key={p.page} className="border-t border-foreground/10 align-top">
                          <td className="max-w-[280px] break-all px-4 py-3">
                            {url ? (
                              <PageLink url={url}>{p.page}</PageLink>
                            ) : p.page === "(not set)" ? (
                              <span title="Google Analytics did not record which page these visits landed on">
                                Page not recorded
                              </span>
                            ) : (
                              p.page
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                            {fmt(p.sessions)}{" "}
                            <span className="text-xs">
                              <Change now={p.sessions} before={p.prevSessions} />
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">{fmt(p.keyEvents)}</td>
                          <td className="px-4 py-3">{p.assistants.join(", ")}</td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {c
                              ? `${FIELD_LABEL[c.field as ChangeField] ?? c.field}, ${date(c.on)}`
                              : "No change seen"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : (
          <>
            {compact}
            <div className="mt-6 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-2">
              <Stat
                label="Organic search visits"
                value={fmt(r.organic.sessions)}
                sub={
                  <>
                    <Change now={r.organic.sessions} before={r.organic.prevSessions} /> against{" "}
                    {fmt(r.organic.prevSessions)} the 28 days before
                  </>
                }
              />
              <Stat
                label="Organic key events"
                value={fmt(r.organic.keyEvents)}
                sub={
                  r.propertyKeyEvents === 0
                    ? "No key events are set up in Analytics yet"
                    : r.organic.keySessions !== undefined && r.organic.sessions > 0
                      ? `${pct(r.organic.keySessions / r.organic.sessions)} of organic visits trigger one`
                      : `${fmt(r.organic.keyEvents)} across ${fmt(r.organic.sessions)} organic visits`
                }
              />
            </div>
            {r.propertyKeyEvents === 0 && (
              <p className="mt-4 text-sm text-muted-foreground">
                Mark your enquiry, sign up or purchase events as key events in Google Analytics
                (Admin, Events) to see which pages bring leads.
              </p>
            )}
            {r.organic.keySessions !== undefined &&
              r.organic.sessions > 0 &&
              r.organic.keySessions / r.organic.sessions > 0.5 && (
                <Callout
                  kind="fix"
                  className="mt-4"
                  title="Your key events are not leads yet"
                  details={
                    <Steps
                      items={[
                        "Open Google Analytics for this site.",
                        <>
                          Go to <strong>Admin</strong>, then <strong>Data display</strong>, then{" "}
                          <strong>Events</strong>, and open the <strong>Key events</strong> tab. A
                          filled star means it counts as a lead; click the star to switch it off or
                          on.
                        </>,
                        "Keep only sign ups, enquiries and purchases; switch the rest off.",
                      ]}
                    />
                  }
                >
                  <strong className="text-foreground">
                    {pct(r.organic.keySessions / r.organic.sessions)}
                  </strong>{" "}
                  of visits trigger a key event, so one fires on ordinary visits (a page view or a
                  scroll). Until it is fixed, the Key events and Converting visits columns count
                  every visit.
                </Callout>
              )}

            {r.organic.pages.length === 0 ? (
              <p className="mt-6 text-base text-muted-foreground">
                No organic search visits in these 56 days.
              </p>
            ) : (
              <div className="mt-6 overflow-x-auto border border-foreground/15">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-background text-xs font-bold uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3">Page</th>
                      <th className="px-4 py-3 text-right">Visits</th>
                      <th className="px-4 py-3 text-right">Engaged</th>
                      <th className="px-4 py-3 text-right">Key events</th>
                      <th
                        className="px-4 py-3 text-right"
                        title="Share of visits with at least one key event"
                      >
                        Converting visits
                      </th>
                      <th className="px-4 py-3">Your last change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {organicPages.map((p) => {
                      const c = state.changes[p.page];
                      const url = pageUrl(p.page);
                      return (
                        <tr key={p.page} className="border-t border-foreground/10 align-top">
                          <td className="max-w-[280px] break-all px-4 py-3">
                            {url ? (
                              <PageLink url={url}>{p.page}</PageLink>
                            ) : p.page === "(not set)" ? (
                              <span title="Google Analytics did not record which page these visits landed on">
                                Page not recorded
                              </span>
                            ) : (
                              p.page
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                            {fmt(p.sessions)}{" "}
                            <span className="text-xs">
                              <Change now={p.sessions} before={p.prevSessions} />
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {pct(p.sessions ? p.engaged / p.sessions : null)}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">{fmt(p.keyEvents)}</td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {pct(
                              p.keySessions !== undefined
                                ? p.sessions
                                  ? p.keySessions / p.sessions
                                  : null
                                : conversionRate(p.sessions, p.keyEvents),
                            )}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {c
                              ? `${FIELD_LABEL[c.field as ChangeField] ?? c.field}, ${date(c.on)}`
                              : "No change seen"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {r.organic.pages.length > 25 && (
              <button
                type="button"
                onClick={() => setShowAll(!showAll)}
                className="mt-3 text-sm font-semibold text-brand-orange"
              >
                {showAll ? "Show the top 25" : `Show all ${r.organic.pages.length} pages`}
              </button>
            )}
          </>
        )
      ) : !state.siteUrl ? (
        <p className="mt-8 text-lg">Add a site above to connect Analytics.</p>
      ) : !state.connected ? (
        state.canConnect ? (
          <div className="mt-8 border border-foreground/15 bg-background p-6">
            <p className="font-display text-xl">Connect Google Analytics</p>
            <p className="mt-2 text-base text-muted-foreground">
              Pick the Google account that has your Analytics, even if it is not the one you signed
              in with or the one you used for Search Console. Google will ask you to allow read only
              access. We never change anything in Analytics, and you can disconnect at any time.
            </p>
            <a href="/app/auth/google?connect=analytics" className={`mt-5 ${PRIMARY}`}>
              <BarChart3 size={16} /> Connect Google Analytics
            </a>
          </div>
        ) : (
          <Callout kind="note" className="mt-8" title="The account owner connects Google Analytics">
            Ask them to connect it from this tab.
          </Callout>
        )
      ) : !state.property ? (
        state.canConnect ? (
          picker
        ) : (
          <p className="mt-8 text-base">
            The account owner has not chosen a property for this site yet.
          </p>
        )
      ) : (
        <>
          <div className="mt-8 flex flex-col gap-5 border border-foreground/15 bg-background p-5 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-3">
              <CheckCircle2 size={22} className="mt-0.5 shrink-0 text-brand-olive" />
              <div>
                <p className="text-base font-semibold">Google Analytics connected, read only</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Property: <span className="text-foreground">{state.property.name}</span>
                </p>
                {state.googleEmail && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Google account: <span className="text-foreground">{state.googleEmail}</span>
                  </p>
                )}
                <p className="mt-1 text-sm text-muted-foreground">
                  {r && `Data from ${date(r.start)} to ${date(r.end)}. `}
                  {state.fetchedAt
                    ? `Updated ${date(state.fetchedAt)}, and again every week.`
                    : "First read in progress."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={!state.canUpdate || busy === "update"}
                onClick={() => act("update", () => updateAnalytics())}
                className={SECONDARY}
                title={state.canUpdate ? undefined : "You can update once a day"}
              >
                {busy === "update" ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <RefreshCw size={16} />
                )}
                {state.canUpdate ? "Update now" : "Updated today"}
              </button>
              {state.canConnect && properties === null && (
                <button type="button" onClick={loadProperties} className={SECONDARY}>
                  {busy === "list" && <Loader2 size={16} className="animate-spin" />}
                  Change property
                </button>
              )}
              {state.canConnect && (
                <button
                  type="button"
                  disabled={busy === "disconnect"}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: "Disconnect Google Analytics?",
                        body: "The tool stops reading Analytics and deletes the Analytics data it stored for every site.",
                        confirm: "Disconnect",
                      })
                    )
                      void act("disconnect", () => disconnectAnalytics());
                  }}
                  className="inline-flex items-center gap-2 border border-red-700/60 px-4 py-2.5 text-sm font-semibold text-red-700 transition-colors hover:border-red-700 hover:bg-red-700 hover:text-white disabled:opacity-60 dark:text-red-400"
                >
                  {busy === "disconnect" ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Unplug size={16} />
                  )}
                  Disconnect Google Analytics
                </button>
              )}
            </div>
          </div>
          {properties !== null && picker}
          {state.fetchedAt && (
            <p className="mt-6 text-sm text-muted-foreground">
              See the results in AI search, AI visits, and in Rankings, Landing pages.
            </p>
          )}
        </>
      )}
    </section>
  );
}
