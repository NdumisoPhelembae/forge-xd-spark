// Team and client seats (Agency). Team members work in the owner's account
// with full access to the tools; clients have view only access to the sites
// the owner shares with them. Billing and the Search Console connection stay
// with the owner. Invitations are accepted by signing in with the invited
// Google address. Server only.
import { exec, first, rows } from "./db.server";
import { planFor, type PlanId } from "../plans";
import type { AppUser } from "./accounts.server";

export class TeamError extends Error {}

export type Member = {
  id: number;
  email: string;
  name: string | null;
  role: "team" | "client";
  siteIds: number[];
  accepted: boolean;
  invitedAt: string;
};

export type TeamState = {
  available: boolean;
  teamSeats: number; // people besides the owner
  clientSeats: number;
  members: Member[];
  sites: Array<{ id: number; url: string }>;
};

/** Client view is paused until the client report is planned (30 November 2026). */
const CLIENT_VIEW_PAUSED: boolean = true;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ownerOnly(user: AppUser): void {
  if (user.role !== "owner") throw new TeamError("Only the account owner can manage the team.");
}

/** Team seats include the owner, so Agency's 3 seats are the owner plus 2 people. */
export function seatsFor(plan: PlanId) {
  const l = planFor(plan).limits;
  return { team: Math.max(0, l.teamSeats - 1), clients: l.clientSeats };
}

export async function teamState(user: AppUser): Promise<TeamState> {
  const seats = seatsFor(user.plan);
  const available = user.role === "owner" && (seats.team > 0 || seats.clients > 0);
  if (!available) return { available, teamSeats: 0, clientSeats: 0, members: [], sites: [] };
  const list = await rows<{
    id: number;
    email: string;
    name: string | null;
    role: string;
    site_ids: string | null;
    accepted_at: Date | string | null;
    created_at: Date | string;
  }>(
    `SELECT m.id, m.email, u.name, m.role, m.site_ids, m.accepted_at, m.created_at
       FROM workspace_members m LEFT JOIN users u ON u.id = m.member_id
      WHERE m.owner_id = ? ORDER BY m.role DESC, m.id`,
    [user.id],
  );
  const sites = await rows<{ id: number; url: string }>(
    "SELECT id, url FROM sites WHERE user_id = ? ORDER BY id",
    [user.id],
  );
  return {
    available,
    teamSeats: seats.team,
    clientSeats: seats.clients,
    sites: sites.map((s) => ({ id: Number(s.id), url: s.url })),
    members: list.map((m) => ({
      id: Number(m.id),
      email: m.email,
      name: m.name,
      role: m.role === "client" ? "client" : "team",
      siteIds: (() => {
        try {
          return (JSON.parse(m.site_ids ?? "[]") as unknown[]).map(Number);
        } catch {
          return [];
        }
      })(),
      accepted: Boolean(m.accepted_at),
      invitedAt: new Date(m.created_at).toISOString(),
    })),
  };
}

async function cleanSites(ownerId: number, input: unknown): Promise<number[]> {
  const owned = new Set(
    (await rows<{ id: number }>("SELECT id FROM sites WHERE user_id = ?", [ownerId])).map((r) =>
      Number(r.id),
    ),
  );
  return [...new Set((Array.isArray(input) ? input : []).map(Number))].filter((id) =>
    owned.has(id),
  );
}

export async function invite(
  user: AppUser,
  input: { email: unknown; role: unknown; siteIds: unknown },
): Promise<void> {
  ownerOnly(user);
  const email =
    typeof input.email === "string" ? input.email.trim().toLowerCase().slice(0, 255) : "";
  if (!EMAIL.test(email)) throw new TeamError("Enter the Google email address they sign in with.");
  if (email === user.email.toLowerCase()) throw new TeamError("That is your own address.");
  const role = input.role === "client" ? "client" : "team";
  if (role === "client" && CLIENT_VIEW_PAUSED) {
    throw new TeamError("Client access is paused while the client report is being planned.");
  }
  const seats = seatsFor(user.plan);
  const used = Number(
    (
      await first<{ n: number }>(
        "SELECT COUNT(*) AS n FROM workspace_members WHERE owner_id = ? AND role = ?",
        [user.id, role],
      )
    )?.n ?? 0,
  );
  const limit = role === "client" ? seats.clients : seats.team;
  if (used >= limit) {
    throw new TeamError(
      limit === 0
        ? "Team and client seats are on Agency."
        : `All ${limit} ${role === "client" ? "client" : "team"} seats are in use. Remove someone to add another.`,
    );
  }
  const siteIds = role === "client" ? await cleanSites(user.id, input.siteIds) : [];
  if (role === "client" && !siteIds.length)
    throw new TeamError("Choose at least one site the client can see.");
  const existing = await first(
    "SELECT id FROM workspace_members WHERE owner_id = ? AND email = ?",
    [user.id, email],
  );
  if (existing) throw new TeamError("That address is already on your team.");
  const person = await first<{ id: number }>("SELECT id FROM users WHERE email = ?", [email]);
  await exec(
    `INSERT INTO workspace_members (owner_id, member_id, email, role, site_ids, accepted_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      user.id,
      person ? Number(person.id) : null,
      email,
      role,
      JSON.stringify(siteIds),
      person ? new Date() : null,
    ],
  );
}

export async function updateClientSites(
  user: AppUser,
  memberId: number,
  siteIds: unknown,
): Promise<void> {
  ownerOnly(user);
  const clean = await cleanSites(user.id, siteIds);
  if (!clean.length) throw new TeamError("Choose at least one site the client can see.");
  const result = await exec(
    "UPDATE workspace_members SET site_ids = ? WHERE id = ? AND owner_id = ? AND role = 'client'",
    [JSON.stringify(clean), memberId, user.id],
  );
  if (!result.affectedRows) throw new TeamError("That client was not found.");
}

export async function removeMember(user: AppUser, memberId: number): Promise<void> {
  ownerOnly(user);
  const row = await first<{ member_id: number | null }>(
    "SELECT member_id FROM workspace_members WHERE id = ? AND owner_id = ?",
    [memberId, user.id],
  );
  if (!row) throw new TeamError("That person was not found.");
  await exec("DELETE FROM workspace_members WHERE id = ?", [memberId]);
  if (row.member_id) {
    // Send them back to their own account.
    await exec("UPDATE users SET active_workspace = NULL WHERE id = ? AND active_workspace = ?", [
      row.member_id,
      user.id,
    ]);
  }
}

/** Switches which account the person works in: their own (null) or one they are a member of. */
export async function switchWorkspace(user: AppUser, ownerId: number | null): Promise<void> {
  if (ownerId !== null && !user.workspaces.some((w) => w.ownerId === ownerId)) {
    throw new TeamError("You are not a member of that account.");
  }
  await exec("UPDATE users SET active_workspace = ? WHERE id = ?", [ownerId, user.personId]);
}
