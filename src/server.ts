import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { sitemapResponse } from "./lib/sitemap";
import { runWithRequest } from "./lib/server/request-context.server";
import { canonicalRedirect } from "./lib/canonical";

let schedulerStarted = false;

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  fetch(request: Request, env: unknown, ctx: unknown) {
    // Started outside any request's context, so its timers never inherit one.
    // SEO Intelligence background jobs (weekly Search Console refresh). Started once.
    if (!schedulerStarted) {
      schedulerStarted = true;
      void import("./lib/server/scheduler.server")
        .then((jobs) => jobs.ensureScheduler())
        .catch((error) => console.error("Scheduler failed to start:", error));
    }
    // Every request gets its own context: who is acting, and how (see request-context).
    return runWithRequest(request, () => handle(request, env, ctx));
  },
};

async function handle(request: Request, env: unknown, ctx: unknown): Promise<Response> {
  {
    const redirect = canonicalRedirect(request);
    if (redirect) return redirect;

    // robots.txt and llms.txt, built by the app so they always match the live site.
    {
      const path = new URL(request.url).pathname;
      if (path === "/robots.txt" || path === "/llms.txt") {
        if (request.method !== "GET" && request.method !== "HEAD")
          return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
        if (path === "/llms.txt") return (await import("./lib/llms")).llmsResponse(request.method);
        const { robotsTxt } = await import("./lib/llms");
        return new Response(request.method === "HEAD" ? null : robotsTxt(), {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "public, max-age=3600",
          },
        });
      }
    }

    // Dynamic sitemap, built from the static routes plus live WordPress posts.
    if (new URL(request.url).pathname === "/sitemap.xml") {
      if (request.method === "GET" || request.method === "HEAD") {
        return sitemapResponse(request.method);
      }
      return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
    }

    // SEO Intelligence: Google sign in, sign out, billing and the health check.
    const pathname = new URL(request.url).pathname;

    // The AI assistant connector (MCP) and its sign in.
    {
      const mcp = await import("./lib/server/mcp-routes.server");
      if (mcp.isMcpPath(pathname.replace(/\/+$/, "") || "/")) {
        try {
          return await mcp.handleMcpRoute(request);
        } catch (error) {
          console.error("Connector request failed:", error);
          return new Response(JSON.stringify({ error: "server_error" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
      }
    }
    // "Email me this report" for the ForgeXD SEO Audit phone app.
    if (pathname === "/api/free-audit-report") {
      try {
        const { handleFreeReportApi } = await import("./lib/server/free-audit-report-route.server");
        return await handleFreeReportApi(request);
      } catch (error) {
        console.error("Free audit report route failed:", error);
        return new Response(JSON.stringify({ ok: false, error: "server_error" }), {
          status: 500,
          headers: { "content-type": "application/json" },
        });
      }
    }
    // Anonymous usage counts from the ForgeXD SEO Audit phone app.
    if (pathname === "/api/app-events") {
      try {
        const { handleAppEventsApi } = await import("./lib/server/app-events-route.server");
        return await handleAppEventsApi(request);
      } catch (error) {
        console.error("App events route failed:", error);
        return new Response(null, { status: 204 });
      }
    }
    // Crash and error reports from the ForgeXD SEO Audit phone app.
    if (pathname === "/api/app-crashes") {
      try {
        const { handleAppCrashesApi } = await import("./lib/server/app-crashes-route.server");
        return await handleAppCrashesApi(request);
      } catch (error) {
        console.error("App crash reports route failed:", error);
        return new Response(null, { status: 204 });
      }
    }
    if (
      pathname.startsWith("/app/auth/") ||
      pathname.startsWith("/app/billing/") ||
      pathname.startsWith("/app/email/") ||
      pathname.startsWith("/api/billing/") ||
      pathname === "/api/health"
    ) {
      try {
        const { handleAppRoute } = await import("./lib/server/app-routes.server");
        const response = await handleAppRoute(request);
        if (response) return response;
      } catch (error) {
        console.error(error);
        return new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
    }

    try {
      const handler = await getServerEntry();
      const response = await normalizeCatastrophicSsrResponse(
        await handler.fetch(request, env, ctx),
      );
      // The widget page must load inside other sites. frame-ancestors wins over
      // any X-Frame-Options header the host adds.
      if (new URL(request.url).pathname.startsWith("/embed/")) {
        const headers = new Headers(response.headers);
        headers.delete("x-frame-options");
        headers.set("content-security-policy", "frame-ancestors *");
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      }
      // Signed in pages and temporary drafts are private: never cached, never indexed.
      if (
        pathname === "/app" ||
        pathname.startsWith("/app/") ||
        pathname === "/admin" ||
        pathname === "/draft" ||
        pathname.startsWith("/draft/")
      ) {
        const headers = new Headers(response.headers);
        headers.set("cache-control", "private, no-store");
        headers.set("x-robots-tag", "noindex, nofollow");
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      }
      return response;
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  }
}
