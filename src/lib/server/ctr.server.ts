// CTR Optimization log (SOP-003): pick an underperforming keyword, log a
// rule-checked title and meta rewrite, and measure it after 28 days against
// the 28 days before. Starter and above, with Search Console connected.
// Server only.
import { createHash } from "node:crypto";
import { exec, first, rows } from "./db.server";
import { activeSiteId } from "./sites.server";
import { fetchPublicPage } from "../page-fetch.server";
import { allPass, checkRewrite, serpLayoutWarning, TEST_DAYS } from "../ctr-rules";
import { planFor, type PlanId } from "../plans";
import { expectedCtr } from "../visibility-gap";
import {
  CONFIDENCE_LABEL,
  controlGroup,
  verdict,
  type Confidence,
  type Control,
  type QueryRow,
} from "../ctr-verdict";
import { day, gsc, GscError, LAG_DAYS, liveSite, reportWindow } from "./search-console.server";
import { judgeQuality, qualitySentence, type Quality } from "../visitor-quality";

export class CtrError extends Error {}

type Metrics = { clicks: number; impressions: number; ctr: number; position: number };

function requirePlan(plan: PlanId) {
  if (!planFor(plan).limits.ctrOptimization) {
    throw new CtrError(
      "The CTR Optimization log needs Search Console, which comes with every plan once connected.",
    );
  }
}

async function propertyFor(userId: number): Promise<{ siteId: number; property: string }> {
  const site = await liveSite(userId);
  if (!site?.gsc_property) {
    throw new GscError("Connect Search Console and choose your property first.", "not_connected");
  }
  return { siteId: Number(site.id), property: site.gsc_property };
}

function filters(keyword: string, page?: string) {
  return [
    {
      filters: [
        { dimension: "query", operator: "equals", expression: keyword },
        ...(page ? [{ dimension: "page", operator: "equals", expression: page }] : []),
      ],
    },
  ];
}

/** Totals for one keyword on one page over a date range. */
async function totals(
  userId: number,
  property: string,
  keyword: string,
  page: string,
  startDate: string,
  endDate: string,
  fetcher: typeof fetch,
): Promise<Metrics> {
  const result = await gsc(
    userId,
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    { startDate, endDate, type: "web", dimensionFilterGroups: filters(keyword, page) },
    fetcher,
  );
  const row = ((result["rows"] ?? []) as Array<Partial<Metrics>>)[0];
  return {
    clicks: Math.round(row?.clicks ?? 0),
    impressions: Math.round(row?.impressions ?? 0),
    ctr: Number(row?.ctr ?? 0),
    position: Number(row?.position ?? 0),
  };
}

