// Nightly database backups. The app dumps every table to a gzipped SQL file,
// keeps the last 14 on the server, and uploads an encrypted copy to S3
// compatible storage (Cloudflare R2, Backblaze B2, Wasabi and the like) when
// the BACKUP_S3_* settings are present. Encryption uses APP_ENCRYPTION_KEY, so
// keep that key somewhere safe outside the server too. Server only.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import mysql from "mysql2";
import { db, exec, first } from "./db.server";
import { encryptionKey } from "./crypto.server";

export const KEEP_LOCAL = 14;
/** Most text in one INSERT of a backup, so a restore never exceeds max_allowed_packet. */
const BATCH_BYTES = 1_000_000;
const MAGIC = Buffer.from("FXDB1");

export function backupDir(): string {
  return process.env["BACKUP_DIR"]?.trim() || join(homedir(), "forgexd-db-backups");
}

type S3 = { endpoint: string; bucket: string; region: string; keyId: string; secret: string };

export function s3Settings(): S3 | null {
  const e = (k: string) => process.env[k]?.trim() ?? "";
  const s = {
    endpoint: e("BACKUP_S3_ENDPOINT").replace(/\/+$/, ""),
    bucket: e("BACKUP_S3_BUCKET"),
    region: e("BACKUP_S3_REGION") || "auto",
    keyId: e("BACKUP_S3_ACCESS_KEY_ID"),
    secret: e("BACKUP_S3_SECRET_ACCESS_KEY"),
  };
  return s.endpoint && s.bucket && s.keyId && s.secret ? s : null;
}

/**
 * One value as SQL. JSON columns come back from the driver as objects, so they
 * are written as JSON text; dates are written in UTC; buffers as hex.
 */
export function sqlValue(value: unknown): string {
  if (
    value !== null &&
    typeof value === "object" &&
    !(value instanceof Date) &&
    !Buffer.isBuffer(value)
  )
    return mysql.escape(JSON.stringify(value));
  return mysql.escape(value as never, false, "Z");
}

/** Writes every table (structure and rows) as SQL to a gzipped file. */
export async function dumpDatabase(file: string): Promise<{ tables: number; rows: number }> {
  const pool = await db();
  const conn = await pool.getConnection();
  const gzip = createGzip({ level: 6 });
  const out = createWriteStream(file, { mode: 0o600 });
  const done = pipeline(gzip, out);
  const write = (text: string) =>
    new Promise<void>((resolve) => (gzip.write(text) ? resolve() : gzip.once("drain", resolve)));
  let tables = 0;
  let total = 0;
  try {
    await write(
      `-- ForgeXD SEO Intelligence database backup, ${new Date().toISOString()}\n` +
        "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\nSET time_zone = '+00:00';\n\n",
    );
    const [list] = await conn.query<mysql.RowDataPacket[]>(
      "SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'",
    );
    for (const row of list) {
      const table = String(Object.values(row)[0]);
      const [created] = await conn.query<mysql.RowDataPacket[]>(`SHOW CREATE TABLE \`${table}\``);
      await write(`DROP TABLE IF EXISTS \`${table}\`;\n${String(created[0]!["Create Table"])};\n`);
      // Rows are streamed, so a large table never sits in memory at once.
      // The promise connection wraps a callback connection, whose queries can stream.
      const core = conn.connection as unknown as {
        query(sql: string): { stream(): AsyncIterable<Record<string, unknown>> };
      };
      const stream = core.query(`SELECT * FROM \`${table}\``).stream();
      let batch: string[] = [];
      let batchBytes = 0;
      const flush = async () => {
        if (!batch.length) return;
        await write(`INSERT INTO \`${table}\` VALUES ${batch.join(",\n")};\n`);
        batch = [];
        batchBytes = 0;
      };
      for await (const record of stream) {
        const values = `(${Object.values(record).map(sqlValue).join(",")})`;
        // Each INSERT stays well under the database's packet limit when restored,
        // even with large rows such as a 5,000 page audit (8 December 2026).
        if (batch.length && batchBytes + values.length > BATCH_BYTES) await flush();
        batch.push(values);
        batchBytes += values.length;
        total += 1;
        if (batch.length >= 500) await flush();
      }
      await flush();
      await write("\n");
      tables += 1;
    }
    await write("SET FOREIGN_KEY_CHECKS = 1;\n");
  } finally {
    conn.release();
    gzip.end();
  }
  await done;
  return { tables, rows: total };
}

/** Seals a file with AES-256-GCM: "FXDB1", a 12 byte IV, the ciphertext, then the 16 byte tag. */
export async function encryptFile(input: string, output: string): Promise<void> {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const out = createWriteStream(output, { mode: 0o600 });
  out.write(Buffer.concat([MAGIC, iv]));
  await pipeline(createReadStream(input), cipher, out, { end: false });
  await new Promise<void>((resolve, reject) =>
    out.end(cipher.getAuthTag(), (error?: Error | null) => (error ? reject(error) : resolve())),
  );
}

/** Opens a sealed backup again (for restores): returns the gzipped SQL. */
export function decryptBackup(sealed: Buffer, key = encryptionKey()): Buffer {
  if (!sealed.subarray(0, MAGIC.length).equals(MAGIC))
    throw new Error("Not a ForgeXD backup file.");
  const iv = sealed.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = sealed.subarray(sealed.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(sealed.subarray(MAGIC.length + 12, sealed.length - 16)),
    decipher.final(),
  ]);
}

