// The intelligence layer at the top of a tab: "What this means for you" (part of
// the plan, no credits) and "Ask about this" (a question about this tab only,
// using credits). Hidden on Free and when AI is not set up.
import { useEffect, useState } from "react";
import { Loader2, Send, Sparkles } from "lucide-react";
import { askAboutTab, getInsight, type InsightState } from "../../lib/insight-api";
import { FEATURE_ESTIMATE } from "../../lib/ai-credits";
import { fmtDate } from "../../lib/format";

type Turn = { role: "user" | "assistant"; content: string };

export function TabInsight({ tab }: { tab: string }) {
  const [state, setState] = useState<InsightState | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [used, setUsed] = useState(0);

  useEffect(() => {
    let live = true;
    setState(undefined);
    setTurns([]);
    setUsed(0);
    setAsking(false);
    getInsight({ data: { tab } })
      .then((s) => live && setState(s))
      .catch(
        () =>
          live && setState({ available: false, insight: null, writtenAt: null, pending: false }),
      );
    return () => {
      live = false;
    };
  }, [tab]);

  if (state && !state.available) return null;

  async function ask() {
    const q = question.trim();
    if (!q) return;
    setBusy(true);
    setError(null);
    const r = await askAboutTab({ data: { tab, question: q, history: turns } }).catch(() => ({
      ok: false as const,
      error: "That did not work. No credits were used.",
    }));
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setTurns((t) => [...t, { role: "user", content: q }, { role: "assistant", content: r.answer }]);
    setUsed((u) => u + r.credits);
    setQuestion("");
  }

  const i = state?.insight;
  return (
    <section
      aria-label="What this means for you"
      className="mt-10 border border-brand-orange/30 bg-card p-6 md:p-8"
    >
      <p className="inline-flex items-center gap-2 text-xs font-bold uppercase text-brand-orange">
        <Sparkles size={14} /> What this means for you
      </p>
      {state === undefined ? (
        <p className="mt-3 flex items-center gap-2 text-base text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Reading this tab
        </p>
      ) : !i ? (
        <p className="mt-3 text-base text-muted-foreground">
          {state.pending
            ? "Being written now. Reload in a moment."
            : "Nothing to explain here yet."}
        </p>
      ) : (
        <>
          <p className="mt-3 font-display text-xl font-medium leading-8">{i.headline}</p>
          {i.points.length > 0 && (
            <ul className="mt-4 space-y-3">
              {i.points.map((p) => (
                <li key={p.title} className="text-base leading-7">
                  <span className="font-semibold">{p.title}.</span>{" "}
                  <span className="text-muted-foreground">{p.detail}</span>
                </li>
              ))}
            </ul>
          )}
          {i.next && (
            <p className="mt-4 border-l-2 border-brand-orange bg-background px-4 py-3 text-base">
              <span className="font-semibold">Do this first: </span>
              {i.next}
            </p>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Written from this tab&apos;s data{state.writtenAt && ` on ${fmtDate(state.writtenAt)}`}.
            The tool works out the numbers; AI explains them.
          </p>
        </>
      )}

      {state !== undefined && (
        <div className="mt-5 border-t border-foreground/10 pt-4">
          {!asking ? (
            <button
              type="button"
              onClick={() => setAsking(true)}
              className="text-sm font-semibold text-brand-orange underline underline-offset-4"
            >
              Ask about this tab (about {FEATURE_ESTIMATE.ask} credits a question)
            </button>
          ) : (
            <div>
              {turns.length > 0 && (
                <ul className="mb-4 space-y-3">
                  {turns.map((t, n) => (
                    <li
                      key={n}
                      className={`whitespace-pre-wrap text-sm leading-6 ${t.role === "user" ? "font-semibold" : "border-l-2 border-foreground/20 pl-3 text-muted-foreground"}`}
                    >
                      {t.content}
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void ask();
                }}
              >
                <label htmlFor={`ask-${tab}`} className="sr-only">
                  Your question about this tab
                </label>
                <input
                  id={`ask-${tab}`}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  maxLength={500}
                  placeholder="For example: which of these should I fix first, and why?"
                  className="min-w-[240px] flex-1 border border-foreground/25 bg-background px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={busy || !question.trim()}
                  className="inline-flex items-center gap-2 bg-brand-orange px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-brand-ember disabled:opacity-50"
                >
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Ask
                </button>
              </form>
              <p className="mt-2 text-xs text-muted-foreground">
                Answers come only from this tab&apos;s data.
                {used > 0 && ` ${used} credit${used === 1 ? "" : "s"} used so far.`}
              </p>
              {error && (
                <p
                  role="alert"
                  className="mt-2 border-l-2 border-brand-orange bg-background px-3 py-2 text-sm"
                >
                  {error}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
