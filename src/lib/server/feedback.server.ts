// Feedback and suggestions from SEO Intelligence and the free on page audit
// (18 December 2026): stored, listed on the admin's Feedback tab, marked read
// or done, and deleted. No IP address is stored; each address is limited in
// memory only. Server only.
import {
  FEEDBACK_RETENTION_DAYS,
  type FeedbackInput,
  type FeedbackKind,
  type FeedbackStatus,
  type FeedbackTool,
} from "../feedback";

/** Entries one address may send in ten minutes; people send one or two. */
const PER_WINDOW = 5;
const WINDOW_MS = 10 * 60_000;
const windows = new Map<string, { start: number; count: number }>();

/** True when this address has sent too many entries lately. */
export function overFeedbackLimit(ip: string, now = Date.now()): boolean {
  if (windows.size > 20_000) windows.clear();
  const w = windows.get(ip);
  if (!w || now - w.start > WINDOW_MS) {
    windows.set(ip, { start: now, count: 1 });
    return false;
  }
  w.count += 1;
  return w.count > PER_WINDOW;
}

export async function storeFeedback(
  entry: FeedbackInput,
  userId: number | null,
): Promise<void> {
  const { background, exec } = await import("./db.server");
  await exec(
    `INSERT INTO feedback (created_at, kind, tool, area, page, message, email, user_id)
     VALUES (UTC_TIMESTAMP(), ?, ?, ?, ?, ?, ?, ?)`,
    [entry.kind, entry.tool, entry.area, entry.page, entry.message, entry.email, userId],
  );
  // Now and then, drop entries older than the retention period.
  if (Math.random() < 0.05)
    background(() =>
      exec("DELETE FROM feedback WHERE created_at < UTC_TIMESTAMP() - INTERVAL ? DAY", [
        FEEDBACK_RETENTION_DAYS,
      ]),
    );
}

export type FeedbackFilter = {
  status: "open" | "done" | "all";
  kind: FeedbackKind | "";
  tool: FeedbackTool | "";
};

export type FeedbackRow = {
  id: number;
  createdAt: string;
  kind: FeedbackKind;
  tool: FeedbackTool;
  area: string | null;
  page: string | null;
  message: string;
  status: FeedbackStatus;
  /** The address typed in the form, or the signed in person's own. */
  replyTo: string | null;
  /** Set when a signed in SEO Intelligence person sent it. */
  userId: number | null;
  userName: string | null;
  plan: string | null;
};

export type FeedbackList = {
  rows: FeedbackRow[];
  /** Totals across every entry, whatever the filter. */
  counts: { new: number; read: number; done: number };
  byKind: Record<FeedbackKind, number>;
  limit: number;
};

const LIMIT = 200;

type Row = {
  id: number;
  created_at: Date | string;
  kind: FeedbackKind;
  tool: FeedbackTool;
  area: string | null;
  page: string | null;
  message: string;
  status: FeedbackStatus;
  email: string | null;
  user_id: number | null;
  user_email: string | null;
  user_name: string | null;
  plan: string | null;
};

const iso = (d: Date | string) =>
  d instanceof Date ? d.toISOString() : new Date(`${String(d).replace(" ", "T")}Z`).toISOString();

export async function listFeedback(filter: FeedbackFilter): Promise<FeedbackList> {
  const { rows } = await import("./db.server");
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.status === "open") where.push("f.status IN ('new', 'read')");
  else if (filter.status === "done") where.push("f.status = 'done'");
  if (filter.kind) {
    where.push("f.kind = ?");
    params.push(filter.kind);
  }
  if (filter.tool) {
    where.push("f.tool = ?");
    params.push(filter.tool);
  }
  const list = await rows<Row>(
    `SELECT f.id, f.created_at, f.kind, f.tool, f.area, f.page, f.message, f.status, f.email,
            f.user_id, u.email AS user_email, u.name AS user_name, u.plan
       FROM feedback f LEFT JOIN users u ON u.id = f.user_id
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY f.created_at DESC, f.id DESC
      LIMIT ${LIMIT}`,
    params,
  );
  const statusCounts = await rows<{ status: FeedbackStatus; n: number }>(
    "SELECT status, COUNT(*) AS n FROM feedback GROUP BY status",
  );
  const kindCounts = await rows<{ kind: FeedbackKind; n: number }>(
    "SELECT kind, COUNT(*) AS n FROM feedback WHERE status IN ('new', 'read') GROUP BY kind",
  );
  const counts = { new: 0, read: 0, done: 0 };
  for (const c of statusCounts) if (c.status in counts) counts[c.status] = Number(c.n);
  const byKind: Record<FeedbackKind, number> = { feedback: 0, suggestion: 0, bug: 0 };
  for (const c of kindCounts) if (c.kind in byKind) byKind[c.kind] = Number(c.n);
  return {
    rows: list.map((r) => ({
      id: Number(r.id),
      createdAt: iso(r.created_at),
      kind: r.kind,
      tool: r.tool,
      area: r.area,
      page: r.page,
      message: r.message,
      status: r.status,
      replyTo: r.email ?? r.user_email ?? null,
      userId: r.user_id === null ? null : Number(r.user_id),
      userName: r.user_name,
      plan: r.plan,
    })),
    counts,
    byKind,
    limit: LIMIT,
  };
}

export async function setFeedbackStatus(id: number, status: FeedbackStatus): Promise<void> {
  const { exec } = await import("./db.server");
  await exec("UPDATE feedback SET status = ? WHERE id = ?", [status, id]);
}

export async function deleteFeedback(id: number): Promise<void> {
  const { exec } = await import("./db.server");
  await exec("DELETE FROM feedback WHERE id = ?", [id]);
}
