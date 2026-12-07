// Web addresses for the AI assistant connector: discovery documents, the
// OAuth endpoints with the ForgeXD consent page, and /mcp itself. Server only.
import {
  approve,
  authorizationServerMetadata,
  checkAuthorize,
  connectorAllowed,
  consentToken,
  consentTokenValid,
  denied,
  OAuthError,
  protectedResourceMetadata,
  registerClient,
  revoke,
  token,
} from "./mcp-auth.server";
import { readCookie, SESSION_COOKIE, userForSession } from "./accounts.server";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      pragma: "no-cache",
      ...CORS,
    },
  });
}

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

function page(heading: string, body: string, status = 200): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escape(heading)} | ForgeXD SEO Intelligence</title></head>
<body style="margin:0;background:#f7f5f0;font-family:Arial,Helvetica,sans-serif;color:#1c1917">
<main style="max-width:560px;margin:48px auto;padding:32px;background:#fff;border:1px solid #e7e2d8">
<p style="margin:0 0 12px;font-size:12px;font-weight:bold;color:#e8501a;letter-spacing:.04em">FORGEXD SEO INTELLIGENCE</p>
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.3">${escape(heading)}</h1>
${body}
</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      // The consent page must not load inside another site.
      "x-frame-options": "DENY",
      "content-security-policy": "frame-ancestors 'none'",
    },
  });
}

const p = (text: string) =>
  `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#44403c">${text}</p>`;

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } });
}

async function form(request: Request): Promise<URLSearchParams> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return new URLSearchParams(
      Object.entries(body).map(([k, v]) => [k, String(v)] as [string, string]),
    );
  }
  return new URLSearchParams(await request.text());
}

