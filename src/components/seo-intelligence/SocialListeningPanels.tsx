// Social listening (SOP-002 automated): the Mentions tab (Monday's brand and
// competitor check, Wednesday's question harvest, the monthly tone overview)
// and the Reviews tab (ratings, unanswered negative reviews, competitors' pain
// points). Both write into the Listening Log, the third tab of the section.
import { useEffect, useState, type ReactNode } from "react";
import { PainPointGroups, QuestionThemes, ReviewReplyButton } from "./AiReads";
import { Loader2, Plus, X } from "lucide-react";
import {
  getListening,
  logListeningReview,
  saveListening,
  setListeningOn,
} from "../../lib/listening-api";
import type { ListeningState, MentionRow } from "../../lib/server/listening.server";
import {
  MAX_TOPICS,
  REVIEW_SOURCES,
  SOURCE_HINT,
  SOURCE_NAME,
  type ReviewSource,
} from "../../lib/listening";
import { fmtDate, fmtNum } from "../../lib/format";
import { Callout, ErrorMessage, InfoHint, calloutAction } from "./Patterns";

const card = "border border-foreground/15 bg-card p-6 md:p-10";
const label = "text-xs font-bold uppercase text-brand-orange";
const primary =
  "inline-flex items-center justify-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50";
const secondary =
  "inline-flex items-center gap-2 border border-foreground/25 px-3 py-1.5 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange disabled:opacity-50";
const input = "w-full border border-foreground/25 bg-background px-3 py-2 text-sm";

const YOU = "you";

function useListening() {
  const [state, setState] = useState<ListeningState | null | undefined>(undefined);
  const load = async () => setState(await getListening().catch(() => null));
  useEffect(() => {
    void load();
  }, []);
  return { state, load };
}

function Loading({ what }: { what: string }) {
  return (
    <section className={`mt-10 ${card}`}>
      <p className="flex items-center gap-2 text-base text-muted-foreground">
        <Loader2 size={16} className="animate-spin" /> Loading {what}
      </p>
    </section>
  );
}

function Upgrade({ onUpgrade, title }: { onUpgrade: () => void; title: string }) {
  return (
    <section className={`mt-10 ${card}`}>
      <p className={label}>Social listening</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">{title}</h2>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        Every week the tool searches news, blogs and forums for your brand, your competitors and the
        questions your audience asks, and logs what it finds. Reviews from Google, Trustpilot,
        Tripadvisor, the App Store and Google Play show your reputation and your competitors&apos;
        weak spots. Social listening comes with Pro.
      </p>
      <button type="button" onClick={onUpgrade} className={`${primary} mt-6`}>
        See Pro
      </button>
    </section>
  );
}

function Message({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "warn" }) {
  return tone === "warn" ? (
    <ErrorMessage>{children}</ErrorMessage>
  ) : (
    <Callout kind="note" className="mt-4">
      {children}
    </Callout>
  );
}

/**
 * Social listening is switched on per site (Pro 1 site, Agency 5). This shows
 * when it is off here, with the switch, or why it cannot be switched on.
 */
function Seat({ state, reload }: { state: ListeningState; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { limit, used } = state.seats;
  const free = used < limit;
  async function switchOn() {
    setBusy(true);
    setError(null);
    const r = await setListeningOn({ data: { on: true } }).catch(() => ({
      ok: false as const,
      error: "That did not work. Please try again.",
    }));
    setBusy(false);
    if (!r.ok) setError(r.error);
    else await reload();
  }
  return (
    <section className={`mt-10 ${card}`}>
      <p className={label}>Social listening</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        Social listening is off for {state.siteUrl}
      </h2>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        Your plan includes social listening on {limit} site{limit === 1 ? "" : "s"}, and{" "}
        {used === 0 ? "none are" : `${used} ${used === 1 ? "is" : "are"}`} switched on.{" "}
        {free
          ? "Switch it on here to start the weekly checks for this site."
          : `To use it here, open one of your other sites and switch it off there first.`}
      </p>
      {free && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void switchOn()}
          className={`${primary} mt-6`}
        >
          {busy && <Loader2 size={16} className="animate-spin" />} Switch on for this site
        </button>
      )}
      {error && <Message tone="warn">{error}</Message>}
    </section>
  );
}

