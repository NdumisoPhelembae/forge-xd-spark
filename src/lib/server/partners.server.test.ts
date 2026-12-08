// Work with ForgeXD (9 December 2026): applications are checked, saved once a
// day, filled in from the account, and emailed to the ForgeXD inbox.
import assert from "node:assert/strict";
import { after, describe, it, test } from "node:test";
import { randomBytes } from "node:crypto";
import { applicationProblem } from "../partners";

const hasDb = Boolean(process.env["DB_HOST"]);
process.env["APP_ENCRYPTION_KEY"] ??= randomBytes(32).toString("base64");

test("an application needs a goal, a budget, a start and a way of working", () => {
  assert.match(applicationProblem({ goal: "more" }) ?? "", /what you want to achieve/);
  assert.match(applicationProblem({ goal: "Double our leads from search" }) ?? "", /budget/);
  assert.equal(
    applicationProblem({
      goal: "Double our leads from search",
      budget: "$1,000 to $2,500 a month",
      timeline: "As soon as possible",
      interest: "ForgeXD does the work",
    }),
    null,
  );
});

const database = hasDb ? await import("./db.server") : null;

describe("partner applications", { skip: !hasDb }, () => {
  after(async () => {
    await database?.closeDatabase();
  });

  it("saves the application, emails it with the account's numbers, and accepts one a day", async () => {
    const accounts = await import("./accounts.server");
    const sites = await import("./sites.server");
    const mail = await import("./mail.server");
    const partners = await import("./partners.server");
    const sub = `pa${Date.now()}${Math.random().toString().slice(2, 7)}`;
    const userId = await accounts.upsertGoogleUser({ sub, email: `${sub}@example.com`, name: "P" });
    const host = `${sub}.example.com`;
    await sites.addSite(userId, "pro", `https://${host}`);
    const sent: Array<{ to: string; subject: string; text: string; replyTo?: string }> = [];
    mail.setSendHook(async (m) => {
      sent.push(m);
    });
    const user = {
      id: userId,
      email: `${sub}@example.com`,
      name: "P",
      plan: "pro" as const,
      role: "owner",
    };
    const input = {
      goal: "Double our leads from search this year",
      budget: "$2,500 to $5,000 a month" as const,
      timeline: "As soon as possible" as const,
      interest: "ForgeXD does the work" as const,
      notes: "<b>hi</b>",
    };
    await assert.rejects(partners.apply({ ...user, role: "team" }, input), /owner/);
    await partners.apply(user, input);
    assert.equal(sent.length, 1);
    assert.match(sent[0]!.subject, new RegExp(host));
    assert.equal(sent[0]!.replyTo, `${sub}@example.com`, "Reply goes to the applicant");
    assert.match(sent[0]!.text, /Fit: Fits Growth Engine or Scale/);
    assert.match(sent[0]!.text, /Budget: \$2,500 to \$5,000 a month/);
    assert.match(sent[0]!.text, new RegExp(`Site: (https://)?${host}`));
    await assert.rejects(partners.apply(user, input), /already have your application/);
    const state = await partners.workState(user);
    assert.ok(state.lastApplied);
    mail.setSendHook(null);
  });
});
