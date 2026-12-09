// Shared by the "Since you joined" card and the monthly lines in the digest
// email, so both always say the same thing. Pure: safe in the browser and tests.

export type MeasureKey =
  | "clicks"
  | "impressions"
  | "bing_clicks"
  | "search_leads"
  | "page1"
  | "ai_cited"
  | "ai_visits"
  | "features";

export type Measure = {
  key: MeasureKey;
  before: number;
  now: number;
  /** For counts out of a total (questions tracked, keywords checked). */
  of?: number;
  beforeOf?: number;
  /** The date the "before" figure is from, when it is not the joining date. */
  since?: string;
};

export type SinceJoined = {
  joinedOn: string;
  /** Clicks and impressions need 28 full days after joining before they compare. */
  firstCheckOn: string | null;
  measures: Measure[];
};

export const MEASURE_LABEL: Record<MeasureKey, string> = {
  clicks: "Clicks from Google",
  impressions: "Impressions",
  bing_clicks: "Clicks from Bing",
  search_leads: "Leads from search",
  page1: "Searches on page one",
  ai_cited: "Cited in AI answers",
  ai_visits: "Visits from AI assistants",
  features: "Featured snippets and AI Overviews",
};

const n = (v: number) => v.toLocaleString("en-US");

export type MeasureView = {
  key: MeasureKey;
  label: string;
  value: string;
  was: string;
  diff: number;
  /** Percentage change, only for plain totals with a non zero start. */
  pct: number | null;
};

/** Every measure as display text, gains first (in their usual order), then the rest. */
export function measureViews(data: SinceJoined): MeasureView[] {
  const views = data.measures.map((m) => {
    const diff = m.now - m.before;
    return {
      key: m.key,
      label: MEASURE_LABEL[m.key],
      value: m.of !== undefined ? `${n(m.now)} of ${n(m.of)}` : n(m.now),
      was: m.beforeOf !== undefined ? `${n(m.before)} of ${n(m.beforeOf)}` : n(m.before),
      diff,
      pct: m.before > 0 && m.of === undefined ? Math.round((diff / m.before) * 100) : null,
    };
  });
  return [...views.filter((v) => v.diff > 0), ...views.filter((v) => v.diff <= 0)];
}

/** One plain sentence per measure, for the email. */
export function sinceJoinedLines(data: SinceJoined, joinedLabel: string): string[] {
  const views = measureViews(data);
  if (!views.length) return [];
  const parts = views.map((v) => {
    const pct = v.pct !== null ? ` (${Math.abs(v.pct)}%)` : "";
    if (v.diff > 0) return `${v.label} up ${n(v.diff)}${pct}, from ${v.was} to ${v.value}`;
    if (v.diff < 0) return `${v.label} down ${n(-v.diff)}${pct}, from ${v.was} to ${v.value}`;
    return `${v.label} the same at ${v.value}`;
  });
  return [`Since you joined on ${joinedLabel}: ${parts.join("; ")}.`];
}
