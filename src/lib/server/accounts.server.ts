// Users, sessions and Google connections for SEO Intelligence. Server only.
import { encrypt, randomToken, sha256 } from "./crypto.server";
import { exec, first } from "./db.server";
import { planFor, type PlanId } from "../plans";

export const SESSION_COOKIE = "fx_session";
export const SESSION_DAYS = 30;

export type AppUser = {
  id: number;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  plan: PlanId;
  searchConsoleConnected: boolean;
};

type UserRow = {
  id: number;
  email: string;
  name: string | null;
  avatar_url: string | null;
  plan: string;
  gsc: number | null;
};

function toUser(row: UserRow): AppUser {
  return {
    id: Number(row.id),
    email: row.email,
    name: row.name,
    avatarUrl: row.avatar_url,
    plan: planFor(row.plan).id,
    searchConsoleConnected: Boolean(row.gsc),
  };
}

/** Creates the user on first sign in, or refreshes their profile. */
export async function upsertGoogleUser(profile: {
  sub: string;
  email: string;
  name?: string | null;
  picture?: string | null;
}): Promise<number> {
  await exec(
    `INSERT INTO users (google_sub, email, name, avatar_url, last_login_at)
     VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE email = VALUES(email), name = VALUES(name),
       avatar_url = VALUES(avatar_url), last_login_at = UTC_TIMESTAMP()`,
    [profile.sub, profile.email, profile.name ?? null, profile.picture ?? null],
  );
  const row = await first<{ id: number }>("SELECT id FROM users WHERE google_sub = ?", [
    profile.sub,
  ]);
  if (!row) throw new Error("User could not be saved.");
  return Number(row.id);
}

/** Returns the raw token for the cookie. Only its hash is stored. */
export async function createSession(userId: number, userAgent?: string | null): Promise<string> {
  const token = randomToken();
  await exec(
    `INSERT INTO sessions (id, user_id, expires_at, user_agent)
     VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ? DAY, ?)`,
    [sha256(token), userId, SESSION_DAYS, userAgent?.slice(0, 255) ?? null],
  );
  return token;
}

export async function userForSession(token: string | null | undefined): Promise<AppUser | null> {
  if (!token || token.length > 200) return null;
  const id = sha256(token);
  const row = await first<UserRow>(
    `SELECT u.id, u.email, u.name, u.avatar_url, u.plan,
       (g.user_id IS NOT NULL AND g.scope LIKE '%webmasters.readonly%') AS gsc
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN google_connections g ON g.user_id = u.id
     WHERE s.id = ? AND s.expires_at > UTC_TIMESTAMP()`,
    [id],
  );
  if (!row) return null;
  await exec("UPDATE sessions SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?", [id]);
  return toUser(row);
}

export async function deleteSession(token: string | null | undefined): Promise<void> {
  if (token) await exec("DELETE FROM sessions WHERE id = ?", [sha256(token)]);
}

export async function deleteExpiredSessions(): Promise<number> {
  return (await exec("DELETE FROM sessions WHERE expires_at <= UTC_TIMESTAMP()")).affectedRows;
}

/** Stores Google tokens encrypted. Called only when Search Console access was granted. */
export async function saveGoogleConnection(
  userId: number,
  tokens: { accessToken: string; refreshToken?: string | null; scope: string; expiresIn: number },
): Promise<void> {
  await exec(
    `INSERT INTO google_connections (user_id, scope, access_token_enc, refresh_token_enc, expires_at)
     VALUES (?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? SECOND)
     ON DUPLICATE KEY UPDATE scope = VALUES(scope), access_token_enc = VALUES(access_token_enc),
       refresh_token_enc = COALESCE(VALUES(refresh_token_enc), refresh_token_enc),
       expires_at = VALUES(expires_at)`,
    [
      userId,
      tokens.scope,
      encrypt(tokens.accessToken),
      tokens.refreshToken ? encrypt(tokens.refreshToken) : null,
      Math.max(60, tokens.expiresIn - 60),
    ],
  );
}

export async function deleteGoogleConnection(userId: number): Promise<void> {
  await exec("DELETE FROM google_connections WHERE user_id = ?", [userId]);
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${
    SESSION_DAYS * 86400
  }`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function readCookie(header: string | null | undefined, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}
