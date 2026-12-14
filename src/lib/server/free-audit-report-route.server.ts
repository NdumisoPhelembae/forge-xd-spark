// POST /api/free-audit-report: "Email me this report" for the ForgeXD SEO
// Audit app (14 December 2026). The website uses the emailAuditReport server
// function; a phone app cannot call those, so this plain route does the same
// work with the same checks, limits and email. No sign in, no cookies.
//
// Request: JSON { email, audit, website? }. `audit` is the finished audit in
// the website's shared shape (source, keyphrase, contentType, seoTitle,
// metaDescription, slug, url, fileName, auditedUrl, redirectNote, savedAt,
// result). `website` is the hidden bot field and stays empty.
// Answer: JSON { ok: true } or { ok: false, error } with a message for people.
// Server only.
import { cleanEmail, cleanSharedAudit } from "../free-audit-share";

export const FREE_REPORT_API_PATH = "/api/free-audit-report";

/** Largest request body accepted, above MAX_REPORT_BYTES for the JSON around it. */
const MAX_BODY_BYTES = 400_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const obj = (d: unknown) =>
  (typeof d === "object" && d !== null ? d : {}) as Record<string, unknown>;

/** The work the route needs, passed in so tests can run without a database or mailbox. */
export type FreeReportDeps = {
  databaseReady: () => boolean;
  send: (input: {
    email: string;
    audit: NonNullable<ReturnType<typeof cleanSharedAudit>>;
    ip: string;
  }) => Promise<void>;
  /** The visitor message for an error, or null when it is not one people should see. */
  visitorMessage: (error: unknown) => string | null;
  tryLater: string;
};

async function defaultDeps(): Promise<FreeReportDeps> {
  const { isDatabaseConfigured } = await import("./db.server");
  const server = await import("./free-audit-report.server");
  return {
    databaseReady: isDatabaseConfigured,
    send: (input) => server.emailFreeReport({ ...input, from: "app" }),
    visitorMessage: (error) => (error instanceof server.FreeReportError ? error.message : null),
    tryLater: server.TRY_LATER,
  };
}

export async function handleFreeReportApi(
  request: Request,
  deps?: FreeReportDeps,
): Promise<Response> {
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { allow: "POST" } });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES)
    return json({ ok: false, error: "This report is too large to email." }, 413);
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES)
      return json({ ok: false, error: "This report is too large to email." }, 413);
    body = obj(JSON.parse(text));
  } catch {
    return json({ ok: false, error: "Run the audit first, then ask for the email." }, 400);
  }
  // A bot that filled the hidden field is told it worked and nothing is sent.
  if (String(body["website"] ?? "").trim()) return json({ ok: true });
  const email = cleanEmail(String(body["email"] ?? "").slice(0, 320));
  if (!email)
    return json({ ok: false, error: "Enter a valid email address, such as you@example.com." }, 400);
  const audit = cleanSharedAudit(body["audit"] ?? null);
  if (!audit)
    return json({ ok: false, error: "Run the audit first, then ask for the email." }, 400);

  const work = deps ?? (await defaultDeps());
  if (!work.databaseReady()) return json({ ok: false, error: work.tryLater }, 503);
  // xCloud's proxy sets X-Forwarded-For with the visitor's address.
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown";
  try {
    await work.send({ email, audit, ip });
    return json({ ok: true });
  } catch (error) {
    const message = work.visitorMessage(error);
    if (message) return json({ ok: false, error: message }, 429);
    console.error("Emailing a free audit report from the app failed:", error);
    return json({ ok: false, error: work.tryLater }, 503);
  }
}
