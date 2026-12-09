// The Experimental tag on money estimates that are still being proven
// (9 December 2026): missed leads in money, a CTR test's lead change. Hover or
// focus says what it means.
import { FlaskConical } from "lucide-react";

export const EXPERIMENTAL_NOTE =
  "Experimental: an estimate from your own Analytics data that we are still proving. Use it as a guide, not a promise.";

export function Experimental() {
  return (
    <span
      className="eyebrow inline-flex items-center gap-1 border border-brand-orange/40 px-1.5 py-0.5 align-middle text-[10px] text-brand-orange"
      title={EXPERIMENTAL_NOTE}
      tabIndex={0}
      aria-label={EXPERIMENTAL_NOTE}
    >
      <FlaskConical size={11} aria-hidden />
      Experimental
    </span>
  );
}
