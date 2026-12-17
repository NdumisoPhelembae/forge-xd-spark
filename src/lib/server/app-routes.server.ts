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
  ANALYTICS_SCOPE,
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

/** A small standalone page for the email settings link. */
function emailPage(heading: string, body: string, form = ""): Response {
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${heading} | ForgeXD SEO Intelligence</title></head>
<body style="margin:0;background:#f7f5f0;font-family:Arial,Helvetica,sans-serif;color:#1c1917">
<main style="max-width:520px;margin:64px auto;padding:32px;background:#fff;border:1px solid #e7e2d8">
<p style="margin:0 0 12px;font-size:12px;font-weight:bold;color:#e8501a;letter-spacing:.04em">FORGEXD SEO INTELLIGENCE</p>
<h1 style="margin:0 0 16px;font-size:24px">${heading}</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:#44403c">${body}</p>${form}
<p style="margin:24px 0 0;font-size:14px"><a href="/app" style="color:#1c1917">Open SEO Intelligence</a></p>
</main></body></html>`;
  return new Response(page, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}

const NEXT_COOKIE = "fx_next";
/** Where to go after signing in, for the AI assistant connector. Ten minutes. */
function nextCookie(path: string): string {
  return `${NEXT_COOKIE}=${encodeURIComponent(path)}; Path=/app/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=600`;
}
function clearNextCookie(): string {
  return `${NEXT_COOKIE}=; Path=/app/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export async function handleAppRoute(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");

  if (path === "/app/email/unsubscribe") {
    const { userFromUnsubscribeToken } = await import("./mail.server");
    // The form is read once: a request body can only be read one time.
    const form = request.method === "POST" ? await request.formData().catch(() => null) : null;
    const token = form ? String(form.get("token") ?? "") : (url.searchParams.get("token") ?? "");
    const userId = userFromUnsubscribeToken(token);
    if (!userId)
      return emailPage(
        "Link not recognised",
        "This email settings link is not valid. Sign in to SEO Intelligence to manage your emails.",
      );
    const safe = token.replace(/[^0-9A-Za-z._-]/g, "");
    const button = (label: string, on: boolean) =>
      `<form method="post"><input type="hidden" name="token" value="${safe}"><input type="hidden" name="on" value="${on ? 1 : 0}"><button type="submit" style="background:#e8501a;color:#fff;border:0;padding:14px 22px;font-weight:bold;font-size:14px;cursor:pointer">${label}</button></form>`;
    if (request.method === "POST") {
      const { exec } = await import("./db.server");
      const on = String(form?.get("on") ?? "0") === "1";
      await exec("UPDATE users SET email_notifications = ? WHERE id = ?", [on ? 1 : 0, userId]);
      return on
        ? emailPage(
            "Emails are back on",
            "You will get your weekly digest, and an email when a 28 day CTR result is ready or a site audit finishes.",
            button("Turn them off", false),
          )
        : emailPage(
            "Emails turned off",
            "You will no longer get the weekly digest, CTR result or site audit emails. Account and billing emails still arrive.",
            button("Turn them back on", true),
          );
    }
    return emailPage(
      "Turn off notification emails?",
      "These are the weekly digest and the emails telling you a 28 day CTR result is ready or a site audit has finished. Account and billing emails still arrive.",
      button("Turn them off", false),
    );
  }

  if (path === "/api/health") {
    const database = await databaseStatus();
    return json(
      {
        ok: database.connected,
        database,
        google: googleConfigured(),
        pageSpeedKey: Boolean(process.env["GOOGLE_API_KEY"]?.trim()),
        encryptionKey: hasEncryptionKey(),
        stripe: stripeMode(),
        stripeWebhook: Boolean(process.env["STRIPE_WEBHOOK_SECRET"]?.trim()),
        mail: (await import("./mail.server")).mailConfigured(),
        backup: database.connected
          ? {
              last: await (await import("./backup.server")).lastBackup().catch(() => null),
              offsiteConfigured: Boolean((await import("./backup.server")).s3Settings()),
            }
          : null,
      },
      // 503 when the database is down, so an outside uptime monitor sees the failure.
      database.connected ? 200 : 503,
    );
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
    const want = url.searchParams.get("connect");
    const mode =
      want === "search-console" ? "connect" : want === "analytics" ? "analytics" : "login";
    if (mode !== "login") {
      const user = await userForSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE));
      if (!user) return fail("signin_required");
      if (user.role !== "owner") return fail("owner_only");
      if (!hasEncryptionKey()) return fail("unavailable");
      if (mode === "connect" && !planFor(user.plan).limits.liveSearchConsole)
        return redirect("/app#billing");
      if (mode === "analytics") {
        const { analyticsOpen } = await import("./analytics.server");
        if (!analyticsOpen(user.email, user.plan)) return redirect("/app#billing");
      }
    }
    const { url: target, state } = authorizationUrl(mode);
    // Signing in for the AI assistant connector comes back to its consent page.
    const next = url.searchParams.get("next") ?? "";
    const cookies = [stateCookie(state)];
    if (mode === "login" && next.startsWith("/mcp/oauth/authorize?") && next.length < 4000)
      cookies.push(nextCookie(next));
    // A tab someone was sent to before signing in (such as #work), so they land on it after.
    const tab = url.searchParams.get("tab") ?? "";
    if (mode === "login" && !next && /^[a-z]{2,20}$/.test(tab))
      cookies.push(nextCookie(`/app#${tab}`));
    return redirect(target, cookies);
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
      const granted = tokens.scope.split(" ");
      const existing = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
      const signedIn = existing ? await userForSession(existing) : null;
      // Connecting while signed in: the connection belongs to the signed in person, whichever
      // Google account granted it (you can sign in with one email and keep Search Console or
      // Analytics on another). No second ForgeXD account is made for that Google account.
      if ((mode === "connect" || mode === "analytics") && signedIn) {
        const purpose = mode === "analytics" ? "analytics" : "gsc";
        const scope = mode === "analytics" ? ANALYTICS_SCOPE : SEARCH_CONSOLE_SCOPE;
        if (!granted.includes(scope))
          return redirect(
            mode === "analytics"
              ? "/app?error=analytics_missing#analytics"
              : "/app?error=scope_missing",
            [clearStateCookie()],
          );
        await saveGoogleConnection(
          signedIn.personId,
          {
            accessToken: tokens.access_token,
            refreshToken: tokens.refresh_token ?? null,
            scope: tokens.scope,
            expiresIn: tokens.expires_in,
            email: profile.email,
          },
          purpose,
        );
        return redirect(
          mode === "analytics"
            ? "/app?connected=analytics#analytics"
            : "/app?connected=search-console#gap",
          [clearStateCookie()],
        );
      }
      const userId = await upsertGoogleUser(profile);
      if (granted.includes(SEARCH_CONSOLE_SCOPE) || granted.includes(ANALYTICS_SCOPE)) {
        await saveGoogleConnection(userId, {
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token ?? null,
          scope: tokens.scope,
          expiresIn: tokens.expires_in,
          email: profile.email,
        });
      }
      // xCloud's proxy sets X-Forwarded-For with the visitor's address.
      const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || null;
      const token = await createSession(userId, request.headers.get("user-agent"), ip);
      const next = readCookie(request.headers.get("cookie"), NEXT_COOKIE);
      if (next && (next.startsWith("/mcp/oauth/authorize?") || /^\/app#[a-z]{2,20}$/.test(next)))
        return redirect(next, [clearStateCookie(), sessionCookie(token), clearNextCookie()]);
      return redirect("/app", [clearStateCookie(), sessionCookie(token)]);
    } catch (error) {
      console.error("Google sign in failed:", error);
      return fail("google");
    }
  }

  // Bing Webmaster Tools (8 December 2026): the account owner connects once, read only.
  if (path === "/app/auth/bing" && request.method === "GET") {
    const bing = await import("./bing.server");
    if (!bing.bingConfigured() || !isDatabaseConfigured() || !hasEncryptionKey())
      return redirect("/app?error=bing_unavailable#bing");
    const user = await userForSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE));
    if (!user) return fail("signin_required");
    if (user.role !== "owner") return fail("owner_only");
    const { url: target, state } = bing.bingAuthorizationUrl(
      url.searchParams.get("submit") === "1",
    );
    return redirect(target, [bing.bingStateCookie(state)]);
  }

  if (path === "/app/auth/bing/callback" && request.method === "GET") {
    const bing = await import("./bing.server");
    const done = (to: string) => redirect(to, [bing.clearBingStateCookie()]);
    const state = url.searchParams.get("state");
    const expected = readCookie(request.headers.get("cookie"), bing.BING_STATE_COOKIE);
    if (!state || !expected || state !== expected) {
      // The browser's Back button can replay Bing's consent page after a
      // successful connection: an owner already connected just goes back to the panel.
      const signedIn = await userForSession(
        readCookie(request.headers.get("cookie"), SESSION_COOKIE),
      );
      if (signedIn?.role === "owner" && (await bing.isConnected(signedIn.id)))
        return done("/app#bing");
      return done("/app?error=bing_state#bing");
    }
    const code = url.searchParams.get("code");
    if (url.searchParams.get("error") || !code) return done("/app?error=bing_cancelled#bing");
    const user = await userForSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE));
    if (!user || user.role !== "owner") return done("/app?error=owner_only");
    try {
      await bing.connectBing(user.id, code, fetch, state.startsWith("m."));
      const matched = await bing.matchSites(user.id);
      // The first read runs in the background; the page shows it when it lands.
      void bing.syncDue(10).catch((error) => console.error("First Bing sync failed:", error));
      return done(matched ? "/app?connected=bing#bing" : "/app?error=bing_no_site#bing");
    } catch (error) {
      console.error("Connecting Bing failed:", error);
      return done("/app?error=bing_failed#bing");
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
