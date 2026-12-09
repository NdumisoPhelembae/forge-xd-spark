// Work with ForgeXD (9 December 2026): the step from the tool to working with
// ForgeXD. Not a marketplace and not a list of tasks: one business with two
// capabilities, the tool finding where growth is lost and ForgeXD building and
// running the strategy to recover it. Owners apply; nothing is bought here.
import { useEffect, useState, type FormEvent } from "react";
import { Check, Loader2 } from "lucide-react";
import { applyForWork, getWork } from "../../lib/partners-api";
import type { WorkState } from "../../lib/server/partners.server";
import { BUDGETS, INTERESTS, TIMELINES, type Application } from "../../lib/partners";
import { fmtNum, localDate } from "../../lib/format";
import { Callout, ErrorMessage } from "./Patterns";

const card = "border border-foreground/15 bg-card p-6 md:p-10";
const label = "text-xs font-bold uppercase text-brand-orange";
const primary =
  "inline-flex min-h-11 items-center justify-center gap-2 bg-brand-orange px-6 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";
const field =
  "mt-2 w-full border border-foreground/25 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange";

const STEPS = [
  {
    n: "01",
    name: "Discover",
    offer: "SEO Intelligence",
    price: "Free to $225 a month",
    text: "You connect Search Console and see where growth is being lost, in your own data.",
    here: true,
  },
  {
    n: "02",
    name: "Understand",
    offer: "Growth Roadmap",
    price: "$750 to $1,500 once",
    text: "ForgeXD reads your data, sets the priorities and writes a 90 day plan, presented on a call. The fee counts towards your first month if we work together.",
  },
  {
    n: "03",
    name: "Partner",
    offer: "Growth Partnership",
    price: "From $1,000 a month",
    text: "Monthly strategy, priorities and reviews. Your team builds; ForgeXD checks the work and reports what it recovered.",
  },
  {
    n: "04",
    name: "Scale",
    offer: "Growth Engine and Scale",
    price: "From $2,500 a month",
    text: "ForgeXD does the work: content, technical fixes, AI search and conversion, across one site or several markets.",
  },
];

const host = (url: string) =>
  url
    .replace(/^sc-domain:/, "")
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");