function SwitchOff({ reload }: { reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        if (
          !window.confirm(
            "Switch off social listening for this site? Weekly checks stop; what was found stays.",
          )
        )
          return;
        setBusy(true);
        await setListeningOn({ data: { on: false } }).catch(() => null);
        setBusy(false);
        await reload();
      }}
      className="mt-4 text-sm text-muted-foreground underline underline-offset-4 hover:text-brand-orange"
    >
      Switch off for this site
    </button>
  );
}

const TONE_STYLE: Record<string, string> = {
  negative: "border-brand-orange text-brand-orange",
  neutral: "border-foreground/30 text-muted-foreground",
  positive: "border-brand-olive text-brand-olive",
};

function MentionItem({ m, who }: { m: MentionRow; who: string }) {
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <a
          href={m.url}
          target="_blank"
          rel="noreferrer"
          className="font-semibold hover:text-brand-orange"
        >
          {m.title || m.domain}
        </a>
        <span className="flex shrink-0 flex-wrap gap-2">
          {m.tone && (
            <span
              className={`border px-2 py-0.5 text-[11px] font-bold uppercase ${TONE_STYLE[m.tone]}`}
            >
              {m.tone}
            </span>
          )}
          {m.logged && (
            <span className="border border-foreground/20 px-2 py-0.5 text-[11px] font-bold uppercase text-muted-foreground">
              In your log
            </span>
          )}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {who} · {m.domain}
        {m.pageType && ` · ${m.pageType.replace("message-boards", "forum")}`}
        {m.published && ` · ${fmtDate(m.published)}`}
        {m.emotions.length > 0 && ` · ${m.emotions.join(", ")}`}
      </p>
      {m.snippet && <p className="mt-1 text-sm leading-6 text-muted-foreground">{m.snippet}</p>}
    </li>
  );
}

