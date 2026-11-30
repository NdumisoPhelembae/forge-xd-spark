// MySQL connection for SEO Intelligence. Server only. Settings come from the
// DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASSWORD environment variables.
import { assertWriteAllowed } from "./request-context.server";
import mysql, { type Pool, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { runMigrations } from "./migrations.server";

let pool: Pool | null = null;
let ready: Promise<Pool> | null = null;
/** Work started in the background (such as a welcome email); closing waits for it. */
const pending = new Set<Promise<unknown>>();

/** Runs work in the background without blocking the caller; errors are logged. */
export function background(work: () => Promise<unknown>): void {
  const task = work()
    .catch((error: unknown) => console.error("Background work failed:", error))
    .finally(() => pending.delete(task));
  pending.add(task);
}

export function isDatabaseConfigured(): boolean {
  return ["DB_HOST", "DB_NAME", "DB_USER"].every((key) => Boolean(process.env[key]?.trim()));
}

function createPool(): Pool {
  return mysql.createPool({
    host: process.env["DB_HOST"]?.trim() ?? "127.0.0.1",
    port: Number(process.env["DB_PORT"] ?? 3306),
    database: process.env["DB_NAME"]?.trim() ?? "",
    user: process.env["DB_USER"]?.trim() ?? "",
    password: process.env["DB_PASSWORD"] ?? "",
    connectionLimit: 10,
    timezone: "Z",
    dateStrings: false,
    charset: "utf8mb4",
  });
}

/** The pool, with migrations applied once per process. */
export function db(): Promise<Pool> {
  if (!isDatabaseConfigured()) return Promise.reject(new Error("Database is not configured."));
  if (!ready) {
    pool = createPool();
    const current = pool;
    ready = runMigrations(current)
      .then(() => current)
      .catch((error: unknown) => {
        ready = null;
        throw error;
      });
  }
  return ready;
}

export async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [result] = await (await db()).query<RowDataPacket[]>(sql, params);
  return result as unknown as T[];
}

export async function first<T>(sql: string, params: unknown[] = []): Promise<T | null> {
  return (await rows<T>(sql, params))[0] ?? null;
}

export async function exec(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  assertWriteAllowed(sql);
  const [result] = await (await db()).query<ResultSetHeader>(sql, params);
  return result;
}

/** For tests: close the pool so the process can exit. */
export async function closeDatabase(): Promise<void> {
  await Promise.allSettled([...pending]);
  const current = pool;
  pool = null;
  ready = null;
  await current?.end();
}

/** Health check used by /api/health. Never throws. */
export async function databaseStatus(): Promise<{
  configured: boolean;
  connected: boolean;
  error?: string;
}> {
  if (!isDatabaseConfigured()) return { configured: false, connected: false };
  try {
    await rows("SELECT 1");
    return { configured: true, connected: true };
  } catch (error) {
    const code = (error as { code?: string }).code;
    return { configured: true, connected: false, error: code ?? "connection failed" };
  }
}