export function WorkPanel() {
  const [state, setState] = useState<WorkState | null | undefined>(undefined);
  const [form, setForm] = useState<Partial<Application>>({ notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    let live = true;
    getWork()
      .then((s) => live && setState(s))
      .catch(() => live && setState(null));
    return () => {
      live = false;
    };
  }, []);

  if (state === undefined)
    return (
      <section className={`mt-10 ${card}`}>
        <p className="flex items-center gap-2 text-base text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Loading
        </p>
      </section>
    );
  if (!state) return null;
  const p = state.prefill;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await applyForWork({ data: form as Application }).catch(() => ({
      ok: false as const,
      error: "Your application could not be sent. Try again, or email hello@forgexd.studio.",
    }));
    setBusy(false);
    if (r.ok) setSent(true);
    else setError(r.error);
  };
  const set = (k: keyof Application) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <section className="mt-10 space-y-6">
      <div className={card}>
        <p className={label}>Work with ForgeXD</p>
        <h2 className="mt-4 font-display text-3xl font-medium md:text-4xl">
          Your data shows where growth is being lost. We build and run the strategy to recover it.
        </h2>
        <p className="mt-4 text-lg leading-8 text-muted-foreground">
          SEO Intelligence and ForgeXD are one business with two capabilities: the tool finds the
          problems and measures every change, and the ForgeXD team turns them into a strategy and
          does the work. Every result shows here, in your own numbers, so you never have to take our
          word for it.
        </p>
        {(p.missedClicksPerMonth || p.adValuePerMonth) && (
          <Callout kind="insight" className="mt-6" title="What your data says right now">
            {p.siteUrl ? `${host(p.siteUrl)} is` : "Your site is"} missing about{" "}
            {fmtNum(p.missedClicksPerMonth ?? 0)} clicks a month in the Visibility Gap
            {p.adValuePerMonth
              ? `, worth about $${fmtNum(p.adValuePerMonth)} a month in Google Ads`
              : ""}
            .
            {p.searchLeadShare ? (
              <> Search already brings {Math.round(p.searchLeadShare * 100)}% of your leads.</>
            ) : null}
            {p.problems.length > 0 && <> The first things to fix: {p.problems.join("; ")}.</>}
          </Callout>
        )}
      </div>

      <div className={card}>
        <p className={label}>How it works</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          Four steps, each earning the next
        </h2>
        <ol className="mt-6 grid gap-px border border-foreground/15 bg-foreground/15 md:grid-cols-2 xl:grid-cols-4">
          {STEPS.map((s) => (
            <li key={s.n} className="flex flex-col bg-card p-5">
              <p className="text-xs font-bold uppercase text-muted-foreground">
                {s.n} {s.name}
              </p>
              <p className="mt-3 font-display text-xl font-medium">{s.offer}</p>
              <p className="mt-1 text-sm font-semibold text-brand-orange">{s.price}</p>
              <p className="mt-3 text-base leading-7 text-muted-foreground">{s.text}</p>
              {s.here && (
                <p className="mt-auto pt-4 text-sm font-semibold text-brand-olive">
                  <Check size={14} aria-hidden className="mr-1 inline" />
                  You are here
                </p>
              )}
            </li>
          ))}
        </ol>
        <p className="mt-4 text-base text-muted-foreground">
          Partnerships run for six months at least, because search takes that long to show what it
          can do. No ranking promises: every change is logged and measured against where you
          started.
        </p>
      </div>

      <div className={card} id="work-apply">
        <p className={label}>Apply</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          {state.waitlist ? "Join the waiting list" : "Start with a conversation"}
        </h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          {state.waitlist
            ? "Every partnership place is taken right now. Apply and you will be first in line when one opens; we will still reply within two working days."
            : "We work with a small number of businesses at a time. Tell us where you want to go; we reply within two working days, and a good fit gets a 30 minute call."}
        </p>

        {sent ? (
          <Callout kind="insight" className="mt-6" title="Application received">
            Thank you. We will review it and reply by email within two working days.
          </Callout>
        ) : (
          <>
            {state.lastApplied && (
              <Callout kind="note" className="mt-6">
                You applied on {localDate(state.lastApplied)}. You can send an update below.
              </Callout>
            )}
            <form onSubmit={submit} className="mt-6 max-w-3xl space-y-5">
              <div className="border border-foreground/15 bg-background p-4 text-sm">
                <p className="font-semibold">We include this from your account</p>
                <p className="mt-1 text-muted-foreground">
                  {p.siteUrl ? host(p.siteUrl) : "No site yet"}
                  {p.clicks28 !== null ? `, ${fmtNum(p.clicks28)} clicks in 28 days` : ""}
                  {p.missedClicksPerMonth !== null
                    ? `, ${fmtNum(p.missedClicksPerMonth)} missed clicks a month`
                    : ""}
                  {p.problems.length ? `, top problems: ${p.problems.join("; ")}` : ""}
                </p>
              </div>
              <div>
                <label className="block text-sm font-semibold" htmlFor="work-goal">
                  What do you want to achieve?
                </label>
                <textarea
                  id="work-goal"
                  rows={3}
                  value={form.goal ?? ""}
                  onChange={(e) => set("goal")(e.target.value)}
                  placeholder="Double our leads from search this year, and start appearing in AI answers."
                  className={field}
                />
              </div>
              {(
                [
                  ["interest", "How would you like to work together?", INTERESTS],
                  ["budget", "Monthly budget", BUDGETS],
                  ["timeline", "When do you want to start?", TIMELINES],
                ] as const
              ).map(([key, text, options]) => (
                <fieldset key={key}>
                  <legend className="text-sm font-semibold">{text}</legend>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {options.map((o) => (
                      <button
                        key={o}
                        type="button"
                        aria-pressed={form[key] === o}
                        onClick={() => set(key)(o)}
                        className={`min-h-11 border px-4 py-2 text-sm transition-colors ${
                          form[key] === o
                            ? "border-brand-orange bg-brand-orange/10 font-semibold"
                            : "border-foreground/20 hover:border-brand-orange"
                        }`}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                </fieldset>
              ))}
              <div>
                <label className="block text-sm font-semibold" htmlFor="work-notes">
                  Anything else we should know? <span className="font-normal">(optional)</span>
                </label>
                <textarea
                  id="work-notes"
                  rows={3}
                  value={form.notes ?? ""}
                  onChange={(e) => set("notes")(e.target.value)}
                  className={field}
                />
              </div>
              {error && <ErrorMessage>{error}</ErrorMessage>}
              <button type="submit" disabled={busy} className={primary}>
                {busy && <Loader2 size={15} className="animate-spin" />}
                {state.waitlist ? "Join the waiting list" : "Send my application"}
              </button>
            </form>
          </>
        )}
      </div>
    </section>
  );
}
