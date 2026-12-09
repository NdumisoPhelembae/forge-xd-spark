// Tests for operations: nightly backups (dump, encrypted off site copy and a
// real restore), deduplicated alerts, user emails with opt out, and the email
// settings page. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");
process.env["BACKUP_DIR"] = await mkdtemp(join(tmpdir(), "fxdb-"));
// The test database keeps every email logged, so lift the daily cap for these tests.
process.env["MAIL_DAILY_LIMIT"] = "1000000";

const database = await import("./db.server");
const backup = await import("./backup.server");
const mail = await import("./mail.server");
const accounts = await import("./accounts.server");

type Sent = { to: string; subject: string; text: string; html: string };
const sent: Sent[] = [];
mail.setSendHook(async (m) => {
  sent.push(m);
});
const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;
const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 50 && !check(); i++) await new Promise((r) => setTimeout(r, 20));
};

describe("operations", { skip: !hasDb }, () => {
  after(async () => {
    mail.setSendHook(null);
    await database.closeDatabase();
  });

  it("backs up every table, seals the off site copy, and restores", async () => {
    Object.assign(process.env, {
      BACKUP_S3_ENDPOINT: "https://acct.r2.example.com",
      BACKUP_S3_BUCKET: "forgexd-backups",
      BACKUP_S3_ACCESS_KEY_ID: "id",
      BACKUP_S3_SECRET_ACCESS_KEY: "secret",
    });
    const uploads: Array<{ url: string; body: Buffer; auth: string }> = [];
    const deleted: string[] = [];
    // Seven earlier backups already in storage: only the newest five may stay.
    const stored = Array.from(
      { length: 7 },
      (_, i) => `db/forgexd-2026-12-0${i + 1}T00-00-00-000Z.sql.gz.enc`,
    );
    const fake = (async (url: string, init: RequestInit) => {
      if (init.method === "GET") {
        assert.match(url, /\/forgexd-backups\?list-type=2&prefix=db%2F$/);
        const keys = [
          ...stored,
          ...uploads.map((u) =>
            decodeURIComponent(new URL(u.url).pathname.split("/forgexd-backups/")[1]!),
          ),
        ];
        return new Response(
          `<ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join("")}</ListBucketResult>`,
          { status: 200 },
        );
      }
      if (init.method === "DELETE") {
        deleted.push(decodeURIComponent(new URL(url).pathname.split("/forgexd-backups/")[1]!));
        return new Response(null, { status: 204 });
      }
      uploads.push({
        url,
        body: Buffer.from(init.body as Uint8Array),
        auth: String((init.headers as Record<string, string>)["authorization"]),
      });
      return new Response("", { status: 200 });
    }) as typeof fetch;

    const result = await backup.runBackup(fake);
    assert.ok(result.tables > 10);
    assert.equal(result.offsite, true);
    const files = await readdir(process.env["BACKUP_DIR"]!);
    assert.equal(files.filter((f) => f.endsWith(".sql.gz")).length, 1);
    assert.equal(files.filter((f) => f.endsWith(".enc")).length, 0);

    const local = await readFile(result.file);
    const sql = gunzipSync(local).toString("utf8");
    assert.match(sql, /CREATE TABLE `users`/);
    assert.match(sql, /INSERT INTO `users` VALUES/);

    // The off site copy is sealed and opens back to exactly the local file.
    assert.equal(uploads.length, 1);
    assert.match(
      uploads[0]!.url,
      /^https:\/\/acct\.r2\.example\.com\/forgexd-backups\/db\/forgexd-.*\.sql\.gz\.enc$/,
    );
    assert.match(uploads[0]!.auth, /^AWS4-HMAC-SHA256 Credential=id\//);
    assert.ok(!uploads[0]!.body.includes(Buffer.from("CREATE TABLE")));
    assert.deepEqual(backup.decryptBackup(uploads[0]!.body), local);
    // Eight in storage after the upload: the three oldest go, the new one stays.
    assert.deepEqual(deleted, stored.slice(0, 3));

    const last = await backup.lastBackup();
    assert.equal(last?.offsite, true);
    // Already backed up tonight, so the hourly check does nothing.
    assert.equal(await backup.nightlyBackup(), null);

    // A real restore into a scratch database, when this test database allows one.
    const mysql = (await import("mysql2/promise")).default;
    const conn = await mysql
      .createConnection({
        host: process.env["DB_HOST"] ?? "127.0.0.1",
        user: process.env["DB_USER"] ?? "",
        password: process.env["DB_PASSWORD"] ?? "",
        database: "forgexd_restore_test",
        multipleStatements: true,
        timezone: "Z",
      })
      .catch(() => null);
    if (conn) {
      await conn.query(sql);
      const [[restored]] = (await conn.query("SELECT COUNT(*) AS n FROM users")) as unknown as [
        Array<{ n: number }>,
      ];
      const [live] = await database.rows<{ n: number }>("SELECT COUNT(*) AS n FROM users");
      assert.ok(Number(restored!.n) > 0);
      assert.ok(Number(restored!.n) <= Number(live!.n));
      await conn.end();
    }
    for (const k of [
      "BACKUP_S3_ENDPOINT",
      "BACKUP_S3_BUCKET",
      "BACKUP_S3_ACCESS_KEY_ID",
      "BACKUP_S3_SECRET_ACCESS_KEY",
    ])
      delete process.env[k];
  });

  it("emails each problem once every 6 hours at most", async () => {
    const key = `test_${unique()}`;
    sent.length = 0;
    await mail.alert(key, "Something broke", new Error("boom"));
    await mail.alert(key, "Something broke", new Error("boom again"));
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.to, mail.alertAddress());
    assert.match(sent[0]!.subject, /Something broke/);
    assert.match(sent[0]!.text, /boom/);
    // Six hours later it is sent again, with the count of repeats.
    await database.exec(
      "UPDATE ops_alerts SET last_sent_at = UTC_TIMESTAMP() - INTERVAL 7 HOUR WHERE alert_key = ?",
      [key],
    );
    await mail.alert(key, "Something broke", "third");
    assert.equal(sent.length, 2);
    assert.match(sent[1]!.text, /1 more time/);
  });

  it("welcomes new users once and respects the notification opt out", async () => {
    sent.length = 0;
    const sub = `mail${unique()}`;
    const email = `${sub}@example.com`;
    const userId = await accounts.upsertGoogleUser({ sub, email, name: "Thandi Mokoena" });
    await waitFor(() => sent.some((m) => m.to === email));
    const welcome = sent.filter((m) => m.to === email);
    assert.equal(welcome.length, 1);
    assert.match(welcome[0]!.text, /Welcome, Thandi/);
    // Signing in again sends nothing.
    await accounts.upsertGoogleUser({ sub, email, name: "Thandi Mokoena" });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(sent.filter((m) => m.to === email).length, 1);

    const build = () => ({ subject: "Result", heading: "Result", paragraphs: ["ok"] });
    assert.equal(await mail.emailUser(userId, "ctr_result", "1", build), true);
    assert.equal(await mail.emailUser(userId, "ctr_result", "1", build), false); // once per test
    assert.match(sent.at(-1)!.text, /app\/email\/unsubscribe\?token=/);

    // The settings page: a link click asks first; the button turns emails off.
    const token = mail.unsubscribeToken(userId);
    assert.equal(mail.userFromUnsubscribeToken(token), userId);
    assert.equal(mail.userFromUnsubscribeToken(`${userId}.forged`), null);
    const { handleAppRoute } = await import("./app-routes.server");
    const page = await handleAppRoute(
      new Request(
        `https://forgexd.studio/app/email/unsubscribe?token=${encodeURIComponent(token)}`,
      ),
    );
    assert.match(await page!.text(), /Turn off notification emails\?/);
    const on = await database.first<{ e: number }>(
      "SELECT email_notifications AS e FROM users WHERE id = ?",
      [userId],
    );
    assert.equal(Number(on!.e), 1);
    const body = new URLSearchParams({ token, on: "0" });
    const done = await handleAppRoute(
      new Request("https://forgexd.studio/app/email/unsubscribe", { method: "POST", body }),
    );
    assert.match(await done!.text(), /Emails turned off/);
    assert.equal(await mail.emailUser(userId, "crawl_done", "9", build), false);
  });
});

