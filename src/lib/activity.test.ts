import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deviceFor, isBot, uaFamily } from "./activity";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const WINDOWS_EDGE =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0";

describe("account usage records", () => {
  it("keeps only the browser and system family", () => {
    assert.deepEqual(uaFamily(IPHONE), { browser: "Safari", os: "iOS" });
    assert.deepEqual(uaFamily(WINDOWS_EDGE), { browser: "Edge", os: "Windows" });
  });

  it("sorts devices by window width, else by the browser string", () => {
    assert.equal(deviceFor(390, WINDOWS_EDGE), "mobile");
    assert.equal(deviceFor(800, IPHONE), "tablet");
    assert.equal(deviceFor(1440, IPHONE), "desktop");
    assert.equal(deviceFor(undefined, IPHONE), "mobile");
    assert.equal(deviceFor(0, WINDOWS_EDGE), "desktop");
  });

  it("does not record robots", () => {
    assert.ok(isBot("Googlebot/2.1"));
    assert.ok(isBot(""));
    assert.ok(!isBot(IPHONE));
  });
});
