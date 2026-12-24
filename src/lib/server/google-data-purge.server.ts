// Disconnecting is not deleting (Ndumiso, 15 December 2026).
// - Clicking Disconnect stops the weekly updates and keeps everything. Shared
//   report links pause until the owner reconnects or turns them back on.
// - When Google stops accepting our access on its own (access removed in the
//   Google account, or the login lapsed), a 30 day clock starts: the owner is
//   emailed at once and again a few days before, and connecting again stops it.
//   On day 30 the saved Search Console data is deleted. AI reads and the
//   paused shared links stay for the owner to decide on.
// - The owner can delete everything at any time with deleteSearchConsoleData.
// Server only.
import { exec, first, rows } from "./db.server";

export const PURGE_DAYS = 30;
/** Days into the clock when the reminder email goes out. */
export const REMIND_DAY = 25;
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
  "ai_gap_pages",
];
/** Built from Search Console data: removed only when the owner deletes. */
const OWNER_TABLES = ["report_shares", "ai_insights", "ai_reads"];
/** Google Analytics data, per site. */
const GA_TABLES = ["ga4_reports"];

/**
 * Google stopped accepting our access without the owner clicking Disconnect.
 * Starts the 30 day clock (once) and emails the owner when it starts.
 */
export async function markDisconnected(userId: number, what: "gsc" | "ga"): Promise<void> {
  const column = what === "gsc" ? "gsc_disconnected_at" : "ga_disconnected_at";
  const started = await exec(
    `UPDATE users SET ${column} = UTC_TIMESTAMP() WHERE id = ? AND ${column} IS NULL`,
    [userId],
  );
  if (what !== "gsc") return;
  await pauseShares(userId);
  if (started.affectedRows > 0)
    await (await import("./activity.server")).logAction(userId, "gsc_lapsed");
  if (started.affectedRows > 0) await emailOwner(userId, "started").catch(() => undefined);
}

export async function markConnected(userId: number, what: "gsc" | "ga"): Promise<void> {
  const column = what === "gsc" ? "gsc_disconnected_at" : "ga_disconnected_at";
  const reminded = what === "gsc" ? ", gsc_reminded_at = NULL" : "";
  await exec(`UPDATE users SET ${column} = NULL${reminded} WHERE id = ?`, [userId]);
  if (what === "gsc") await resumeShares(userId);
}

/** Shared report links stop opening while Search Console is not connected. */
export async function pauseShares(userId: number): Promise<void> {
  await exec(
    "UPDATE report_shares SET paused_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL AND paused_at IS NULL",
    [userId],
  );
}

/** Turns paused shared report links back on. */
export async function resumeShares(userId: number): Promise<number> {
  const r = await exec(
    "UPDATE report_shares SET paused_at = NULL WHERE user_id = ? AND paused_at IS NOT NULL",
    [userId],
  );
  return r.affectedRows;
}

export type StoredData = {
  /** Saved Search Console history, reports or write-ups exist for the account. */
  hasData: boolean;
  pausedLinks: number;
  /** Set while the 30 day clock runs: the day the saved history is deleted. */
  deletesOn: string | null;
};

/** What the account still holds from Search Console, for the disconnected screen. */
export async function storedData(userId: number): Promise<StoredData> {
  const row = await first<{
    history: number;
    reports: number;
    writeups: number;
    paused: number;
    clock: Date | string | null;
  }>(
    `SELECT
       EXISTS(SELECT 1 FROM gsc_daily d JOIN sites s ON s.id = d.site_id WHERE s.user_id = u.id) AS history,
       EXISTS(SELECT 1 FROM reports r WHERE r.user_id = u.id AND r.source = 'search_console') AS reports,
       EXISTS(SELECT 1 FROM ai_insights a JOIN sites s ON s.id = a.site_id WHERE s.user_id = u.id)
         OR EXISTS(SELECT 1 FROM ai_reads a JOIN sites s ON s.id = a.site_id WHERE s.user_id = u.id)
         OR EXISTS(SELECT 1 FROM report_shares h WHERE h.user_id = u.id AND h.revoked_at IS NULL) AS writeups,
       (SELECT COUNT(*) FROM report_shares h WHERE h.user_id = u.id AND h.revoked_at IS NULL AND h.paused_at IS NOT NULL) AS paused,
       u.gsc_disconnected_at AS clock
     FROM users u WHERE u.id = ?`,
    [userId],
  );
  const clock = row?.clock ? new Date(row.clock) : null;
  return {
    hasData: Boolean(Number(row?.history) || Number(row?.reports) || Number(row?.writeups)),
    pausedLinks: Number(row?.paused ?? 0),
    deletesOn: clock
      ? new Date(clock.getTime() + PURGE_DAYS * 24 * 60 * 60 * 1000).toISOString()
      : null,
  };
}

