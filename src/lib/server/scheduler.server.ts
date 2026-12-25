// Background jobs for SEO Intelligence, run inside the app process: the
// weekly Search Console refresh, waiting page speed checks, history clean up and
// the nightly database backup; failures are emailed to the ForgeXD inbox. One timer per process,
// started on the first request. Server only.
import { isDatabaseConfigured } from "./db.server";

const HOUR = 60 * 60 * 1000;
let started = false;
let running = false;
let runningSince = 0;
// A run that has gone this long is treated as stuck, so one hung step can never
// stop every later hourly run (backups, data purge, digests) until a restart.
const STUCK_MS = 50 * 60 * 1000;

export async function runJobs(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (running) {
    if (Date.now() - runningSince < STUCK_MS) return;
    const { alert } = await import("./mail.server");
    await alert(
      "scheduler_stuck",
      "The previous hourly run is still going after 50 minutes",
      new Error("Starting a new run anyway."),
    );
  }
  running = true;
  const runStart = Date.now();
  runningSince = runStart;
  try {
    // Bing Webmaster Tools data, once a day per connected site.
    await (await import("./bing.server"))
      .syncDue(10)
      .catch((error) => console.error("Bing sync failed:", error));
    const gsc = await import("./search-console.server");
    for (const user of await gsc.dueForRefresh(20)) {
      try {
        await gsc.refreshLiveReport(user.id, user.plan, fetch, user.siteId);
        const { planFor } = await import("../plans");
        if (planFor(user.plan).limits.cannibalisation) {
          const { runCannibalisation } = await import("./cannibal.server");
          await runCannibalisation(user.id, user.plan, fetch, user.siteId);
        }
      } catch (error) {
        // Nothing to measure yet is normal for a new property: try again tomorrow, no alert.
        if (
          error instanceof gsc.GscError &&
          (error.code === "no_data" || error.code === "no_property")
        ) {
          await gsc.markNothingToMeasure(user.siteId);
          continue;
        }
        // A user who removed access is handled inside; others try again next hour.
        const { alert } = await import("./mail.server");
        await alert(
          "gsc_refresh",
          "A weekly Search Console update failed",
          `User ${user.id}: ${String(error instanceof Error ? error.message : error)}`,
        );
      }
    }
    // Emails the owner before the data account runs out of money.
    await (await import("./data-balance.server"))
      .checkBalance()
      .catch((error) => console.error("Reading the data balance failed:", error));
    const matrix = await import("./matrix.server");
    await matrix
      .weeklyJob()
      .catch(async (error) =>
        (await import("./mail.server")).alert(
          "matrix_job",
          "The competitor matrix job failed",
          error,
        ),
      );
    // Page speed checks that waited for a new day's PageSpeed allowance.
    const audit = await import("./site-audit.server");
    await audit
      .finishWaitingSpeed()
      .catch(async (error) =>
        (await import("./mail.server")).alert(
          "speed_job",
          "Waiting page speed checks failed",
          error,
        ),
      );
    const ctr = await import("./ctr.server");
    await ctr.measureDue(null, 25);
    await gsc.pruneHistory();
    const { deleteOldFingerprints } = await import("./usage.server");
    await deleteOldFingerprints();
    // Saved free audit reports: hashes cleared after 30 days, reports after 12 months.
    await (await import("./free-audit-report.server"))
      .pruneFreeReports()
      .catch((error) => console.error("Free audit report clean up failed:", error));
    const { pruneQuotaDays } = await import("./api-quota.server");
    await pruneQuotaDays();
    // Weekly page change checks, and clicks before and after earlier changes.
    const watch = await import("./page-watch.server");
    await watch
      .watchDue()
      .catch(async (error) =>
        (await import("./mail.server")).alert("page_watch", "Page change checks failed", error),
      );
    // Expired AI assistant connector tokens and codes.
    await (await import("./mcp-auth.server")).pruneTokens().catch(() => undefined);
    // Weekly Google Analytics reads for sites with a property chosen.
    const ga4 = await import("./analytics.server");
    await ga4
      .refreshDue()
      .catch(async (error) =>
        (await import("./mail.server")).alert(
          "ga4_refresh",
          "Google Analytics refresh failed",
          error,
        ),
      );
    // Weekly Search Console trends (quick wins, pages losing clicks, rising searches).
    await (await import("./gsc-trends.server"))
      .refreshDueTrends()
      .catch(async (error) =>
        (await import("./mail.server")).alert("gsc_trends", "Search Console trends failed", error),
      );
    // Keep our own copy of Search Console data (Google keeps only 16 months).
    await (await import("./gsc-archive.server"))
      .archiveDue()
      .catch(async (error) =>
        (await import("./mail.server")).alert(
          "gsc_archive",
          "Search Console archive failed",
          error,
        ),
      );
    // Google's ranking update list, and each site's before and after (a few an hour).
    await (await import("./google-updates.server"))
      .refreshDueUpdates()
      .catch(async (error) =>
        (await import("./mail.server")).alert(
          "google_updates",
          "Google update tracking failed",
          error,
        ),
      );
    // Done actions from This week whose 28 days are over.
    await (await import("./actions.server"))
      .checkDueActions()
      .catch(async (error) =>
        (await import("./mail.server")).alert(
          "actions_check",
          "Checking done actions failed",
          error,
        ),
      );
    // Account usage records kept 13 months (privacy policy).
    await (await import("./activity.server")).purgeOldActivity().catch(() => undefined);
    // Stored Google data deleted 30 days after access ends (privacy policy).
    await (await import("./google-data-purge.server"))
      .purgeDisconnected()
      .catch(async (error) =>
        (await import("./mail.server")).alert(
          "google_purge",
          "Deleting old Google data failed",
          error,
        ),
      );
    // AI answer tracking: collect finished answers, then post this week's missing ones
    // and this month's known checks (standard queue only).
    const ai = await import("./ai-answers.server");
    await ai
      .collectAi()
      .then(() => ai.postDue())
      .catch(async (error) =>
        (await import("./mail.server")).alert("ai_answers", "AI answer tracking failed", error),
      );
    // Backlinks: due parts for sites that opened the tab (Live calls, approved for backlinks only).
    await (await import("./backlinks.server"))
      .refreshAllDue()
      .catch(async (error) =>
        (await import("./mail.server")).alert("backlinks", "Backlink refresh failed", error),
      );
    // Social listening: collect reviews, then each set-up site's weekly mentions and
    // questions and monthly tone and reviews.
    await (await import("./listening.server"))
      .runAllDue()
      .catch(async (error) =>
        (await import("./mail.server")).alert("listening", "Social listening failed", error),
      );
    // Content briefs whose search check has arrived.
    await (await import("./brief.server")).finishWaiting().catch(() => undefined);
    // Weekly indexing check (Search Console URL Inspection), a few sites an hour.
    await (await import("./url-inspection.server"))
      .inspectDue()
      .catch(async (error) =>
        (await import("./mail.server")).alert("url_inspection", "Indexing check failed", error),
      );
    // Weekly digest emails (Monday from 06:00 in South Africa).
    const digest = await import("./digest.server");
    await digest
      .sendDigests()
      .catch(async (error) =>
        (await import("./mail.server")).alert("digest", "Sending weekly digests failed", error),
      );
    // Nightly database backup (from 00:00 UTC).
    const backup = await import("./backup.server");
    await backup
      .nightlyBackup()
      .catch(async (error) =>
        (await import("./mail.server")).alert(
          "backup",
          "The nightly database backup failed",
          error,
        ),
      );
  } catch (error) {
    const { alert } = await import("./mail.server");
    await alert("scheduler", "Scheduled jobs failed", error);
  } finally {
    // Only the newest run clears the flag, so a stuck run that ends late cannot
    // mark a newer run as finished.
    if (runningSince === runStart) running = false;
  }
}

