// The app's usage counts: only known events and fields are kept, and nothing
// people type gets through.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanAppBatch, reportDayHour, MAX_EVENTS_PER_BATCH } from "./app-events";

const install = "a".repeat(32);
const session = "b".repeat(32);
const now = new Date("2026-12-14T21:30:00Z");
const batch = (events: unknown[], extra: Record<string, unknown> = {}) => ({
  install,
  session,
  platform: "android",
  os: "15",
  version: "1.0.0",
  tz: "Africa/Johannesburg",
  lang: "en-ZA",
  events,
  ...extra,
});

describe("cleanAppBatch", () => {
  it("keeps a known event with its allowed fields", () => {
    const rows = cleanAppBatch(
      batch([
        {
          name: "audit_run",
          t: now.getTime() - 1000,
          props: { source: "url", content_type: "standard", band: "good", score: 78.4 },
        },
      ]),
      now,
    )!;
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.name, "audit_run");
    assert.equal(rows[0]!.source, "url");
    assert.equal(rows[0]!.band, "good");
    assert.equal(rows[0]!.score, 78);
    assert.equal(rows[0]!.lang, "en-za");
    assert.equal(rows[0]!.platform, "android");
  });

  it("drops unknown events and fields that event may not carry", () => {
    const rows = cleanAppBatch(
      batch([
        { name: "keyphrase_typed", props: { text: "secret" } },
        { name: "app_opened", props: { source: "url", keyphrase: "secret", email: "a@b.co" } },
      ]),
      now,
    )!;
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.source, null);
    assert.ok(!JSON.stringify(rows).includes("secret"));
    assert.ok(!JSON.stringify(rows).includes("a@b.co"));
  });

  it("keeps a site page path only, without a query or anything odd", () => {
    const rows = cleanAppBatch(
      batch([
        { name: "site_opened", props: { page: "/Services/SEO?utm_source=app", origin: "menu" } },
        { name: "site_opened", props: { page: "https://evil.example/x", origin: "menu" } },
        { name: "site_opened", props: { page: "/a/../b", origin: "Menu!" } },
      ]),
      now,
    )!;
    assert.equal(rows[0]!.page, "/services/seo");
    assert.equal(rows[0]!.origin, "menu");
    assert.equal(rows[1]!.page, null);
    assert.equal(rows[2]!.page, null);
    assert.equal(rows[2]!.origin, null);
  });

  it("refuses a batch without proper random ids", () => {
    assert.equal(
      cleanAppBatch(batch([{ name: "app_opened" }], { install: "user@example.com" }), now),
      null,
    );
    assert.equal(cleanAppBatch(batch([{ name: "app_opened" }], { session: "" }), now), null);
    assert.equal(cleanAppBatch(batch([]), now), null);
    assert.equal(cleanAppBatch("nonsense", now), null);
  });

  it("uses the app's time only when it is close to the server's", () => {
    const old = cleanAppBatch(batch([{ name: "app_opened", t: 0 }]), now)!;
    assert.equal(old[0]!.createdAt.getTime(), now.getTime());
    const future = cleanAppBatch(
      batch([{ name: "app_opened", t: now.getTime() + 3_600_000 }]),
      now,
    )!;
    assert.equal(future[0]!.createdAt.getTime(), now.getTime());
  });

  it("takes at most a full batch", () => {
    const many = Array.from({ length: 80 }, () => ({ name: "app_opened" }));
    assert.equal(cleanAppBatch(batch(many), now)!.length, MAX_EVENTS_PER_BATCH);
  });

  it("drops a bad time zone and language", () => {
    const rows = cleanAppBatch(
      batch([{ name: "app_opened" }], { tz: "<script>", lang: "english please" }),
      now,
    )!;
    assert.equal(rows[0]!.tz, null);
    assert.equal(rows[0]!.lang, null);
  });
});

describe("cleanAppBatch timings", () => {
  it("keeps load and check times and a known failure reason", () => {
    const rows = cleanAppBatch(
      batch([
        { name: "audit_run", props: { source: "url", fetch_ms: 1234.4, audit_ms: 210 } },
        { name: "audit_failed", props: { source: "url", reason: "timeout", fetch_ms: 15002 } },
        { name: "audit_failed", props: { source: "url", reason: "hacked", fetch_ms: -5 } },
        { name: "app_opened", props: { fetch_ms: 100 } },
      ]),
      now,
    )!;
    assert.equal(rows[0]!.fetchMs, 1234);
    assert.equal(rows[0]!.auditMs, 210);
    assert.equal(rows[1]!.reason, "timeout");
    assert.equal(rows[1]!.fetchMs, 15002);
    assert.equal(rows[2]!.reason, null);
    assert.equal(rows[2]!.fetchMs, null);
    assert.equal(rows[3]!.fetchMs, null);
  });
});

describe("reportDayHour", () => {
  it("counts days and hours in South African time", () => {
    assert.deepEqual(reportDayHour(new Date("2026-12-14T21:30:00Z")), {
      day: "2026-12-14",
      hour: 23,
    });
    assert.deepEqual(reportDayHour(new Date("2026-12-14T22:30:00Z")), {
      day: "2026-12-15",
      hour: 0,
    });
  });
});