async function deleteHistory(userId: number): Promise<void> {
  for (const table of GSC_TABLES)
    await exec(`DELETE t FROM ${table} t JOIN sites s ON s.id = t.site_id WHERE s.user_id = ?`, [
      userId,
    ]);
  // Reports built from a live connection are Google data too; uploads stay.
  await exec("DELETE FROM reports WHERE user_id = ? AND source = 'search_console'", [userId]);
}

/**
 * The owner's delete button: removes the saved Search Console history, reports
 * built from it, shared report links and AI reads. Uploaded exports stay.
 * Only while Search Console is not connected, so the next update cannot refill it.
 */
export async function deleteSearchConsoleData(userId: number): Promise<void> {
  const connected = await first("SELECT 1 FROM google_connections WHERE user_id = ?", [userId]);
  if (connected) throw new Error("Disconnect Search Console before deleting its data.");
  await deleteHistory(userId);
  for (const table of OWNER_TABLES)
    await exec(`DELETE t FROM ${table} t JOIN sites s ON s.id = t.site_id WHERE s.user_id = ?`, [
      userId,
    ]);
  await exec("UPDATE users SET gsc_disconnected_at = NULL, gsc_reminded_at = NULL WHERE id = ?", [
    userId,
  ]);
}

async function emailOwner(userId: number, kind: "started" | "reminder"): Promise<boolean> {
  const user = await first<{ email: string; clock: Date | string | null }>(
    "SELECT email, gsc_disconnected_at AS clock FROM users WHERE id = ?",
    [userId],
  );
  if (!user?.email || !user.clock) return false;
  const { appUrl, renderEmail, sendMail } = await import("./mail.server");
  const { fmtDate } = await import("../format");
  const on = fmtDate(
    new Date(new Date(user.clock).getTime() + PURGE_DAYS * 24 * 60 * 60 * 1000).toISOString(),
  );
  const subject =
    kind === "started"
      ? "Search Console stopped updating in ForgeXD"
      : `Your saved Search Console history is deleted on ${on}`;
  const body = renderEmail({
    heading:
      kind === "started"
        ? "Search Console stopped updating"
        : "Your saved Search Console history is due for deletion",
    paragraphs: [
      kind === "started"
        ? "Google stopped accepting ForgeXD's access to your Search Console. This happens when access is removed in your Google account, or when the Google login lapses. You did not click Disconnect in ForgeXD."
        : "A few weeks ago Google stopped accepting ForgeXD's access to your Search Console, and it has not been connected again.",
      `Your saved Search Console history will be deleted on ${on}. Reconnect before then and nothing is deleted.`,
      "Your AI reads and summaries are kept either way. Links you shared to your reports are paused until you reconnect or turn them back on.",
    ],
    button: { label: "Reconnect Search Console", url: appUrl("/app") },
  });
  return sendMail(user.email, subject, body);
}

/** Runs daily: reminders, then deletion for accounts whose clock passed 30 days. */
export async function purgeDisconnected(): Promise<number> {
  const remind = await rows<{ id: number }>(
    `SELECT id FROM users WHERE gsc_disconnected_at IS NOT NULL AND gsc_reminded_at IS NULL
        AND gsc_disconnected_at < UTC_TIMESTAMP() - INTERVAL ${REMIND_DAY} DAY
        AND gsc_disconnected_at >= UTC_TIMESTAMP() - INTERVAL ${PURGE_DAYS} DAY`,
  );
  for (const u of remind) {
    await emailOwner(u.id, "reminder").catch(() => false);
    await exec("UPDATE users SET gsc_reminded_at = UTC_TIMESTAMP() WHERE id = ?", [u.id]);
  }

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
      if (what === "gsc") {
        await deleteHistory(u.id);
        await exec("UPDATE sites SET gsc_property = NULL WHERE user_id = ?", [u.id]);
        await exec(
          "UPDATE users SET gsc_disconnected_at = NULL, gsc_reminded_at = NULL WHERE id = ?",
          [u.id],
        );
      } else {
        for (const table of tables)
          await exec(
            `DELETE t FROM ${table} t JOIN sites s ON s.id = t.site_id WHERE s.user_id = ?`,
            [u.id],
          );
        await exec("UPDATE sites SET ga4_property = NULL WHERE user_id = ?", [u.id]);
        await exec("UPDATE users SET ga_disconnected_at = NULL WHERE id = ?", [u.id]);
      }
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
