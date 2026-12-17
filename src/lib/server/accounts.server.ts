// Users, sessions and Google connections for SEO Intelligence. Server only.
import { requestContext, type Role } from "./request-context.server";
import { encrypt, randomToken, sha256 } from "./crypto.server";
import { background, exec, first, rows } from "./db.server";
import { planFor, type PlanId } from "../plans";

export const SESSION_COOKIE = "fx_session";
export const SESSION_DAYS = 30;

export type AppUser = {
  /** The account being worked on: the person's own, or the agency they work for. */
  id: number;
  /** The person signed in (shown in the account menu). */
  email: string;
  name: string | null;
  avatarUrl: string | null;
  /** The plan of the account being worked on. */
  plan: PlanId;
  searchConsoleConnected: boolean;
  role: Role;
  personId: number;
  /** Set when working in someone else's account. */
  workspace: { ownerId: number; ownerName: string; ownerEmail: string } | null;
  /** Accounts this person can switch to (their own is always available). */
  workspaces: Array<{ ownerId: number; ownerName: string; role: Exclude<Role, "owner"> }>;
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
    role: "owner",
    personId: Number(row.id),
    workspace: null,
    workspaces: [],
  };
}

/** True when an account's plan includes team or client seats. */
export function hasSeats(plan: PlanId): boolean {
  const limits = planFor(plan).limits;
  return limits.teamSeats > 1 || limits.clientSeats > 0;
}

/** Creates the user on first sign in, or refreshes their profile. */
export async function upsertGoogleUser(profile: {
  sub: string;
  email: string;
  name?: string | null;
  picture?: string | null;
}): Promise<number> {
  // Looked up first: the database reports an unchanged row the same way as a
  // new one, so a second sign in within the same second looked like a sign up.
  const existed = await first<{ id: number }>("SELECT id FROM users WHERE google_sub = ?", [
    profile.sub,
  ]);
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
  // Only new accounts get the welcome email (and the admins' sign up email).
  if (!existed) {
    const userId = Number(row.id);
    background(() =>
      import("./admin.server").then(({ announceSignup }) =>
        announceSignup(userId, profile.email, profile.name ?? null),
      ),
    );
    background(() =>
      import("./mail.server").then(({ emailUser, appUrl }) =>
        emailUser(userId, "welcome", "", () => ({
          subject: "Welcome to ForgeXD SEO Intelligence",
          heading: `Welcome${profile.name ? `, ${profile.name.split(" ")[0]}` : ""}`,
          paragraphs: [
            "SEO Intelligence turns your Search Console data into a short list of what to fix first, and tells you whether each fix worked.",
            "Start by connecting Search Console. Your first Visibility Gap report shows the keywords in your top five that earn fewer clicks than they should, biggest gap first.",
            "Questions? Reply to this email and it comes straight to us.",
          ],
          button: { label: "Open SEO Intelligence", url: appUrl("/app") },
        })),
      ),
    );
  }
  return Number(row.id);
}

/** Returns the raw token for the cookie. Only its hash is stored. */
export async function createSession(
  userId: number,
  userAgent?: string | null,
  ip?: string | null,
): Promise<string> {
  const token = randomToken();
  await exec(
    `INSERT INTO sessions (id, user_id, expires_at, user_agent)
     VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ? DAY, ?)`,
    [sha256(token), userId, SESSION_DAYS, userAgent?.slice(0, 255) ?? null],
  );
  const activity = await import("./activity.server");
  await activity.logAction(userId, "signed_in");
  await activity.recordSignIn(userId, ip ?? null, userAgent ?? null);
  return token;
}

export async function userForSession(token: string | null | undefined): Promise<AppUser | null> {
  if (!token || token.length > 200) return null;
  const id = sha256(token);
  const row = await first<UserRow & { active_workspace: number | null }>(
    `SELECT u.id, u.email, u.name, u.avatar_url, u.plan, u.active_workspace,
       (g.user_id IS NOT NULL AND g.scope LIKE '%webmasters.readonly%') AS gsc
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN google_connections g ON g.user_id = u.id
     WHERE s.id = ? AND s.expires_at > UTC_TIMESTAMP()`,
    [id],
  );
  if (!row) return null;
  await exec("UPDATE sessions SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?", [id]);
  return resolveUser(row, row.active_workspace);
}

/**
 * The same user a browser session gives, for a person working in a given account
 * (their own, or one they are a member of). Null when that access has ended.
 * Used by the AI assistant connector.
 */
export async function userForPerson(personId: number, ownerId: number): Promise<AppUser | null> {
  const row = await first<UserRow>(
    `SELECT u.id, u.email, u.name, u.avatar_url, u.plan,
       (g.user_id IS NOT NULL AND g.scope LIKE '%webmasters.readonly%') AS gsc
     FROM users u LEFT JOIN google_connections g ON g.user_id = u.id WHERE u.id = ?`,
    [personId],
  );
  if (!row) return null;
  const user = await resolveUser(row, ownerId === personId ? null : ownerId);
  return user.id === ownerId ? user : null;
}

