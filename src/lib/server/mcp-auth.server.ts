// Sign in for the AI assistant connector (MCP). Server only.
//
// AI assistants such as Claude connect to https://forgexd.studio/mcp with OAuth
// 2.1, as the MCP specification asks: they find this server through the
// discovery documents, register themselves (dynamic client registration), send
// the person here to approve, and swap the code for tokens with PKCE (S256).
// The person approves on a ForgeXD page while signed in to SEO Intelligence;
// the connector then works with the same account and the same permissions as
// the app. Only hashes of codes and tokens are stored.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { exec, first, rows } from "./db.server";
import { userForPerson, type AppUser } from "./accounts.server";
import { encryptionKey } from "./crypto.server";

export const BASE_URL = (process.env["MCP_BASE_URL"] ?? "https://forgexd.studio").replace(
  /\/+$/,
  "",
);
export const MCP_URL = `${BASE_URL}/mcp`;
/** Connector addresses from before the move to forgexd.studio, still accepted (8 December 2026). */
const LEGACY_MCP_URLS = ["https://forgexd.co.za/mcp"];
export const SCOPE = "seo.read";
const CODE_MINUTES = 10;
const ACCESS_HOURS = 1;
const REFRESH_DAYS = 90;
const MAX_REDIRECTS = 10;

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const secret = (prefix: string) => `${prefix}${randomBytes(32).toString("base64url")}`;

export class OAuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Which plans can use the connector. */
export function connectorAllowed(user: Pick<AppUser, "plan" | "role">): boolean {
  return user.plan !== "free" && user.role !== "client";
}

export function protectedResourceMetadata() {
  return {
    resource: MCP_URL,
    authorization_servers: [BASE_URL],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "ForgeXD SEO Intelligence",
    resource_documentation: `${BASE_URL}/seo-intelligence`,
  };
}

