import { Check, FileText, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  cancelScheduled,
  confirmAddons,
  confirmChange,
  getInvoices,
  previewAddons,
  previewChange,
  type BillingState,
} from "../../lib/billing";
import type { InvoiceInfo, PlanChangePreview } from "../../lib/server/billing.server";
import {
  ADDONS,
  MAX_ADDON_PACKS,
  PLAN_FEATURES,
  PLANS,
  type AddonId,
  type Addons,
  type PlanId,
} from "../../lib/plans";

type PaidId = "starter" | "pro" | "agency";
const PAID: PaidId[] = ["starter", "pro", "agency"];

const NOTICES: Record<string, string> = {
  success:
    "Payment received. Your plan updates within a minute. If it still shows the old plan, refresh this page.",
  cancelled: "Checkout was cancelled. Nothing was charged.",
  changed:
    "Your plan has been upgraded. The difference for the rest of this billing period was charged to your card.",
  scheduled:
    "Your downgrade is scheduled. You keep your current plan until the renewal date, then the new plan starts.",
  kept: "Your scheduled downgrade was cancelled. You stay on your current plan.",
  error:
    "That did not go through. If you were changing plans, your card may have been declined and nothing was changed. Please try again.",
  unavailable: "Upgrades are not open yet. Please check back soon.",
  addons:
    "Your add-on packs are active. The cost for the rest of this billing period was charged to your card.",
  addons_scheduled:
    "Your add-on change is scheduled. You keep your current packs until the renewal date.",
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

const INVOICE_STATUS: Record<string, string> = {
  paid: "Paid",
  open: "Due",
  void: "Cancelled",
  uncollectible: "Unpaid",
};

function Invoices() {
  const [invoices, setInvoices] = useState<InvoiceInfo[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getInvoices()
      .then((result) => (result.ok ? setInvoices(result.invoices) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);

  const amount = (inv: InvoiceInfo) =>
    (Math.abs(inv.amountCents) / 100).toLocaleString("en-US", {
      style: "currency",
      currency: inv.currency,
    }) + (inv.amountCents < 0 ? " credit" : "");

  return (
    <div className="border border-foreground/15 bg-card p-6 md:p-10">
      <h2 className="font-display text-2xl font-medium">Invoices</h2>
      {!invoices && !failed && (
        <p className="mt-6 flex items-center gap-3 text-base text-muted-foreground">
          <Loader2 size={18} className="animate-spin" /> Loading your invoices
        </p>
      )}
      {failed && (
        <p className="mt-6 text-base text-muted-foreground">
          Your invoices could not be loaded right now. They are always available under Manage
          billing and invoices.
        </p>
      )}
      {invoices && invoices.length === 0 && (
        <p className="mt-6 text-base text-muted-foreground">No invoices yet.</p>
      )}
      {invoices && invoices.length > 0 && (
        <div className="mt-6 overflow-x-auto border border-foreground/15">
          <table className="w-full min-w-[620px] text-left text-base">
            <thead className="bg-background text-xs font-bold uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">
                  <span className="sr-only">Download</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id} className="border-t border-foreground/10">
                  <td className="whitespace-nowrap px-4 py-3">{date(inv.date)}</td>
                  <td className="px-4 py-3">
                    {inv.description}
                    {inv.number && (
                      <span className="block text-sm text-muted-foreground">{inv.number}</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                    {amount(inv)}
                  </td>
                  <td className="px-4 py-3">{INVOICE_STATUS[inv.status] ?? inv.status}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {inv.pdfUrl ? (
                      <a
                        href={inv.pdfUrl}
                        className="inline-flex items-center gap-2 text-sm font-semibold text-brand-orange hover:text-brand-ember"
                      >
                        <FileText size={15} /> PDF
                      </a>
                    ) : inv.viewUrl ? (
                      <a
                        href={inv.viewUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-semibold text-brand-orange hover:text-brand-ember"
                      >
                        View
                      </a>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-4 text-sm text-muted-foreground">
        To update your card or cancel, use Manage billing and invoices above.
      </p>
    </div>
  );
}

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
  const [change, setChange] = useState<{ plan: PaidId; interval: "month" | "year" } | null>(null);
  const [keeping, setKeeping] = useState(false);
  const [keepError, setKeepError] = useState(false);
  async function keepPlan() {
    setKeeping(true);
    setKeepError(false);
    const result = await cancelScheduled().catch(() => ({ ok: false }));
    if (result.ok) {
      window.location.replace("/app?billing=kept#billing");
    } else {
      setKeeping(false);
      setKeepError(true);
    }
  }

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
            ) : null}
            {sub && hasSubscription && sub.scheduled ? (
              <div className="mt-4 flex flex-wrap items-center gap-4 border-l-2 border-brand-orange bg-background px-4 py-3">
                <p className="text-base">
                  {sub.scheduled.plan === plan && sub.scheduled.interval === sub.interval
                    ? `Add-on packs change to ${packText(sub.scheduled.addons)}`
                    : `Moves to ${PLANS[sub.scheduled.plan].name}${
                        sub.scheduled.interval === "year" ? " yearly" : ""
                      }`}
                  {sub.scheduled.at ? ` on ${date(sub.scheduled.at)}` : " at renewal"}.
                </p>
                <button
                  type="button"
                  onClick={keepPlan}
                  disabled={keeping}
                  className="text-sm font-semibold text-brand-orange hover:text-brand-ember disabled:opacity-50"
                >
                  {keeping
                    ? "Cancelling"
                    : sub.scheduled.plan === plan && sub.scheduled.interval === sub.interval
                      ? "Keep my packs"
                      : `Keep ${current.name}`}
                </button>
                {keepError && (
                  <p role="alert" className="w-full text-sm text-brand-orange">
                    That could not be cancelled. Please try again.
                  </p>
                )}
              </div>
            ) : null}
            {sub && hasSubscription && (sub.addons.sites > 0 || sub.addons.keywords > 0) ? (
              <p className="mt-2 text-base text-muted-foreground">
                Add-ons: {packText(sub.addons)}
              </p>
            ) : null}
            {sub && hasSubscription ? null : (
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

        {!billing.available && (
          <p className="mt-6 border-l-2 border-brand-orange bg-background px-4 py-3 text-base">
            Upgrades open soon. Your plan and everything in it keep working in the meantime.
          </p>
        )}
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
                {sub?.scheduled &&
                sub.scheduled.plan === id &&
                sub.scheduled.interval === interval ? (
                  <p className="mt-8 border border-foreground/20 px-5 py-3 text-center text-sm font-semibold text-muted-foreground">
                    Starts {sub.scheduled.at ? date(sub.scheduled.at) : "at renewal"}
                  </p>
                ) : isCurrent ? (
                  <p className="mt-8 border border-foreground/20 px-5 py-3 text-center text-sm font-semibold text-muted-foreground">
                    Your current plan
                  </p>
                ) : hasSubscription ? (
                  <button
                    type="button"
                    disabled={!billing.available}
                    onClick={() => setChange({ plan: id, interval })}
                    className="mt-8 w-full bg-brand-orange px-5 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Switch to {p.name}
                  </button>
                ) : (
                  <form method="post" action="/app/billing/checkout" className="mt-8">
                    <input type="hidden" name="plan" value={id} />
                    <input type="hidden" name="interval" value={interval} />
                    <button
                      type="submit"
                      disabled={!billing.available}
                      className="w-full bg-brand-orange px-5 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Choose {p.name}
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
      {sub && hasSubscription && plan === "agency" && (
        <AddonPanel
          current={sub.addons}
          interval={sub.interval}
          available={billing.available}
          waiting={Boolean(sub.scheduled)}
        />
      )}
      {sub && <Invoices />}
      {change && (
        <ChangePlanDialog
          from={plan}
          to={change.plan}
          interval={change.interval}
          onClose={() => setChange(null)}
        />
      )}
    </section>
  );
}

/** "1 pack of 5 extra sites and 2 packs of 500 competitor keywords". */
function packText(addons: Addons): string {
  const parts = (Object.keys(ADDONS) as AddonId[])
    .filter((k) => addons[k] > 0)
    .map(
      (k) =>
        `${addons[k]} pack${addons[k] === 1 ? "" : "s"} of ${ADDONS[k].unit.toLocaleString("en-US")} ${
          k === "sites" ? "extra sites" : "competitor keywords"
        }`,
    );
  return parts.length ? parts.join(" and ") : "none";
}

function AddonPanel({
  current,
  interval,
  available,
  waiting,
}: {
  current: Addons;
  interval: "month" | "year";
  available: boolean;
  waiting: boolean;
}) {
  const [packs, setPacks] = useState<Addons>(current);
  const [reviewing, setReviewing] = useState(false);
  const changed = packs.sites !== current.sites || packs.keywords !== current.keywords;
  const period = interval === "month" ? "month" : "year";
  const price = (k: AddonId) => (interval === "month" ? ADDONS[k].monthlyUsd : ADDONS[k].yearlyUsd);
  const total = (a: Addons) =>
    (Object.keys(ADDONS) as AddonId[]).reduce((sum, k) => sum + a[k] * price(k), 0);
  const step =
    "flex h-10 w-10 items-center justify-center border border-foreground/25 text-lg font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange disabled:opacity-40";

  return (
    <div className="border border-foreground/15 bg-card p-6 md:p-10">
      <p className="text-xs font-bold uppercase text-brand-orange">Agency add-ons</p>
      <h2 className="mt-3 font-display text-2xl font-medium">Add-on packs</h2>
      <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground">
        Grow past the plan without moving to Enterprise. Packs are billed{" "}
        {interval === "month" ? "monthly" : "yearly"} with your plan. Adding a pack charges the
        difference for the rest of this period; removing one takes effect at your renewal date.
      </p>
      <div className="mt-6 divide-y divide-foreground/10 border-y border-foreground/10">
        {(Object.keys(ADDONS) as AddonId[]).map((k) => (
          <div key={k} className="flex flex-wrap items-center justify-between gap-4 py-5">
            <div>
              <p className="font-semibold">
                +{ADDONS[k].unit.toLocaleString("en-US")} {ADDONS[k].noun}
              </p>
              <p className="text-sm text-muted-foreground">
                ${price(k).toLocaleString("en-US")} a {period} per pack
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label={`One fewer ${ADDONS[k].noun} pack`}
                disabled={packs[k] <= 0 || waiting}
                onClick={() => setPacks((p) => ({ ...p, [k]: p[k] - 1 }))}
                className={step}
              >
                −
              </button>
              <span
                className="w-10 text-center font-display text-2xl tabular-nums"
                aria-live="polite"
              >
                {packs[k]}
              </span>
              <button
                type="button"
                aria-label={`One more ${ADDONS[k].noun} pack`}
                disabled={packs[k] >= MAX_ADDON_PACKS || waiting}
                onClick={() => setPacks((p) => ({ ...p, [k]: p[k] + 1 }))}
                className={step}
              >
                +
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <p className="text-base">
          Add-ons:{" "}
          <span className="font-semibold">
            ${total(packs).toLocaleString("en-US")} a {period}
          </span>
          {changed && (
            <span className="text-muted-foreground">
              {" "}
              (now ${total(current).toLocaleString("en-US")})
            </span>
          )}
        </p>
        <button
          type="button"
          disabled={!changed || !available || waiting}
          onClick={() => setReviewing(true)}
          className="bg-brand-orange px-6 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50"
        >
          Review change
        </button>
      </div>
      {waiting && (
        <p className="mt-4 text-sm text-muted-foreground">
          A change is waiting for your renewal date. Keep your current plan or packs above to change
          packs now.
        </p>
      )}
      {reviewing && (
        <AddonDialog
          from={current}
          to={packs}
          period={period}
          onClose={() => setReviewing(false)}
        />
      )}
    </div>
  );
}

function AddonDialog({
  from,
  to,
  period,
  onClose,
}: {
  from: Addons;
  to: Addons;
  period: "month" | "year";
  onClose: () => void;
}) {
  const [preview, setPreview] = useState<PlanChangePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fewer = to.sites < from.sites || to.keywords < from.keywords;

  useEffect(() => {
    let live = true;
    previewAddons({ data: to })
      .then((result) => {
        if (!live) return;
        if (result.ok) setPreview(result.preview);
        else setError(result.error);
      })
      .catch(() => live && setError("The price could not be worked out. Please try again."));
    return () => {
      live = false;
    };
  }, [to]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function confirm() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    const result = await confirmAddons({
      data: { ...to, prorationDate: preview.prorationDate },
    }).catch(() => ({
      ok: false as const,
      error: "The change did not go through. Please try again.",
    }));
    if (!result.ok) {
      setBusy(false);
      setError(result.error);
      return;
    }
    window.location.replace(
      `/app?billing=${preview.when === "renewal" ? "addons_scheduled" : "addons"}#billing`,
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-brand-ink/60 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="addon-title"
        className="w-full max-w-lg border border-foreground/15 bg-card p-7 shadow-2xl md:p-9"
      >
        <p className="text-xs font-bold uppercase text-brand-orange">Agency add-ons</p>
        <h2 id="addon-title" className="mt-3 font-display text-3xl font-medium">
          {fewer ? "Remove packs" : "Add packs"}
        </h2>
        <p className="mt-3 text-base leading-7 text-muted-foreground">{packText(to)}</p>

        {!preview && !error && (
          <p className="mt-6 flex items-center gap-3 text-base text-muted-foreground">
            <Loader2 size={18} className="animate-spin" /> Working out the exact amount
          </p>
        )}

        {preview && (
          <dl className="mt-6 divide-y divide-foreground/10 border-y border-foreground/10 text-base">
            <div className="flex items-start justify-between gap-6 py-4">
              <dt className="text-muted-foreground">
                {preview.when === "renewal" ? "Today" : "You pay now"}
                {preview.when === "now" && (
                  <span className="mt-1 block text-sm">For the rest of this billing period</span>
                )}
              </dt>
              <dd className="font-display text-2xl font-medium">
                {preview.when === "renewal" ? "No charge" : money(preview.dueNowCents)}
              </dd>
            </div>
            {preview.when === "now" && preview.card && preview.dueNowCents > 0 && (
              <div className="flex justify-between gap-6 py-4">
                <dt className="text-muted-foreground">Charged to</dt>
                <dd className="font-semibold">{preview.card}</dd>
              </div>
            )}
            {preview.when === "renewal" && (
              <div className="flex justify-between gap-6 py-4">
                <dt className="text-muted-foreground">You keep your current packs until</dt>
                <dd className="font-semibold">
                  {preview.nextDate ? date(preview.nextDate) : "renewal"}
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-6 py-4">
              <dt className="text-muted-foreground">
                {preview.nextDate ? `From ${date(preview.nextDate)}` : "Then"}, plan and packs
              </dt>
              <dd className="whitespace-nowrap font-semibold">
                {money(preview.nextAmountCents)} a {period}
              </dd>
            </div>
          </dl>
        )}

        {error && (
          <p
            role="alert"
            className="mt-6 border-l-2 border-brand-orange bg-background px-4 py-3 text-base leading-7"
          >
            {error}
          </p>
        )}

        <div className="mt-8 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={confirm}
            disabled={!preview || busy}
            className="inline-flex items-center gap-2 bg-brand-orange px-6 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy && <Loader2 size={16} className="animate-spin" />}
            {preview?.when === "renewal"
              ? "Schedule the change"
              : preview && preview.dueNowCents > 0
                ? `Confirm and pay ${money(preview.dueNowCents)}`
                : "Confirm"}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="border border-foreground/25 px-6 py-4 text-sm font-semibold transition-colors hover:border-foreground disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

const money = (cents: number) =>
  (Math.abs(cents) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

function ChangePlanDialog({
  from,
  to,
  interval,
  onClose,
}: {
  from: PlanId;
  to: PaidId;
  interval: "month" | "year";
  onClose: () => void;
}) {
  const [preview, setPreview] = useState<PlanChangePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const target = PLANS[to];
  const rank: Record<PlanId, number> = { free: 0, starter: 1, pro: 2, agency: 3, enterprise: 4 };
  const verb = rank[to] > rank[from] ? "Upgrade" : rank[to] < rank[from] ? "Downgrade" : "Switch";

  useEffect(() => {
    let live = true;
    previewChange({ data: { plan: to, interval } })
      .then((result) => {
        if (!live) return;
        if (result.ok) setPreview(result.preview);
        else setError(result.error);
      })
      .catch(() => live && setError("The price could not be worked out. Please try again."));
    return () => {
      live = false;
    };
  }, [to, interval]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function confirm() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    const result = await confirmChange({
      data: { plan: to, interval, prorationDate: preview.prorationDate },
    }).catch(() => ({
      ok: false as const,
      error: "The change did not go through. Please try again.",
    }));
    if (!result.ok) {
      setBusy(false);
      setError(result.error);
      return;
    }
    window.location.replace(
      `/app?billing=${preview.when === "renewal" ? "scheduled" : "changed"}#billing`,
    );
  }

  const period = interval === "month" ? "month" : "year";
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-brand-ink/60 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-plan-title"
        className="w-full max-w-lg border border-foreground/15 bg-card p-7 shadow-2xl md:p-9"
      >
        <p className="text-xs font-bold uppercase text-brand-orange">{target.job}</p>
        <h2 id="change-plan-title" className="mt-3 font-display text-3xl font-medium">
          {verb} to {target.name}
        </h2>

        {!preview && !error && (
          <p className="mt-6 flex items-center gap-3 text-base text-muted-foreground">
            <Loader2 size={18} className="animate-spin" /> Working out the exact amount
          </p>
        )}

        {preview && preview.when === "renewal" && (
          <dl className="mt-6 divide-y divide-foreground/10 border-y border-foreground/10 text-base">
            <div className="flex items-start justify-between gap-6 py-4">
              <dt className="text-muted-foreground">Today</dt>
              <dd className="font-display text-2xl font-medium">No charge</dd>
            </div>
            <div className="flex justify-between gap-6 py-4">
              <dt className="text-muted-foreground">You keep {PLANS[from].name} until</dt>
              <dd className="font-semibold">
                {preview.nextDate ? date(preview.nextDate) : "renewal"}
              </dd>
            </div>
            <div className="flex justify-between gap-6 py-4">
              <dt className="text-muted-foreground">Then {target.name}</dt>
              <dd className="whitespace-nowrap font-semibold">
                {money(preview.nextAmountCents)} a {period}
              </dd>
            </div>
          </dl>
        )}

        {preview && preview.when === "now" && (
          <dl className="mt-6 divide-y divide-foreground/10 border-y border-foreground/10 text-base">
            <div className="flex items-start justify-between gap-6 py-4">
              <dt className="text-muted-foreground">
                {preview.dueNowCents >= 0 ? "You pay now" : "Credit to your next invoice"}
                <span className="mt-1 block text-sm">For the rest of this billing period</span>
              </dt>
              <dd className="font-display text-2xl font-medium">{money(preview.dueNowCents)}</dd>
            </div>
            {preview.card && preview.dueNowCents > 0 && (
              <div className="flex justify-between gap-6 py-4">
                <dt className="text-muted-foreground">Charged to</dt>
                <dd className="font-semibold">{preview.card}</dd>
              </div>
            )}
            <div className="flex justify-between gap-6 py-4">
              <dt className="text-muted-foreground">
                {preview.nextDate
                  ? `From ${new Date(preview.nextDate).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}`
                  : "Then"}
              </dt>
              <dd className="whitespace-nowrap font-semibold">
                {money(preview.nextAmountCents)} a {period}
              </dd>
            </div>
          </dl>
        )}

        {error && (
          <p
            role="alert"
            className="mt-6 border-l-2 border-brand-orange bg-background px-4 py-3 text-base leading-7"
          >
            {error}
          </p>
        )}

        <div className="mt-8 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={confirm}
            disabled={!preview || busy}
            className="inline-flex items-center gap-2 bg-brand-orange px-6 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy && <Loader2 size={16} className="animate-spin" />}
            {preview?.when === "renewal"
              ? `Schedule ${verb.toLowerCase()}`
              : preview && preview.dueNowCents > 0
                ? `Confirm and pay ${money(preview.dueNowCents)}`
                : `Confirm ${verb.toLowerCase()}`}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="border border-foreground/25 px-6 py-4 text-sm font-semibold transition-colors hover:border-foreground disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