async function resolveUser(row: UserRow, workspace: number | null): Promise<AppUser> {
  const person = toUser(row);
  // Invitations are accepted by signing in with the invited Google address.
  await exec(
    "UPDATE workspace_members SET member_id = ?, accepted_at = UTC_TIMESTAMP() WHERE email = ? AND member_id IS NULL AND owner_id <> ?",
    [person.id, person.email.toLowerCase(), person.id],
  );
  const memberships = await rows<{
    id: number;
    owner_id: number;
    role: string;
    site_ids: string | null;
    owner_name: string | null;
    owner_email: string;
    owner_plan: string;
    gsc: number | null;
  }>(
    `SELECT m.id, m.owner_id, m.role, m.site_ids, o.name AS owner_name, o.email AS owner_email, o.plan AS owner_plan,
        (g.user_id IS NOT NULL AND g.scope LIKE '%webmasters.readonly%') AS gsc
       FROM workspace_members m JOIN users o ON o.id = m.owner_id
       LEFT JOIN google_connections g ON g.user_id = o.id
      WHERE m.member_id = ?`,
    [person.id],
  );
  // Seats end when the owner's plan no longer includes them.
  const live = memberships.filter((m) => hasSeats(planFor(m.owner_plan).id));
  person.workspaces = live.map((m) => ({
    ownerId: Number(m.owner_id),
    ownerName: m.owner_name || m.owner_email,
    role: m.role === "client" ? "client" : "team",
  }));
  const ctx = requestContext();
  const active = live.find((m) => Number(m.owner_id) === Number(workspace));
  if (!active) {
    if (ctx)
      ctx.actor = {
        ownerId: person.id,
        personId: person.id,
        role: "owner",
        memberId: null,
        allowedSites: null,
      };
    return person;
  }
  const role: Role = active.role === "client" ? "client" : "team";
  let allowed: number[] | null = null;
  if (role === "client") {
    try {
      allowed = (JSON.parse(active.site_ids ?? "[]") as unknown[])
        .map(Number)
        .filter(Number.isSafeInteger);
    } catch {
      allowed = [];
    }
  }
  if (ctx) {
    ctx.actor = {
      ownerId: Number(active.owner_id),
      personId: person.id,
      role,
      memberId: Number(active.id),
      allowedSites: allowed,
    };
  }
  return {
    ...person,
    id: Number(active.owner_id),
    plan: planFor(active.owner_plan).id,
    searchConsoleConnected: Boolean(active.gsc),
    role,
    workspace: {
      ownerId: Number(active.owner_id),
      ownerName: active.owner_name || active.owner_email,
      ownerEmail: active.owner_email,
    },
  };
}

export async function deleteSession(token: string | null | undefined): Promise<void> {
  if (token) await exec("DELETE FROM sessions WHERE id = ?", [sha256(token)]);
}

export async function deleteExpiredSessions(): Promise<number> {
  return (await exec("DELETE FROM sessions WHERE expires_at <= UTC_TIMESTAMP()")).affectedRows;
}

/**
 * Stores Google tokens encrypted. `purpose` picks the store: Search Console (the
 * original google_connections) or Analytics, which may be a different Google account.
 */
export async function saveGoogleConnection(
  userId: number,
  tokens: {
    accessToken: string;
    refreshToken?: string | null;
    scope: string;
    expiresIn: number;
    email?: string | null;
  },
  purpose: "gsc" | "analytics" = "gsc",
): Promise<void> {
  const table = purpose === "analytics" ? "google_analytics_connections" : "google_connections";
  await exec(
    `INSERT INTO ${table} (user_id, scope, access_token_enc, refresh_token_enc, expires_at, google_email)
     VALUES (?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? SECOND, ?)
     ON DUPLICATE KEY UPDATE scope = VALUES(scope), access_token_enc = VALUES(access_token_enc),
       refresh_token_enc = IF(google_email <=> VALUES(google_email),
         COALESCE(VALUES(refresh_token_enc), refresh_token_enc), VALUES(refresh_token_enc)),
       expires_at = VALUES(expires_at), google_email = VALUES(google_email)`,
    [
      userId,
      tokens.scope,
      encrypt(tokens.accessToken),
      tokens.refreshToken ? encrypt(tokens.refreshToken) : null,
      Math.max(60, tokens.expiresIn - 60),
      tokens.email ?? null,
    ],
  );
  await (
    await import("./activity.server")
  ).logAction(userId, purpose === "analytics" ? "ga_connected" : "gsc_connected");
  // Connected again: stored Google data is no longer due for deletion.
  const { markConnected } = await import("./google-data-purge.server");
  await markConnected(userId, purpose === "analytics" ? "ga" : "gsc");
  if (tokens.scope.includes("analytics.readonly")) await markConnected(userId, "ga");
}

/** The Google email each connection was granted by, for "Connected with ..." lines. */
export async function googleEmails(
  userId: number,
): Promise<{ searchConsole: string | null; analytics: string | null }> {
  const [g, a] = await Promise.all([
    first<{ google_email: string | null; scope: string }>(
      "SELECT google_email, scope FROM google_connections WHERE user_id = ?",
      [userId],
    ).catch(() => null),
    first<{ google_email: string | null }>(
      "SELECT google_email FROM google_analytics_connections WHERE user_id = ?",
      [userId],
    ).catch(() => null),
  ]);
  // Older connections hold Analytics on the Search Console token: same Google account.
  const shared = g?.scope.includes("analytics.readonly") ? g.google_email : null;
  return { searchConsole: g?.google_email ?? null, analytics: a ? a.google_email : shared };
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
