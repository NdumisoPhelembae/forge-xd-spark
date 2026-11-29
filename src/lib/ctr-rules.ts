// SOP-003 rules for a title and meta description rewrite. Pure, so the
// editor checks as you type and the server checks again before saving.
// Rules: docs/seo-tool-build-guide.md, section 2.2.

export type RuleCheck = { id: string; label: string; pass: boolean; detail: string };

export const TITLE_MIN = 50;
export const TITLE_MAX = 60;
export const META_MIN = 140;
export const META_MAX = 155;
export const TEST_DAYS = 28;

const TRIGGER_WORDS =
  /\b(free|easy|simple|quick|fast|best|proven|complete|ultimate|step by step|guide|checklist|template|examples?|tips|explained|beginners?|today|now|new|save|without|exact|real)\b/i;

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1);
}

/** Every word of the keyword appears in the text. */
export function containsKeyword(text: string, keyword: string): boolean {
  const have = new Set(words(text));
  const need = words(keyword);
  return need.length > 0 && need.every((w) => have.has(w));
}

/** The keyword's words all appear within the first 30 characters. */
export function keywordNearFront(title: string, keyword: string): boolean {
  return containsKeyword(title.slice(0, Math.max(30, keyword.length + 5)), keyword);
}

export function clickTrigger(title: string): string | null {
  if (/\b(19|20)\d{2}\b/.test(title)) return "a year";
  if (/\d/.test(title)) return "a number";
  if (/[[(]/.test(title)) return "a bracketed note";
  if (title.includes("?")) return "a question";
  const benefit = title.match(TRIGGER_WORDS);
  return benefit ? `"${benefit[0]}"` : null;
}

function similarity(a: string, b: string): number {
  const wa = new Set(words(a));
  const wb = new Set(words(b));
  if (!wa.size || !wb.size) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared += 1;
  return shared / Math.min(wa.size, wb.size);
}

const DASH = /\s[-–]\s|—|–/;

export function checkRewrite(input: {
  keyword: string;
  oldTitle: string;
  oldMeta: string;
  newTitle: string;
  newMeta: string;
}): RuleCheck[] {
  const title = input.newTitle.trim();
  const meta = input.newMeta.trim();
  const trigger = clickTrigger(title);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  return [
    {
      id: "title-length",
      label: `Title is ${TITLE_MIN} to ${TITLE_MAX} characters`,
      pass: title.length >= TITLE_MIN && title.length <= TITLE_MAX,
      detail: `${title.length} characters`,
    },
    {
      id: "title-keyword",
      label: "Keyword near the front of the title",
      pass: keywordNearFront(title, input.keyword),
      detail: containsKeyword(title, input.keyword)
        ? keywordNearFront(title, input.keyword)
          ? "Found at the start"
          : "In the title, but move it closer to the start"
        : `"${input.keyword}" is not in the title`,
    },
    {
      id: "title-trigger",
      label: "At least one click trigger",
      pass: trigger !== null,
      detail: trigger
        ? `Uses ${trigger}`
        : "Add a number, a year, a bracketed note, a question or a direct benefit",
    },
    {
      id: "meta-length",
      label: `Meta description is ${META_MIN} to ${META_MAX} characters`,
      pass: meta.length >= META_MIN && meta.length <= META_MAX,
      detail: `${meta.length} characters`,
    },
    {
      id: "meta-keyword",
      label: "Keyword used in the meta description",
      pass: containsKeyword(meta, input.keyword),
      detail: containsKeyword(meta, input.keyword)
        ? "Included"
        : `Use "${input.keyword}" naturally once`,
    },
    {
      id: "meta-not-title",
      label: "Meta description does not repeat the title",
      pass: meta.length > 0 && similarity(title, meta) < 0.8,
      detail:
        meta.length > 0 && similarity(title, meta) < 0.8
          ? "Says something new"
          : "Add the value or outcome instead of restating the title",
    },
    {
      id: "no-dashes",
      label: "No hyphens or dashes between words",
      pass: !DASH.test(title) && !DASH.test(meta),
      detail:
        !DASH.test(title) && !DASH.test(meta) ? "Clean" : "Rewrite the sentence without the dash",
    },
    {
      id: "both-changed",
      label: "Title and meta are both rewritten",
      pass:
        title.length > 0 &&
        meta.length > 0 &&
        !same(title, input.oldTitle) &&
        !same(meta, input.oldMeta),
      detail: "SOP-003 always changes them together",
    },
  ];
}

export function allPass(checks: RuleCheck[]): boolean {
  return checks.every((c) => c.pass);
}

/** SOP-003 warning: CTR fell while the position held, so the results page itself changed. */
export function serpLayoutWarning(
  before: { ctr: number; position: number },
  after: { ctr: number; position: number },
): boolean {
  return after.ctr < before.ctr && Math.abs(after.position - before.position) < 0.5;
}
