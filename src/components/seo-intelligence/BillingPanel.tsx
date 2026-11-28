import { Check } from "lucide-react";
import { useState } from "react";
import type { BillingState } from "../../lib/billing";
import { PLAN_FEATURES, PLANS, type PlanId } from "../../lib/plans";

const PAID: Array<"starter" | "pro" | "agency"> = ["starter", "pro", "agency"];

const NOTICES: Record<string, string> = {
  success:
    "Payment received. Your plan updates within a minute. If it still shows the old plan, refresh this page.",
  cancelled: "Checkout was cancelled. Nothing was charged.",
  changed:
    "Your plan has been changed. Any difference for the rest of this billing period was charged or credited to your card.",
  error:
    "That did not go through. If you were changing plans, your card may have been declined and nothing was changed. Please try again.",
  unavailable: "Upgrades are not open yet. Please check back soon.",
};

const STATUS: Record<string, string> = {
  active: "Active",
  trialing: "Trial",
  past_due: "Payment failed, retrying",
  canceled: "Cancelled",
  unpaid: "Unpaid",
  incomplete: "Waiting for payment",
  incomplete_expired: "Expired",
};

const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export function BillingPanel({
  plan,
  billing,
  notice,
}: {
  plan: PlanId;
  billing: BillingState;
  notice: string | undefined;
}) {
  const sub = billing.subscription;
  const [interval, setInterval] = useState<"month" | "year">(sub?.interval ?? "month");
  const hasSubscription = Boolean(sub && ["active", "trialing", "past_due"].includes(sub.status));
  const current = PLANS[plan];

  return (
    <section id="billing" className="mt-10 space-y-6">
      {notice && NOTICES[notice] && (
        <p
          role="status"
          className="border-l-2 border-brand-orange bg-card px-4 py-3 text-base leading-7"
        >
          {NOTICES[notice]}
        </p>
      )}
      {billing.testMode && (
        <p className="border border-dashed border-foreground/30 bg-card px-4 py-3 text-sm leading-6 text-muted-foreground">
          Test mode: no real money moves. Pay with card 4242 4242 4242 4242, any future date and any
          3 digit code.
        </p>
      )}

      <div className="border border-foreground/15 bg-card p-6 md:p-10">
        <p className="text-xs font-bold uppercase text-brand-orange">Your plan</p>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-6">
          <div>
            <h2 className="font-display text-3xl font-medium">
              {current.name}
              <span className="ml-3 text-base font-normal text-muted-foreground">
                {current.job}
              </span>
            </h2>
            {sub && hasSubscription ? (
              <p className="mt-3 text-lg leading-8 text-muted-foreground">
                {STATUS[sub.status] ?? sub.status} · billed{" "}
                {sub.interval === "year" ? "yearly" : "monthly"}
                {sub.currentPeriodEnd &&
                  (sub.cancelAtPeriodEnd
                    ? ` · ends ${date(sub.currentPeriodEnd)}`
                    : ` · renews ${date(sub.currentPeriodEnd)}`)}
              </p>
            ) : (
              <p className="mt-3 text-lg leading-8 text-muted-foreground">
                Upgrade when you are ready to fix the gaps, not just see them.
              </p>
            )}
          </div>
          {sub && (
            <form method="post" action="/app/billing/portal">
              <button
                type="submit"
                className="inline-flex items-center border border-foreground/25 px-5 py-3 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange"
              >
                Manage billing and invoices
              </button>
            </form>
          )}
        </div>
      </div>

      <div className="border border-foreground/15 bg-card p-6 md:p-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-2xl font-medium">
            {hasSubscription ? "Change plan" : "Upgrade"}
          </h2>
          <div
            role="radiogroup"
            aria-label="Billing period"
            className="flex border border-foreground/20"
          >
            {(["month", "year"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={interval === value}
                onClick={() => setInterval(value)}
                className={`px-4 py-2 text-sm font-semibold transition-colors ${
                  interval === value
                    ? "bg-brand-ink text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {value === "month" ? "Monthly" : "Yearly, 2 months free"}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-8 grid gap-px border border-foreground/15 bg-foreground/15 lg:grid-cols-3">
          {PAID.map((id) => {
            const p = PLANS[id];
            const price = interval === "month" ? p.monthlyUsd : p.yearlyUsd;
            const isCurrent = plan === id && sub?.interval === interval;
            return (
              <div key={id} className="flex flex-col bg-card p-7">
                <p className="text-xs font-bold uppercase text-brand-orange">{p.job}</p>
                <h3 className="mt-3 font-display text-2xl font-medium">{p.name}</h3>
                <p className="mt-4">
                  <span className="font-display text-4xl font-medium">${price}</span>
                  <span className="ml-1 text-base text-muted-foreground">
                    / {interval === "month" ? "month" : "year"}
                  </span>
                </p>
                <ul className="mt-6 flex-1 space-y-3 text-base leading-6">
                  {PLAN_FEATURES[id].map((feature) => (
                    <li key={feature} className="flex items-start gap-3">
                      <Check size={18} className="mt-0.5 shrink-0 text-brand-orange" />
                      {feature}
                    </li>
                  ))}
                </ul>
                {isCurrent ? (
                  <p className="mt-8 border border-foreground/20 px-5 py-3 text-center text-sm font-semibold text-muted-foreground">
                    Your current plan
                  </p>
                ) : (
                  <form
                    method="post"
                    action="/app/billing/checkout"
                    className="mt-8"
                    onSubmit={(event) => {
                      if (!hasSubscription) return;
                      const ok = window.confirm(
                        `Switch to ${p.name} at $${price} a ${interval}? The difference for the rest of this billing period is charged or credited to your card now.`,
                      );
                      if (!ok) event.preventDefault();
                    }}
                  >
                    <input type="hidden" name="plan" value={id} />
                    <input type="hidden" name="interval" value={interval} />
                    <button
                      type="submit"
                      disabled={!billing.available}
                      className="w-full bg-brand-orange px-5 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {hasSubscription ? `Switch to ${p.name}` : `Choose ${p.name}`}
                    </button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-6 text-sm leading-6 text-muted-foreground">
          Prices in US dollars. Cancel any time from the billing page; you keep your plan until the
          end of the period you paid for. Need more sites or custom terms?{" "}
          <a
            href="mailto:hello@forgexd.co.za?subject=SEO%20Intelligence%20Enterprise"
            className="underline underline-offset-4 hover:text-brand-orange"
          >
            Talk to us about Enterprise
          </a>
          .
        </p>
      </div>
    </section>
  );
}
