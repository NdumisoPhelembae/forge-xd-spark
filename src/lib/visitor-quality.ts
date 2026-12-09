// Visitor quality for a CTR test: visits from Google search landing on the
// tested page in the 28 days before the change against the 28 days after,
// from Google Analytics. Says whether the new title and meta brought the
// right people, not only more of them. Pure functions, safe on the client
// and the server.

export type Visits = {
  sessions: number;
  engaged: number;
  keyEvents: number;
  /** Visits with at least one key event (tests read from 9 December 2026). */
  keySessions?: number;
};

export type Quality = {
  before: Visits;
  after: Visits;
  verdict: "better" | "same" | "worse" | "few_visits";
  /** Engaged share after minus before, in points (0.06 is 6 points). */
  engagementChange: number | null;
  /** Relative change in key events per visit, when there are enough to judge. */
  leadRateChange: number | null;
  /** Experimental: leads on the page against how the rest of the site moved (9 December 2026). */
  leads?: import("./lead-worth").LeadChange;
};

/** Each window needs this many visits from Google search to judge. */
export const MIN_VISITS = 20;
/** Engagement moves of at least 5 points count. */
export const ENGAGEMENT_STEP = 0.05;
/** Key events per visit moves of at least 20% count, with this many key events in all. */
export const LEAD_STEP = 0.2;
export const MIN_KEY_EVENTS = 5;

export const engagementRate = (v: Visits) => (v.sessions > 0 ? v.engaged / v.sessions : 0);
export const leadRate = (v: Visits) => (v.sessions > 0 ? v.keyEvents / v.sessions : 0);

export function judgeQuality(before: Visits, after: Visits): Quality {
  if (before.sessions < MIN_VISITS || after.sessions < MIN_VISITS)
    return { before, after, verdict: "few_visits", engagementChange: null, leadRateChange: null };
  const engagementChange = engagementRate(after) - engagementRate(before);
  const enoughLeads = before.keyEvents + after.keyEvents >= MIN_KEY_EVENTS;
  const leadRateChange =
    enoughLeads && leadRate(before) > 0
      ? leadRate(after) / leadRate(before) - 1
      : enoughLeads && leadRate(after) > 0
        ? 1
        : null;
  const up =
    engagementChange >= ENGAGEMENT_STEP || (leadRateChange !== null && leadRateChange >= LEAD_STEP);
  const down =
    engagementChange <= -ENGAGEMENT_STEP ||
    (leadRateChange !== null && leadRateChange <= -LEAD_STEP);
  return {
    before,
    after,
    verdict: up && !down ? "better" : down && !up ? "worse" : "same",
    engagementChange,
    leadRateChange,
  };
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** One plain sentence for the CTR log and the result email. */
export function qualitySentence(q: Quality): string {
  const visits = `Visits from Google search ${q.before.sessions} → ${q.after.sessions}`;
  if (q.verdict === "few_visits")
    return `${visits}. Too few visits to judge visitor quality (${MIN_VISITS} needed in each 28 days).`;
  const engaged = `engaged ${pct(engagementRate(q.before))} → ${pct(engagementRate(q.after))}`;
  const leads = `key events ${q.before.keyEvents} → ${q.after.keyEvents}`;
  const verdict =
    q.verdict === "better"
      ? "The new copy brings better visitors."
      : q.verdict === "worse"
        ? "The new copy brings visitors who engage less. Check the title still matches what the page delivers."
        : "Visitor quality held.";
  return `${visits}, ${engaged}, ${leads}. ${verdict}`;
}