describe("weekly digest", { skip: !hasDb }, () => {
  after(async () => {
    mail.setSendHook(null);
    await database.closeDatabase();
  });

  it("reports what Search Console does not, once a week, and skips quiet accounts", async () => {
    // The first group put the real sender back; capture again, with room under the daily cap.
    mail.setSendHook(async (m) => {
      sent.push(m);
    });
    const digest = await import("./digest.server");
    const reports = await import("./reports.server");
    assert.equal(digest.isoWeek(new Date("2026-11-30T12:00:00Z")), "2026-W49");
    assert.equal(digest.isoWeek(new Date("2027-01-01T12:00:00Z")), "2026-W53");

    const sub = `digest${unique()}`;
    const email = `${sub}@example.com`;
    const userId = await accounts.upsertGoogleUser({ sub, email, name: "Digest Test" });
    const host = `digest${unique()}.example.com`;
    await reports.saveGapReport(userId, "pro", {
      siteUrl: host,
      settings: { brandTerms: "", cpc: 2, months: 1 },
      rows: [
        { query: "seo audit tool", clicks: 20, impressions: 1000, ctr: 0.02, position: 2.4 },
        { query: "seo agency", clicks: 25, impressions: 1000, ctr: 0.025, position: 4.2 },
      ],
    });
    const lines = (await digest.buildDigest(userId, "pro"))!;
    assert.equal(lines[0], `## ${host}`);
    assert.match(
      lines[1]!,
      /Missed clicks: 185 a month, worth \$370 a month in Google Ads\. 2 keywords to fix\./,
    );
    assert.match(
      lines[2]!,
      /Biggest gap: "seo audit tool" at position 2\.4, missing about 130 clicks a month\./,
    );

    // An account with no sites gets nothing.
    const quiet = await accounts.upsertGoogleUser({
      sub: `q${sub}`,
      email: `q${email}`,
      name: "Quiet",
    });
    assert.equal(await digest.buildDigest(quiet, "free"), null);

    // Monday 06:00 in South Africa: sent once; a second run the same week sends nothing more.
    const monday = new Date("2030-01-07T05:00:00Z");
    sent.length = 0;
    await digest.sendDigests(monday, 100000);
    assert.equal(sent.filter((m) => m.to === email).length, 1);
    const mine = sent.find((m) => m.to === email)!;
    assert.match(mine.html, /seo audit tool/);
    assert.match(mine.text, /Turn these emails off/);
    await digest.sendDigests(monday, 100000);
    assert.equal(sent.filter((m) => m.to === email).length, 1);
    // Not on a Thursday.
    assert.equal(await digest.sendDigests(new Date("2030-01-10T05:00:00Z")), 0);
  });
});
