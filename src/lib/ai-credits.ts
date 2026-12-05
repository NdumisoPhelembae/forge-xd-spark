// AI credits (Ndumiso, 5 December 2026). Built-in intelligence (better verdicts,
// themes, summaries) is part of every paid plan and never uses credits. Credits
// pay for what people ask for: Ask about this, rewrites, brief write-ups and the
// like. Each plan includes a monthly allowance worth about 1.5% of its price;
// top-ups are 2,000 credits for $20 (AI cost about 20% of the price), an add-on
// charged at once on its own invoice; top-up credits never expire. Pure, safe on client and server.
import type { PlanId } from "./plans";

/** One credit is about this much AI cost, in US dollars. */
export const CREDIT_USD = 0.002;

/** Credits included each month; they reset on the 1st and are used before top-ups. */
export const MONTHLY_CREDITS: Record<PlanId, number> = {
  free: 0,
  starter: 150,
  pro: 400,
  agency: 1500,
  enterprise: 1500,
};

export const TOPUP = { credits: 2000, usd: 20 } as const;

export type AiFeature = "ask" | "rewrite" | "brief" | "why_cited" | "review_reply";

/** The most a use of each feature can cost, so a run never surprises anyone. */
export const FEATURE_CEILING: Record<AiFeature, number> = {
  ask: 15,
  rewrite: 8,
  brief: 30,
  why_cited: 25,
  review_reply: 5,
};

/** About what each use costs, as shown on buttons. */
export const FEATURE_ESTIMATE: Record<AiFeature, number> = {
  ask: 10,
  rewrite: 5,
  brief: 20,
  why_cited: 17,
  review_reply: 3,
};

export const FEATURE_NAME: Record<
  AiFeature | "topup" | "allowance" | "refund" | "dispute",
  string
> = {
  ask: "Ask about this",
  rewrite: "Title and meta rewrite",
  brief: "Brief write-up",
  why_cited: "Why they are cited",
  review_reply: "Review reply draft",
  topup: "Top-up",
  allowance: "Monthly credits",
  refund: "Top-up refunded",
  dispute: "Top-up disputed",
};

/** Credits for an AI cost: rounded up, at least 1. */
export function creditsFor(costUsd: number): number {
  return Math.max(1, Math.ceil(costUsd / CREDIT_USD - 1e-9));
}

export function aiAvailable(plan: PlanId): boolean {
  return plan !== "free";
}

export type Usage = { input: number; output: number; cacheWrite: number; cacheRead: number };

/**
 * Model prices in US dollars per million tokens (Claude API pricing, checked 5
 * December 2026): Sonnet 5.5 for writing people will publish, Haiku 5.5 for
 * sorting and grouping. Batch requests are half price.
 */
export const MODEL_PRICE = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
} as const;

export type ModelId = keyof typeof MODEL_PRICE;

export function costOf(model: ModelId, u: Usage, batch = false): number {
  const p = MODEL_PRICE[model];
  const usd =
    (u.input * p.input +
      u.output * p.output +
      u.cacheWrite * p.cacheWrite +
      u.cacheRead * p.cacheRead) /
    1_000_000;
  return batch ? usd / 2 : usd;
}
