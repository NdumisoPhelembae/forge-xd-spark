// First steps for a new account: each step links to where it is done and
// ticks itself off from the account's real data. Hidden once every step is
// done, or when the person closes it (remembered in this browser).
import { ArrowRight, Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ChecklistStep } from "../../lib/server/site-summary.server";

const KEY = "fx_first_steps_closed";

export function FirstSteps({
  steps,
  onOpen,
}: {
  steps: ChecklistStep[];
  onOpen: (tab: NonNullable<ChecklistStep["tab"]>) => void;
}) {
  const [closed, setClosed] = useState(true);
  useEffect(() => {
    try {
      setClosed(window.localStorage.getItem(KEY) === "1");
    } catch {
      setClosed(false);
    }
  }, []);
  const done = steps.filter((s) => s.done).length;
  if (!steps.length || closed || done === steps.length) return null;
  const next = steps.find((s) => !s.done);
  const close = () => {
    setClosed(true);
    try {
      window.localStorage.setItem(KEY, "1");
    } catch {
      // Closed for this visit only.
    }
  };
  return (
    <section className="mt-8 border border-foreground/15 bg-card p-6 md:p-8 print:hidden">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase text-brand-orange">First steps</p>
          <h2 className="mt-2 font-display text-2xl font-medium">
            {done} of {steps.length} done
          </h2>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Close first steps"
          className="p-1 text-muted-foreground hover:text-foreground"
        >
          <X size={18} />
        </button>
      </div>
      <div className="mt-3 h-1.5 bg-foreground/10" aria-hidden>
        <div
          className="h-1.5 bg-brand-orange"
          style={{ width: `${(done / steps.length) * 100}%` }}
        />
      </div>
      <ol className="mt-5 divide-y divide-foreground/10">
        {steps.map((s, i) => (
          <li key={s.id} className="flex items-start gap-4 py-3">
            <span
              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center border text-xs font-bold ${
                s.done
                  ? "border-brand-olive bg-brand-olive text-primary-foreground"
                  : "border-foreground/30"
              }`}
            >
              {s.done ? <Check size={14} /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`font-semibold ${s.done ? "text-muted-foreground line-through" : ""}`}>
                {s.label}
              </p>
              {!s.done && <p className="mt-0.5 text-sm leading-6 text-muted-foreground">{s.why}</p>}
            </div>
            {!s.done &&
              (s.href || s.tab) &&
              (() => {
                const cls = `inline-flex shrink-0 items-center gap-1 text-sm font-semibold ${
                  s === next ? "text-brand-orange" : "text-foreground"
                }`;
                const label = s.action ?? (s === next ? "Start" : "Open");
                // Connect goes straight to Google's screen, not to a tab with another button.
                return s.href ? (
                  <a href={s.href} className={cls}>
                    {label} <ArrowRight size={14} />
                  </a>
                ) : (
                  <button type="button" onClick={() => onOpen(s.tab!)} className={cls}>
                    {label} <ArrowRight size={14} />
                  </button>
                );
              })()}
          </li>
        ))}
      </ol>
    </section>
  );
}
