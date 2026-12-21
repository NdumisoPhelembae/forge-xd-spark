// Email me this report, for the free on-page audit (11 December 2026). Saves a
// finished audit behind a private link and emails the link to the visitor. No
// account and no password. The email address is used only to send that one
// email: it is never stored as written, only as a salted hash for the limits
// below, cleared after 30 days. Server only.
import { exec, first } from "./db.server";
import { randomToken, sha256 } from "./crypto.server";
import { appUrl, dailyEmailLimit, renderEmail, sendMail } from "./mail.server";
import {
  ADDRESS_DAILY_LIMIT,
  IP_DAILY_LIMIT,
  IP_HOURLY_LIMIT,
  LIMIT_KEEP_DAYS,
  REPORT_KEEP_DAYS,
  REPORT_PATH,
  dailyReportLimit,
  isReportToken,
  type StoredFreeAudit,
} from "../free-audit-share";

/** A problem the visitor can act on; its message is shown to them. */
export class FreeReportError extends Error {}

export const TRY_LATER =
  "We could not send the email right now. Please try again later, or use Copy fix list or Print.";

function scramble(kind: "email" | "ip", value: string): string {
  const salt = process.env["APP_ENCRYPTION_KEY"] ?? "forgexd";
  return sha256(`${salt}|free-audit-report|${kind}|${value}`);
}

function savedOn(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Saves the audit and emails its link. Throws FreeReportError with a message
 * for the visitor when a limit is reached or the email could not go.
 */
export async function emailFreeReport(input: {
  email: string;
  audit: StoredFreeAudit;
  ip: string;
  /** Where the visitor asked: the website (default) or the ForgeXD SEO Audit app. */
  from?: "web" | "app";
}): Promise<void> {
  const emailHash = scramble("email", input.email);
  const ipHash = scramble("ip", input.ip);
  const counts = await first<{
    today: number | string | null;
    ip_hour: number | string | null;
    ip_day: number | string | null;
    address_day: number | string | null;
  }>(
    `SELECT
       SUM(created_at >= UTC_DATE()) AS today,
       SUM(ip_hash = ? AND created_at >= UTC_TIMESTAMP() - INTERVAL 1 HOUR) AS ip_hour,
       SUM(ip_hash = ?) AS ip_day,
       SUM(email_hash = ?) AS address_day
     FROM free_audit_reports WHERE created_at >= UTC_TIMESTAMP() - INTERVAL 1 DAY`,
    [ipHash, ipHash, emailHash],
  );
  const n = (value: number | string | null | undefined) => Number(value ?? 0);
  if (n(counts?.ip_hour) >= IP_HOURLY_LIMIT || n(counts?.ip_day) >= IP_DAILY_LIMIT)
    throw new FreeReportError(
      "You have asked for a lot of report emails in a short time. Please try again later.",
    );
  if (n(counts?.address_day) >= ADDRESS_DAILY_LIMIT)
    throw new FreeReportError(
      "This address has had a few reports today already. Please try again tomorrow.",
    );
  // The mailbox is shared with account emails and alerts, so report emails stop
  // at their own daily total and when account emails have used the day's share.
  const userToday = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM email_log WHERE sent_at >= UTC_DATE() AND kind <> 'digest_skip'",
  );
  const today = n(counts?.today);
  if (
    today >= dailyReportLimit(process.env["FREE_REPORT_EMAIL_DAILY_LIMIT"]) ||
    today + n(userToday?.n) >= dailyEmailLimit("ctr_result")
  )
    throw new FreeReportError(
      "We have sent as many report emails as we can today. Please try again tomorrow, or use Copy fix list or Print.",
    );

  const token = randomToken(24);
  const tokenHash = sha256(token);
  await exec(
    `INSERT INTO free_audit_reports (token_hash, email_hash, ip_hash, data, source, created_at)
     VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
    [tokenHash, emailHash, ipHash, JSON.stringify(input.audit), input.from ?? "web"],
  );
  const url = appUrl(`${REPORT_PATH}/${token}`);
  const checked = new Date(input.audit.savedAt);
  let sent = false;
  try {
    // Nothing the visitor typed goes into the email, so it cannot carry
    // someone else's message: only the score, the date and the link.
    sent = await sendMail(
      input.email,
      "Your on page SEO audit report",
      renderEmail({
        heading: "Your saved SEO audit",
        paragraphs: [
          `Here is the link to the on page SEO audit you ran on ${savedOn(
            Number.isNaN(checked.getTime()) ? new Date() : checked,
          )}. It scored ${input.audit.result.score} out of 100.`,
          "Open it any time to see the full report and the fix list. After you fix the page, run the audit again from the same link to see what changed.",
          "Anyone with the link can open the report, so share it only with people you trust.",
        ],
        button: { label: "Open your report", url },
        footer:
          input.from === "app"
            ? "You asked for this email in the ForgeXD SEO Audit app. We do not send any more emails about it."
            : "You asked for this email on forgexd.studio. We do not send any more emails about it.",
      }),
    );
  } catch (error) {
    console.error("Free audit report email failed:", error);
  }
  if (!sent) {
    await exec("DELETE FROM free_audit_reports WHERE token_hash = ?", [tokenHash]);
    throw new FreeReportError(TRY_LATER);
  }
}

/** The saved report behind a link, or null when the link is unknown or expired. */
export async function viewFreeReport(
  token: string,
  bot = false,
): Promise<{ audit: StoredFreeAudit; savedOn: string } | null> {
  if (!isReportToken(token)) return null;
  const tokenHash = sha256(token);
  const row = await first<{ data: string; created_at: Date | string }>(
    `SELECT data, created_at FROM free_audit_reports
      WHERE token_hash = ? AND created_at >= UTC_TIMESTAMP() - INTERVAL ${REPORT_KEEP_DAYS} DAY`,
    [tokenHash],
  );
  if (!row) return null;
  if (!bot)
    await exec(
      "UPDATE free_audit_reports SET views = views + 1, last_viewed_at = UTC_TIMESTAMP() WHERE token_hash = ?",
      [tokenHash],
    ).catch(() => undefined);
  try {
    const created = row.created_at instanceof Date ? row.created_at : new Date(row.created_at);
    return {
      audit: JSON.parse(row.data) as StoredFreeAudit,
      savedOn: created.toISOString(),
    };
  } catch {
    return null;
  }
}

/** Hourly clean up: hashes cleared after 30 days, reports deleted after 12 months. */
export async function pruneFreeReports(): Promise<void> {
  await exec(
    `UPDATE free_audit_reports SET email_hash = NULL, ip_hash = NULL
      WHERE created_at < UTC_TIMESTAMP() - INTERVAL ${LIMIT_KEEP_DAYS} DAY
        AND (email_hash IS NOT NULL OR ip_hash IS NOT NULL)`,
  );
  await exec(
    `DELETE FROM free_audit_reports WHERE created_at < UTC_TIMESTAMP() - INTERVAL ${REPORT_KEEP_DAYS} DAY`,
  );
}
