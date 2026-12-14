// The app's usage counts route: it always answers 204, keeps only clean rows
// and never needs the database for a bad request.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleAppEventsApi, overLimit, type AppEventsDeps } from "./app-events-route.server";
import type { AppEventRow } from "../app-events";

const body = {
  install: "c".repeat(32),
  session: "d".repeat(32),
  platform: "android",
  events: [{ name: "audit_run", props: { source: "paste", band: "great", score: 91 } }],
};

function deps(ready = true) {
  const stored: AppEventRow[][] = [];
  const d: AppEventsDeps = {
    databaseReady: () => ready,
    store: async (rows) => {
      stored.push(rows);
    },
    prune: async () => {},
  };
  return { d, stored };
}

const post = (data: unknown, ip: string) =>
  new Request("https://forgexd.studio/api/app-events", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: typeof data === "string" ? data : JSON.stringify(data),
  });

describe("handleAppEventsApi", () => {
  it("answers 405 to anything but POST, so the app can tell the route is live", async () => {
    const res = await handleAppEventsApi(new Request("https://forgexd.studio/api/app-events"));
    assert.equal(res.status, 405);
  });

  it("stores a clean batch and answers 204", async () => {
    const { d, stored } = deps();
    const res = await handleAppEventsApi(post(body, "10.0.0.1"), d);
    assert.equal(res.status, 204);
    assert.equal(stored.length, 1);
    assert.equal(stored[0]![0]!.source, "paste");
  });

  it("answers 204 and stores nothing for broken or unknown data", async () => {
    const { d, stored } = deps();
    assert.equal((await handleAppEventsApi(post("{not json", "10.0.0.2"), d)).status, 204);
    assert.equal((await handleAppEventsApi(post({ events: [] }, "10.0.0.2"), d)).status, 204);
    assert.equal(stored.length, 0);
  });

  it("stores nothing when the database is not set up", async () => {
    const { d, stored } = deps(false);
    assert.equal((await handleAppEventsApi(post(body, "10.0.0.3"), d)).status, 204);
    assert.equal(stored.length, 0);
  });

  it("limits one address to 30 requests a minute", () => {
    const start = 1_000_000;
    for (let i = 0; i < 30; i++) assert.equal(overLimit("10.9.9.9", start + i), false);
    assert.equal(overLimit("10.9.9.9", start + 31), true);
    assert.equal(overLimit("10.9.9.9", start + 61_000), false);
  });
});