export function MentionsPanel({ onUpgrade }: { onUpgrade: () => void }) {
  const { state, load } = useListening();
  const [topics, setTopics] = useState<string[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "you" | "competitors" | "negative">("all");

  if (state === undefined) return <Loading what="mentions" />;
  if (!state) return null;
  if (!state.available)
    return <Upgrade onUpgrade={onUpgrade} title="What people say about you and your competitors" />;

  const current = topics ?? state.settings.topics;
  async function save(next: string[]) {
    setBusy(true);
    setError(null);
    const r = await saveListening({
      data: {
        topics: next,
        profiles: state!.settings.profiles as Record<string, Record<string, string>>,
      },
    }).catch(() => ({ ok: false as const, error: "That did not work. Please try again." }));
    setBusy(false);
    if (!r.ok) setError(r.error);
    else {
      setTopics(null);
      setDraft("");
      await load();
    }
  }
  const who = (s: string) => (s === YOU ? "You" : s);
  const shown = state.mentions.filter((m) =>
    filter === "you"
      ? m.kind === "brand"
      : filter === "competitors"
        ? m.kind === "competitor"
        : filter === "negative"
          ? m.tone === "negative"
          : true,
  );
  const negYou = state.mentions.filter((m) => m.kind === "brand" && m.tone === "negative").length;
  const subjects = [YOU, ...state.competitors];

  return (
    <section className="mt-10 space-y-6">
      <div className={card}>
        <p className={label}>Social listening</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          {state.mentions.length
            ? `${fmtNum(state.mentions.filter((m) => m.kind === "brand").length)} new mentions of ${state.brand || "you"} in the last 30 days`
            : "What people say about you and your competitors"}
        </h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          News, blogs and forums are searched every{" "}
          <strong className="text-foreground">Monday</strong> for mentions of{" "}
          {state.brand || "your brand"}
          {state.competitors.length ? " and your competitors" : ""}, and every{" "}
          <strong className="text-foreground">Wednesday</strong> for questions on your topics. New
          finds go into your Listening Log.
          <InfoHint label="what is not searched">
            Facebook groups and other closed communities cannot be searched, so keep checking those
            by hand and add what you find to the log.
          </InfoHint>
        </p>
        <p className="mt-4 text-sm text-muted-foreground">
          {state.siteUrl}
          {state.lastRun.mentions && ` · mentions checked ${fmtDate(state.lastRun.mentions)}`}
          {state.lastRun.questions && ` · questions checked ${fmtDate(state.lastRun.questions)}`}
          {negYou > 0 && ` · ${negYou} negative about you`}
        </p>
        {state.working && (
          <Message>
            <span className="inline-flex items-center gap-2">
              <Loader2 size={16} className="animate-spin" /> Searching now. This takes a minute;
              reload the page to see the results.
            </span>
          </Message>
        )}
        {!state.competitors.length && (
          <Callout
            kind="insight"
            className="mt-4"
            title="Track what is said about your competitors too"
            action={
              <a href="/app#matrix" className={calloutAction}>
                Add competitors
              </a>
            }
          />
        )}
        {error && <Message tone="warn">{error}</Message>}
        {state.seats.limit > 1 && (
          <p className="text-sm text-muted-foreground">
            On for {state.seats.used} of your {state.seats.limit} sites.
          </p>
        )}
        {state.seats.limit > 1 && <SwitchOff reload={load} />}
      </div>

      <div className={card}>
        <p className={label}>Your core topics</p>
        <p className="mt-3 text-base leading-7 text-muted-foreground">
          Up to {MAX_TOPICS} topics your audience asks about. Each week the tool finds new forum
          questions on them, skips the ones your site already answers, and logs the rest as gaps
          with a suggested pain and volume score. You score competitor coverage on Friday.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {current.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-2 border border-foreground/25 px-3 py-1.5 text-sm"
            >
              {t}
              <button
                type="button"
                aria-label={`Remove ${t}`}
                onClick={() => setTopics(current.filter((x) => x !== t))}
                className="text-muted-foreground hover:text-brand-orange"
              >
                <X size={14} />
              </button>
            </span>
          ))}
          {!current.length && <span className="text-sm text-muted-foreground">No topics yet.</span>}
        </div>
        {current.length < MAX_TOPICS && (
          <form
            className="mt-4 flex flex-wrap gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) setTopics([...current, draft.trim()]);
              setDraft("");
            }}
          >
            <label className="sr-only" htmlFor="topic">
              A core topic
            </label>
            <input
              id="topic"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={80}
              placeholder="A topic, for example: order blocks"
              className={`${input} min-w-[240px] flex-1`}
            />
            <button type="submit" disabled={!draft.trim()} className={secondary}>
              <Plus size={14} /> Add
            </button>
          </form>
        )}
        {current.length < MAX_TOPICS && state.topicSuggestions.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">From your clusters:</span>
            {state.topicSuggestions
              .filter((s) => !current.includes(s))
              .slice(0, 6)
              .map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setTopics([...current, s])}
                  className={secondary}
                >
                  <Plus size={12} /> {s}
                </button>
              ))}
          </div>
        )}
        {topics !== null && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void save(current)}
            className={`${primary} mt-5`}
          >
            {busy && <Loader2 size={16} className="animate-spin" />} Save topics
          </button>
        )}
      </div>

      {state.tone.length > 0 && (
        <div className={card}>
          <p className={label}>Tone this month</p>
          <p className="mt-3 text-base leading-7 text-muted-foreground">
            How pages across the web talk about each brand. AI assistants weigh what people say
            about a brand before they recommend it.
          </p>
          <div className="mt-6 space-y-4">
            {subjects
              .map((s) => state.tone.find((t) => t.subject === s.slice(0, 150)))
              .filter((t): t is NonNullable<typeof t> => Boolean(t))
              .map((t) => {
                const total = t.split.positive + t.split.neutral + t.split.negative || 1;
                const top = Object.entries(t.split.emotions).sort((a, b) => b[1] - a[1])[0];
                return (
                  <div
                    key={t.subject}
                    className="grid grid-cols-[minmax(0,180px)_1fr] items-center gap-4 text-sm"
                  >
                    <span className={t.subject === YOU ? "font-bold" : ""}>{who(t.subject)}</span>
                    <div>
                      <div className="flex h-3 w-full overflow-hidden bg-foreground/10" aria-hidden>
                        <span
                          className="bg-brand-olive"
                          style={{ width: `${(t.split.positive / total) * 100}%` }}
                        />
                        <span
                          className="bg-foreground/30"
                          style={{ width: `${(t.split.neutral / total) * 100}%` }}
                        />
                        <span
                          className="bg-brand-orange"
                          style={{ width: `${(t.split.negative / total) * 100}%` }}
                        />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {Math.round((t.split.positive / total) * 100)}% positive,{" "}
                        {Math.round((t.split.neutral / total) * 100)}% neutral,{" "}
                        {Math.round((t.split.negative / total) * 100)}% negative
                        {top && top[1] > 0 && ` · most common feeling: ${top[0]}`}
                      </p>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      <div className={card}>
        <p className={label}>Mentions, last 30 days</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              ["all", "All"],
              ["you", "You"],
              ["competitors", "Competitors"],
              ["negative", "Negative"],
            ] as const
          ).map(([id, name]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`border px-3 py-1.5 text-sm ${filter === id ? "border-brand-orange font-semibold" : "border-foreground/15 text-muted-foreground"}`}
            >
              {name}
            </button>
          ))}
        </div>
        {shown.length === 0 ? (
          <p className="mt-4 text-base text-muted-foreground">
            {state.lastRun.mentions
              ? "Nothing new here in the last 30 days."
              : "The first check is on its way."}
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15">
            {shown.slice(0, 60).map((m) => (
              <MentionItem key={m.id} m={m} who={who(m.subject)} />
            ))}
          </ul>
        )}
      </div>

      <QuestionThemes />

      <div className={card}>
        <p className={label}>Questions asked on forums, last 30 days</p>
        {state.questions.length === 0 ? (
          <p className="mt-4 text-base text-muted-foreground">
            {state.settings.topics.length
              ? "No new questions found yet."
              : "Add your core topics above to start the weekly question harvest."}
          </p>
        ) : (
          <>
            <p className="mt-3 text-sm text-muted-foreground">
              Questions marked In your log were logged as gaps. The rest are already covered on your
              site, or came after the week&apos;s first 15.
            </p>
            <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15">
              {state.questions.slice(0, 60).map((m) => (
                <MentionItem key={m.id} m={m} who={m.subject} />
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

function Stars({ value }: { value: number | null }) {
  return (
    <span className="tabular-nums">
      {value === null ? "No rating" : `${value.toFixed(1)} of 5`}
    </span>
  );
}

export function ReviewsPanel({ onUpgrade }: { onUpgrade: () => void }) {
  const { state, load } = useListening();
  const [draft, setDraft] = useState<Record<string, Record<string, string>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [logged, setLogged] = useState<Set<number>>(new Set());

  if (state === undefined) return <Loading what="reviews" />;
  if (!state) return null;
  if (!state.available)
    return <Upgrade onUpgrade={onUpgrade} title="What customers say in reviews" />;

  const subjects = [YOU, ...state.competitors];
  const profiles = draft ?? (state.settings.profiles as Record<string, Record<string, string>>);
  const set = (subject: string, source: ReviewSource, value: string) =>
    setDraft({ ...profiles, [subject]: { ...(profiles[subject] ?? {}), [source]: value } });
  const who = (s: string) => (s === YOU ? `You (${state.siteUrl})` : s);

  async function save() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const r = await saveListening({ data: { topics: state!.settings.topics, profiles } }).catch(
      () => ({
        ok: false as const,
        error: "That did not work. Please try again.",
      }),
    );
    setBusy(false);
    if (!r.ok) setError(r.error);
    else {
      setDraft(null);
      setNotice("Saved. Reviews are being fetched and usually arrive within the hour.");
      await load();
    }
  }
  async function logIt(id: number) {
    setError(null);
    const r = await logListeningReview({ data: { id } }).catch(() => ({
      ok: false as const,
      error: "That did not work. Please try again.",
    }));
    if (!r.ok) setError(r.error);
    else setLogged((s) => new Set(s).add(id));
  }

  return (
    <section className="mt-10 space-y-6">
      <div className={card}>
        <p className={label}>Reviews</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          What customers say about you and your competitors
        </h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Your ratings show your reputation, and AI assistants read them before recommending a
          business. Your competitors&apos; 1 and 2 star reviews are pain points nobody is answering:
          log them as gaps and write the content that answers them. Checked once a month.
        </p>
        {state.reviewsWaiting > 0 && (
          <Message>
            {state.reviewsWaiting} review check{state.reviewsWaiting === 1 ? " is" : "s are"} on the
            way. Reload the page in a while to see them.
          </Message>
        )}
        {notice && <Message>{notice}</Message>}
        {error && <Message tone="warn">{error}</Message>}
      </div>

      <div className={card}>
        <p className={label}>Where to read reviews</p>
        <p className="mt-3 text-base leading-7 text-muted-foreground">
          Fill in only the places each business has reviews. Leave the rest empty.
          {state.competitors.length === 0 &&
            " Add competitors in the Competitors tab to compare their reviews too."}
        </p>
        <div className="mt-6 space-y-6">
          {subjects.map((subject) => (
            <fieldset key={subject} className="border border-foreground/15 p-4">
              <legend className="px-2 text-sm font-semibold">{who(subject)}</legend>
              <div className="grid gap-4 md:grid-cols-2">
                {REVIEW_SOURCES.map((source) => {
                  const id = `rv-${subject}-${source}`;
                  return (
                    <div key={source}>
                      <label
                        htmlFor={id}
                        className="text-xs font-bold uppercase text-muted-foreground"
                      >
                        {SOURCE_NAME[source]}
                      </label>
                      <input
                        id={id}
                        value={profiles[subject]?.[source] ?? ""}
                        onChange={(e) => set(subject, source, e.target.value)}
                        placeholder={SOURCE_HINT[source]}
                        maxLength={300}
                        className={`${input} mt-1`}
                      />
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
        {draft && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void save()}
            className={`${primary} mt-6`}
          >
            {busy && <Loader2 size={16} className="animate-spin" />} Save and check reviews
          </button>
        )}
      </div>

      {state.totals.length > 0 && (
        <div className={card}>
          <p className={label}>Ratings</p>
          <div className="mt-6 overflow-x-auto border border-foreground/15">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-background text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Business</th>
                  <th className="px-4 py-3">Where</th>
                  <th className="px-4 py-3">Matched as</th>
                  <th className="px-4 py-3">Rating</th>
                  <th className="px-4 py-3 text-right">Reviews</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/10">
                {state.totals
                  .sort((a, b) => Number(b.subject === YOU) - Number(a.subject === YOU))
                  .map((t) => (
                    <tr key={`${t.subject}${t.source}`}>
                      <td className={`px-4 py-3 ${t.subject === YOU ? "font-semibold" : ""}`}>
                        {t.subject === YOU ? "You" : t.subject}
                      </td>
                      <td className="px-4 py-3">{SOURCE_NAME[t.source]}</td>
                      <td className="px-4 py-3 text-muted-foreground">{t.title || "Not shown"}</td>
                      <td className="px-4 py-3">
                        <Stars value={t.rating} />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {t.reviews === null ? "Not shown" : fmtNum(t.reviews)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Check the Matched as column: if it shows another business, correct what you typed above.
          </p>
        </div>
      )}

      <div className={card}>
        <p className={label}>Your negative reviews with no reply</p>
        {state.unanswered.length === 0 ? (
          <p className="mt-4 text-base text-muted-foreground">
            {state.totals.some((t) => t.subject === YOU)
              ? "None. Every recent 1 or 2 star review has a reply."
              : "Add where your reviews are above to check."}
          </p>
        ) : (
          <>
            <p className="mt-3 text-base leading-7 text-muted-foreground">
              A calm, helpful reply shows future customers, and AI assistants, that you deal with
              problems. Reply on the review site itself.
            </p>
            <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15">
              {state.unanswered.map((r) => (
                <li key={r.id} className="px-4 py-3 text-sm">
                  <p className="text-xs text-muted-foreground">
                    {SOURCE_NAME[r.source]} · {r.rating} star{r.rating === 1 ? "" : "s"}
                    {r.published && ` · ${fmtDate(r.published)}`}
                  </p>
                  <p className="mt-1 leading-6">{r.text || "No text, rating only."}</p>
                  {r.text && <ReviewReplyButton reviewId={r.id} />}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <PainPointGroups />

      <div className={card}>
        <p className={label}>Competitors&apos; pain points</p>
        {state.painPoints.length === 0 ? (
          <p className="mt-4 text-base text-muted-foreground">
            {state.competitors.length
              ? "No 1 or 2 star competitor reviews found yet."
              : "Add competitors in the Competitors tab, then where their reviews are above."}
          </p>
        ) : (
          <>
            <p className="mt-3 text-base leading-7 text-muted-foreground">
              What your competitors&apos; unhappy customers wish they had. Log one as a gap and it
              goes to your Listening Log with the review as the angle, ready for Friday&apos;s
              scoring.
            </p>
            <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15">
              {state.painPoints.map((r) => {
                const done = r.logged || logged.has(r.id);
                return (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-muted-foreground">
                        {r.subject} · {SOURCE_NAME[r.source]} · {r.rating} star
                        {r.rating === 1 ? "" : "s"}
                        {r.published && ` · ${fmtDate(r.published)}`}
                      </p>
                      <p className="mt-1 leading-6">{r.text || "No text, rating only."}</p>
                    </div>
                    {done ? (
                      <span className="text-xs font-bold uppercase text-brand-olive">
                        In your log
                      </span>
                    ) : (
                      <button type="button" onClick={() => void logIt(r.id)} className={secondary}>
                        <Plus size={14} /> Log as gap
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
