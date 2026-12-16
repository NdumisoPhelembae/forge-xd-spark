// Crash reports from the app: only clean, known fields are kept, and the same
// error from different phones and builds groups together.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanCrashBatch, crashFingerprint, scrubCrashText } from "./app-crashes";

const now = new Date("2026-12-16T22:00:00Z");
const report = (extra: Record<string, unknown> = {}) => ({
  id: "e".repeat(32),
  t: now.getTime() - 60_000,
  kind: "crash",
  screen: "/results",
  name: "TypeError",
  message: "Cannot read property 'score' of undefined",
  stack: "at render (index.android.bundle:1:2345)\nat run (index.android.bundle:1:999)",
  version: "1.0.1",
  ...extra,
});
const batch = (reports: unknown[]) => ({
  install: "a".repeat(32),
  session: "b".repeat(32),
  platform: "android",
  os: "15",
  version: "1.0.0",
  reports,
});

describe("cleanCrashBatch", () => {
  it("keeps a clean report with the South African day", () => {
    const rows = cleanCrashBatch(batch([report()]), now);
    assert.equal(rows?.length, 1);
    const r = rows![0]!;
    assert.equal(r.kind, "crash");
    assert.equal(r.screen, "/results");
    assert.equal(r.appVersion, "1.0.1");
    assert.equal(r.day, "2026-12-16");
    assert.match(r.fingerprint, /^[0-9a-f]{16}$/);
  });

  it("takes out addresses and emails the app missed", () => {
    const rows = cleanCrashBatch(
      batch([report({ message: "Failed https://client.example/p for jo@example.com" })]),
      now,
    );
    assert.equal(rows![0]!.message, "Failed [address] for [email]");
  });

  it("drops unknown kinds, bad ids and bad screens", () => {
    const rows = cleanCrashBatch(
      batch([
        report({ kind: "warning" }),
        report({ id: "nope" }),
        report({ id: "f".repeat(32), screen: "https://example.com" }),
      ]),
      now,
    );
    assert.equal(rows?.length, 1);
    assert.equal(rows![0]!.screen, null);
  });

  it("refuses a batch without the random app ID", () => {
    assert.equal(cleanCrashBatch({ ...batch([report()]), install: "x" }, now), null);
    assert.equal(cleanCrashBatch(batch([]), now), null);
  });
});

describe("crashFingerprint", () => {
  it("groups the same error across builds and numbers", () => {
    const a = crashFingerprint("Error", "Took 1200 ms", "at run (index.android.bundle:1:100)");
    const b = crashFingerprint("Error", "Took 900 ms", "at run (index.android.bundle:1:555)");
    const c = crashFingerprint("Error", "Took 900 ms", "at other (index.android.bundle:1:555)");
    assert.equal(a, b);
    assert.notEqual(a, c);
  });
});

describe("scrubCrashText", () => {
  it("takes out long numbers", () => {
    assert.equal(scrubCrashText("id 0821234567"), "id [number]");
  });
});
