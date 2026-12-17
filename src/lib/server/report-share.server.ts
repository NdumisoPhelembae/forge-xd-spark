// Shared reports: a frozen copy of a report (with the account's branding and
// lead rates) behind a private link, views counted, and sent by email.
// The copy is frozen on purpose: a client sees exactly what was sent, even if
// the data is refreshed later. Server only.
import { exec, first, rows } from "./db.server";
import { randomToken } from "./crypto.server";
import { liveSite } from "./search-console.server";
import type { PlanId } from "../plans";
import type { Branding } from "./branding.server";
import type { LeadRates } from "../missed-leads";
import type { MonthlyReport, Span } from "./monthly-report.server";

type User = { id: number; plan: PlanId; email: string; personId?: number; name?: string | null };

export class ShareError extends Error {}

export type SharedReport = {
  report: MonthlyReport;
  branding: Branding | null;
  rates: LeadRates | null;
  sharedOn: string;
};

export type ShareRow = {
  id: number;
  url: string;
  span: number;
  month: string;
  views: number;
  lastViewedAt: string | null;
  emailed: number;
  createdAt: string;
};

/** Report emails one account can send a month (keeps the mail server's good name). */
export const MONTHLY_SENDS = 100;
const MAX_RECIPIENTS = 5;

const iso = (v: Date | string | null) =>
  v === null ? null : v instanceof Date ? v.toISOString() : new Date(v).toISOString();

export async function createShare(user: User, month: string | null, span: Span): Promise<ShareRow> {
  if (user.plan === "free" || user.plan === "starter")
    throw new ShareError("Sharing reports by link and email is on Pro and above.");
  const site = await liveSite(user.id);
  if (!site) throw new ShareError("Connect Search Console for this site first.");
  const { monthlyReport } = await import("./monthly-report.server");
  const report = await monthlyReport(user, month, span);
  if (!report.available) throw new ShareError("Shared reports are on Pro and above.");
  if (!report.month || !report.now)
    throw new ShareError("There is no whole month of data to share yet.");
  // The AI summary goes on the shared copy when AI is on for the account.
  const { reportSummary } = await import("./ai-layer.server");
  report.summary =
    (await reportSummary(user, report.month, span).catch(() => null))?.summary ?? null;
  const { brandingFor } = await import("./branding.server");
  const { leadRatesFor } = await import("./missed-leads.server");
  const data: SharedReport = {
    report,
    branding: await brandingFor(user.id, user.plan).catch(() => null),
    rates: await leadRatesFor(user).catch(() => null),
    sharedOn: new Date().toISOString().slice(0, 10),
  };
  const token = randomToken(24);
  const r = await exec(
    `INSERT INTO report_shares (token, user_id, site_id, span, month, data) VALUES (?, ?, ?, ?, ?, ?)`,
    [token, user.id, Number(site.id), span, report.month, JSON.stringify(data)],
  );
  await (await import("./activity.server")).logAction(user.id, "report_shared");
  const { appUrl } = await import("./mail.server");
  return {
    id: Number(r.insertId),
    url: appUrl(`/r/${token}`),
    span,
    month: report.month,
    views: 0,
    lastViewedAt: null,
    emailed: 0,
    createdAt: new Date().toISOString(),
  };
}

export async function listShares(user: { id: number }): Promise<ShareRow[]> {
  const site = await liveSite(user.id);
  if (!site) return [];
  const { appUrl } = await import("./mail.server");
  const list = await rows<{
    id: number;
    token: string;
    span: number;
    month: string;
    views: number;
    last_viewed_at: Date | string | null;
    emailed: number;
    created_at: Date | string;
  }>(
    `SELECT id, token, span, month, views, last_viewed_at, emailed, created_at FROM report_shares
      WHERE user_id = ? AND site_id = ? AND revoked_at IS NULL ORDER BY id DESC LIMIT 20`,
    [user.id, Number(site.id)],
  );
  return list.map((s) => ({
    id: Number(s.id),
    url: appUrl(`/r/${s.token}`),
    span: Number(s.span),
    month: s.month,
    views: Number(s.views),
    lastViewedAt: iso(s.last_viewed_at),
    emailed: Number(s.emailed),
    createdAt: iso(s.created_at)!,
  }));
}

