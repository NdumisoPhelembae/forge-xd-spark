// This week, at the top of Overview: the most valuable things to do on the
// site, gathered from every tool and ranked by clicks a month at stake. Each
// opens the tool that does it; Mark done logs it and checks it 28 days later.
import { useRouter } from "@tanstack/react-router";
import { ArrowRight, Check, ChevronDown, Loader2, RotateCcw } from "lucide-react";
import { useState } from "react";
import { KIND_LABEL, type Action } from "../../lib/actions";
import { markActionDone, undoAction } from "../../lib/actions-api";
import type { ThisWeek as ThisWeekState } from "../../lib/server/actions.server";
import { fmtDate } from "../../lib/format";
import { usePageProfile } from "./PageProfile";

const VERDICT = {
  better: "text-brand-olive",
  worse: "text-brand-orange",
  same: "text-muted-foreground",
  waiting: "text-muted-foreground",
} as const;

export function ThisWeek({
  state,
  onOpen,
  onRewrite,
  onPage,
}: {
  state: ThisWeekState;
  onOpen: (tab: Action["tab"]) => void;
  onRewrite: (keyword: string) => void;
  onPage?: ((url: string) => void) | undefined;
}) {
  const router = useRouter();
  const openPage = usePageProfile() ?? onPage;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const list = state.actions.slice(0, all ? 10 : 5);

  async function done(key: string) {
    setBusy(key);
    setError(null);
    const r = await markActionDone({ data: { key } }).catch(() => ({
      ok: false as const,
      error: "Something went wrong. Please try again.",
    }));
    if (!r.ok) setError(r.error);
    else await router.invalidate();
    setBusy(null);
  }
  async function undo(id: number) {
    setBusy(`undo:${id}`);
    await undoAction({ data: { id } }).catch(() => null);
    await router.invalidate();
    setBusy(null);
  }

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
      <p className="text-xs font-bold uppercase text-brand-orange">This week</p>
      <h2 className="mt-3 font-display text-3xl font-medium">
        What to do next, worth the most first
      </h2>
      <p className="mt-3 max-w-3xl text-base leading-7 text-muted-foreground">
        Gathered from every tool and ranked by the clicks a month at stake. Mark one done when you
        have made the change: it goes on your timeline and is checked 28 days later.
      </p>
      {error && (
        <p
          role="alert"
          className="mt-4 border-l-2 border-brand-orange bg-background px-4 py-3 text-base"
        >
          {error}
        </p>
      )}
      {list.length === 0 ? (
        <p className="mt-6 border border-foreground/15 bg-background px-4 py-3 text-base">
          Nothing pressing right now. Connect Search Console and run a site audit so the tools have
          something to recommend.
        </p>
      ) : (
        <ol className="mt-6 divide-y divide-foreground/10 border border-foreground/15">
          {list.map((a, i) => (
            <li key={a.key} className="grid gap-3 p-4 md:grid-cols-[2rem_1fr_auto] md:items-start">
              <span className="font-display text-xl font-medium tabular-nums text-muted-foreground">
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase text-muted-foreground">
                  {KIND_LABEL[a.kind]}
                </p>
                <p className="mt-1 text-base font-semibold">{a.title}</p>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{a.detail}</p>
                <p className="mt-1 text-sm font-semibold text-brand-orange">{a.valueLabel}</p>
                {a.page && openPage && (
                  <button
                    type="button"
                    onClick={() => openPage(a.page!)}
                    className="mt-1 text-sm font-semibold underline underline-offset-4 hover:text-brand-orange"
                  >
                    See everything about this page
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2 md:justify-end">
                <button
                  type="button"
                  onClick={() =>
                    a.kind === "rewrite" && a.keyword ? onRewrite(a.keyword) : onOpen(a.tab)
                  }
                  className="inline-flex items-center gap-1.5 bg-brand-orange px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-brand-ember"
                >
                  {a.kind === "rewrite" ? "Rewrite" : "Open"} <ArrowRight size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => void done(a.key)}
                  disabled={busy === a.key}
                  className="inline-flex items-center gap-1.5 border border-foreground/25 px-4 py-2 text-sm font-semibold hover:border-foreground/60 disabled:opacity-60"
                >
                  {busy === a.key ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Check size={14} />
                  )}
                  Mark done
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {state.actions.length > 5 && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          aria-expanded={all}
          className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-orange hover:text-brand-ember"
        >
          {all ? "Show the top 5" : `Show ${state.actions.length - 5} more`}
          <ChevronDown size={15} className={all ? "rotate-180" : ""} />
        </button>
      )}
      {state.done.length > 0 && (
        <div className="mt-6 border-t border-foreground/10 pt-4">
          <button
            type="button"
            onClick={() => setDoneOpen((v) => !v)}
            aria-expanded={doneOpen}
            className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            Done recently ({state.done.length})
            <ChevronDown size={15} className={doneOpen ? "rotate-180" : ""} />
          </button>
          {doneOpen && (
            <ul className="mt-3 divide-y divide-foreground/10 text-sm">
              {state.done.map((d) => (
                <li key={d.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="font-semibold">{d.title}</span>
                    <span className="block text-muted-foreground">Done {fmtDate(d.doneOn)}</span>
                    <span className={`block ${VERDICT[d.check.verdict]}`}>{d.check.sentence}</span>
                  </span>
                  {d.check.verdict === "waiting" && (
                    <button
                      type="button"
                      onClick={() => void undo(d.id)}
                      disabled={busy === `undo:${d.id}`}
                      className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
                    >
                      <RotateCcw size={13} /> Undo
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
