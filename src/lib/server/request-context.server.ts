// Per request context for SEO Intelligence, set up in src/server.ts around
// every request. It tells the rest of the server who is acting: the account
// owner, or a team member or client working in someone else's account.
// Server only.
import { AsyncLocalStorage } from "node:async_hooks";

export type Role = "owner" | "team" | "client";

export type Actor = {
  /** The account whose data is being worked on. */
  ownerId: number;
  /** The person signed in. Same as ownerId for the owner. */
  personId: number;
  role: Role;
  /** Membership row, for team members and clients. */
  memberId: number | null;
  /** Clients only see these sites. */
  allowedSites: number[] | null;
};

export type RequestContext = {
  method: string;
  actor: Actor | null;
  /**
   * Site chosen for this request only (the AI assistant connector names a site per
   * question), so it never changes the site open in the app.
   */
  siteId?: number | null;
};

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithRequest<T>(request: Request, task: () => T): T {
  return storage.run({ method: request.method.toUpperCase(), actor: null }, task);
}

export function requestContext(): RequestContext | undefined {
  return storage.getStore();
}

/** The member acting in this account, when the request is a team member's or client's. */
export function memberActor(ownerId: number): Actor | null {
  const actor = storage.getStore()?.actor;
  return actor && actor.role !== "owner" && actor.ownerId === ownerId ? actor : null;
}

export class ReadOnlyError extends Error {
  constructor() {
    super("You have view only access to this account. Ask the account owner to make changes.");
    this.name = "ReadOnlyError";
  }
}

// Tables a view only client may still write to during a change request
// (signing out, choosing which site to view, refreshed Google tokens).
const CLIENT_WRITABLE =
  /^\s*(insert\s+(ignore\s+)?into|update|delete\s+from)\s+`?(sessions|workspace_members|google_connections|user_activity)\b/i;

/**
 * Clients have view only access: on a change request (POST and the like) any
 * write outside a few tables is refused. Reads with side effects on GET pages
 * still work.
 */
export function assertWriteAllowed(sql: string): void {
  const ctx = storage.getStore();
  if (!ctx || ctx.actor?.role !== "client" || ctx.method === "GET" || ctx.method === "HEAD") return;
  if (!/^\s*(insert|update|delete|replace|alter|create|drop)\b/i.test(sql)) return;
  if (CLIENT_WRITABLE.test(sql) || /^\s*update\s+users\s+set\s+active_workspace\b/i.test(sql))
    return;
  throw new ReadOnlyError();
}

export const READ_ONLY_MESSAGE =
  "You have view only access to this account. Ask the account owner to make changes.";

export function isReadOnly(error: unknown): boolean {
  return error instanceof Error && error.name === "ReadOnlyError";
}
