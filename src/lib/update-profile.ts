// The update profile: how Google's updates have treated a site over a period,
// in plain sentences from its own numbers. No AI call: rules on the stored
// before and after of every update. Pure functions, safe on the client and the
// server. Rules: docs/seo-tool-build-guide.md, section 3.7.
import {
  change,
  seasonalChange,
  type GoogleUpdate,
  type UpdateImpact,
  type UpdateKind,
} from "./google-updates";
import type { Period } from "./progress";

export type ProfileUpdate = GoogleUpdate & { impact: UpdateImpact | null };

const KIND_PLURAL: Record<UpdateKind, string> = {
  core: "Core updates",
  spam: "Spam updates",
  reviews: "Reviews updates",
  helpful: "Helpful content updates",
  other: "Other ranking updates",
};

/** What to look at when a kind of update keeps hurting a site. */
export const ADVICE: Record<UpdateKind, string> = {
  core: "Core updates judge overall quality and usefulness. Review the pages that lost: is each one the best answer to its search, written from real experience, up to date, and clear about who wrote it?",
  spam: "Spam updates target scaled or copied content, link schemes, hidden text, expired domain abuse and hacked pages. Check your backlinks for paid or swapped links, remove thin auto generated pages, and scan the site for injected content.",
  reviews:
    "Reviews updates reward hands on testing: original photos and measurements, pros and cons, and comparisons. Add first hand evidence to your review pages.",
  helpful:
    "Helpful content updates hold back content made for search engines first. Merge or remove thin pages and lead each page with what the reader came for.",
  other: "Look at the pages and searches that lost in these updates for what they have in common.",
};

/** The change an update made: after allowing for the season when last year's data reaches. */
export function effectiveChange(i: UpdateImpact): { value: number | null; seasonal: boolean } {
  const s = seasonalChange(i);
  if (s !== null) return { value: s, seasonal: true };
  return { value: change(i.before.clicks, i.after.clicks), seasonal: false };
}

