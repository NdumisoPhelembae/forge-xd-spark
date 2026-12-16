// The app's crash reports route: it always answers 204, keeps only clean rows
// and never needs the database for a bad request.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AppCrashRow } from "../app-crashes";
import {
  handleAppCrashesApi,
  overCrashLimit,
  type AppCrashesDeps,
} from "./app-crashes-route.server";

const body = {
  install: "c".repeat(32),
  session: "d".repeat(32),
  platform: "android",
  reports: [
    {
      id: "e".repeat(32),
      t: Date.now(),
      kind: "error",
      screen: "/",
      name: "Error",
      message: "boom",
      stack: "at run (index.android.bundle:1:1)",
    },
  ],
};

function deps(ready = true) {
  const stored: AppCrashRow[][] = [];
  const d: AppCrashesDeps = {
    databaseReady: () => ready,
    store: async (rows) => {
      stored.push(rows);
    },
    prune: async () => {},
  };
  return { d, stored };
}

const post = (data: unknown, ip: string) =>
  new Request("https://forgexd.studio/api/app-crashes", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: typeof data === "string" ? data : JSON.stringify(data),
  });

describe("handleAppCrashesApi", () => {
  it("answers 405 to anything but POST", async () => {
    const res = await handleAppCrashesApi(new Request("https://forgexd.studio/api/app-crashes"));
    assert.equal(res.status, 405);
  });

  it("stores a clean batch and answers 204", async () => {
    const { d, stored } = deps();
    assert.equal((await handleAppCrashesApi(post(body, "10.1.0.1"), d)).status, 204);
    assert.equal(stored[0]![0]!.message, "boom");
  });

  it("answers 204 and stores nothing for broken data or no database", async () => {
    const { d, stored } = deps();
    assert.equal((await handleAppCrashesApi(post("{bad", "10.1.0.2"), d)).status, 204);
    assert.equal((await handleAppCrashesApi(post({ reports: [] }, "10.1.0.2"), d)).status, 204);
    const off = deps(false);
    assert.equal((await handleAppCrashesApi(post(body, "10.1.0.3"), off.d)).status, 204);
    assert.equal(stored.length + off.stored.length, 0);
  });

  it("limits one address to 10 requests a minute", () => {
    const start = 2_000_000;
    for (let i = 0; i < 10; i++) assert.equal(overCrashLimit("10.8.8.8", start + i), false);
    assert.equal(overCrashLimit("10.8.8.8", start + 11), true);
  });
});
