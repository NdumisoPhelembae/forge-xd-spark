// Integration test for "Email me this report" on the free audit: the saved
// report behind its link, nothing typed by the visitor in the email, the
// limits, a failed send leaving nothing behind, and the clean up.
// Skipped without a database.
import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { randomBytes } from "node:crypto";
import type { StoredFreeAudit } from "../free-audit-share";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const mail = await import("./mail.server");
const reports = await import("./free-audit-report.server");
const { ADDRESS_DAILY_LIMIT, IP_HOURLY_LIMIT } = await import("../free-audit-share");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

const audit: StoredFreeAudit = {
  source: "url",
  keyphrase: "Call 0800 SCAM now",
  contentType: "standard",
  seoTitle: "",
  metaDescription: "",
  slug: "",
  url: "https://example.com/page",
  fileName: "",
  auditedUrl: "https://example.com/page",
  redirectNote: "",
  savedAt: "2026-12-11T10:00:00.000Z",
  result: {
    score: 61,
    band: "Needs work",
    summary: { pass: 1, warning: 0, fail: 1, info: 0 },
    checks: [
      {
        id: "title",
        category: "Keyphrase",
        title: "Keyphrase in SEO title",
        status: "fail",
        message: "Add it.",
        priority: 1,
        weight: 9,
      },
    ],
    wordCount: 400,
    outline: [],
    social: null,
  },
};

describe("free audit report emails", { skip: !hasDb }, () => {
  const sent: Array<{ to: string; subject: string; text: string; html: string }> = [];
  beforeEach(() => {
    sent.length = 0;
    mail.setSendHook(async (m) => {
      sent.push(m);
    });
  });
  after(async () => {
    mail.setSendHook(null);
    await database.closeDatabase();
  });

  it("saves the report behind a link and emails only the score, date and link", async () => {
    const email = `fr${unique()}@example.com`;
    await reports.emailFreeReport({ email, audit, ip: `ip-${unique()}` });
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.to, email);
    assert.match(sent[0]!.text, /61 out of 100/);
    // Nothing the visitor typed reaches the email.
    assert.doesNotMatch(sent[0]!.text + sent[0]!.html, /SCAM|example\.com\/page/);
    const token = /\/audit\/([A-Za-z0-9_-]{32})/.exec(sent[0]!.text)?.[1];
    assert.ok(token);
    const view = await reports.viewFreeReport(token!);
    assert.equal(view?.audit.result.score, 61);
    assert.equal(view?.audit.keyphrase, "Call 0800 SCAM now");
    // The address is never stored as typed.
    const row = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM free_audit_reports WHERE data LIKE ? OR email_hash = ?",
      [`%${email}%`, email],
    );
    assert.equal(Number(row?.n), 0);
    assert.equal(await reports.viewFreeReport("x".repeat(32)), null);
    assert.equal(await reports.viewFreeReport("short"), null);
  });

  it("limits one address a day and one network address an hour", async () => {
    const email = `lim${unique()}@example.com`;
    for (let i = 0; i < ADDRESS_DAILY_LIMIT; i += 1)
      await reports.emailFreeReport({ email, audit, ip: `ip-${unique()}` });
    await assert.rejects(
      reports.emailFreeReport({ email, audit, ip: `ip-${unique()}` }),
      reports.FreeReportError,
    );
    const ip = `ip-${unique()}`;
    for (let i = 0; i < IP_HOURLY_LIMIT; i += 1)
      await reports.emailFreeReport({ email: `ip${unique()}@example.com`, audit, ip });
    await assert.rejects(
      reports.emailFreeReport({ email: `ip${unique()}@example.com`, audit, ip }),
      reports.FreeReportError,
    );
  });

  it("keeps nothing when the email cannot be sent", async () => {
    mail.setSendHook(async () => {
      throw new Error("mailbox down");
    });
    const before = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM free_audit_reports",
    );
    await assert.rejects(
      reports.emailFreeReport({
        email: `down${unique()}@example.com`,
        audit,
        ip: `ip-${unique()}`,
      }),
      reports.FreeReportError,
    );
    const now = await database.first<{ n: number }>("SELECT COUNT(*) AS n FROM free_audit_reports");
    assert.equal(Number(now?.n), Number(before?.n));
  });

  it("clears hashes after 30 days and deletes reports after 12 months", async () => {
    await reports.emailFreeReport({
      email: `old${unique()}@example.com`,
      audit,
      ip: `ip-${unique()}`,
    });
    const token = /\/audit\/([A-Za-z0-9_-]{32})/.exec(sent[0]!.text)![1]!;
    const { sha256 } = await import("./crypto.server");
    await database.exec(
      "UPDATE free_audit_reports SET created_at = UTC_TIMESTAMP() - INTERVAL 40 DAY WHERE token_hash = ?",
      [sha256(token)],
    );
    await reports.pruneFreeReports();
    const row = await database.first<{ email_hash: string | null; ip_hash: string | null }>(
      "SELECT email_hash, ip_hash FROM free_audit_reports WHERE token_hash = ?",
      [sha256(token)],
    );
    assert.equal(row?.email_hash, null);
    assert.equal(row?.ip_hash, null);
    assert.ok(await reports.viewFreeReport(token));
    await database.exec(
      "UPDATE free_audit_reports SET created_at = UTC_TIMESTAMP() - INTERVAL 400 DAY WHERE token_hash = ?",
      [sha256(token)],
    );
    assert.equal(await reports.viewFreeReport(token), null);
    await reports.pruneFreeReports();
    const gone = await database.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM free_audit_reports WHERE token_hash = ?",
      [sha256(token)],
    );
    assert.equal(Number(gone?.n), 0);
  });
});