const sign = (v: number) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`;
const n = (v: number) => Math.round(v).toLocaleString("en-GB");
const times = (k: number) => (k === 1 ? "once" : k === 2 ? "twice" : `${k} times`);

export type KindProfile = {
  kind: UpdateKind;
  count: number;
  gained: number;
  lost: number;
  held: number;
  /** The typical (median) change in clicks. */
  average: number | null;
  sentence: string;
  /** What to check, when this kind has hurt more often than it helped. */
  advice: string | null;
};

export type Recovery = {
  id: string;
  title: string;
  drop: number;
  /** Whole weeks from the start of the update until weekly clicks were back, or null if not yet. */
  weeks: number | null;
  sentence: string;
};

export type UpdateProfile = {
  measured: number;
  gained: number;
  lost: number;
  held: number;
  /** Biggest gain and loss, each update on its own (never added up: the windows overlap). */
  extremes: string[];
  /** Clicks in the 28 days before the period's first update against the last 28 days. */
  overall: { from: number; to: number; since: string } | null;
  seasonalCount: number;
  record: string;
  byKind: KindProfile[];
  sections: Array<{ section: string; gained: number; lost: number; of: number; sentence: string }>;
  atRisk: Array<{ page: string; times: number; updates: string[] }>;
  boosted: Array<{ page: string; times: number; updates: string[] }>;
  recovery: Recovery[];
  brandShield: string | null;
};

/** A section in plain words: "/" alone is the site's top level pages, /wp-content/ is uploaded files. */
const sectionName = (s: string) =>
  s === "/"
    ? "Pages at the top level of your site (/)"
    : s === "/wp-content/"
      ? "Uploaded files such as PDFs (/wp-content/)"
      : `The ${s} section`;

/** "a, b and c" for a short list. */
const listWords = (list: string[]) =>
  list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : (list[0] ?? "");

/** Whether there was data before the update to compare against. */
export const hasBefore = (i: UpdateImpact) => i.before.clicks > 0 || i.before.impressions > 0;

const verdict = (v: number | null): "gained" | "lost" | "held" =>
  v === null ? "held" : v >= 0.05 ? "gained" : v <= -0.05 ? "lost" : "held";

function recoveryFor(
  u: ProfileUpdate & { impact: UpdateImpact },
  weeks: Period[],
  drop: number,
): Recovery | null {
  const i = u.impact;
  const baseline = (i.before.clicks / Math.max(1, i.windows.days)) * 7;
  const after = weeks.filter((w) => w.start > u.begin);
  if (!after.length) return null;
  const back = after.findIndex((w) => w.clicks >= baseline * 0.95);
  const weeksBack = back < 0 ? null : back + 1;
  return {
    id: u.id,
    title: u.title,
    drop,
    weeks: weeksBack,
    sentence:
      weeksBack === null
        ? `After the ${u.title} you dropped ${Math.round(-drop * 100)}% and weekly clicks are not back to where they were yet (${after.length} weeks on).`
        : `After the ${u.title} you dropped ${Math.round(-drop * 100)}% and took ${weeksBack} week${weeksBack === 1 ? "" : "s"} to get back.`,
  };
}

export function updateProfile(
  updates: ProfileUpdate[],
  weeks: Period[],
  from: string,
  label: string,
): UpdateProfile {
  // An update with no saved data before it (the site's history starts later) cannot be judged,
  // so it stays out of the record instead of counting as a gain.
  const done = updates.filter(
    (u): u is ProfileUpdate & { impact: UpdateImpact } =>
      Boolean(u.impact) && u.begin >= from && hasBefore(u.impact!),
  );
  let gained = 0;
  let lost = 0;
  let held = 0;
  let seasonalCount = 0;
  // Each update's own change in clicks a month. Windows overlap (56 days each side,
  // updates about monthly), so these are never added together.
  const perMonth: Array<{ title: string; value: number }> = [];
  const kinds = new Map<
    UpdateKind,
    { list: number[]; gained: number; lost: number; held: number }
  >();
  for (const u of done) {
    const e = effectiveChange(u.impact);
    if (e.seasonal) seasonalCount += 1;
    const v = verdict(e.value);
    if (v === "gained") gained += 1;
    else if (v === "lost") lost += 1;
    else held += 1;
    perMonth.push({
      title: u.title,
      value:
        ((u.impact.after.clicks - u.impact.before.clicks) / Math.max(1, u.impact.windows.days)) *
        30.4,
    });
    const k = kinds.get(u.kind) ?? { list: [], gained: 0, lost: 0, held: 0 };
    if (e.value !== null) k.list.push(e.value);
    k[v] += 1;
    kinds.set(u.kind, k);
  }
  const best = [...perMonth].sort((a, b) => b.value - a.value)[0];
  const worst = [...perMonth].sort((a, b) => a.value - b.value)[0];
  const counts = [
    gained ? `gained in ${gained}` : "",
    lost ? `lost in ${lost}` : "",
    held ? `held in ${held}` : "",
  ].filter(Boolean);
  const list =
    counts.length > 1 ? `${counts.slice(0, -1).join(", ")} and ${counts.at(-1)}` : counts[0];
  const record = done.length
    ? `${label}: ${done.length} Google update${done.length === 1 ? "" : "s"} measured. You ${list}.`
    : `${label}: no Google updates measured yet.`;
  const extremes = [
    best && best.value >= 1
      ? `Biggest gain: the ${best.title}, about +${n(best.value)} clicks a month.`
      : "",
    worst && worst.value <= -1
      ? `Biggest loss: the ${worst.title}, about ${n(worst.value)} clicks a month.`
      : "",
  ].filter(Boolean);
  // Where clicks stand now against before the first update in the period (28 days each).
  const first = done.length ? done.reduce((a, b) => (a.begin < b.begin ? a : b)) : null;
  const firstWeeks = first ? weeks.filter((w) => w.start < first.begin).slice(-4) : [];
  const lastWeeks = weeks.slice(-4);
  const overall =
    first && firstWeeks.length === 4 && lastWeeks.length === 4
      ? {
          from: firstWeeks.reduce((s, w) => s + w.clicks, 0),
          to: lastWeeks.reduce((s, w) => s + w.clicks, 0),
          since: first.begin,
        }
      : null;

  const byKind: KindProfile[] = [...kinds].map(([kind, k]) => {
    const count = k.gained + k.lost + k.held;
    // The middle value, so one big jump from a small base does not stand for every update.
    const sorted = [...k.list].sort((a, b) => a - b);
    const mid = sorted.length / 2;
    const average = sorted.length
      ? sorted.length % 2
        ? sorted[Math.floor(mid)]!
        : (sorted[mid - 1]! + sorted[mid]!) / 2
      : null;
    const avg = average === null ? "" : ` (typical change ${sign(average)} clicks)`;
    const parts = [
      k.gained ? `gained in ${k.gained}` : "",
      k.lost ? `lost in ${k.lost}` : "",
      k.held ? `held in ${k.held}` : "",
    ].filter(Boolean);
    const mixed =
      parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
    const sentence =
      k.gained === count
        ? `${KIND_PLURAL[kind]} have helped you every time${avg}.`
        : k.lost === count
          ? `${KIND_PLURAL[kind]} have hurt you every time${avg}.`
          : k.held === count
            ? `${KIND_PLURAL[kind]} have been neutral for you${avg}.`
            : `${KIND_PLURAL[kind]}: you ${mixed} of ${count}${avg}.`;
    return {
      kind,
      count,
      gained: k.gained,
      lost: k.lost,
      held: k.held,
      average,
      sentence,
      advice: k.lost > 0 && k.lost >= k.gained ? ADVICE[kind] : null,
    };
  });
  byKind.sort((a, b) => b.count - a.count);

  // Sections: gained or lost 10% or more of at least 10 clicks.
  const sec = new Map<string, { gained: number; lost: number; of: number }>();
  for (const u of done)
    for (const s of u.impact.sections ?? []) {
      if (Math.max(s.before, s.after) < 10) continue;
      const c = change(s.before, s.after);
      const t = sec.get(s.item) ?? { gained: 0, lost: 0, of: 0 };
      t.of += 1;
      if (c === null || c >= 0.1) t.gained += 1;
      else if (c <= -0.1) t.lost += 1;
      sec.set(s.item, t);
    }
  const sections = [...sec]
    .filter(([, t]) => t.of >= 2 && (t.gained || t.lost))
    .map(([section, t]) => ({
      section,
      ...t,
      sentence:
        t.gained && t.lost
          ? `${sectionName(section)} gained in ${t.gained} and lost in ${t.lost} of ${t.of} updates.`
          : t.gained
            ? `${sectionName(section)} gained in ${t.gained} of ${t.of} updates.`
            : `${sectionName(section)} lost in ${t.lost} of ${t.of} updates.`,
    }))
    .sort((a, b) => Math.abs(b.gained - b.lost) - Math.abs(a.gained - a.lost) || b.of - a.of)
    .slice(0, 8);

  const tallyPages = (pick: (i: UpdateImpact) => string[] | undefined) => {
    const map = new Map<string, string[]>();
    for (const u of done)
      for (const p of pick(u.impact) ?? []) map.set(p, [...(map.get(p) ?? []), u.title]);
    return [...map]
      .filter(([, list]) => list.length >= 2)
      .map(([page, list]) => ({ page, times: list.length, updates: list }))
      .sort((a, b) => b.times - a.times)
      .slice(0, 25);
  };

  const recovery: Recovery[] = [];
  for (const u of done) {
    const e = effectiveChange(u.impact);
    if (e.value === null || e.value > -0.05) continue;
    const r = recoveryFor(u, weeks, e.value);
    if (r) recovery.push(r);
  }

  // Brand shield: generic clicks fell but brand held, every time.
  const genericLoss = done.filter((u) => {
    const c = change(u.impact.nonBrand.before, u.impact.nonBrand.after);
    return c !== null && c <= -0.05;
  });
  const brandFell = done.filter((u) => {
    const c = change(u.impact.brand.before, u.impact.brand.after);
    return c !== null && c <= -0.1 && u.impact.brand.before >= 20;
  });
  const brandShield = brandFell.length
    ? `Brand searches also fell after the ${listWords(brandFell.map((u) => u.title))}. Brand searches rarely move with an update, so check for something outside search: downtime, a name change, fewer campaigns or bad press.`
    : genericLoss.length
      ? `Brand searches held through ${genericLoss.length === 1 ? "the update" : `all ${genericLoss.length} updates`} that cost you generic clicks: Google judged your content, not your reputation.`
      : null;

  return {
    measured: done.length,
    gained,
    lost,
    held,
    extremes,
    overall,
    seasonalCount,
    record,
    byKind,
    sections,
    atRisk: tallyPages((i) => i.lostList),
    // Rewarded only when a page gained more often than it lost, so no page shows as both.
    boosted: tallyPages((i) => i.wonList).filter((b) => {
      const lostTimes = done.filter((u) => (u.impact.lostList ?? []).includes(b.page)).length;
      return b.times > lostTimes;
    }),
    recovery,
    brandShield,
  };
}

export { times as timesWord };
