// AI credits in Plan and billing: what is left this month, top-up credits,
// buying a top-up (charged at once, credits added once paid) and the usage history.
import { useEffect, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { buyCredits, getCredits, type CreditsState } from "../../lib/ai-credits-api";
import { FEATURE_NAME, TOPUP } from "../../lib/ai-credits";
import { fmtDate, fmtNum } from "../../lib/format";

export function AiCreditsCard() {
  const [state, setState] = useState<CreditsState | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; warn: boolean } | null>(null);
  const load = async () => setState(await getCredits().catch(() => null));
  useEffect(() => {
    void load();
  }, []);
  if (!state || !state.balance.available) return null;
  const b = state.balance;

  async function buy() {
    if (
      !window.confirm(
        `Buy ${fmtNum(TOPUP.credits)} AI credits for $${TOPUP.usd}? Your card on file is charged now, and the credits are added as soon as the payment goes through. Top-up credits never expire.`,
      )
    )
      return;
    setBusy(true);
    setMessage(null);
    const r = await buyCredits().catch(() => ({
      ok: false as const,
      error: "The top-up did not go through, and you were not charged. Please try again.",
    }));
    setBusy(false);
    if (!r.ok) setMessage({ text: r.error, warn: true });
    else {
      setMessage({
        text:
          r.added > 0
            ? `Payment received. ${fmtNum(r.added)} credits added.`
            : "Your bank is still confirming the payment. The credits appear here once it goes through.",
        warn: false,
      });
      await load();
    }
  }

  return (
    <div className="border border-foreground/15 bg-card p-6 md:p-10">
      <p className="inline-flex items-center gap-2 text-xs font-bold uppercase text-brand-orange">
        <Sparkles size={14} /> AI credits
      </p>
      <h2 className="mt-3 font-display text-2xl font-medium">
        {fmtNum(b.total)} credit{b.total === 1 ? "" : "s"} left
      </h2>
      <p className="mt-3 max-w-3xl text-base leading-7 text-muted-foreground">
        The AI that makes the tool smarter (cannibalisation verdicts, listening themes, report
        summaries and the explanation at the top of each tab) is part of your plan and never uses
        credits. Credits are for what you ask for: questions about a tab, title rewrites, brief
        write-ups and review replies. Each shows about what it uses before you start.
      </p>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className="border border-foreground/15 bg-background p-4">
          <p className="text-xs font-bold uppercase text-muted-foreground">This month</p>
          <p className="mt-2 font-display text-2xl tabular-nums">
            {fmtNum(b.monthlyLeft)}{" "}
            <span className="text-base text-muted-foreground">of {fmtNum(b.monthly)}</span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Used first. Renews on {fmtDate(b.resetsOn)}.
          </p>
        </div>
        <div className="border border-foreground/15 bg-background p-4">
          <p className="text-xs font-bold uppercase text-muted-foreground">Top-up credits</p>
          <p className="mt-2 font-display text-2xl tabular-nums">{fmtNum(b.topup)}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Never expire. Used after this month&apos;s.
          </p>
        </div>
        <div className="border border-foreground/15 bg-background p-4">
          <p className="text-xs font-bold uppercase text-muted-foreground">Top up</p>
          <p className="mt-2 text-sm leading-6">
            {fmtNum(TOPUP.credits)} credits for ${TOPUP.usd}, charged now to your card on file.
          </p>
          <button
            type="button"
            disabled={busy || !state.canBuy || b.pendingTopup || b.topupBlocked}
            onClick={() => void buy()}
            className="mt-3 inline-flex items-center gap-2 bg-brand-orange px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy && <Loader2 size={14} className="animate-spin" />} Buy {fmtNum(TOPUP.credits)}{" "}
            credits
          </button>
          {b.topupBlocked && (
            <p className="mt-2 text-xs text-muted-foreground">
              Top-ups are paused because of a payment dispute. Email hello@forgexd.co.za to sort it
              out.
            </p>
          )}
          {b.pendingTopup && (
            <p className="mt-2 text-xs text-muted-foreground">
              Your last top-up payment is still going through. The credits appear once it does.
            </p>
          )}
        </div>
      </div>
      {message && (
        <p
          role={message.warn ? "alert" : "status"}
          className={`mt-4 border-l-2 ${message.warn ? "border-brand-orange" : "border-brand-olive"} bg-background px-4 py-3 text-base`}
        >
          {message.text}
        </p>
      )}
      {state.history.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer text-sm font-semibold">Usage history</summary>
          <ul className="mt-3 divide-y divide-foreground/10 border border-foreground/15 text-sm">
            {state.history.map((h, i) => (
              <li
                key={`${h.when}${i}`}
                className="flex items-center justify-between gap-3 px-4 py-2"
              >
                <span>
                  {FEATURE_NAME[h.feature as keyof typeof FEATURE_NAME] ?? h.feature}
                  {h.kind === "clawback" && " (taken back after a refund or dispute)"}
                  {h.kind === "topup" && h.paid === false && " (payment pending)"}
                  <span className="ml-2 text-xs text-muted-foreground">{fmtDate(h.when)}</span>
                </span>
                <span className={`tabular-nums ${h.credits > 0 ? "text-brand-olive" : ""}`}>
                  {h.credits > 0 ? "+" : ""}
                  {fmtNum(h.credits)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
