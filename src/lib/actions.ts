// This week: the recommendations every tool makes, as one list ranked by the
// clicks a month at stake, and the check on each one marked done. Pure
// functions, safe on the client and the server. Rules:
// docs/seo-tool-build-guide.md, section 3.9.

export type ActionKind =
  "rewrite" | "retry" | "links" | "losing" | "at_risk" | "indexing" | "audit" | "redirect";

export type Action = {
  /** Stable across weeks, so a done action stays done. */
  key: string;
  kind: ActionKind;
  title: string;
  detail: string;
  /** Clicks a month at stake, for ranking (estimated for indexing). */
  value: number;
  valueLabel: string;
  page: string | null;
  keyword: string | null;
  /** The tool that does it. */
  tab: "ctr" | "opportunities" | "audit" | "updates" | "backlinks";
};

export type DoneCheck = {
  /** "better", "worse", "same", or "waiting" until the check date. */
  verdict: "better" | "worse" | "same" | "waiting";
  sentence: string;
};

export type DoneAction = {
  id: number;
  key: string;
  kind: ActionKind;
  title: string;
  page: string | null;
  keyword: string | null;
  doneOn: string;
  checkOn: string;
  check: DoneCheck;
};

export const CHECK_DAYS = 28;

export const KIND_LABEL: Record<ActionKind, string> = {
  rewrite: "Title rewrite",
  retry: "Second rewrite",
  links: "Internal links",
  losing: "Losing clicks",
  at_risk: "At risk in updates",
  indexing: "Indexing",
  audit: "Site audit",
  redirect: "Broken page with links",
};

/** Highest value first, one action per page or search, done ones left out. */
export function rankActions(list: Action[], done: Set<string>, limit = 10): Action[] {
  const seen = new Set<string>();
  const out: Action[] = [];
  for (const a of [...list].sort((x, y) => y.value - x.value)) {
    if (done.has(a.key)) continue;
    const subject = a.page ?? a.keyword ?? a.key;
    // A page can carry two different jobs (a rewrite and links), but not the same job twice.
    const id = `${a.kind}:${subject}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(a);
    if (out.length >= limit) break;
  }
  return out;
}

export type Window = { clicks: number; impressions: number; position: number };

/**
 * The check on a done action that has a page or a search: clicks over the 4
 * weeks after it against the 4 weeks before, and position.
 */
export function judgeDone(before: Window | null, after: Window | null, ready: boolean): DoneCheck {
  if (!ready) return { verdict: "waiting", sentence: "Checked 28 days after you marked it done." };
  if (!before || !after)
    return { verdict: "same", sentence: "Not enough Search Console data to compare." };
  const pos = (w: Window) => (w.impressions ? w.position.toFixed(1) : "none");
  const clicks = `clicks ${before.clicks} → ${after.clicks}, position ${pos(before)} → ${pos(after)} (4 weeks each)`;
  const change = before.clicks > 0 ? after.clicks / before.clicks - 1 : after.clicks > 0 ? 1 : 0;
  const posGain = before.impressions && after.impressions ? before.position - after.position : 0;
  const better = change >= 0.1 || (Math.abs(change) < 0.1 && posGain >= 1);
  const worse = change <= -0.1 || (Math.abs(change) < 0.1 && posGain <= -1);
  return better
    ? { verdict: "better", sentence: `Worked: ${clicks}.` }
    : worse
      ? { verdict: "worse", sentence: `Not yet: ${clicks}. Look at it again.` }
      : { verdict: "same", sentence: `No clear change: ${clicks}.` };
}
