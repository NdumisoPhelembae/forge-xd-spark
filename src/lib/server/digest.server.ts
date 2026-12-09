// The weekly digest: one email per account on Monday morning, with only what
// Search Console does not tell you itself: missed clicks in clicks and dollars
// and how they moved, the biggest gap, CTR verdicts, Site Health and site audit
// issues, AI crawlers blocked, quick wins, pages losing clicks, pages Google
// has not indexed and competitor moves. The first digest of each month also opens
// with progress since the site was added. Accounts with nothing to report get nothing. Server only.
import { exec, first, rows } from "./db.server";
import { analyse } from "../visibility-gap";
import { planFor, type PlanId } from "../plans";

/** ISO week, such as "2026-W49", so each week's digest is sent once. */
export function isoWeek(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const signed = (n: number) => `${n > 0 ? "+" : ""}${Math.round(n).toLocaleString("en-US")}`;
const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

/** The digest's paragraphs for one account, or null when there is nothing worth sending. */
export async function buildDigest(
  userId: number,
  plan: PlanId,
  now = new Date(),
): Promise<string[] | null> {
  const reports = await import("./reports.server");
  const { withCpcFor } = await import("./gap-cpc.server");
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const sites = await rows<{ id: number; url: string }>(
    "SELECT id, url FROM sites WHERE user_id = ? ORDER BY id",
    [userId],
  );
  const out: string[] = [];
  for (const site of sites) {
    const lines: string[] = [];
    // The first digest of each month opens with progress since the site was added,
    // the same numbers as the "Since you joined" card on the Progress tab.
    if (now.getUTCDate() <= 7) {
      const progress = await (
        await import("./since-joined.server")
      )
        .sinceJoined(Number(site.id), userId)
        .catch(() => null);
      if (progress) {
        const { sinceJoinedLines } = await import("../since-joined");
        lines.push(
          ...sinceJoinedLines(
            progress,
            new Date(`${progress.joinedOn}T00:00:00Z`).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            }),
          ),
        );
      }
      // Sales by channel: search's share of last month's leads.
      if (planFor(plan).limits.salesByChannel) {
        const ga = await (
          await import("./analytics.server")
        )
          .latestReportFor(Number(site.id))
          .catch(() => null);
        // Only when tracking records real leads, so the email never repeats inflated numbers.
        const tracked =
          ga &&
          ["ok", "few_visits"].includes((await import("../lead-worth")).trackingCheck(ga).status);
        const line =
          tracked && ga?.channels ? (await import("../channels")).lastMonthLine(ga.channels) : null;
        if (line) lines.push(line);
      }
    }
    const latest = await reports.latestGapReport(userId, Number(site.id));
    if (latest) {
      const report = await withCpcFor(latest, plan);
      const a = analyse(report.rows, report.settings, report.cpcs);
      const prior = await reports.gapReportBefore(userId, Number(site.id), weekAgo);
      const was = prior
        ? analyse(prior.rows, prior.settings, (await withCpcFor(prior, plan)).cpcs)
        : null;
      lines.push(
        `Missed clicks: ${a.missedClicksPerMonth.toLocaleString("en-US")} a month${
          was
            ? ` (${signed(a.missedClicksPerMonth - was.missedClicksPerMonth)} since last week)`
            : ""
        }${a.hasCpc ? `, worth ${usd(a.adValuePerMonth)} a month in Google Ads` : ""}. ${
          a.nonBranded.underperforming.length
        } keyword${a.nonBranded.underperforming.length === 1 ? "" : "s"} to fix.`,
      );
      const top = a.nonBranded.underperforming[0];
      if (top)
        lines.push(
          `Biggest gap: "${top.query}" at position ${top.position.toFixed(1)}, missing about ${Math.round(
            top.missedClicks / (report.settings.months || 1),
          )} clicks a month.`,
        );
    }
    const verdicts = await rows<{ status: string; n: number }>(
      `SELECT status, COUNT(*) AS n FROM ctr_tests
        WHERE site_id = ? AND measured_at >= ? AND status IN ('on_track', 'visibility_up', 'rewrite')
        GROUP BY status`,
      [site.id, weekAgo],
    );
    if (verdicts.length) {
      const count = (s: string) => Number(verdicts.find((v) => v.status === s)?.n ?? 0);
      lines.push(
        `CTR results this week: ${count("on_track")} on track, ${count("visibility_up")} visibility up, ${count("rewrite")} to rewrite again.`,
      );
    }
    const next = await first<{ measure_on: Date | string; n: number }>(
      "SELECT MIN(measure_on) AS measure_on, COUNT(*) AS n FROM ctr_tests WHERE site_id = ? AND status = 'testing'",
      [site.id],
    );
    if (next && Number(next.n) > 0 && next.measure_on)
      lines.push(
        `${next.n} rewrite${Number(next.n) === 1 ? "" : "s"} still testing; the next result is due ${new Date(
          next.measure_on,
        ).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}.`,
      );
    const crawls = await rows<{ result: string; finished_at: Date | string }>(
      "SELECT result, finished_at FROM site_crawls WHERE site_id = ? AND status = 'done' AND result IS NOT NULL ORDER BY id DESC LIMIT 2",
      [site.id],
    );
    if (crawls[0] && new Date(crawls[0].finished_at) >= weekAgo) {
      const c = JSON.parse(crawls[0].result).summary.counts as Record<string, number>;
      const p = crawls[1]
        ? (JSON.parse(crawls[1].result).summary.counts as Record<string, number>)
        : null;
      const { siteHealth } = await import("../seo-insights");
      const latestAudit = JSON.parse(crawls[0].result);
      const before = crawls[1] ? JSON.parse(crawls[1].result) : null;
      const h = siteHealth(latestAudit).score;
      const hb = before ? siteHealth(before).score : null;
      lines.push(
        `Site audit: Site Health ${h}%${hb !== null ? ` (was ${hb}%)` : ""}, with ${c["Critical"]} critical, ${c["High"]} high, ${c["Medium"]} medium issues${
          p ? ` (was ${p["Critical"]}, ${p["High"]}, ${p["Medium"]})` : ""
        }.`,
      );
      const blocked = latestAudit.summary?.ai?.blocked as string[] | undefined;
      if (blocked?.length)
        lines.push(
          `AI search: robots.txt blocks ${blocked.join(", ")}, so those assistants cannot read or cite the site.`,
        );
    }
    // Opportunities from Search Console (the last 28 days against the 28 before).
    const { latestTrends } = await import("./gsc-trends.server");
    const trends = (await latestTrends(Number(site.id)))?.trends;
    if (trends) {
      const wins = (trends.quickWins ?? []).slice(0, 3);
      if (wins.length)
        lines.push(
          `Quick wins: ${wins
            .map((w) => `"${w.query}" at position ${w.position} (+${w.gain} clicks at 3)`)
            .join(", ")}. Internal links to add are in the Opportunities tab.`,
        );
      const losing = trends.losingPages ?? [];
      if (losing.length) {
        const top = losing[0]!;
        lines.push(
          `Losing clicks: ${losing.length} page${losing.length === 1 ? "" : "s"}, most on ${top.page} (${top.clicksNow} clicks, was ${top.clicksBefore}).`,
        );
      }
    }
    // Google's index status for important pages.
    const { indexingFor } = await import("./url-inspection.server");
    const idx = await indexingFor(Number(site.id)).catch(() => null);
    if (idx && new Date(idx.checkedOn) >= weekAgo && idx.notIndexed > 0)
      lines.push(
        `Indexing: ${idx.notIndexed} of ${idx.checked} important pages are not in Google's index${
          idx.previousNotIndexed !== null ? ` (was ${idx.previousNotIndexed})` : ""
        }. The reasons and fixes are in the Site audit tab.`,
      );
    // Page changes noticed this week (Search Console cannot see these).
    const changes = await rows<{ field: string; url: string; n: number }>(
      `SELECT field, url, COUNT(*) AS n FROM page_changes WHERE site_id = ? AND detected_on >= ?
        GROUP BY field, url ORDER BY FIELD(field, 'status', 'noindex', 'redirect', 'canonical', 'links_in', 'title', 'h1', 'meta', 'words', 'links_out') LIMIT 50`,
      [site.id, weekAgo.toISOString().slice(0, 10)],
    );
    if (changes.length) {
      const { FIELD_LABEL } = await import("../page-changes");
      const pages = new Set(changes.map((c) => c.url)).size;
      const lead = changes[0]!;
      lines.push(
        `Page changes: ${changes.length} change${changes.length === 1 ? "" : "s"} on ${pages} page${pages === 1 ? "" : "s"}, for example ${FIELD_LABEL[lead.field as keyof typeof FIELD_LABEL].toLowerCase()} on ${lead.url}. Clicks before and after show in the Changes tab after 14 days.`,
      );
    }
    // Competitor moves: tracked keywords where you lost 3+ places or dropped out this week.
    const moves = await rows<{ keyword: string; you: number | null; was: number | null }>(
      `SELECT k.keyword, s1.you, s0.you AS was FROM matrix_keywords k
         JOIN matrix_settings m ON m.site_id = k.site_id
         JOIN matrix_snapshots s1 ON s1.keyword_id = k.id AND s1.location = m.location
          AND s1.captured_on = (SELECT MAX(captured_on) FROM matrix_snapshots WHERE keyword_id = k.id AND location = m.location)
         JOIN matrix_snapshots s0 ON s0.keyword_id = k.id AND s0.location = m.location
          AND s0.captured_on = (SELECT MAX(captured_on) FROM matrix_snapshots WHERE keyword_id = k.id AND location = m.location AND captured_on < s1.captured_on)
        WHERE k.site_id = ? AND s1.captured_on >= ? AND s0.you IS NOT NULL
          AND (s1.you IS NULL OR s1.you >= s0.you + 3)
        ORDER BY s0.you LIMIT 3`,
      [site.id, weekAgo.toISOString().slice(0, 10)],
    );
    for (const m of moves)
      lines.push(
        m.you === null
          ? `Competitors: "${m.keyword}" dropped out of the top results (was position ${m.was}).`
          : `Competitors: "${m.keyword}" fell from position ${m.was} to ${m.you}.`,
      );
    // Google updates measured or started in the last week.
    const updateLines = await (
      await import("./google-updates.server")
    )
      .digestLines(Number(site.id), weekAgo.toISOString().slice(0, 10))
      .catch(() => [] as string[]);
    lines.push(...updateLines);
    if (lines.length) out.push(`## ${host(site.url)}`, ...lines);
  }
  return out.length ? out : null;
}