function decode(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

export function titleFromHtml(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? decode(match[1] ?? "") : "";
}

export function metaFromHtml(html: string): string {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if (!/\bname\s*=\s*["']?description["']?/i.test(tag)) continue;
    const content = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    return decode(content?.[1] ?? content?.[2] ?? "");
  }
  return "";
}

export type RewriteStart = {
  keyword: string;
  pages: Array<{ url: string; clicks: number; impressions: number }>;
  pageUrl: string;
  oldTitle: string;
  oldMeta: string;
  pageRead: boolean;
  ctr: number;
  position: number;
  impressions: number;
  expectedCtr: number | null;
  attempt: number;
  activeTest: boolean;
};

/** Finds the page ranking for a keyword and reads its current title and meta. */
export async function prepareRewrite(
  userId: number,
  plan: PlanId,
  keyword: string,
  pageChoice: string | null = null,
  fetcher: typeof fetch = fetch,
): Promise<RewriteStart> {
  requirePlan(plan);
  const term = keyword.trim().slice(0, 300);
  if (!term) throw new CtrError("Choose a keyword first.");
  const { property } = await propertyFor(userId);
  const result = await gsc(
    userId,
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    {
      ...reportWindow(),
      type: "web",
      dimensions: ["page"],
      dimensionFilterGroups: filters(term),
      rowLimit: 10,
    },
    fetcher,
  );
  const pages = ((result["rows"] ?? []) as Array<{ keys?: string[] } & Partial<Metrics>>)
    .filter((r) => r.keys?.[0])
    .map((r) => ({
      url: String(r.keys![0]),
      clicks: Math.round(r.clicks ?? 0),
      impressions: Math.round(r.impressions ?? 0),
      ctr: Number(r.ctr ?? 0),
      position: Number(r.position ?? 0),
    }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
  if (!pages.length) {
    throw new CtrError("Search Console has no page ranking for that keyword in the last 90 days.");
  }
  const chosen = pages.find((p) => p.url === pageChoice) ?? pages[0]!;

  let oldTitle = "";
  let oldMeta = "";
  let pageRead = false;
  const page = await fetchPublicPage(chosen.url, { checkOgImage: false });
  if (page.ok) {
    oldTitle = titleFromHtml(page.html);
    oldMeta = metaFromHtml(page.html);
    pageRead = true;
  }

  const previous = await rows<{ status: string }>(
    "SELECT status FROM ctr_tests WHERE user_id = ? AND keyword = ? AND page_url = ?",
    [userId, term, chosen.url],
  );
  // The market standard for this position, as in the Visibility Gap's market lens.
  const expected = expectedCtr(chosen.position);
  return {
    keyword: term,
    pages: pages.map(({ url, clicks, impressions }) => ({ url, clicks, impressions })),
    pageUrl: chosen.url,
    oldTitle,
    oldMeta,
    pageRead,
    ctr: chosen.ctr,
    position: chosen.position,
    impressions: chosen.impressions,
    expectedCtr: expected,
    attempt: previous.length + 1,
    activeTest: previous.some((p) => p.status === "testing"),
  };
}

export type CtrDraft = {
  id: number;
  keyword: string;
  pageUrl: string;
  oldTitle: string;
  oldMeta: string;
  newTitle: string;
  newMeta: string;
  note: string | null;
  source: string;
  createdAt: string;
};

/**
 * Saves a rewrite drafted by the user's AI assistant, for the user to review,
 * publish and start in the CTR Optimization tab. The page must rank for the
 * keyword, and the draft must pass every SOP-003 check against the page's live
 * title and meta; nothing is published and no test starts.
 */
export async function saveDraft(
  userId: number,
  plan: PlanId,
  input: {
    keyword: string;
    pageUrl?: string | null;
    newTitle: string;
    newMeta: string;
    note?: string | null;
  },
  source = "assistant",
  fetcher: typeof fetch = fetch,
): Promise<{
  draft: CtrDraft | null;
  checks: ReturnType<typeof checkRewrite>;
  start: RewriteStart;
}> {
  const start = await prepareRewrite(userId, plan, input.keyword, input.pageUrl ?? null, fetcher);
  if (input.pageUrl && start.pageUrl !== input.pageUrl)
    throw new CtrError(
      `That page does not rank for "${start.keyword}". Pages that do: ${start.pages.map((p) => p.url).join(", ")}.`,
    );
  if (start.activeTest) throw new CtrError("This keyword is already being tested on that page.");
  const newTitle = input.newTitle.trim().slice(0, 500);
  const newMeta = input.newMeta.trim().slice(0, 1000);
  const checks = checkRewrite({
    keyword: start.keyword,
    oldTitle: start.oldTitle,
    oldMeta: start.oldMeta,
    newTitle,
    newMeta,
  });
  if (!allPass(checks)) return { draft: null, checks, start };
  const { siteId } = await propertyFor(userId);
  const hash = createHash("sha256").update(start.pageUrl).digest("hex");
  await exec(
    `INSERT INTO ctr_drafts (user_id, site_id, keyword, page_url, page_hash, old_title, old_meta, new_title, new_meta, note, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE old_title = VALUES(old_title), old_meta = VALUES(old_meta), new_title = VALUES(new_title),
       new_meta = VALUES(new_meta), note = VALUES(note), source = VALUES(source), created_at = VALUES(created_at)`,
    [
      userId,
      siteId,
      start.keyword,
      start.pageUrl,
      hash,
      start.oldTitle.slice(0, 500),
      start.oldMeta.slice(0, 1000),
      newTitle,
      newMeta,
      input.note?.trim().slice(0, 1000) || null,
      source,
    ],
  );
  await (await import("./activity.server")).logAction(userId, "ctr_draft");
  const draft = (await listDrafts(userId)).find(
    (d) => d.keyword === start.keyword && d.pageUrl === start.pageUrl,
  );
  return { draft: draft ?? null, checks, start };
}

/** Drafts waiting for the active site, newest first. */
export async function listDrafts(userId: number): Promise<CtrDraft[]> {
  const site = await activeSiteId(userId);
  if (!site) return [];
  const list = await rows<{
    id: number;
    keyword: string;
    page_url: string;
    old_title: string;
    old_meta: string;
    new_title: string;
    new_meta: string;
    note: string | null;
    source: string;
    created_at: Date | string;
  }>(
    "SELECT * FROM ctr_drafts WHERE user_id = ? AND site_id = ? ORDER BY created_at DESC, id DESC LIMIT 50",
    [userId, site],
  );
  return list.map((d) => ({
    id: Number(d.id),
    keyword: d.keyword,
    pageUrl: d.page_url,
    oldTitle: d.old_title,
    oldMeta: d.old_meta,
    newTitle: d.new_title,
    newMeta: d.new_meta,
    note: d.note,
    source: d.source,
    createdAt: new Date(d.created_at).toISOString(),
  }));
}

export async function deleteDraft(userId: number, id: number): Promise<void> {
  await exec("DELETE FROM ctr_drafts WHERE id = ? AND user_id = ?", [id, userId]);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Logs a rewrite the user has published today, with a 28 day baseline. */
export async function startTest(
  userId: number,
  plan: PlanId,
  input: Record<string, unknown>,
  fetcher: typeof fetch = fetch,
): Promise<number> {
  requirePlan(plan);
  const text = (key: string, max: number) =>
    typeof input[key] === "string" ? (input[key] as string).trim().slice(0, max) : "";
  const fields = {
    keyword: text("keyword", 300),
    pageUrl: text("pageUrl", 2048),
    oldTitle: text("oldTitle", 500),
    oldMeta: text("oldMeta", 1000),
    newTitle: text("newTitle", 500),
    newMeta: text("newMeta", 1000),
  };
  if (!fields.keyword || !/^https?:\/\//.test(fields.pageUrl)) {
    throw new CtrError("Choose a keyword and its page first.");
  }
  if (!allPass(checkRewrite(fields))) {
    throw new CtrError("The new title and meta do not pass every check yet.");
  }
  const { siteId, property } = await propertyFor(userId);
  const active = await first(
    "SELECT id FROM ctr_tests WHERE user_id = ? AND keyword = ? AND page_url = ? AND status = 'testing'",
    [userId, fields.keyword, fields.pageUrl],
  );
  if (active) throw new CtrError("This keyword is already being tested on that page.");

  // Free: 2 rewrites a month. Given back if anything below fails.
  const monthly = planFor(plan).limits.ctrPerMonth;
  let giveBack = async () => undefined as void;
  if (monthly !== null) {
    const { consume, refund } = await import("./usage.server");
    if (!(await consume(userId, "ctr_test", monthly)).allowed) {
      throw new CtrError(
        `Your plan includes ${monthly} CTR Optimization rewrites a month. More are available on the 1st, or upgrade to Starter for unlimited rewrites.`,
      );
    }
    giveBack = () => refund(userId, "ctr_test");
  }
  try {
    // Baseline: the 28 settled days before the change.
    const baseline = await totals(
      userId,
      property,
      fields.keyword,
      fields.pageUrl,
      day(LAG_DAYS + TEST_DAYS - 1),
      day(LAG_DAYS),
      fetcher,
    );
    const startedOn = day(0);
    const attempt =
      Number(
        (
          await first<{ n: number }>(
            "SELECT COUNT(*) AS n FROM ctr_tests WHERE user_id = ? AND keyword = ? AND page_url = ?",
            [userId, fields.keyword, fields.pageUrl],
          )
        )?.n ?? 0,
      ) + 1;
    // A new attempt replaces the one that asked for it.
    await exec(
      "UPDATE ctr_tests SET status = 'replaced' WHERE user_id = ? AND keyword = ? AND page_url = ? AND status = 'rewrite'",
      [userId, fields.keyword, fields.pageUrl],
    );
    // A draft for this keyword and page has now been used.
    await exec(
      "DELETE FROM ctr_drafts WHERE user_id = ? AND site_id = ? AND keyword = ? AND page_hash = ?",
      [userId, siteId, fields.keyword, createHash("sha256").update(fields.pageUrl).digest("hex")],
    );
    await (await import("./activity.server")).logAction(userId, "ctr_test");
    // What each Visibility Gap lens expected at the start, so the admin's method
    // check can compare them with what the rewrite actually gained.
    const lensCtr = await expectedAtStart(userId, siteId, fields.keyword, baseline.position);
    const result = await exec(
      `INSERT INTO ctr_tests (user_id, site_id, keyword, page_url, old_title, old_meta, new_title, new_meta,
       attempt, started_on, measure_on, baseline_clicks, baseline_impressions, baseline_ctr, baseline_position,
       market_ctr, site_ctr)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        siteId,
        fields.keyword,
        fields.pageUrl,
        fields.oldTitle,
        fields.oldMeta,
        fields.newTitle,
        fields.newMeta,
        attempt,
        startedOn,
        addDays(startedOn, TEST_DAYS),
        baseline.clicks,
        baseline.impressions,
        baseline.ctr,
        baseline.position,
        lensCtr.market,
        lensCtr.site,
      ],
    );
    return Number(result.insertId);
  } catch (error) {
    await giveBack();
    throw error;
  }
}

/** The market and site expectations for a keyword when its test starts. */
async function expectedAtStart(
  userId: number,
  siteId: number,
  keyword: string,
  position: number | null,
): Promise<{ market: number | null; site: number | null }> {
  const market = position === null ? null : expectedCtr(position);
  try {
    const { latestGapReport } = await import("./reports.server");
    const { analyse } = await import("../visibility-gap");
    const { gapSerpFeatures } = await import("./gap-cpc.server");
    const report = await latestGapReport(userId, siteId);
    if (!report) return { market, site: null };
    const user = await first<{ plan: PlanId }>("SELECT plan FROM users WHERE id = ?", [userId]);
    const serp = await gapSerpFeatures(report, user?.plan ?? "free").catch(() => undefined);
    const row = analyse(report.rows, report.settings, undefined, serp, {
      lens: "site",
      siteUrl: report.site.url,
    }).nonBranded.scored.find((r) => r.query.toLowerCase() === keyword.toLowerCase());
    return { market, site: row?.siteCtr ?? null };
  } catch {
    return { market, site: null };
  }
}

type TestRow = {
  id: number;
  user_id: number;
  site_id: number;
  keyword: string;
  page_url: string;
  old_title: string;
  old_meta: string;
  new_title: string;
  new_meta: string;
  attempt: number;
  started_on: Date | string;
  measure_on: Date | string;
  baseline_clicks: number | null;
  baseline_impressions: number | null;
  baseline_ctr: number | null;
  baseline_position: number | null;
  after_clicks: number | null;
  after_impressions: number | null;
  after_ctr: number | null;
  after_position: number | null;
  status: string;
  serp_warning: number;
  measured_at: Date | string | null;
  confidence?: string | null;
  lift?: number | null;
  impressions_change?: number | null;
  control_keywords?: number | null;
  quality?: string | null;
};

const isoDate = (value: Date | string) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);

/** Every query's totals over a date range, for the comparison group. */
async function queryRows(
  userId: number,
  property: string,
  startDate: string,
  endDate: string,
  fetcher: typeof fetch,
): Promise<QueryRow[]> {
  const result = await gsc(
    userId,
    `/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    { startDate, endDate, type: "web", dimensions: ["query"], rowLimit: 5000 },
    fetcher,
  );
  return ((result["rows"] ?? []) as Array<{ keys?: string[] } & Partial<Metrics>>).map((r) => ({
    query: String(r.keys?.[0] ?? ""),
    clicks: Number(r.clicks ?? 0),
    impressions: Number(r.impressions ?? 0),
    position: Number(r.position ?? 0),
  }));
}

/**
 * Visitor quality for a test, from Google Analytics: visits from Google search
 * landing on the page in the 28 days before the change and the 28 after.
 * Null when Analytics is not open, connected or set up for the site.
 */
export async function testQuality(
  test: Pick<TestRow, "user_id" | "site_id" | "page_url" | "started_on" | "measure_on">,
  f: typeof fetch = fetch,
): Promise<Quality | null> {
  const owner = await first<{ email: string; plan: string; ga4_property: string | null }>(
    `SELECT u.email, u.plan, s.ga4_property FROM users u JOIN sites s ON s.user_id = u.id
      WHERE u.id = ? AND s.id = ?`,
    [test.user_id, test.site_id],
  );
  if (!owner?.ga4_property) return null;
  const analytics = await import("./analytics.server");
  if (!analytics.analyticsOpen(owner.email, planFor(owner.plan).id)) return null;
  if (!(await analytics.analyticsConnected(Number(test.user_id)))) return null;
  let path: string;
  try {
    path = new URL(test.page_url).pathname || "/";
  } catch {
    return null;
  }
  const startedOn = isoDate(test.started_on);
  const ranges = [
    { start: addDays(startedOn, -TEST_DAYS), end: addDays(startedOn, -1) },
    { start: addDays(startedOn, 1), end: isoDate(test.measure_on) },
  ];
  const [before, after] = await analytics.pageVisits(
    Number(test.user_id),
    owner.ga4_property,
    path,
    ranges,
    f,
  );
  const quality = judgeQuality(before!, after!);
  // Experimental: leads on the page against how the rest of the site moved.
  // A failure here keeps the visitor quality.
  try {
    const [siteBefore, siteAfter] = await analytics.pageVisits(
      Number(test.user_id),
      owner.ga4_property,
      null,
      ranges,
      f,
    );
    const { leadChange } = await import("../lead-worth");
    return {
      ...quality,
      leads: leadChange({
        pageBefore: before!.keySessions ?? 0,
        pageAfter: after!.keySessions ?? 0,
        siteBefore: siteBefore!.keySessions ?? 0,
        siteAfter: siteAfter!.keySessions ?? 0,
      }),
    };
  } catch (error) {
    console.error("Lead change for a CTR test failed:", error);
    return quality;
  }
}

/** Stores a test's visitor quality; a failed read is tried again a week later. */
async function saveQuality(
  test: Pick<TestRow, "id" | "user_id" | "site_id" | "page_url" | "started_on" | "measure_on">,
  f: typeof fetch,
): Promise<Quality | null> {
  let quality: Quality | null = null;
  try {
    quality = await testQuality(test, f);
  } catch (error) {
    console.error(`Visitor quality for CTR test ${test.id} failed:`, error);
  }
  await exec(
    "UPDATE ctr_tests SET quality = ?, quality_checked_at = UTC_TIMESTAMP() WHERE id = ?",
    [quality ? JSON.stringify(quality) : null, test.id],
  );
  return quality;
}

/**
 * Measures one finished test: the 28 days after the change against the 28
 * days before, judged against the expected click rate for the new position
 * and against the site's untouched keywords at a similar position.
 */
export async function measureTest(test: TestRow, fetcher: typeof fetch = fetch): Promise<void> {
  const site = await liveSite(Number(test.user_id), Number(test.site_id));
  if (!site?.gsc_property) throw new CtrError("That site is no longer linked to Search Console.");
  const property = site.gsc_property;
  const startedOn = isoDate(test.started_on);
  const afterFrom = addDays(startedOn, 1);
  const afterTo = isoDate(test.measure_on);
  const after = await totals(
    Number(test.user_id),
    property,
    test.keyword,
    test.page_url,
    afterFrom,
    afterTo,
    fetcher,
  );
  const before = {
    clicks: Number(test.baseline_clicks ?? 0),
    impressions: Number(test.baseline_impressions ?? 0),
    position: Number(test.baseline_position ?? 0),
  };
  // Comparison group over the same two windows as the test (the baseline was
  // the 28 settled days ending LAG_DAYS before the change).
  let control: Control | null = null;
  try {
    const tested = await rows<{ keyword: string }>(
      "SELECT DISTINCT keyword FROM ctr_tests WHERE site_id = ? AND status IN ('testing', 'rewrite', 'on_track', 'visibility_up')",
      [test.site_id],
    );
    const [rowsBefore, rowsAfter] = await Promise.all([
      queryRows(
        Number(test.user_id),
        property,
        addDays(startedOn, -(LAG_DAYS + TEST_DAYS - 1)),
        addDays(startedOn, -LAG_DAYS),
        fetcher,
      ),
      queryRows(Number(test.user_id), property, afterFrom, afterTo, fetcher),
    ]);
    control = controlGroup(rowsBefore, rowsAfter, before.position, [
      test.keyword,
      ...tested.map((t) => t.keyword),
    ]);
  } catch (error) {
    // The verdict still stands on the benchmark alone; the comparison is a bonus.
    console.error(`Comparison group for CTR test ${test.id} failed:`, error);
  }
  const benchmark = expectedCtr(after.position);
  const result = verdict({ before, after, benchmark, control });
  const warning = serpLayoutWarning(
    { ctr: Number(test.baseline_ctr ?? 0), position: Number(test.baseline_position ?? 0) },
    after,
  );
  const updated = await exec(
    `UPDATE ctr_tests SET after_clicks = ?, after_impressions = ?, after_ctr = ?, after_position = ?,
       status = ?, serp_warning = ?, confidence = ?, lift = ?, impressions_change = ?,
       control_keywords = ?, control_ratio = ?, measured_at = UTC_TIMESTAMP()
     WHERE id = ? AND status = 'testing'`,
    [
      after.clicks,
      after.impressions,
      after.ctr,
      after.position,
      result.status,
      warning ? 1 : 0,
      result.confidence,
      result.lift,
      result.impressionsChange,
      control?.keywords ?? null,
      control?.ctrRatio ?? null,
      test.id,
    ],
  );
  if (updated.affectedRows === 1) {
    const quality = await saveQuality(test, fetcher);
    const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
    const signed = (v: number) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`;
    const { emailUser, appUrl } = await import("./mail.server");
    const comparison =
      control && result.lift !== null
        ? `Compared with ${control.keywords} similar keywords on your site over the same weeks, the click rate is ${signed(result.lift)} (confidence: ${CONFIDENCE_LABEL[result.confidence]}).`
        : `There were not enough similar keywords on your site to compare against, so this verdict uses the expected click rate for the position (confidence: ${CONFIDENCE_LABEL[result.confidence]}).`;
    const headline =
      result.status === "on_track"
        ? "on track"
        : result.status === "visibility_up"
          ? "visibility up, keep it"
          : "rewrite again";
    await emailUser(Number(test.user_id), "ctr_result", String(test.id), () => ({
      subject:
        result.status === "on_track"
          ? `Your rewrite for "${test.keyword}" worked`
          : result.status === "visibility_up"
            ? `"${test.keyword}" is being seen a lot more`
            : `Your rewrite for "${test.keyword}" needs a second try`,
      heading: `The 28 day result is in: ${headline}`,
      paragraphs: [
        `Keyword: ${test.keyword}`,
        `Page: ${test.page_url}`,
        `Click through rate went from ${pct(Number(test.baseline_ctr ?? 0))} to ${pct(after.ctr)} at position ${after.position.toFixed(1)}${benchmark !== null ? `, against ${pct(benchmark)} expected for that position` : ""}. Impressions ${signed(result.impressionsChange)}.`,
        comparison,
        ...(quality ? [qualitySentence(quality)] : []),
        result.status === "on_track"
          ? "The keyword now earns the clicks it should. It moves to On Track."
          : result.status === "visibility_up"
            ? "Impressions grew a lot while the click rate held. Google may be answering more of this search itself, for example in AI Overviews, so the page is seen more but clicked less. Keep this title: a rewrite will not win those clicks back."
            : warning
              ? "The click rate is still below what the position should earn, and the results page looks like it changed (ads, AI answers or other features), which a rewrite cannot fix. Check the results page before rewriting."
              : "The click rate is still below what the position should earn. Try a second rewrite with a different angle.",
      ],
      button: { label: "See the CTR log", url: appUrl("/app#ctr") },
    }));
  }
}

/** Tests whose 28 days are over and whose data has settled. */
async function dueTests(userId: number | null, limit: number): Promise<TestRow[]> {
  const { notBackedOff } = await import("./job-backoff.server");
  const skip = notBackedOff("ctr", "t.id");
  return rows<TestRow>(
    `SELECT t.* FROM ctr_tests t JOIN google_connections g ON g.user_id = t.user_id
      ${skip.join}
      WHERE t.status = 'testing' AND t.measure_on <= ? AND ${skip.where}
        ${userId ? "AND t.user_id = ?" : ""}
      ORDER BY t.measure_on LIMIT ?`,
    userId ? [day(LAG_DAYS), userId, limit] : [day(LAG_DAYS), limit],
  );
}

export async function measureDue(
  userId: number | null = null,
  limit = 25,
  fetcher: typeof fetch = fetch,
): Promise<number> {
  let measured = 0;
  for (const test of await dueTests(userId, limit)) {
    try {
      await measureTest(test, fetcher);
      measured += 1;
    } catch (error) {
      // A test that keeps failing waits a day, so it never holds the batch for other accounts.
      const { backOff } = await import("./job-backoff.server");
      await backOff("ctr", Number(test.id), 24);
      if (!(error instanceof GscError && error.code === "no_property")) {
        const { alert } = await import("./mail.server");
        await alert("ctr_measure", "Measuring a 28 day CTR result failed", error);
      }
    }
  }
  await fillQuality(userId, 5, fetcher).catch(() => undefined);
  return measured;
}

/**
 * Visitor quality for tests measured before Analytics was connected (or before
 * this was built), from the last 180 days. Sites without a property are skipped;
 * a read that found nothing waits a week before trying again.
 */
async function fillQuality(userId: number | null, limit: number, f: typeof fetch): Promise<void> {
  const due = await rows<TestRow>(
    `SELECT t.* FROM ctr_tests t JOIN sites s ON s.id = t.site_id
      WHERE t.measured_at IS NOT NULL AND t.quality IS NULL AND s.ga4_property IS NOT NULL
        AND t.status IN ('on_track', 'rewrite', 'visibility_up')
        AND t.measured_at > UTC_TIMESTAMP() - INTERVAL 180 DAY
        AND (t.quality_checked_at IS NULL OR t.quality_checked_at < UTC_TIMESTAMP() - INTERVAL 7 DAY)
        ${userId ? "AND t.user_id = ?" : ""}
      ORDER BY t.measured_at DESC LIMIT ?`,
    userId ? [userId, limit] : [limit],
  );
  for (const test of due) await saveQuality(test, f);
}

export type CtrTest = {
  id: number;
  keyword: string;
  pageUrl: string;
  oldTitle: string;
  oldMeta: string;
  newTitle: string;
  newMeta: string;
  attempt: number;
  startedOn: string;
  measureOn: string;
  status: "testing" | "on_track" | "rewrite" | "visibility_up" | "replaced";
  serpWarning: boolean;
  /** Set on tests measured after 30 November 2026. */
  confidence: Confidence | null;
  lift: number | null;
  impressionsChange: number | null;
  controlKeywords: number | null;
  before: Metrics | null;
  after: Metrics | null;
  /** Visits from Google search before and after, from Google Analytics. */
  quality: Quality | null;
};

function parseQuality(raw: string | null | undefined): Quality | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Quality;
  } catch {
    return null;
  }
}

function metrics(
  c: number | null,
  i: number | null,
  r: number | null,
  p: number | null,
): Metrics | null {
  return i === null || r === null || p === null
    ? null
    : { clicks: Number(c ?? 0), impressions: Number(i), ctr: Number(r), position: Number(p) };
}

export async function listTests(userId: number, siteId?: number): Promise<CtrTest[]> {
  await measureDue(userId, 5).catch(() => 0);
  const site = siteId ?? (await activeSiteId(userId));
  if (!site) return [];
  const list = await rows<TestRow>(
    "SELECT * FROM ctr_tests WHERE user_id = ? AND site_id = ? ORDER BY created_at DESC, id DESC LIMIT 500",
    [userId, site],
  );
  return list.map((t) => ({
    id: Number(t.id),
    keyword: t.keyword,
    pageUrl: t.page_url,
    oldTitle: t.old_title,
    oldMeta: t.old_meta,
    newTitle: t.new_title,
    newMeta: t.new_meta,
    attempt: Number(t.attempt),
    startedOn: isoDate(t.started_on),
    measureOn: isoDate(t.measure_on),
    status: (["testing", "on_track", "rewrite", "visibility_up", "replaced"].includes(t.status)
      ? t.status
      : "testing") as CtrTest["status"],
    serpWarning: Boolean(t.serp_warning),
    confidence: (t.confidence as Confidence | null) ?? null,
    lift: t.lift === null || t.lift === undefined ? null : Number(t.lift),
    impressionsChange:
      t.impressions_change === null || t.impressions_change === undefined
        ? null
        : Number(t.impressions_change),
    controlKeywords:
      t.control_keywords === null || t.control_keywords === undefined
        ? null
        : Number(t.control_keywords),
    before: metrics(t.baseline_clicks, t.baseline_impressions, t.baseline_ctr, t.baseline_position),
    after: metrics(t.after_clicks, t.after_impressions, t.after_ctr, t.after_position),
    quality: parseQuality(t.quality),
  }));
}

/** Removes a test that is still running, for example one logged by mistake. */
export async function deleteTest(userId: number, id: number): Promise<void> {
  await exec("DELETE FROM ctr_tests WHERE id = ? AND user_id = ? AND status = 'testing'", [
    id,
    userId,
  ]);
}