const hash = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const hmac = (key: Buffer | string, data: string) =>
  createHmac("sha256", key).update(data).digest();

/** Uploads one object with an AWS Signature Version 4 PUT (path style). */
export async function putObject(
  s3: S3,
  key: string,
  body: Buffer,
  f: typeof fetch = fetch,
  now = new Date(),
): Promise<void> {
  const url = new URL(
    `${s3.endpoint}/${s3.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`,
  );
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const payload = hash(body);
  const headers: Record<string, string> = {
    "content-length": String(body.length),
    "content-type": "application/octet-stream",
    host: url.host,
    "x-amz-content-sha256": payload,
    "x-amz-date": amzDate,
  };
  const signed = Object.keys(headers).sort();
  // Canonical request: each header line ends with a newline, so a blank line follows them.
  const request = [
    "PUT",
    url.pathname,
    "",
    signed.map((h) => `${h}:${headers[h]}`).join("\n") + "\n",
    signed.join(";"),
    payload,
  ].join("\n");
  const scope = `${day}/${s3.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, hash(request)].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${s3.secret}`, day), s3.region), "s3"),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey).update(toSign).digest("hex");
  const res = await f(url.href, {
    method: "PUT",
    headers: {
      "content-type": headers["content-type"]!,
      "x-amz-content-sha256": payload,
      "x-amz-date": amzDate,
      authorization: `AWS4-HMAC-SHA256 Credential=${s3.keyId}/${scope}, SignedHeaders=${signed.join(";")}, Signature=${signature}`,
    },
    body: new Uint8Array(body),
  });
  if (!res.ok)
    throw new Error(`Off site upload failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}

/** Keeps the newest KEEP_LOCAL backups on the server. */
async function prune(dir: string): Promise<void> {
  const files = (await readdir(dir)).filter((f) => /^forgexd-.*\.sql\.gz$/.test(f)).sort();
  for (const old of files.slice(0, Math.max(0, files.length - KEEP_LOCAL)))
    await rm(join(dir, old), { force: true });
}

export type BackupResult = {
  file: string;
  bytes: number;
  tables: number;
  rows: number;
  offsite: boolean;
};

/** One full backup: dump, keep locally, and copy off site when storage is set up. */
export async function runBackup(f: typeof fetch = fetch): Promise<BackupResult> {
  const started = new Date();
  const { insertId } = await exec("INSERT INTO db_backups (started_at) VALUES (UTC_TIMESTAMP())");
  try {
    const dir = backupDir();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeRestoreNote();
    const name = `forgexd-${started.toISOString().replace(/[:.]/g, "-")}.sql.gz`;
    const file = join(dir, name);
    const counts = await dumpDatabase(file);
    const bytes = (await stat(file)).size;
    let offsite = false;
    const s3 = s3Settings();
    if (s3) {
      const sealed = `${file}.enc`;
      await encryptFile(file, sealed);
      await putObject(s3, `db/${name}.enc`, await readFile(sealed), f);
      await rm(sealed, { force: true });
      offsite = true;
    }
    await prune(dir);
    await exec(
      "UPDATE db_backups SET finished_at = UTC_TIMESTAMP(), file = ?, bytes = ?, tables_count = ?, rows_count = ?, offsite = ? WHERE id = ?",
      [name, bytes, counts.tables, counts.rows, offsite ? 1 : 0, insertId],
    );
    return { file, bytes, ...counts, offsite };
  } catch (error) {
    await exec("UPDATE db_backups SET finished_at = UTC_TIMESTAMP(), error = ? WHERE id = ?", [
      String(error instanceof Error ? error.message : error).slice(0, 500),
      insertId,
    ]).catch(() => undefined);
    throw error;
  }
}

/** The last good backup, for the health check and alerts. */
export async function lastBackup(): Promise<{ at: string; offsite: boolean } | null> {
  const row = await first<{ finished_at: Date | string; offsite: number }>(
    "SELECT finished_at, offsite FROM db_backups WHERE error IS NULL AND finished_at IS NOT NULL ORDER BY id DESC LIMIT 1",
  );
  return row
    ? { at: new Date(row.finished_at).toISOString(), offsite: Boolean(row.offsite) }
    : null;
}

/** Hourly from the scheduler: backs up once a night, from 00:00 UTC (02:00 in South Africa). */
export async function nightlyBackup(now = new Date()): Promise<BackupResult | null> {
  const last = await first<{ started_at: Date | string }>(
    "SELECT started_at FROM db_backups ORDER BY id DESC LIMIT 1",
  );
  const since = last ? now.getTime() - new Date(last.started_at).getTime() : Infinity;
  // Due after 00:00 UTC once a day; a missed night is caught up at the next hourly run.
  if (since < 20 * 3_600_000) return null;
  if (now.getUTCHours() > 6 && since < 30 * 3_600_000) return null;
  return runBackup();
}

/** Writes a note next to the backups saying how to restore, once. */
export async function writeRestoreNote(): Promise<void> {
  const note = join(backupDir(), "HOW-TO-RESTORE.txt");
  await mkdir(backupDir(), { recursive: true, mode: 0o700 });
  await writeFile(
    note,
    [
      "ForgeXD SEO Intelligence database backups",
      "",
      "Files here are gzipped SQL: gunzip -c forgexd-<date>.sql.gz | mysql -u <user> -p <database>",
      "Off site copies end in .enc and are sealed with APP_ENCRYPTION_KEY.",
      "Open one with: npx tsx scripts/decrypt-backup.ts <file.enc> > backup.sql.gz",
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
}
