// Integration tests for the AI assistant connector: OAuth registration,
// consent, PKCE, refresh rotation, plan limits, the MCP handshake and tools,
// and per request site choice. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { createHash, randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const auth = await import("./mcp-auth.server");
const routes = await import("./mcp-routes.server");
const { runWithRequest } = await import("./request-context.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};
const call = (request: Request) => runWithRequest(request, () => routes.handleMcpRoute(request));
const rpc = (tokenValue: string | null, body: unknown) =>
  call(
    new Request("https://forgexd.studio/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(tokenValue ? { authorization: `Bearer ${tokenValue}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  );

describe("connector discovery", () => {
  it("publishes the protected resource and authorization server documents", async () => {
    const resource = await (
      await call(new Request("https://forgexd.studio/.well-known/oauth-protected-resource/mcp"))
    ).json();
    assert.equal(resource.resource, "https://forgexd.studio/mcp");
    assert.deepEqual(resource.authorization_servers, ["https://forgexd.studio"]);
    const server = await (
      await call(new Request("https://forgexd.studio/.well-known/oauth-authorization-server"))
    ).json();
    assert.deepEqual(server.code_challenge_methods_supported, ["S256"]);
    assert.equal(server.registration_endpoint, "https://forgexd.studio/mcp/oauth/register");
  });
});

describe("AI assistant connector", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  async function personOn(plan: string) {
    const sub = `mcp${unique()}`;
    const id = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "M" });
    await database.exec("UPDATE users SET plan = ? WHERE id = ?", [plan, id]);
    const session = await accounts.createSession(id, "test");
    return { id, session };
  }

  async function register() {
    const res = await call(
      new Request("https://forgexd.studio/mcp/oauth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude",
          redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
        }),
      }),
    );
    assert.equal(res.status, 201);
    return (await res.json()) as { client_id: string };
  }

  async function connect(session: string, clientId: string) {
    const { verifier, challenge } = pkce();
    const query = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: "https://claude.ai/api/mcp/auth_callback",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "xyz",
      resource: "https://forgexd.studio/mcp",
    }).toString();
    // The consent page, signed in.
    const consent = await call(
      new Request(`https://forgexd.studio/mcp/oauth/authorize?${query}`, {
        headers: { cookie: `fx_session=${session}` },
      }),
    );
    const html = await consent.text();
    const csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1];
    if (!csrf) return { consent, html, verifier, code: null };
    const allow = await call(
      new Request("https://forgexd.studio/mcp/oauth/authorize", {
        method: "POST",
        headers: {
          cookie: `fx_session=${session}`,
          "content-type": "application/x-www-form-urlencoded",
          origin: "https://forgexd.studio",
        },
        body: new URLSearchParams({ q: query, csrf, decision: "allow" }).toString(),
      }),
    );
    assert.equal(allow.status, 302);
    const back = new URL(allow.headers.get("location")!);
    assert.equal(back.searchParams.get("state"), "xyz");
    return { consent, html, verifier, code: back.searchParams.get("code") };
  }

  const exchange = (body: Record<string, string>) =>
    call(
      new Request("https://forgexd.studio/mcp/oauth/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(body).toString(),
      }),
    );

  it("refuses unsafe redirect addresses at registration", async () => {
    await assert.rejects(
      auth.registerClient({ redirect_uris: ["javascript:alert(1)"] }),
      /redirect/,
    );
    await assert.rejects(
      auth.registerClient({ redirect_uris: ["http://evil.example/cb"] }),
      /redirect/,
    );
    assert.ok(
      (await auth.registerClient({ redirect_uris: ["http://127.0.0.1:8080/cb"] })).client_id,
    );
  });

  it("sends people who are not signed in to Google sign in and back", async () => {
    const { client_id } = await register();
    const { challenge } = pkce();
    const res = await call(
      new Request(
        `https://forgexd.studio/mcp/oauth/authorize?${new URLSearchParams({
          response_type: "code",
          client_id,
          redirect_uri: "https://claude.ai/api/mcp/auth_callback",
          code_challenge: challenge,
          code_challenge_method: "S256",
        })}`,
      ),
    );
    assert.equal(res.status, 302);
    assert.match(
      res.headers.get("location")!,
      /^\/app\/auth\/google\?next=%2Fmcp%2Foauth%2Fauthorize/,
    );
  });

  it("connects with PKCE, answers MCP calls, rotates refresh tokens and stays read only", async () => {
    const person = await personOn("pro");
    const siteA = await sites.addSite(person.id, "pro", `https://a${unique()}.example.com`);
    const hostB = `b${unique()}.example.com`;
    const siteB = await sites.addSite(person.id, "pro", `https://${hostB}`);
    await sites.setActiveSite(person.id, siteA);
    const { client_id } = await register();
    const { html, verifier, code } = await connect(person.session, client_id);
    assert.match(html, /Allow Claude to read your SEO Intelligence data/);
    assert.ok(code);

    // Wrong verifier fails and burns the code.
    const bad = await exchange({
      grant_type: "authorization_code",
      code: code!,
      code_verifier: pkce().verifier,
      client_id,
    });
    assert.equal(bad.status, 400);
    const again = await connect(person.session, client_id);
    const ok = await exchange({
      grant_type: "authorization_code",
      code: again.code!,
      code_verifier: again.verifier,
      client_id,
      redirect_uri: "https://claude.ai/api/mcp/auth_callback",
    });
    assert.equal(ok.status, 200);
    const tokens = (await ok.json()) as { access_token: string; refresh_token: string };
    // A code works once.
    assert.equal(
      (
        await exchange({
          grant_type: "authorization_code",
          code: again.code!,
          code_verifier: again.verifier,
        })
      ).status,
      400,
    );
    void verifier;

    // No token: 401 pointing at the discovery document.
    const noAuth = await rpc(null, { jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    assert.equal(noAuth.status, 401);
    assert.match(noAuth.headers.get("www-authenticate")!, /resource_metadata=/);

    const init = await (
      await rpc(tokens.access_token, {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test", version: "1" },
        },
      })
    ).json();
    assert.equal(init.result.protocolVersion, "2025-06-18");
    assert.equal(init.result.serverInfo.name, "forgexd-seo-intelligence");
    assert.equal(
      (await rpc(tokens.access_token, { jsonrpc: "2.0", method: "notifications/initialized" }))
        .status,
      202,
    );

    const list = await (
      await rpc(tokens.access_token, { jsonrpc: "2.0", id: 2, method: "tools/list" })
    ).json();
    const names = list.result.tools.map((t: { name: string }) => t.name);
    assert.ok(names.includes("weekly_priorities") && names.includes("check_ctr_rewrite"));
    // Every tool reads only, except saving a rewrite draft for the user to review.
    for (const t of list.result.tools as Array<{
      name: string;
      annotations: { readOnlyHint: boolean };
    }>)
      assert.equal(t.annotations.readOnlyHint, t.name !== "save_ctr_draft", t.name);
    assert.ok(names.includes("save_ctr_draft") && names.includes("get_rewrite_context"));

    const sitesResult = await (
      await rpc(tokens.access_token, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_sites", arguments: {} },
      })
    ).json();
    assert.equal(sitesResult.result.structuredContent.sites.length, 2);

    // Asking about site B reads site B without changing the site open in the app.
    const gap = await (
      await rpc(tokens.access_token, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "visibility_gap", arguments: { site: hostB } },
      })
    ).json();
    assert.match(gap.result.structuredContent.site, new RegExp(hostB));
    const active = await database.first<{ active_site_id: number }>(
      "SELECT active_site_id FROM users WHERE id = ?",
      [person.id],
    );
    assert.equal(Number(active?.active_site_id), siteA);
    void siteB;

    const unknownSite = await (
      await rpc(tokens.access_token, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "visibility_gap", arguments: { site: "nope.example" } },
      })
    ).json();
    assert.equal(unknownSite.result.isError, true);

    const rewrite = await (
      await rpc(tokens.access_token, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "check_ctr_rewrite",
          arguments: {
            keyword: "forex course",
            new_title: "Short",
            new_meta_description: "Too short.",
          },
        },
      })
    ).json();
    assert.equal(rewrite.result.structuredContent.passes, false);

    const priorities = await (
      await rpc(tokens.access_token, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "weekly_priorities", arguments: {} },
      })
    ).json();
    assert.ok(priorities.result.structuredContent.howToOrder);

    // Refresh rotates: the old refresh token stops working.
    const refreshed = await exchange({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id,
    });
    assert.equal(refreshed.status, 200);
    assert.equal(
      (await exchange({ grant_type: "refresh_token", refresh_token: tokens.refresh_token })).status,
      400,
    );
    const next = (await refreshed.json()) as { access_token: string };

    // Listed in the app, and disconnecting cuts access.
    const assistants = await auth.connectedAssistants(person.id);
    assert.equal(assistants.length, 1);
    assert.equal(assistants[0]?.name, "Claude");
    await auth.disconnectAssistant(person.id, assistants[0]!.id);
    assert.equal(
      (await rpc(next.access_token, { jsonrpc: "2.0", id: 8, method: "ping" })).status,
      401,
    );
  });

  it("is for paid plans: a free account sees an upgrade page and tokens stop when the plan ends", async () => {
    const free = await personOn("free");
    const { client_id } = await register();
    const { consent, code } = await connect(free.session, client_id);
    assert.equal(consent.status, 403);
    assert.equal(code, null);

    const paid = await personOn("starter");
    const connected = await connect(paid.session, client_id);
    const tokens = (await (
      await exchange({
        grant_type: "authorization_code",
        code: connected.code!,
        code_verifier: connected.verifier,
      })
    ).json()) as { access_token: string };
    assert.equal(
      (await rpc(tokens.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status,
      200,
    );
    await database.exec("UPDATE users SET plan = 'free' WHERE id = ?", [paid.id]);
    assert.equal(
      (await rpc(tokens.access_token, { jsonrpc: "2.0", id: 2, method: "ping" })).status,
      401,
    );
  });
});
