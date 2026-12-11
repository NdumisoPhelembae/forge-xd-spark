// Email for SEO Intelligence: operations alerts to the ForgeXD inbox and
// notification emails to users. Sends through any SMTP mailbox set in the
// environment (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM).
// Without those settings nothing is sent and nothing fails. Server only.
import { isDeployRace } from "../deploy-race";
import { createHmac } from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import { exec, first } from "./db.server";
import { encryptionKey } from "./crypto.server";

const APP_URL = (process.env["APP_URL"] ?? "https://forgexd.studio").replace(/\/+$/, "");

export function mailConfigured(): boolean {
  return ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"].every((k) => Boolean(process.env[k]?.trim()));
}

export function alertAddress(): string {
  return process.env["ALERT_EMAIL"]?.trim() || "hello@forgexd.studio";
}

let transport: Transporter | null = null;
/** Tests replace the sender here. */
export let sendHook:
  | ((mail: {
      to: string;
      subject: string;
      text: string;
      html: string;
      replyTo?: string;
    }) => Promise<void>)
  | null = null;
export function setSendHook(hook: typeof sendHook): void {
  sendHook = hook;
}

function transporter(): Transporter {
  if (!transport) {
    const port = Number(process.env["SMTP_PORT"] ?? 465);
    transport = nodemailer.createTransport({
      host: process.env["SMTP_HOST"]!.trim(),
      port,
      secure: port === 465,
      auth: { user: process.env["SMTP_USER"]!.trim(), pass: process.env["SMTP_PASSWORD"]! },
    });
  }
  return transport;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A plain, branded email: a heading, paragraphs, one button and a footer. */
export function renderEmail(opts: {
  heading: string;
  /** A paragraph starting with "## " is shown as a small section heading. */
  paragraphs: string[];
  button?: { label: string; url: string };
  footer?: string;
}): { text: string; html: string } {
  const text = [
    opts.heading,
    "",
    ...opts.paragraphs.flatMap((p) => [p.startsWith("## ") ? p.slice(3).toUpperCase() : p, ""]),
    ...(opts.button ? [`${opts.button.label}: ${opts.button.url}`, ""] : []),
    "Ndumiso Khoza",
    "Founder, ForgeXD",
    "",
    "ForgeXD SEO Intelligence · forgexd.studio · hello@forgexd.studio",
    ...(opts.footer ? ["", opts.footer] : []),
  ].join("\n");
  const site = appUrl("/").replace(/\/$/, "");
  const html = `<!doctype html><html><body style="margin:0;background:#f7f5f0;font-family:Arial,Helvetica,sans-serif;color:#1c1917">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #e7e2d8">
<tr><td style="background:#161210;padding:0;line-height:0"><a href="${site}/app"><img src="${site}/email/forgexd-email-header.png" width="560" alt="ForgeXD SEO Intelligence" style="display:block;width:100%;max-width:560px;height:auto;border:0;color:#ffffff;font-size:16px;font-weight:bold;line-height:1.4"></a></td></tr>
<tr><td style="padding:32px 28px 8px">
<p style="margin:0 0 8px;font-size:12px;font-weight:bold;letter-spacing:.06em;text-transform:uppercase;color:#e85410">SEO Intelligence</p>
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;color:#161210">${escapeHtml(opts.heading)}</h1>
${opts.paragraphs
  .map((p) =>
    p.startsWith("## ")
      ? `<h2 style="margin:24px 0 8px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:#e85410">${escapeHtml(p.slice(3))}</h2>`
      : `<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:#44403c">${escapeHtml(p)}</p>`,
  )
  .join("\n")}
