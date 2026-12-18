// Server function behind the "Feedback" button in SEO Intelligence and after a
// free on page audit. No sign in needed; when someone is signed in to SEO
// Intelligence, the entry is linked to them so a reply needs no email field.
import { createServerFn } from "@tanstack/react-start";
import { cleanFeedback } from "./feedback";

const obj = (d: unknown) =>
  (typeof d === "object" && d !== null ? d : {}) as Record<string, unknown>;

export type SendFeedbackResult = { ok: true } | { ok: false; error: string };

const TRY_LATER = "We could not send this right now. Please try again in a few minutes.";

export const sendFeedback = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    kind: String(obj(d)["kind"] ?? "").slice(0, 20),
    tool: String(obj(d)["tool"] ?? "").slice(0, 30),
    area: String(obj(d)["area"] ?? "").slice(0, 80),
    page: String(obj(d)["page"] ?? "").slice(0, 300),
    message: String(obj(d)["message"] ?? "").slice(0, 4000),
    email: String(obj(d)["email"] ?? "").slice(0, 400),
    // Hidden from people; form filling bots fill it in.
    website: String(obj(d)["website"] ?? "").slice(0, 300),
  }))
  .handler(async ({ data }): Promise<SendFeedbackResult> => {
    // A bot that filled the hidden field is told it worked and nothing is kept.
    if (data.website.trim()) return { ok: true };
    const checked = cleanFeedback(data);
    if (!checked.ok) return checked;
    const { isDatabaseConfigured } = await import("./server/db.server");
    if (!isDatabaseConfigured()) return { ok: false, error: TRY_LATER };
    const { getRequestHeader, getRequestIP } = await import("@tanstack/react-start/server");
    const server = await import("./server/feedback.server");
    // xCloud's proxy sets X-Forwarded-For; the address is only used for the limit.
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    if (server.overFeedbackLimit(ip))
      return { ok: false, error: "Thanks, we have your messages. Please try again a bit later." };
    try {
      const { readCookie, SESSION_COOKIE, userForSession } = await import(
        "./server/accounts.server"
      );
      const user = await userForSession(
        readCookie(getRequestHeader("cookie"), SESSION_COOKIE),
      ).catch(() => null);
      await server.storeFeedback(checked.value, user?.personId ?? null);
      return { ok: true };
    } catch (error) {
      console.error("Saving feedback failed:", error);
      return { ok: false, error: TRY_LATER };
    }
  });
