// First steps for a new account: each step starts its own action and ticks
// itself off from the account's real data. Connect goes straight to Google's
// screen; once connected, the property picker opens right here, under its step,
// with the list already loaded (Ndumiso, 7 December 2026: people struggled
// when Connect or Pick the property led to another screen with another
// button, especially on phones). Hidden once every step is done, or when the
// person closes it (remembered in this browser).
import { ArrowRight, Check, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ChecklistStep } from "../../lib/server/site-summary.server";
import { listAnalyticsProperties, chooseAnalyticsProperty } from "../../lib/analytics-api";
import { PropertyPicker } from "./LiveSearchConsole";

const KEY = "fx_first_steps_closed";

export function FirstSteps({
  steps,
  onOpen,
  connected = null,
}: {
  steps: ChecklistStep[];
  onOpen: (tab: NonNullable<ChecklistStep["tab"]>) => void;
  /** The connection Google just came back for, if any. */
  connected?: "gsc" | "analytics" | null;
}) {
  const [closed, setClosed] = useState(true);
  const [picking, setPicking] = useState<ChecklistStep["id"] | null>(null);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    // Back from Google: open the property picker here and bring it into view,
    // even if the list was closed before.
    const step = connected ? steps.find((s) => s.id === connected && !s.done) : null;
    if (step) {
      setClosed(false);
      setPicking(step.id);
      setTimeout(() => box.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 350);
      return;
    }
    try {
      setClosed(window.localStorage.getItem(KEY) === "1");
    } catch {
      setClosed(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    <section
      ref={box}
      id="first-steps"
      className="mt-8 scroll-mt-4 border border-foreground/15 bg-card p-6 md:p-8 print:hidden"
    >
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
        {steps.map((s, i) => {
          // Connected to Google, property still to pick: the picker opens under the step.
          const pickHere = !s.done && !s.href && (s.id === "gsc" || s.id === "analytics");
          const open = pickHere && picking === s.id;
          const cls = `inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold ${
            s === next ? "text-brand-orange" : "text-foreground"
          }`;
          const label = s.action ?? (s === next ? "Start" : "Open");
          return (
            <li key={s.id} className="py-3">
              <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center border text-xs font-bold ${
                    s.done
                      ? "border-brand-olive bg-brand-olive text-primary-foreground"
                      : "border-foreground/30"
                  }`}
                >
                  {s.done ? <Check size={14} /> : i + 1}
                </span>
                <div className="min-w-0 flex-1 basis-48">
                  <p
                    className={`font-semibold ${s.done ? "text-muted-foreground line-through" : ""}`}
                  >
                    {s.label}
                  </p>
                  {!s.done && (
                    <p className="mt-0.5 text-sm leading-6 text-muted-foreground">{s.why}</p>
                  )}
                </div>
                {!s.done && !open && (s.href || s.tab) && (
                  <div className="w-full pl-10 sm:w-auto sm:pl-0">
                    {s.href ? (
                      // Connect goes straight to Google's screen.
                      <a href={s.href} className={cls}>
                        {label} <ArrowRight size={14} />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => (pickHere ? setPicking(s.id) : onOpen(s.tab!))}
                        className={cls}
                      >
                        {label} <ArrowRight size={14} />
                      </button>
                    )}
                  </div>
                )}
              </div>
              {open && (
                <div className="mt-2 border-l-2 border-brand-orange pl-4 sm:ml-10">
                  {s.id === "gsc" ? (
                    <PropertyPicker current={null} onCancel={() => setPicking(null)} />
                  ) : (
                    <AnalyticsPicker onCancel={() => setPicking(null)} />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Google Analytics property picker: loads the list at once, saves, then reloads the dashboard. */
function AnalyticsPicker({ onCancel }: { onCancel: () => void }) {
  const [properties, setProperties] = useState<Array<{
    property: string;
    name: string;
    account: string;
  }> | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listAnalyticsProperties()
      .then((r) => {
        if (!r.ok) return setError(r.error);
        setProperties(r.properties);
        if (r.properties.length === 1) setChoice(r.properties[0]!.property);
      })
      .catch(() => setError("Your Analytics properties could not be loaded. Please try again."));
  }, []);

  async function save() {
    setBusy(true);
    setError(null);
    const r = await chooseAnalyticsProperty({ data: { property: choice } }).catch(() => ({
      ok: false as const,
      error: "Something went wrong. Please try again.",
    }));
    if (r.ok) window.location.replace("/app");
    else {
      setBusy(false);
      setError(r.error);
    }
  }

  return (
    <div className="mt-4">
      {!properties && !error && (
        <p className="flex items-center gap-3 text-base text-muted-foreground">
          <Loader2 size={18} className="animate-spin" /> Loading your Analytics properties
        </p>
      )}
      {properties && properties.length === 0 && (
        <p className="text-base leading-7 text-muted-foreground">
          This Google account has no Google Analytics 4 properties. Connect with the account that
          owns your site&apos;s property, or ask its owner to give this account Viewer access.
        </p>
      )}
      {properties && properties.length > 0 && (
        <>
          <label htmlFor="first-steps-ga" className="text-sm font-semibold">
            Which Analytics property is your site?
          </label>
          <select
            id="first-steps-ga"
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
            className="mt-2 w-full border border-foreground/20 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange"
          >
            <option value="">Choose a property</option>
            {properties.map((p) => (
              <option key={p.property} value={p.property}>
                {p.name}
                {p.account ? ` (${p.account})` : ""}
              </option>
            ))}
          </select>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={save}
              disabled={busy || !choice}
              className="inline-flex min-h-11 items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              {busy ? "Reading your Analytics" : "Use this property"}
            </button>
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="min-h-11 text-sm font-semibold text-muted-foreground underline underline-offset-4"
            >
              Cancel
            </button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="mt-4 border-l-2 border-brand-orange bg-background px-4 py-3">
          {error}
        </p>
      )}
    </div>
  );
}
