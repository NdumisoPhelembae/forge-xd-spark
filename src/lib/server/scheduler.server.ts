// Background jobs for SEO Intelligence, run inside the app process: the
// weekly Search Console refresh, waiting page speed checks and history clean up. One timer per process,
// started on the first request. Server only.
import { isDatabaseConfigured } from "./db.server";

const HOUR = 60 * 60 * 1000;
let started = false;
let running = false;

export async function runJobs(): Promise<void> {
  if (running || !isDatabaseConfigured()) return;
  running = true;
  try {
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
        // A user who removed access is handled inside; others try again next hour.
        console.error(`Weekly Search Console refresh failed for user ${user.id}:`, error);
      }
    }
    const matrix = await import("./matrix.server");
    await matrix
      .weeklyJob()
      .catch((error) => console.error("Competitor matrix job failed:", error));
    // Page speed checks that waited for a new day's PageSpeed allowance.
    const audit = await import("./site-audit.server");
    await audit
      .finishWaitingSpeed()
      .catch((error) => console.error("Waiting page speed checks failed:", error));
    const ctr = await import("./ctr.server");
    await ctr.measureDue(null, 25);
    await gsc.pruneHistory();
    const { deleteOldFingerprints } = await import("./usage.server");
    await deleteOldFingerprints();
    const { pruneQuotaDays } = await import("./api-quota.server");
    await pruneQuotaDays();
  } catch (error) {
    console.error("Scheduled jobs failed:", error);
  } finally {
    running = false;
  }
}

export function ensureScheduler(): void {
  if (started) return;
  started = true;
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
        await audit.runQueue();
        const matrix = await import("./matrix.server");
        await matrix.collectJob();
      })
      .catch((error) => console.error("Site crawl queue failed:", error));
  };
  setTimeout(crawlTick, 60 * 1000).unref?.();
  setInterval(crawlTick, 5 * 60 * 1000).unref?.();
  // First run a few minutes after start, then hourly.
  setTimeout(() => void runJobs(), 5 * 60 * 1000).unref?.();
  setInterval(() => void runJobs(), HOUR).unref?.();
}