export function ensureScheduler(): void {
  if (started) return;
  started = true;
  // Anything that escapes a handler is reported, not just logged.
  process.on("unhandledRejection", (reason) => {
    void import("./mail.server").then(({ alert }) =>
      alert("unhandled", "An unexpected error escaped a handler", reason),
    );
  });
  // Straight away on start: clear test billing if the keys are now live.
  if (isDatabaseConfigured()) {
    void import("./billing.server")
      .then((billing) => billing.clearTestBilling())
      .catch((error) => console.error("Clearing test billing failed:", error));
  }
  // Site crawls: pick up queued ones and any cut off by a restart.
  const crawlTick = () => {
    if (!isDatabaseConfigured()) return;
    void import("./site-audit.server")
      .then(async (audit) => {
        await audit.recoverCrawls();
        await audit.applySkipsOnce();
        await audit.runQueue();
        const matrix = await import("./matrix.server");
        await matrix.collectJob();
      })
      .catch(async (error) =>
        (await import("./mail.server")).alert("crawl_queue", "The site crawl queue failed", error),
      );
  };
  setTimeout(crawlTick, 60 * 1000).unref?.();
  setInterval(crawlTick, 5 * 60 * 1000).unref?.();
  // First run a few minutes after start, then hourly.
  setTimeout(() => void runJobs(), 5 * 60 * 1000).unref?.();
  setInterval(() => void runJobs(), HOUR).unref?.();
}