export async function revokeShare(user: { id: number }, id: number): Promise<void> {
  await exec(
    "UPDATE report_shares SET revoked_at = UTC_TIMESTAMP() WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
    [id, user.id],
  );
}

/** The shared report for a link. Counts a view unless the viewer owns it. Null when unknown or stopped. */
export async function viewShare(
  token: string,
  viewerId: number | null,
  bot = false,
): Promise<SharedReport | { paused: true } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const row = await first<{
    id: number;
    user_id: number;
    data: string;
    paused_at: Date | string | null;
  }>(
    "SELECT id, user_id, data, paused_at FROM report_shares WHERE token = ? AND revoked_at IS NULL",
    [token],
  );
  if (!row) return null;
  // Search Console was disconnected: the link opens again when the owner says so.
  if (row.paused_at) return { paused: true };
  if (!bot && viewerId !== Number(row.user_id))
    await exec(
      "UPDATE report_shares SET views = views + 1, last_viewed_at = UTC_TIMESTAMP() WHERE id = ?",
      [row.id],
    );
  try {
    return JSON.parse(row.data) as SharedReport;
  } catch {
    return null;
  }
}

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

export function cleanRecipients(raw: string): string[] {
  const list = [
    ...new Set(
      raw
        .split(/[\s,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  if (!list.length) throw new ShareError("Enter at least one email address.");
  if (list.length > MAX_RECIPIENTS)
    throw new ShareError(`Send to ${MAX_RECIPIENTS} people at a time at most.`);
  const bad = list.find((e) => !EMAIL.test(e) || e.length > 254);
  if (bad) throw new ShareError(`${bad} is not an email address.`);
  return list;
}

const SPAN_WORDS: Record<number, string> = {
  1: "monthly",
  3: "3 month",
  6: "6 month",
  12: "12 month",
};

function monthName(m: string): string {
  return new Date(`${m}-01T00:00:00Z`).toLocaleString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Emails the link to a shared report. The email carries the link, not the report itself. */
export async function emailShare(
  user: User,
  id: number,
  rawTo: string,
  note: string,
): Promise<number> {
  const to = cleanRecipients(rawTo);
  const share = await first<{ token: string; span: number; month: string; data: string }>(
    "SELECT token, span, month, data FROM report_shares WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND paused_at IS NULL",
    [id, user.id],
  );
  if (!share) throw new ShareError("That report link was stopped. Share it again first.");
  const data = JSON.parse(share.data) as SharedReport;
  const site = (data.report.siteUrl ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const from = data.branding?.name || user.name || "Your SEO team";
  const period =
    share.span === 1
      ? monthName(share.month)
      : `the ${share.span} months to ${monthName(share.month)}`;
  const mail = await import("./mail.server");
  const { appUrl, renderEmail, sendMail } = mail;
  if (!mail.mailConfigured() && !mail.sendHook)
    throw new ShareError("Email is not set up yet. Copy the link instead.");
  const text = note.trim().slice(0, 600);
  const body = renderEmail({
    heading: `${site} SEO report, ${period}`,
    paragraphs: [
      ...(text ? [text] : []),
      `${from} shared the ${SPAN_WORDS[share.span] ?? ""} SEO report for ${site}: where the site was, what was done, which pages moved, Google updates and what comes next.`,
    ],
    button: { label: "Open the report", url: appUrl(`/r/${share.token}`) },
    footer: `Sent by ${from} with ForgeXD SEO Intelligence. Reply to ${user.email} with questions.`,
  });
  const { consume, refund } = await import("./usage.server");
  let count = 0;
  for (const address of to) {
    if (!(await consume(user.id, "report_email", MONTHLY_SENDS)).allowed) {
      if (!count)
        throw new ShareError(
          `You have sent ${MONTHLY_SENDS} report emails this month. Copy the link instead.`,
        );
      break;
    }
    if (await sendMail(address, `${site} SEO report, ${period}`, body).catch(() => false))
      count += 1;
    else await refund(user.id, "report_email");
  }
  if (!count) throw new ShareError("The email could not be sent. Please try again.");
  await exec("UPDATE report_shares SET emailed = emailed + ? WHERE id = ?", [count, id]);
  return count;
}
