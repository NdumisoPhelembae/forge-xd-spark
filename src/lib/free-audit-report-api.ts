// Server functions for "Email me this report" on the free on-page audit: save
// a finished audit and email its private link, and read a saved report back.
// No sign in. The work lives in server/free-audit-report.server.ts.
import { createServerFn } from "@tanstack/react-start";
import { cleanEmail, cleanSharedAudit, type StoredFreeAudit } from "./free-audit-share";

const obj = (d: unknown) =>
  (typeof d === "object" && d !== null ? d : {}) as Record<string, unknown>;

export type EmailReportResult = { ok: true } | { ok: false; error: string };

export const emailAuditReport = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    email: String(obj(d)["email"] ?? "").slice(0, 320),
    // Hidden from people; form filling bots fill it in.
    website: String(obj(d)["website"] ?? "").slice(0, 300),
    audit: obj(d)["audit"] ?? null,
  }))
  .handler(async ({ data }): Promise<EmailReportResult> => {
    // A bot that filled the hidden field is told it worked and nothing is sent.
    if (data.website.trim()) return { ok: true };
    const email = cleanEmail(data.email);
    if (!email)
      return { ok: false, error: "Enter a valid email address, such as you@example.com." };
    const audit = cleanSharedAudit(data.audit);
    if (!audit) return { ok: false, error: "Run the audit first, then ask for the email." };
    const { isDatabaseConfigured } = await import("./server/db.server");
    const server = await import("./server/free-audit-report.server");
    if (!isDatabaseConfigured()) return { ok: false, error: server.TRY_LATER };
    const { getRequestIP } = await import("@tanstack/react-start/server");
    // xCloud's proxy sets X-Forwarded-For with the visitor's address.
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    try {
      await server.emailFreeReport({ email, audit, ip });
      return { ok: true };
    } catch (error) {
      if (error instanceof server.FreeReportError) return { ok: false, error: error.message };
      console.error("Emailing a free audit report failed:", error);
      return { ok: false, error: server.TRY_LATER };
    }
  });

/** Public: a saved report behind its private link, or null. */
export const getFreeAuditReport = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => ({ token: String(obj(d)["token"] ?? "").slice(0, 64) }))
  .handler(async ({ data }): Promise<{ audit: StoredFreeAudit; savedOn: string } | null> => {
    const { isDatabaseConfigured } = await import("./server/db.server");
    if (!isDatabaseConfigured()) return null;
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    // Link previews and email scanners open the page too: those are not views.
    const agent = getRequestHeader("user-agent") ?? "";
    const bot =
      !agent ||
      /bot|crawl|spider|preview|facebookexternalhit|whatsapp|slack|telegram|discord|skype|linkedin|headless|curl|wget|python|go-http/i.test(
        agent,
      );
    const { viewFreeReport } = await import("./server/free-audit-report.server");
    return viewFreeReport(data.token, bot).catch((error: unknown) => {
      console.error("Reading a free audit report failed:", error);
      return null;
    });
  });
