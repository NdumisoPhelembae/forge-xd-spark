import { test } from "node:test";
import assert from "node:assert/strict";
import { isDeployRace } from "./deploy-race";

test("a build file missing mid deploy is recognised; real missing modules are not", () => {
  const race = Object.assign(
    new Error(
      "Cannot find module '/var/www/forgexd.studio/.output/server/_ssr/mail.server-TY5TYL0d.mjs' imported from /var/www/forgexd.studio/.output/server/_ssr/scheduler.server-DSeClPhm.mjs",
    ),
    { code: "ERR_MODULE_NOT_FOUND" },
  );
  assert.equal(isDeployRace(race), true);
  const live = Object.assign(
    new Error("Cannot find module '/var/www/forgexd.studio/.output-live/server/_ssr/a-1.mjs'"),
    { code: "ERR_MODULE_NOT_FOUND" },
  );
  assert.equal(isDeployRace(live), true);
  assert.equal(
    isDeployRace(
      Object.assign(new Error("Cannot find module 'nodemailer'"), { code: "ERR_MODULE_NOT_FOUND" }),
    ),
    false,
  );
  assert.equal(isDeployRace(new Error("Connection refused")), false);
  assert.equal(isDeployRace("text"), false);
});
