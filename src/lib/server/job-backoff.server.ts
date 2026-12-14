// Hourly jobs work through a short list of sites or rows, oldest first. A site
// that fails every time (lost Search Console access, a plan that skips the job)
// would stay at the front and take every slot, so no other account's turn came.
// A failed or skipped item is set aside here for a while instead. Server only.
import { exec } from "./db.server";

export type BackoffJob = "inspect" | "archive" | "trends" | "updates" | "ctr";

/** Default pause after a failure: long enough for the rest of the queue to move. */
export const BACKOFF_HOURS = 12;

export async function backOff(job: BackoffJob, itemId: number, hours = BACKOFF_HOURS) {
  await exec(
    `INSERT INTO job_backoff (job, item_id, until) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ? HOUR)
     ON DUPLICATE KEY UPDATE until = VALUES(until)`,
    [job, itemId, hours],
  ).catch((error) => console.error(`Setting aside ${job} item ${itemId} failed:`, error));
}

export async function clearBackOff(job: BackoffJob, itemId: number) {
  await exec("DELETE FROM job_backoff WHERE job = ? AND item_id = ?", [job, itemId]).catch(
    () => undefined,
  );
}

/**
 * SQL to add to a due query: a LEFT JOIN on the item's id expression, and the
 * WHERE condition that leaves out items still set aside.
 */
export function notBackedOff(job: BackoffJob, idColumn: string) {
  return {
    join: `LEFT JOIN job_backoff jb ON jb.job = '${job}' AND jb.item_id = ${idColumn}`,
    where: "(jb.until IS NULL OR jb.until <= UTC_TIMESTAMP())",
  };
}
