// Score labels for a page that is already live (14 December 2026). The engine's
// bands (bandFor in seo-audit.ts) are worded for drafts, like "Great, ready to
// publish". A URL audit checks a page that is already published, so the results
// and the copied fix list show these instead. Pasted and uploaded drafts keep the
// engine's wording, and the engine itself is unchanged (the ForgeXD SEO Audit app
// copies it). The app shows the same labels.
import { bandFor } from "./seo-audit";

const LIVE: Record<string, string> = {
  [bandFor(100)]: "Strong page, only small tweaks left",
  [bandFor(70)]: "Good page, a few fixes to make",
  [bandFor(50)]: "Needs real work to rank well",
  [bandFor(0)]: "Major issues are holding it back",
};

export const LIVE_NOTHING_TO_FIX = "Nothing to fix. This page is in great shape.";
export const DRAFT_NOTHING_TO_FIX = "Nothing to fix. This page is ready to publish.";

/** The band to show: live page wording for a URL audit, else the engine's own. */
export function shownBand(band: string, live: boolean): string {
  return live ? (LIVE[band] ?? band) : band;
}
