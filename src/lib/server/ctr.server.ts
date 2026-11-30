// CTR Optimization log (SOP-003): pick an underperforming keyword, log a
// rule-checked title and meta rewrite, and measure it after 28 days against
// the 28 days before. Starter and above, with Search Console connected.
// Server only.
import { exec, first, rows } from "./db.server";
import { activeSiteId } from "./sites.server";
import { fetchPublicPage } from "../page-fetch.server";
import { allPass, checkRewrite, serpLayoutWarning, TEST_DAYS } from "../ctr-rules";
import { planFor, type PlanId } from "../plans";
import { expectedCtr } from "../visibility-gap";
import { day, gsc, GscError, LAG_DAYS, liveSite, reportWindow } from "./search-console.server";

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
    expectedCtr: expectedCtr(chosen.position),
    attempt: previous.length + 1,
    activeTest: previous.some((p) => p.status === "testing"),
  };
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
    throw new CtrError("The new title and meta do not pass every SOP-003 check yet.");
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
    const result = await exec(
      `INSERT INTO ctr_tests (user_id, site_id, keyword, page_url, old_title, old_meta, new_title, new_meta,
       attempt, started_on, measure_on, baseline_clicks, baseline_impressions, baseline_ctr, baseline_position)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      ],
    );
    return Number(result.insertId);
  } catch (error) {
    await giveBack();
    throw error;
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
};

const isoDate = (value: Date | string) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);

/** Measures one finished test: the 28 days after the change against the baseline. */
export async function measureTest(test: TestRow, fetcher: typeof fetch = fetch): Promise<void> {
  const site = await liveSite(Number(test.user_id), Number(test.site_id));
  if (!site?.gsc_property) throw new CtrError("That site is no longer linked to Search Console.");
  const property = site.gsc_property;
  const startedOn = isoDate(test.started_on);
  const after = await totals(
    Number(test.user_id),
    property,
    test.keyword,
    test.page_url,
    addDays(startedOn, 1),
    isoDate(test.measure_on),
    fetcher,
  );
  const benchmark = expectedCtr(after.position);
  const onTrack =
    after.impressions > 0 &&
    (benchmark !== null ? after.ctr >= benchmark : after.ctr > Number(test.baseline_ctr ?? 0));
  const warning = serpLayoutWarning(
    { ctr: Number(test.baseline_ctr ?? 0), position: Number(test.baseline_position ?? 0) },
    after,
  );
  const updated = await exec(
    `UPDATE ctr_tests SET after_clicks = ?, after_impressions = ?, after_ctr = ?, after_position = ?,
       status = ?, serp_warning = ?, measured_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'testing'`,
    [
      after.clicks,
      after.impressions,
      after.ctr,
      after.position,
      onTrack ? "on_track" : "rewrite",
      warning ? 1 : 0,
      test.id,
    ],
  );
  if (updated.affectedRows === 1) {
    const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
    const { emailUser, appUrl } = await import("./mail.server");
    await emailUser(Number(test.user_id), "ctr_result", String(test.id), () => ({
      subject: onTrack
        ? `Your rewrite for "${test.keyword}" worked`
        : `Your rewrite for "${test.keyword}" needs a second try`,
      heading: onTrack
        ? "The 28 day result is in: on track"
        : "The 28 day result is in: rewrite again",
      paragraphs: [
        `Keyword: ${test.keyword}`,
        `Page: ${test.page_url}`,
        `Click through rate went from ${pct(Number(test.baseline_ctr ?? 0))} to ${pct(after.ctr)} at position ${after.position.toFixed(1)}${benchmark !== null ? `, against ${pct(benchmark)} expected for that position` : ""}.`,
        onTrack
          ? "The keyword now earns the clicks its position should. It moves to On Track."
          : warning
            ? "Click through rate is still below what the position should earn, but the results page layout looks like it changed (ads, AI answers or other features), which a rewrite cannot fix. Check the results page before rewriting."
            : "Click through rate is still below what the position should earn. Try a second rewrite with a different angle.",
      ],
      button: { label: "See the CTR log", url: appUrl("/app#ctr") },
    }));
  }
}

/** Tests whose 28 days are over and whose data has settled. */
async function dueTests(userId: number | null, limit: number): Promise<TestRow[]> {
  return rows<TestRow>(
    `SELECT t.* FROM ctr_tests t JOIN google_connections g ON g.user_id = t.user_id
      WHERE t.status = 'testing' AND t.measure_on <= ? ${userId ? "AND t.user_id = ?" : ""}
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
      const { alert } = await import("./mail.server");
      await alert("ctr_measure", "Measuring a 28 day CTR result failed", error);
    }
  }
  return measured;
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
  status: "testing" | "on_track" | "rewrite" | "replaced";
  serpWarning: boolean;
  before: Metrics | null;
  after: Metrics | null;
};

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

export async function listTests(userId: number): Promise<CtrTest[]> {
  await measureDue(userId, 5).catch(() => 0);
  const site = await activeSiteId(userId);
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
    status: (["testing", "on_track", "rewrite", "replaced"].includes(t.status)
      ? t.status
      : "testing") as CtrTest["status"],
    serpWarning: Boolean(t.serp_warning),
    before: metrics(t.baseline_clicks, t.baseline_impressions, t.baseline_ctr, t.baseline_position),
    after: metrics(t.after_clicks, t.after_impressions, t.after_ctr, t.after_position),
  }));
}

/** Removes a test that is still running, for example one logged by mistake. */
export async function deleteTest(userId: number, id: number): Promise<void> {
  await exec("DELETE FROM ctr_tests WHERE id = ? AND user_id = ? AND status = 'testing'", [
    id,
    userId,
  ]);
}
