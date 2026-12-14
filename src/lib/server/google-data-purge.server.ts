// Deletes stored Google data 30 days after Google access ends, as the privacy
// policy promises: Search Console data when Search Console is disconnected
// (or access is removed in the Google account), Google Analytics data when
// Analytics is. Connecting again before then keeps the data. Server only.
import { exec, rows } from "./db.server";

export const PURGE_DAYS = 30;
export const KEEP_MONTHS = 36;

/** Search Console data, per site. */
const GSC_TABLES = [
  "gsc_daily",
  "gsc_daily_split",
  "gsc_weekly_rows",
  "gsc_archive_state",
  "gsc_trends",
  "update_impacts",
  "url_inspections",
  "inspection_runs",
  // Copies built from that data: shared report snapshots (still readable by
  // anyone holding the link) and AI write-ups of the tabs and reports.
  "report_shares",
  "ai_insights",
  "ai_reads",
];
/** Google Analytics data, per site. */
const GA_TABLES = ["ga4_reports"];

/** Marks when access ended; the clock is cleared when the person connects again. */
export async function markDisconnected(userId: number, what: "gsc" | "ga"): Promise<void> {
  const column = what === "gsc" ? "gsc_disconnected_at" : "ga_disconnected_at";
  await exec(`UPDATE users SET ${column} = COALESCE(${column}, UTC_TIMESTAMP()) WHERE id = ?`, [
    userId,
  ]);
}

export async function markConnected(userId: number, what: "gsc" | "ga"): Promise<void> {
  const column = what === "gsc" ? "gsc_disconnected_at" : "ga_disconnected_at";
  await exec(`UPDATE users SET ${column} = NULL WHERE id = ?`, [userId]);
}

/** Runs daily: deletes Google data for accounts disconnected 30 days or more. */
export async function purgeDisconnected(): Promise<number> {
  let purged = 0;
  for (const [what, tables] of [
    ["gsc", GSC_TABLES],
    ["ga", GA_TABLES],
  ] as const) {
    const column = what === "gsc" ? "gsc_disconnected_at" : "ga_disconnected_at";
    const due = await rows<{ id: number }>(
      `SELECT id FROM users WHERE ${column} IS NOT NULL
        AND ${column} < UTC_TIMESTAMP() - INTERVAL ${PURGE_DAYS} DAY`,
    );
    for (const u of due) {
      for (const table of tables)
        await exec(
          `DELETE t FROM ${table} t JOIN sites s ON s.id = t.site_id WHERE s.user_id = ?`,
          [u.id],
        );
      if (what === "gsc") {
        // Reports built from a live connection are Google data too; uploads stay.
        await exec("DELETE FROM reports WHERE user_id = ? AND source = 'search_console'", [u.id]);
        await exec("UPDATE sites SET gsc_property = NULL WHERE user_id = ?", [u.id]);
      } else {
        await exec("UPDATE sites SET ga4_property = NULL WHERE user_id = ?", [u.id]);
      }
      await exec(`UPDATE users SET ${column} = NULL WHERE id = ?`, [u.id]);
      purged += 1;
    }
  }
  // The saved history is kept up to 36 months, the longest view the tool offers.
  for (const [table, column] of [
    ["gsc_daily", "day"],
    ["gsc_daily_split", "day"],
    ["gsc_weekly_rows", "week"],
  ] as const)
    await exec(`DELETE FROM ${table} WHERE ${column} < UTC_DATE() - INTERVAL ${KEEP_MONTHS} MONTH`);
  return purged;
}