export function authorizationServerMetadata() {
  return {
    issuer: BASE_URL,
    authorization_endpoint: `${BASE_URL}/mcp/oauth/authorize`,
    token_endpoint: `${BASE_URL}/mcp/oauth/token`,
    registration_endpoint: `${BASE_URL}/mcp/oauth/register`,
    revocation_endpoint: `${BASE_URL}/mcp/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [SCOPE],
    service_documentation: `${BASE_URL}/seo-intelligence`,
  };
}

/** Redirect addresses must be https, or http on this computer for desktop apps. */
function validRedirect(uri: string): boolean {
  if (uri.length > 2000) return false;
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === "https:") return true;
    if (u.protocol === "http:")
      return u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
    // Native apps register their own scheme (for example cursor://).
    return (
      /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) &&
      !["javascript:", "data:", "file:"].includes(u.protocol)
    );
  } catch {
    return false;
  }
}

export async function registerClient(input: unknown) {
  const body = (input ?? {}) as Record<string, unknown>;
  const uris = Array.isArray(body["redirect_uris"]) ? body["redirect_uris"].map(String) : [];
  if (!uris.length || uris.length > MAX_REDIRECTS || !uris.every(validRedirect))
    throw new OAuthError("invalid_redirect_uri", "Give 1 to 10 https redirect addresses.");
  const method = String(body["token_endpoint_auth_method"] ?? "none");
  if (method !== "none")
    throw new OAuthError(
      "invalid_client_metadata",
      "Only public clients (no secret) are supported.",
    );
  const name =
    String(body["client_name"] ?? "AI assistant")
      .replace(/[<>]/g, "")
      .trim()
      .slice(0, 200) || "AI assistant";
  const id = `fxc_${randomBytes(18).toString("base64url")}`;
  await exec(
    "INSERT INTO mcp_clients (id, name, redirect_uris, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP())",
    [id, name, JSON.stringify(uris)],
  );
  return {
    client_id: id,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: SCOPE,
  };
}

export type Client = { id: string; name: string; redirectUris: string[] };

export async function clientFor(id: string): Promise<Client | null> {
  if (!id || id.length > 64) return null;
  const row = await first<{ id: string; name: string; redirect_uris: string | string[] }>(
    "SELECT id, name, redirect_uris FROM mcp_clients WHERE id = ?",
    [id],
  );
  if (!row) return null;
  const uris =
    typeof row.redirect_uris === "string"
      ? (JSON.parse(row.redirect_uris) as string[])
      : row.redirect_uris;
  return { id: row.id, name: row.name, redirectUris: uris };
}

export type AuthorizeRequest = {
  client: Client;
  redirectUri: string;
  state: string;
  codeChallenge: string;
};

/**
 * Checks an authorize request. Problems with the client or redirect address are
 * shown on our page (never sent to an unchecked address); the rest go back to
 * the client as OAuth errors.
 */
export async function checkAuthorize(
  params: URLSearchParams,
): Promise<
  | { ok: true; request: AuthorizeRequest }
  | { ok: false; page: string }
  | { ok: false; redirect: string }
> {
  const client = await clientFor(params.get("client_id") ?? "");
  if (!client)
    return {
      ok: false,
      page: "This AI assistant is not registered. Remove the connector in your assistant and add it again.",
    };
  const redirectUri =
    params.get("redirect_uri") ?? (client.redirectUris.length === 1 ? client.redirectUris[0]! : "");
  if (!client.redirectUris.includes(redirectUri))
    return {
      ok: false,
      page: "The return address does not match what this AI assistant registered.",
    };
  const state = params.get("state") ?? "";
  const back = (error: string, description: string) => {
    const u = new URL(redirectUri);
    u.searchParams.set("error", error);
    u.searchParams.set("error_description", description);
    if (state) u.searchParams.set("state", state);
    u.searchParams.set("iss", BASE_URL);
    return { ok: false as const, redirect: u.toString() };
  };
  if (params.get("response_type") !== "code")
    return back("unsupported_response_type", "Use response_type=code.");
  const challenge = params.get("code_challenge") ?? "";
  if (params.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge))
    return back("invalid_request", "PKCE with S256 is required.");
  const resource = params.get("resource");
  const target = resource?.replace(/\/+$/, "");
  if (target && target !== MCP_URL && !LEGACY_MCP_URLS.includes(target))
    return back("invalid_target", `This server only issues tokens for ${MCP_URL}.`);
  return { ok: true, request: { client, redirectUri, state, codeChallenge: challenge } };
}

/** Ties the consent form to the signed in session, so another site cannot submit it. */
export function consentToken(sessionToken: string, params: string): string {
  return createHmac("sha256", encryptionKey())
    .update(`mcp-consent|${sha256(sessionToken)}|${params}`)
    .digest("base64url");
}

export function consentTokenValid(sessionToken: string, params: string, token: string): boolean {
  const expected = Buffer.from(consentToken(sessionToken, params));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** The person approved: returns the address to send them back to, with a one time code. */
export async function approve(request: AuthorizeRequest, user: AppUser): Promise<string> {
  const code = secret("fxa_");
  await exec("DELETE FROM mcp_codes WHERE expires_at < UTC_TIMESTAMP()");
  await exec(
    `INSERT INTO mcp_codes (code_hash, client_id, person_id, owner_id, redirect_uri, code_challenge, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? MINUTE)`,
    [
      sha256(code),
      request.client.id,
      user.personId,
      user.id,
      request.redirectUri,
      request.codeChallenge,
      CODE_MINUTES,
    ],
  );
  const u = new URL(request.redirectUri);
  u.searchParams.set("code", code);
  if (request.state) u.searchParams.set("state", request.state);
  u.searchParams.set("iss", BASE_URL);
  return u.toString();
}

export function denied(request: AuthorizeRequest): string {
  const u = new URL(request.redirectUri);
  u.searchParams.set("error", "access_denied");
  u.searchParams.set("error_description", "The person declined.");
  if (request.state) u.searchParams.set("state", request.state);
  u.searchParams.set("iss", BASE_URL);
  return u.toString();
}

async function issue(clientId: string, personId: number, ownerId: number) {
  const access = secret("fxm_");
  const refresh = secret("fxr_");
  await exec(
    `INSERT INTO mcp_tokens (access_hash, refresh_hash, client_id, person_id, owner_id,
        access_expires_at, refresh_expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? HOUR, UTC_TIMESTAMP() + INTERVAL ? DAY, UTC_TIMESTAMP())`,
    [sha256(access), sha256(refresh), clientId, personId, ownerId, ACCESS_HOURS, REFRESH_DAYS],
  );
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_HOURS * 3600,
    refresh_token: refresh,
    scope: SCOPE,
  };
}

/** The token endpoint: authorization code with PKCE, or a refresh token (rotated each use). */
export async function token(params: URLSearchParams) {
  const grant = params.get("grant_type");
  const clientId = params.get("client_id") ?? "";
  if (grant === "authorization_code") {
    const code = params.get("code") ?? "";
    const row = await first<{
      client_id: string;
      person_id: number;
      owner_id: number;
      redirect_uri: string;
      code_challenge: string;
    }>(
      "SELECT client_id, person_id, owner_id, redirect_uri, code_challenge FROM mcp_codes WHERE code_hash = ? AND expires_at > UTC_TIMESTAMP()",
      [sha256(code)],
    );
    // A code works once, whatever happens next.
    await exec("DELETE FROM mcp_codes WHERE code_hash = ?", [sha256(code)]);
    if (!row) throw new OAuthError("invalid_grant", "The code is not valid or has expired.");
    if (clientId && clientId !== row.client_id)
      throw new OAuthError("invalid_grant", "The code belongs to another client.");
    const redirect = params.get("redirect_uri");
    if (redirect && redirect !== row.redirect_uri)
      throw new OAuthError("invalid_grant", "The redirect address does not match.");
    const verifier = params.get("code_verifier") ?? "";
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || challenge !== row.code_challenge)
      throw new OAuthError("invalid_grant", "The PKCE check failed.");
    return issue(row.client_id, Number(row.person_id), Number(row.owner_id));
  }
  if (grant === "refresh_token") {
    const refresh = params.get("refresh_token") ?? "";
    const row = await first<{ id: number; client_id: string; person_id: number; owner_id: number }>(
      "SELECT id, client_id, person_id, owner_id FROM mcp_tokens WHERE refresh_hash = ? AND refresh_expires_at > UTC_TIMESTAMP()",
      [sha256(refresh)],
    );
    if (!row)
      throw new OAuthError("invalid_grant", "The refresh token is not valid. Connect again.");
    if (clientId && clientId !== row.client_id)
      throw new OAuthError("invalid_grant", "The token belongs to another client.");
    await exec("DELETE FROM mcp_tokens WHERE id = ?", [row.id]);
    return issue(row.client_id, Number(row.person_id), Number(row.owner_id));
  }
  throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
}

export async function revoke(tokenValue: string): Promise<void> {
  const hash = sha256(tokenValue);
  await exec("DELETE FROM mcp_tokens WHERE access_hash = ? OR refresh_hash = ?", [hash, hash]);
}

/** The user behind a bearer token, with the same access the app would give them now. */
export async function userForAccessToken(header: string | null): Promise<AppUser | null> {
  const m = /^Bearer\s+(\S{10,200})$/i.exec(header ?? "");
  if (!m) return null;
  const row = await first<{ id: number; person_id: number; owner_id: number }>(
    "SELECT id, person_id, owner_id FROM mcp_tokens WHERE access_hash = ? AND access_expires_at > UTC_TIMESTAMP()",
    [sha256(m[1]!)],
  );
  if (!row) return null;
  const user = await userForPerson(Number(row.person_id), Number(row.owner_id));
  if (!user || !connectorAllowed(user)) return null;
  await exec("UPDATE mcp_tokens SET last_used_at = UTC_TIMESTAMP() WHERE id = ?", [row.id]);
  return user;
}

export type ConnectedAssistant = {
  id: number;
  name: string;
  connectedOn: string;
  lastUsed: string | null;
};

/** Assistants connected by this person, one line per assistant. */
export async function connectedAssistants(personId: number): Promise<ConnectedAssistant[]> {
  const list = await rows<{
    id: number;
    name: string | null;
    created_at: Date | string;
    last_used_at: Date | string | null;
  }>(
    `SELECT t.id, c.name, t.created_at, t.last_used_at FROM mcp_tokens t
       LEFT JOIN mcp_clients c ON c.id = t.client_id
      WHERE t.person_id = ? AND t.refresh_expires_at > UTC_TIMESTAMP()
      ORDER BY t.created_at DESC`,
    [personId],
  );
  return list.map((r) => ({
    id: Number(r.id),
    name: r.name ?? "AI assistant",
    connectedOn: new Date(r.created_at).toISOString(),
    lastUsed: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
  }));
}

export async function disconnectAssistant(personId: number, id: number): Promise<void> {
  await exec("DELETE FROM mcp_tokens WHERE id = ? AND person_id = ?", [id, personId]);
}

/** Housekeeping, from the hourly job. */
export async function pruneTokens(): Promise<void> {
  await exec("DELETE FROM mcp_tokens WHERE refresh_expires_at < UTC_TIMESTAMP()");
  await exec("DELETE FROM mcp_codes WHERE expires_at < UTC_TIMESTAMP()");
}