${opts.button ? `<p style="margin:24px 0 8px"><a href="${escapeHtml(opts.button.url)}" style="display:inline-block;background:#e85410;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:14px 22px">${escapeHtml(opts.button.label)}</a></p>` : ""}
</td></tr>
<tr><td style="padding:24px 28px 28px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-left:3px solid #e85410;padding:2px 0 2px 14px">
<p style="margin:0;font-size:15px;font-weight:bold;color:#161210">Ndumiso Khoza</p>
<p style="margin:2px 0 0;font-size:13px;color:#78716c">Founder, ForgeXD</p>
</td></tr></table></td></tr>
<tr><td style="background:#161210;padding:0;line-height:0"><img src="${site}/email/forgexd-email-strip.png" width="560" alt="" style="display:block;width:100%;max-width:560px;height:auto;border:0"></td></tr>
<tr><td style="background:#161210;padding:18px 28px 22px;font-size:12px;line-height:1.6;color:#a8a29e">
<span style="color:#ffffff;font-weight:bold">ForgeXD</span> · Forge What's Next.<br>
<a href="${site}" style="color:#e85410;text-decoration:none">forgexd.studio</a> · <a href="mailto:hello@forgexd.studio" style="color:#e85410;text-decoration:none">hello@forgexd.studio</a>${opts.footer ? `<br>${escapeHtml(opts.footer)}` : ""}
</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}

/** Sends one email. Returns false (and sends nothing) when mail is not set up. */
export async function sendMail(
  to: string,
  subject: string,
  body: { text: string; html: string },
  /** Where Reply goes, when that is not the sender (an applicant, say). */
  replyTo?: string,
): Promise<boolean> {
  if (sendHook) {
    await sendHook({ to, subject, ...body, ...(replyTo ? { replyTo } : {}) });
    return true;
  }
  if (!mailConfigured()) return false;
  const from =
    process.env["MAIL_FROM"]?.trim() ||
    `ForgeXD SEO Intelligence <${process.env["SMTP_USER"]!.trim()}>`;
  await transporter().sendMail({
    from,
    to,
    subject,
    text: body.text,
    html: body.html,
    ...(replyTo ? { replyTo } : {}),
  });
  return true;
}

// ---------------------------------------------------------------------------
// Operations alerts: one email per problem every 6 hours at most.

const ALERT_GAP_HOURS = 6;

/**
 * Tells the ForgeXD inbox something went wrong. The same key is sent once
 * every 6 hours at most; repeats in between are counted and reported with
 * the next email. Never throws, so a mail problem cannot break a job.
 */
export async function alert(key: string, subject: string, detail: unknown): Promise<void> {
  // A file missing for a few seconds while a deploy rebuilds is not a fault.
  if (isDeployRace(detail)) {
    console.warn(`Skipped alert "${subject}": an app file was briefly missing during a deploy.`);
    return;
  }
  try {
    const message =
      detail instanceof Error ? `${detail.message}\n\n${detail.stack ?? ""}` : String(detail);
    console.error(`[alert] ${subject}:`, message);
    const row = await first<{ last_sent_at: Date | string; count_since: number }>(
      "SELECT last_sent_at, count_since FROM ops_alerts WHERE alert_key = ?",
      [key.slice(0, 120)],
    );
    if (row && Date.now() - new Date(row.last_sent_at).getTime() < ALERT_GAP_HOURS * 3_600_000) {
      await exec("UPDATE ops_alerts SET count_since = count_since + 1 WHERE alert_key = ?", [
        key.slice(0, 120),
      ]);
      return;
    }
    const repeats = Number(row?.count_since ?? 0);
    const sent = await sendMail(
      alertAddress(),
      `[SEO Intelligence] ${subject}`,
      renderEmail({
        heading: subject,
        paragraphs: [
          `Time: ${new Date().toISOString()}`,
          ...(repeats
            ? [
                `It also happened ${repeats} more time${repeats === 1 ? "" : "s"} since the last email.`,
              ]
            : []),
          message.slice(0, 3000),
        ],
        footer:
          "Sent by the SEO Intelligence server. Each problem is emailed at most every 6 hours.",
      }),
    );
    if (sent)
      await exec(
        `INSERT INTO ops_alerts (alert_key, last_sent_at, count_since) VALUES (?, UTC_TIMESTAMP(), 0)
          ON DUPLICATE KEY UPDATE last_sent_at = VALUES(last_sent_at), count_since = 0`,
        [key.slice(0, 120)],
      );
  } catch (error) {
    console.error("Sending an alert failed:", error);
  }
}

