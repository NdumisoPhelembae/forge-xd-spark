// AI answers: what ChatGPT, Gemini and Google AI Mode say when people ask the
// questions a site tracks, whether they cite the site, who they cite instead,
// and what the AI searched for. Pro and above also see what ChatGPT, Claude
// and Gemini know about the brand from training alone.
import { Fragment, useEffect, useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import {
  addAiQuestions,
  getAiAnswer,
  getAiAnswers,
  planAiFanout,
  removeAiQuestion,
} from "../../lib/ai-answers-api";
import { MODEL_NAME, PLATFORM_NAME, type Platform } from "../../lib/ai-answers";
import type { AiAnswersState, PlatformCell } from "../../lib/server/ai-answers.server";
import { fmtDate, fmtNum } from "../../lib/format";
import { monthName } from "../../lib/report-period";
import { WhyCitedBox } from "./AiReads";
import { Callout, ErrorMessage, calloutAction } from "./Patterns";

const primary =
  "inline-flex items-center justify-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50";
const secondary =
  "inline-flex items-center gap-2 border border-foreground/25 px-4 py-2 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange disabled:opacity-50";
const card = "border border-foreground/15 bg-card p-6 md:p-10";
const label = "text-xs font-bold uppercase text-brand-orange";

function Cell({ cell, onOpen }: { cell: PlatformCell | undefined; onOpen: () => void }) {
  if (!cell) return <span className="text-sm text-muted-foreground">Waiting</span>;
  const text =
    cell.status === "cited"
      ? `Cited${cell.citeRank ? ` #${cell.citeRank}` : ""}`
      : cell.status === "named"
        ? "Named, no link"
        : "Not there";
  const tone =
    cell.status === "cited"
      ? "border-brand-olive text-brand-olive"
      : cell.status === "named"
        ? "border-foreground/40 text-foreground"
        : "border-foreground/20 text-muted-foreground";
  return (
    <button type="button" onClick={onOpen} className="text-left">
      <span className={`inline-block border px-2 py-0.5 text-xs font-bold uppercase ${tone}`}>
        {text}
      </span>
      {cell.weeks > 1 && (
        <span className="mt-1 block text-xs text-muted-foreground">
          Cited {cell.citedWeeks} of the last {cell.weeks} weeks
        </span>
      )}
    </button>
  );
}

function Detail({
  id,
  platform,
  cited,
  site,
}: {
  id: number;
  platform: Platform;
  cited: boolean;
  site: string | null;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof getAiAnswer>> | undefined>();
  useEffect(() => {
    let live = true;
    getAiAnswer({ data: { id, platform } })
      .then((d) => live && setData(d))
      .catch(() => live && setData(null));
    return () => {
      live = false;
    };
  }, [id, platform]);
  if (data === undefined)
    return <p className="text-sm text-muted-foreground">Loading the answer…</p>;
  if (!data) return <p className="text-sm text-muted-foreground">No answer saved yet.</p>;
  const ownHost = (site ?? "")
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
  const others = data.sources.some(
    (s) => s.domain.replace(/^www\./, "").toLowerCase() !== ownHost?.toLowerCase(),
  );
  return (
    <>
      <div className="grid gap-6 md:grid-cols-[2fr_1fr]">
        <div>
          <p className="text-xs font-bold uppercase text-muted-foreground">
            {PLATFORM_NAME[platform]}, week of {fmtDate(data.week)}
          </p>
          <div className="mt-2 max-h-80 overflow-y-auto whitespace-pre-wrap border border-foreground/10 bg-background p-4 text-sm leading-6">
            {data.answer || "The answer had no text."}
          </div>
        </div>
        <div>
          <p className="text-xs font-bold uppercase text-muted-foreground">Sources cited</p>
          {data.sources.length ? (
            <ol className="mt-2 space-y-1 text-sm">
              {data.sources.map((s, i) => (
                <li key={`${s.url}${i}`} className="break-all">
                  {i + 1}.{" "}
                  <a
                    href={s.url || `https://${s.domain}`}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-brand-orange"
                  >
                    {s.domain}
                  </a>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">No sources were cited.</p>
          )}
          {data.fanout.length > 0 && (
            <>
              <p className="mt-4 text-xs font-bold uppercase text-muted-foreground">
                What it searched for
              </p>
              <ul className="mt-2 space-y-1 text-sm">
                {data.fanout.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      {!cited && others && <WhyCitedBox questionId={id} platform={platform} site={site} />}
    </>
  );
}

export function AiAnswersPanel({ onUpgrade }: { onUpgrade: () => void }) {
  const [state, setState] = useState<AiAnswersState | null | undefined>(undefined);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: number; platform: Platform } | null>(null);
  const [planned, setPlanned] = useState<Set<string>>(new Set());
  const [knownOpen, setKnownOpen] = useState<number | null>(null);

  async function load() {
    setState(await getAiAnswers().catch(() => null));
  }
  useEffect(() => {
    void load();
  }, []);

  async function add(questions: string[]) {
    setBusy(true);
    setError(null);
    const r = await addAiQuestions({ data: { questions } }).catch(() => ({
      ok: false as const,
      error: "That did not work. Please try again.",
    }));
    setBusy(false);
    if (!r.ok) setError(r.error);
    else {
      setDraft("");
      await load();
    }
  }
  async function remove(id: number) {
    setError(null);
    const r = await removeAiQuestion({ data: { id } }).catch(() => ({
      ok: false as const,
      error: "That did not work. Please try again.",
    }));
    if (!r.ok) setError(r.error);
    else await load();
  }
  async function plan(query: string) {
    setError(null);
    const r = await planAiFanout({ data: { query } }).catch(() => ({
      ok: false as const,
      error: "That did not work. Please try again.",
    }));
    if (!r.ok) setError(r.error);
    else setPlanned((p) => new Set(p).add(query));
  }

  if (state === undefined)
    return (
      <section className={`mt-10 ${card}`}>
        <p className="flex items-center gap-2 text-base text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Loading AI answers
        </p>
      </section>
    );
  if (!state) return null;

  if (!state.available)
    return (
      <section className={`mt-10 ${card}`}>
        <p className={label}>AI answers</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          See whether ChatGPT and Gemini cite you
        </h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Track the questions your customers ask AI assistants, every week. Starter tracks 10
          questions on ChatGPT and Gemini.
        </p>
        <button type="button" onClick={onUpgrade} className={`${primary} mt-6`}>
          See Starter
        </button>
      </section>
    );

  const h = state.headline;
  const full = state.questions.length >= state.limit;
  const maxTrend = Math.max(1, ...state.trend.map((t) => t.answers));
  const maxVoice = Math.max(1, ...state.shareOfVoice.map((s) => s.answers));

  return (
    <section className="mt-10 space-y-6">
      <div className={card}>
        <p className={label}>AI answers</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          {h
            ? `Cited in ${fmtNum(h.cited)} of ${fmtNum(h.answers)} AI answers this week`
            : "What AI assistants say when people ask about your topic"}
        </h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Every week, each question you track is asked on{" "}
          {state.platforms
            .map((p) => PLATFORM_NAME[p])
            .join(", ")
            .replace(/, ([^,]*)$/, " and $1")}
          , the way people see them.
        </p>
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-base">
          <div>
            <dt className="inline font-semibold">Cited</dt>
            <dd className="inline text-muted-foreground"> the answer links to your site</dd>
          </div>
          <div>
            <dt className="inline font-semibold">Named</dt>
            <dd className="inline text-muted-foreground"> it mentions your brand without a link</dd>
          </div>
          <div>
            <dt className="inline font-semibold">Judge by 4 weeks</dt>
            <dd className="inline text-muted-foreground"> answers change from week to week</dd>
          </div>
        </dl>
        <p className="mt-4 text-base text-muted-foreground">
          {state.siteUrl} · {fmtNum(state.questions.length)} of {fmtNum(state.limit)} questions
          {state.latestWeek && ` · week of ${fmtDate(state.latestWeek)}`}
          {h && h.named > 0 && ` · named without a link in ${fmtNum(h.named)} more`}
        </p>
        {!state.country && (
          <Callout
            kind="fix"
            className="mt-4"
            title="Choose your country to start the checks"
            action={
              <a href="/app#gap" className={calloutAction}>
                Open Visibility Gap
              </a>
            }
          >
            AI answers depend on where the question is asked, so nothing is checked until a country
            is set in the Visibility Gap report.
          </Callout>
        )}
        {state.pending > 0 && (
          <Callout
            kind="note"
            className="mt-4"
            title={`${fmtNum(state.pending)} answer${state.pending === 1 ? " is" : "s are"} on the way`}
          >
            They usually arrive within the hour; reload the page to see them.
          </Callout>
        )}
        {error && <ErrorMessage className="mt-4">{error}</ErrorMessage>}
      </div>

      <div className={card}>
        <p className={label}>Questions you track</p>
        {!full && (
          <form
            className="mt-4 flex flex-wrap gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) void add([draft]);
            }}
          >
            <label className="sr-only" htmlFor="ai-question">
              A question people ask an AI assistant
            </label>
            <input
              id="ai-question"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="A question your customers ask, for example: What is the best forex course in South Africa?"
              maxLength={300}
              className="min-w-[280px] flex-1 border border-foreground/25 bg-background px-4 py-3 text-base"
            />
            <button type="submit" disabled={busy || !draft.trim()} className={primary}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Track it
            </button>
          </form>
        )}
        {!full && state.suggestions.length > 0 && (
          <div className="mt-5">
            <p className="text-sm text-muted-foreground">
              Suggested from your Search Console searches. Click one to track it.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {state.suggestions
                .slice(0, Math.max(0, state.limit - state.questions.length))
                .map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={busy}
                    onClick={() => void add([s])}
                    className={secondary}
                  >
                    <Plus size={14} /> {s}
                  </button>
                ))}
            </div>
          </div>
        )}
        {full && (
          <p className="mt-3 text-base text-muted-foreground">
            You are tracking the most questions your plan allows. Remove one to add another.
          </p>
        )}

        {state.questions.length > 0 && (
          <div className="mt-6 overflow-x-auto border border-foreground/15">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="bg-background text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Question</th>
                  {state.platforms.map((p) => (
                    <th key={p} className="px-4 py-3">
                      {PLATFORM_NAME[p]}
                    </th>
                  ))}
                  <th className="px-4 py-3">Cited instead</th>
                  <th className="px-4 py-3">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/10">
                {state.questions.map((q) => (
                  <Fragment key={q.id}>
                    <tr className="align-top">
                      <td className="max-w-[320px] px-4 py-3 font-semibold">{q.question}</td>
                      {state.platforms.map((p) => (
                        <td key={p} className="px-4 py-3">
                          <Cell
                            cell={q.cells[p]}
                            onOpen={() =>
                              setOpen((o) =>
                                o?.id === q.id && o.platform === p
                                  ? null
                                  : { id: q.id, platform: p },
                              )
                            }
                          />
                        </td>
                      ))}
                      <td className="px-4 py-3 text-muted-foreground">
                        {q.instead.length ? q.instead.join(", ") : "None"}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void remove(q.id)}
                          aria-label={`Stop tracking ${q.question}`}
                          className="text-muted-foreground hover:text-brand-orange"
                        >
                          <X size={16} />
                        </button>
                      </td>
                    </tr>
                    {open?.id === q.id && (
                      <tr>
                        <td
                          colSpan={state.platforms.length + 3}
                          className="bg-background px-4 py-5"
                        >
                          <Detail
                            id={q.id}
                            platform={open.platform}
                            cited={q.cells[open.platform]?.status === "cited"}
                            site={state.siteUrl ?? null}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {state.questions.length > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            Click a result to read the full answer, its sources and what the AI searched for.
          </p>
        )}
      </div>

      {state.trend.length > 1 && (
        <div className={card}>
          <p className={label}>Citations week by week</p>
          <div
            className="mt-6 flex h-40 items-end gap-2"
            role="img"
            aria-label="Answers that cited your site, by week"
          >
            {state.trend.map((t) => (
              <div key={t.week} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-xs tabular-nums text-muted-foreground">{t.cited}</span>
                <div
                  className="relative w-full bg-foreground/10"
                  style={{ height: `${(t.answers / maxTrend) * 120}px` }}
                >
                  <div
                    className="absolute bottom-0 w-full bg-brand-olive"
                    style={{ height: `${t.answers ? (t.cited / t.answers) * 100 : 0}%` }}
                  />
                </div>
                <span className="text-[11px] text-muted-foreground">
                  {fmtDate(t.week).replace(/ \d{4}$/, "")}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            The filled part of each bar is answers that cited you. The whole bar is every answer
            checked that week.
          </p>
        </div>
      )}

      {h && state.shareOfVoice.length > 0 && (
        <div className={card}>
          <p className={label}>Who AI cites most</p>
          <p className="mt-3 text-base leading-7 text-muted-foreground">
            The sites cited most across this week&apos;s answers. Competitors you track are marked.
          </p>
          <ul className="mt-6 space-y-3">
            {state.shareOfVoice.map((s) => (
              <li
                key={s.domain}
                className="grid grid-cols-[minmax(0,220px)_1fr_48px] items-center gap-4 text-sm"
              >
                <span className={`truncate ${s.you ? "font-bold" : ""}`}>
                  {s.domain}
                  {s.you && " (you)"}
                  {s.competitor && (
                    <span className="ml-2 border border-brand-orange px-1.5 py-0.5 text-[10px] font-bold uppercase text-brand-orange">
                      Competitor
                    </span>
                  )}
                </span>
                <span className="h-2 bg-foreground/10">
                  <span
                    className={`block h-full ${s.you ? "bg-brand-olive" : s.competitor ? "bg-brand-orange" : "bg-foreground/40"}`}
                    style={{ width: `${(s.answers / maxVoice) * 100}%` }}
                  />
                </span>
                <span className="text-right tabular-nums">{s.answers}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {state.fanout.length > 0 && (
        <div className={card}>
          <p className={label}>What AI searched for</p>
          <p className="mt-3 text-base leading-7 text-muted-foreground">
            Before answering, ChatGPT runs its own searches. These are the ones it ran for your
            questions in the last four weeks. Ranking for them is how you get cited.
          </p>
          <ul className="mt-6 divide-y divide-foreground/10 border border-foreground/15">
            {state.fanout.map((f) => {
              const done = f.planned || planned.has(f.query);
              return (
                <li
                  key={f.query}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <span>
                    {f.query}
                    <span className="ml-2 text-muted-foreground">
                      {f.times} time{f.times === 1 ? "" : "s"}
                    </span>
                  </span>
                  {state.canPlan &&
                    (done ? (
                      <span className="text-xs font-bold uppercase text-brand-olive">
                        In your content plan
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void plan(f.query)}
                        className={secondary}
                      >
                        <Plus size={14} /> Add to content plan
                      </button>
                    ))}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className={card}>
        <p className={label}>What AI knows about you</p>
        <h3 className="mt-4 font-display text-xl font-medium md:text-2xl">
          The brand as ChatGPT, Claude and Gemini know it, with web search off
        </h3>
        <p className="mt-3 text-base leading-7 text-muted-foreground">
          With no web search, an AI answers only from what it learned in training. Known means it
          already knows your brand: that builds slowly, from being mentioned widely across the web.
          Cited above means it finds your pages when it searches. If you are found but not known,
          work on brand mentions and reviews. If you are known but not found, work on your pages.
        </p>
        {!state.known ? (
          <div className="mt-6 border border-brand-orange/40 bg-background p-5">
            <p className="text-base">This monthly check comes with Pro.</p>
            <button type="button" onClick={onUpgrade} className={`${primary} mt-4`}>
              See Pro
            </button>
          </div>
        ) : state.knownRows.length === 0 ? (
          <p className="mt-6 text-base text-muted-foreground">
            {state.questions.length
              ? "The first check runs within the hour and repeats every month."
              : "Track at least one question above to start the monthly check."}
          </p>
        ) : (
          <div className="mt-6 overflow-x-auto border border-foreground/15">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-background text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Assistant</th>
                  <th className="px-4 py-3">Question</th>
                  <th className="px-4 py-3">Result</th>
                  <th className="px-4 py-3">Competitors named</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/10">
                {state.knownRows.map((k, i) => (
                  <Fragment key={`${k.model}${k.question}`}>
                    <tr className="align-top">
                      <td className="px-4 py-3">
                        <span className="font-semibold">{MODEL_NAME[k.model]}</span>
                        {k.modelName && (
                          <span className="block text-xs text-muted-foreground">{k.modelName}</span>
                        )}
                      </td>
                      <td className="max-w-[300px] px-4 py-3">{k.question}</td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setKnownOpen((o) => (o === i ? null : i))}
                          className="text-left"
                        >
                          <span
                            className={`inline-block border px-2 py-0.5 text-xs font-bold uppercase ${
                              k.knows
                                ? "border-brand-olive text-brand-olive"
                                : "border-foreground/20 text-muted-foreground"
                            }`}
                          >
                            {k.knows ? "Knows you" : "Does not know you"}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            Read the answer
                          </span>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {k.competitors.length ? k.competitors.join(", ") : "None"}
                      </td>
                    </tr>
                    {knownOpen === i && (
                      <tr>
                        <td colSpan={4} className="bg-background px-4 py-5">
                          <div className="max-h-72 overflow-y-auto whitespace-pre-wrap text-sm leading-6">
                            {k.answer || "The answer had no text."}
                          </div>
                          <p className="mt-3 text-xs text-muted-foreground">
                            Check that what it says is right. A wrong description is worth fixing on
                            your About page and in the places that describe you.
                          </p>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
            <p className="px-4 py-3 text-xs text-muted-foreground">
              Checked in {monthName(state.knownRows[0]!.month)}. Repeats every month.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
