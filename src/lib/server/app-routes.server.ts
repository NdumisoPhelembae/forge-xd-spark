// Plain HTTP routes for SEO Intelligence that run before the page renderer:
// Google sign in, sign out and the health check. Server only.
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  readCookie,
  saveGoogleConnection,
  sessionCookie,
  SESSION_COOKIE,
  upsertGoogleUser,
  userForSession,
} from "./accounts.server";
import {
  BillingError,
  canPurchase,
  createCheckout,
  createPortal,
  handleWebhook,
  isPaidPlan,
  stripeConfigured,
  stripeMode,
} from "./billing.server";
import { hasEncryptionKey } from "./crypto.server";
import { databaseStatus, isDatabaseConfigured } from "./db.server";
import { planFor } from "../plans";
import {
  APP_URL,
  authorizationUrl,
  clearStateCookie,
  exchangeCode,
  fetchProfile,
  googleConfigured,
  modeFromState,
  SEARCH_CONSOLE_SCOPE,
  stateCookie,
  STATE_COOKIE,
} from "./google-auth.server";

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ location, "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
}

function redirect303(location: string): Response {
  return new Response(null, { status: 303, headers: { location, "cache-control": "no-store" } });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** Sends people back to /app with a short error code the page can explain. */
function fail(code: string, cookies: string[] = []): Response {
  return redirect(`/app?error=${encodeURIComponent(code)}`, [clearStateCookie(), ...cookies]);
}

export async function handleAppRoute(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");

  if (path === "/api/health") {
    const database = await databaseStatus();
    return json({
      ok: database.connected,
      database,
      google: googleConfigured(),
      pageSpeedKey: Boolean(process.env["GOOGLE_API_KEY"]?.trim()),
      encryptionKey: hasEncryptionKey(),
      stripe: stripeMode(),
      stripeWebhook: Boolean(process.env["STRIPE_WEBHOOK_SECRET"]?.trim()),
    });
  }

  if (path === "/api/billing/stripe/webhook") {
    if (request.method !== "POST") return json({ ok: false }, 405);
    const status = await handleWebhook(
      await request.text(),
      request.headers.get("stripe-signature"),
    );
    return json({ received: status === 200 }, status);
  }

  if (
    (path === "/app/billing/checkout" || path === "/app/billing/portal") &&
    request.method === "POST"
  ) {
    const origin = request.headers.get("origin");
    if (origin && new URL(origin).host !== url.host) return json({ ok: false }, 403);
    const user = await userForSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE));
    if (!user) return redirect("/app?error=signin_required");
    if (user.role !== "owner") return redirect("/app?error=owner_only");
    if (!stripeConfigured() || !canPurchase(user.email)) {
      return redirect("/app?billing=unavailable#billing");
    }
    try {
      if (path === "/app/billing/portal") {
        return redirect303(await createPortal(user.id, APP_URL));
      }
      const form = await request.formData();
      const plan = form.get("plan");
      const interval = form.get("interval") === "year" ? "year" : "month";
      if (!isPaidPlan(plan)) return redirect("/app#billing");
      return redirect303(await createCheckout(user.id, plan, interval, APP_URL));
    } catch (error) {
      if (!(error instanceof BillingError)) console.error("Billing failed:", error);
      return redirect("/app?billing=error#billing");
    }
  }

  if (path === "/app/auth/google" && request.method === "GET") {
    if (!googleConfigured() || !isDatabaseConfigured()) return fail("unavailable");
    const mode = url.searchParams.get("connect") === "search-console" ? "connect" : "login";
    if (mode === "connect") {
      const user = await userForSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE));
      if (!user) return fail("signin_required");
      if (user.role !== "owner") return fail("owner_only");
      if (!hasEncryptionKey()) return fail("unavailable");
      if (!planFor(user.plan).limits.liveSearchConsole) return redirect("/app#billing");
    }
    const { url: target, state } = authorizationUrl(mode);
    return redirect(target, [stateCookie(state)]);
  }

  if (path === "/app/auth/google/callback" && request.method === "GET") {
    const state = url.searchParams.get("state");
    const expected = readCookie(request.headers.get("cookie"), STATE_COOKIE);
    if (!state || !expected || state !== expected) return fail("state");
    if (url.searchParams.get("error")) return fail("cancelled");
    const code = url.searchParams.get("code");
    if (!code) return fail("cancelled");
    const mode = modeFromState(state);
    try {
      const tokens = await exchangeCode(code);
      const profile = await fetchProfile(tokens.access_token);
      const userId = await upsertGoogleUser(profile);
      if (tokens.scope.split(" ").includes(SEARCH_CONSOLE_SCOPE)) {
        await saveGoogleConnection(userId, {
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token ?? null,
          scope: tokens.scope,
          expiresIn: tokens.expires_in,
        });
      }
      const existing = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
      if (mode === "connect" && existing && (await userForSession(existing))?.personId === userId) {
        // Google lets people untick Search Console on the consent screen.
        if (!tokens.scope.split(" ").includes(SEARCH_CONSOLE_SCOPE)) {
          return redirect("/app?error=scope_missing", [clearStateCookie()]);
        }
        return redirect("/app?connected=search-console", [clearStateCookie()]);
      }
      const token = await createSession(userId, request.headers.get("user-agent"));
      return redirect("/app", [clearStateCookie(), sessionCookie(token)]);
    } catch (error) {
      console.error("Google sign in failed:", error);
      return fail("google");
    }
  }

  if (path === "/app/auth/signout" && request.method === "POST") {
    // Same site check: only accept sign out from our own pages.
    const origin = request.headers.get("origin");
    if (origin && new URL(origin).host !== url.host) return json({ ok: false }, 403);
    await deleteSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE)).catch(
      () => undefined,
    );
    return redirect("/app", [clearSessionCookie()]);
  }

  return null;
}