/**
 * Hourly from the scheduler: on Monday from 04:00 UTC (06:00 in South Africa)
 * until Tuesday ends, sends the digest to accounts that have not had this
 * week's yet, a batch at a time inside the daily email limit.
 */
export async function sendDigests(now = new Date(), batch = 40): Promise<number> {
  const day = now.getUTCDay();
  if (!((day === 1 && now.getUTCHours() >= 4) || day === 2)) return 0;
  const week = isoWeek(now);
  const owners = await rows<{ id: number; plan: string }>(
    `SELECT u.id, u.plan FROM users u
      WHERE u.email_notifications = 1
        AND EXISTS (SELECT 1 FROM sites s WHERE s.user_id = u.id)
        AND NOT EXISTS (SELECT 1 FROM email_log e WHERE e.user_id = u.id
          AND e.kind IN ('weekly_digest', 'digest_skip') AND e.ref = ?)
      ORDER BY u.id LIMIT ?`,
    [week, batch],
  );
  const { emailUser, appUrl } = await import("./mail.server");
  let sent = 0;
  for (const owner of owners) {
    const paragraphs = await buildDigest(Number(owner.id), owner.plan as PlanId, now);
    if (!paragraphs) {
      // Nothing to report this week: remember that, so the account is not looked at again.
      await exec(
        "INSERT IGNORE INTO email_log (user_id, kind, ref, sent_at) VALUES (?, 'digest_skip', ?, UTC_TIMESTAMP())",
        [owner.id, week],
      );
      continue;
    }
    const ok = await emailUser(Number(owner.id), "weekly_digest", week, () => ({
      subject: "Your week in SEO Intelligence",
      heading: "Your week in SEO Intelligence",
      paragraphs,
      button: { label: "Open SEO Intelligence", url: appUrl("/app") },
    }));
    if (ok) sent += 1;
  }
  return sent;
}