// ---------------------------------------------------------------------------
// User emails.

/** A signed link that turns notification emails off without signing in. */
export function unsubscribeToken(userId: number): string {
  const sig = createHmac("sha256", encryptionKey())
    .update(`unsubscribe:${userId}`)
    .digest("base64url")
    .slice(0, 32);
  return `${userId}.${sig}`;
}

export function userFromUnsubscribeToken(token: string): number | null {
  const [id, sig] = token.split(".");
  const userId = Number(id);
  if (!Number.isInteger(userId) || userId <= 0 || !sig) return null;
  return unsubscribeToken(userId) === token ? userId : null;
}

export function unsubscribeUrl(userId: number): string {
  return `${APP_URL}/app/email/unsubscribe?token=${encodeURIComponent(unsubscribeToken(userId))}`;
}

export type UserEmailKind =
  | "welcome"
  | "ctr_result"
  | "crawl_done"
  | "weekly_digest"
  | "google_update";

/**
 * User emails a day, to stay inside the mailbox's sending limit (250 a day on
 * the current mailbox) with room for alerts. Weekly digests stop at three
 * quarters of it and carry on the next hour or day, so results always get through.
 */
export function dailyEmailLimit(kind: UserEmailKind): number {
  const raw = Number(process.env["MAIL_DAILY_LIMIT"]);
  const limit = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 200;
  return kind === "weekly_digest" ? Math.floor(limit * 0.75) : limit;
}

/**
 * Sends a user email once per (user, kind, ref). Notification emails respect
 * the user's choice; the welcome email always goes. Never throws.
 */
export async function emailUser(
  userId: number,
  kind: UserEmailKind,
  ref: string,
  build: (unsubscribe: string) => {
    subject: string;
    heading: string;
    paragraphs: string[];
    button?: { label: string; url: string };
  },
): Promise<boolean> {
  try {
    const user = await first<{ email: string; email_notifications: number }>(
      "SELECT email, email_notifications FROM users WHERE id = ?",
      [userId],
    );
    if (!user?.email) return false;
    if (kind !== "welcome" && !Number(user.email_notifications)) return false;
    // Free audit report emails (Email me this report) share the same mailbox.
    const today = await first<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM email_log WHERE sent_at >= UTC_DATE() AND kind <> 'digest_skip')
            + (SELECT COUNT(*) FROM free_audit_reports WHERE created_at >= UTC_DATE()) AS n`,
    );
    if (Number(today?.n ?? 0) >= dailyEmailLimit(kind)) return false;
    const claimed = await exec(
      "INSERT IGNORE INTO email_log (user_id, kind, ref, sent_at) VALUES (?, ?, ?, UTC_TIMESTAMP())",
      [userId, kind, ref.slice(0, 120)],
    );
    if (claimed.affectedRows !== 1) return false; // already sent
    const content = build(unsubscribeUrl(userId));
    const sent = await sendMail(
      user.email,
      content.subject,
      renderEmail({
        heading: content.heading,
        paragraphs: content.paragraphs,
        ...(content.button ? { button: content.button } : {}),
        footer:
          kind === "welcome"
            ? "You are getting this because you signed in to ForgeXD SEO Intelligence."
            : `You are getting this because you use ForgeXD SEO Intelligence. Turn these emails off: ${unsubscribeUrl(userId)}`,
      }),
    );
    if (!sent)
      await exec("DELETE FROM email_log WHERE user_id = ? AND kind = ? AND ref = ?", [
        userId,
        kind,
        ref.slice(0, 120),
      ]);
    return sent;
  } catch (error) {
    console.error(`Email ${kind} to user ${userId} failed:`, error);
    return false;
  }
}

export const appUrl = (path: string) => `${APP_URL}${path}`;
