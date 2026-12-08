// Bigger crawls, crawled gently (8 December 2026): a long crawl with a fresh
// heartbeat is never put back in the queue, utility pages are not visited, and a
// page answered with "too many requests" is tried once more. Skipped without a database.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { randomBytes } from "node:crypto";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

const database = await import("./db.server");
const accounts = await import("./accounts.server");
const sites = await import("./sites.server");
const audit = await import("./site-audit.server");

const unique = () => `${Date.now()}${Math.random().toString().slice(2, 8)}`;

async function newSite() {
  const sub = `cp${unique()}`;
  const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "C" });
  const host = `cp${unique()}.example.com`;
  const siteId = await sites.addSite(userId, "agency", `https://${host}`);
  return { userId, siteId, host };
}

describe("crawling gently", { skip: !hasDb }, () => {
  after(async () => {
    await database.closeDatabase();
  });

  it("puts back only crawls whose heartbeat went quiet", async () => {
    const { userId, siteId } = await newSite();
    const insert = (heartbeat: string) =>
      database.exec(
        `INSERT INTO site_crawls (user_id, site_id, page_limit, status, started_at, heartbeat_at)
         VALUES (?, ?, 5000, 'running', UTC_TIMESTAMP() - INTERVAL 40 MINUTE, ${heartbeat})`,
        [userId, siteId],
      );
    const working = Number((await insert("UTC_TIMESTAMP() - INTERVAL 1 MINUTE")).insertId);
    const quiet = Number((await insert("UTC_TIMESTAMP() - INTERVAL 20 MINUTE")).insertId);
    await audit.recoverCrawls();
    const status = async (id: number) =>
      (
        await database.first<{ status: string }>("SELECT status FROM site_crawls WHERE id = ?", [
          id,
        ])
      )?.status;
    assert.equal(await status(working), "running", "a long crawl still working is left alone");
    assert.equal(await status(quiet), "queued");
    await database.exec("UPDATE site_crawls SET status = 'failed' WHERE id IN (?, ?)", [
      working,
      quiet,
    ]);
  });

  it("skips utility pages and tries a page that was busy once more", async () => {
    const { userId, siteId, host } = await newSite();
    const seen: string[] = [];
    let busy = true;
    const html = (links: string) =>
      `<html><head><title>A page title that is long enough</title></head><body><h1>Hi</h1>${links}</body></html>`;
    const deps = {
      fetchOnce: async (url: string) => {
        const path = new URL(url).pathname;
        seen.push(path);
        if (path === "/robots.txt" || path === "/llms.txt")
          return {
            ok: true as const,
            status: 404,
            location: null,
            contentType: "text/html",
            body: "",
          };
        if (path === "/busy/" && busy) {
          busy = false;
          return {
            ok: true as const,
            status: 429,
            location: null,
            contentType: "text/html",
            body: "",
          };
        }
        return {
          ok: true as const,
          status: 200,
          location: null,
          contentType: "text/html",
          body:
            path === "/"
              ? html(
                  `<a href="https://${host}/busy/">b</a><a href="https://${host}/cart/">c</a><a href="https://${host}/my-account/">m</a><a href="https://${host}/about/">a</a>`,
                )
              : html(""),
        };
      },
      fetchPage: async () => ({ ok: false as const, error: "none" }),
      fetch: (async () => new Response("{}", { status: 500 })) as typeof fetch,
    };
    const crawl = await database.exec(
      "INSERT INTO site_crawls (user_id, site_id, page_limit, status, started_at) VALUES (?, ?, 50, 'running', UTC_TIMESTAMP())",
      [userId, siteId],
    );
    await audit.crawlSite(Number(crawl.insertId), deps as never);
    assert.ok(
      !seen.includes("/cart/") && !seen.includes("/my-account/"),
      "utility pages are not visited",
    );
    assert.equal(seen.filter((p) => p === "/busy/").length, 2, "tried once more after 429");
    const row = await database.first<{ status: string; result: string }>(
      "SELECT status, result FROM site_crawls WHERE id = ?",
      [crawl.insertId],
    );
    assert.equal(row?.status, "done");
    const summary = JSON.parse(row!.result).summary;
    assert.equal(summary.slowed, true, "the audit says the site answered slowly");
    assert.equal(summary.pagesCrawled, 3);
  });
});