// A light guard against registration floods: 30 an hour per address.
const registrations = new Map<string, number[]>();
function tooMany(request: Request): boolean {
  const ip = (request.headers.get("x-forwarded-for") ?? "local").split(",")[0]!.trim();
  const now = Date.now();
  const list = (registrations.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  list.push(now);
  registrations.set(ip, list);
  if (registrations.size > 5000) registrations.clear();
  return list.length > 30;
}

export function isMcpPath(path: string): boolean {
  return (
    path === "/mcp" ||
    path.startsWith("/mcp/oauth/") ||
    path.startsWith("/.well-known/oauth-protected-resource") ||
    path.startsWith("/.well-known/oauth-authorization-server")
  );
}

export async function handleMcpRoute(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (request.method === "OPTIONS" && path !== "/mcp")
    return new Response(null, { status: 204, headers: CORS });

  if (path.startsWith("/.well-known/oauth-protected-resource"))
    return json(protectedResourceMetadata());
  if (path.startsWith("/.well-known/oauth-authorization-server"))
    return json(authorizationServerMetadata());

  if (path === "/mcp") {
    const { handleMcp } = await import("./mcp.server");
    return handleMcp(request);
  }

  if (path === "/mcp/oauth/register") {
    if (request.method !== "POST") return json({ error: "invalid_request" }, 405);
    if (tooMany(request))
      return json({ error: "slow_down", error_description: "Too many registrations." }, 429);
    try {
      return json(await registerClient(await request.json().catch(() => null)), 201);
    } catch (error) {
      if (error instanceof OAuthError)
        return json({ error: error.code, error_description: error.message }, 400);
      throw error;
    }
  }

  if (path === "/mcp/oauth/token") {
    if (request.method !== "POST") return json({ error: "invalid_request" }, 405);
    try {
      return json(await token(await form(request)));
    } catch (error) {
      if (error instanceof OAuthError)
        return json({ error: error.code, error_description: error.message }, error.status);
      throw error;
    }
  }

  if (path === "/mcp/oauth/revoke") {
    if (request.method !== "POST") return json({ error: "invalid_request" }, 405);
    const params = await form(request);
    await revoke(params.get("token") ?? "");
    return json({});
  }

  if (path === "/mcp/oauth/authorize") {
    const session = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
    if (request.method === "POST") {
      const origin = request.headers.get("origin");
      if (origin && new URL(origin).host !== url.host)
        return page("Not allowed", p("This form only works from ForgeXD."), 403);
      const body = new URLSearchParams(await request.text());
      const query = body.get("q") ?? "";
      const checked = await checkAuthorize(new URLSearchParams(query));
      if (!checked.ok)
        return "page" in checked
          ? page("This connection cannot be made", p(escape(checked.page)), 400)
          : redirect(checked.redirect);
      const user = session ? await userForSession(session) : null;
      if (!user || !session || !consentTokenValid(session, query, body.get("csrf") ?? ""))
        return page(
          "Please try again",
          p(
            "Your sign in changed while this page was open. Go back to your AI assistant and connect again.",
          ),
          400,
        );
      if (body.get("decision") !== "allow") return redirect(denied(checked.request));
      if (!connectorAllowed(user))
        return page(
          "Not on this plan",
          p("The AI assistant connector comes with every paid plan."),
          403,
        );
      return redirect(await approve(checked.request, user));
    }
    if (request.method !== "GET")
      return page("Not allowed", p("Use the link from your AI assistant."), 405);
    const checked = await checkAuthorize(url.searchParams);
    if (!checked.ok)
      return "page" in checked
        ? page("This connection cannot be made", p(escape(checked.page)), 400)
        : redirect(checked.redirect);
    const user = session ? await userForSession(session) : null;
    if (!user || !session) {
      // Sign in with Google, then come straight back here.
      return redirect(
        `/app/auth/google?next=${encodeURIComponent(`${url.pathname}${url.search}`)}`,
      );
    }
    if (!connectorAllowed(user))
      return page(
        user.role === "client"
          ? "Not available for client access"
          : "Connect your AI assistant on a paid plan",
        p(
          user.role === "client"
            ? "Client access is view only in the app. Ask the account owner for team access to use an AI assistant."
            : "The AI assistant connector comes with every paid plan, from Starter. It lets Claude and other assistants read your Visibility Gap, CTR tests, audit and more, and answer questions like what to fix this week.",
        ) +
          `<p style="margin:24px 0 0"><a href="/app#billing" style="display:inline-block;background:#e8501a;color:#fff;padding:14px 22px;font-weight:bold;font-size:14px;text-decoration:none">See plans</a></p>`,
        403,
      );
    const { request: req } = checked;
    const query = url.search.slice(1);
    const account = user.workspace
      ? `${user.workspace.ownerName}'s account (as a team member)`
      : "your account";
    let returnHost = req.redirectUri;
    try {
      returnHost = new URL(req.redirectUri).host || req.redirectUri;
    } catch {
      // Keep the raw address.
    }
    const li = (t: string) => `<li style="margin:0 0 8px">${t}</li>`;
    return page(
      `Allow ${req.client.name} to read your SEO Intelligence data?`,
      p(
        `Signed in as <strong>${escape(user.email)}</strong>. This connects <strong>${escape(req.client.name)}</strong> to ${escape(account)}.`,
      ) +
        `<p style="margin:0 0 8px;font-size:14px;font-weight:bold">It will be able to:</p>
<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:1.6;color:#44403c">
${li("Read the reports for every site on this account: Visibility Gap, CTR tests, page changes, site audit, cannibalisation, competitors and Google Analytics, as your plan allows")}
${li("Write title and meta description rewrites that pass ForgeXD's title and meta rules, and save them as drafts in your CTR Optimization tab for you to review")}
</ul>
<p style="margin:0 0 8px;font-size:14px;font-weight:bold">It cannot:</p>
<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:1.6;color:#44403c">
${li("Publish anything, start a test, or change anything else in SEO Intelligence, Search Console or Google Analytics")}
${li("See your billing details or your Google sign in")}
</ul>` +
        p(
          `You will return to <strong>${escape(returnHost)}</strong>. Disconnect any time from <strong>AI assistants</strong> in your profile menu in the app.`,
        ) +
        `<form method="post" action="/mcp/oauth/authorize" style="display:flex;gap:12px;flex-wrap:wrap;margin-top:24px">
<input type="hidden" name="q" value="${escape(query)}">
<input type="hidden" name="csrf" value="${escape(consentToken(session, query))}">
<button type="submit" name="decision" value="allow" style="background:#e8501a;color:#fff;border:0;padding:14px 22px;font-weight:bold;font-size:14px;cursor:pointer">Allow</button>
<button type="submit" name="decision" value="deny" style="background:#fff;color:#1c1917;border:1px solid #a8a29e;padding:13px 22px;font-weight:bold;font-size:14px;cursor:pointer">Cancel</button>
</form>`,
    );
  }

  return json({ error: "not_found" }, 404);
}
