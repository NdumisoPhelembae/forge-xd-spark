// Work with ForgeXD (9 December 2026): what the tool already knows about the
// site, filled into the application so the owner does not retype it, and the
// application itself, saved and emailed to the ForgeXD inbox. Server only.
import { exec, first } from "./db.server";
import { activeSiteId } from "./sites.server";
import { applicationProblem, type Application } from "../partners";
import type { PlanId } from "../plans";

export class PartnerError extends Error {}

type User = { id: number; email: string; name?: string | null; plan: PlanId; role: string };

export type Prefill = {
  siteUrl: string | null;
  missedClicksPerMonth: number | null;
  adValuePerMonth: number | null;
  clicks28: number | null;
  problems: string[];
  /** Search's share of leads over 12 months, when Analytics has sales by channel. */
  searchLeadShare?: number | null;
};

export type WorkState = {
  prefill: Prefill;
  /** True while every partnership place is taken: applications join the waiting list. */
  waitlist: boolean;
  lastApplied: string | null;
};

export async function prefillFor(user: User): Promise<Prefill> {
  const siteId = await activeSiteId(user.id);
  const out: Prefill = {
    siteUrl: null,
    missedClicksPerMonth: null,
    adValuePerMonth: null,
    clicks28: null,
    problems: [],
  };
  if (!siteId) return out;
  const site = await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [siteId]);
  out.siteUrl = site?.url ?? null;
  const { latestGapReport } = await import("./reports.server");
  const report = await latestGapReport(user.id, siteId).catch(() => null);
  if (report && report.site.id === siteId) {
    const { analyse } = await import("../visibility-gap");
    const a = analyse(report.rows, report.settings, report.cpcs);
    out.missedClicksPerMonth = a.missedClicksPerMonth;
    out.adValuePerMonth = a.hasCpc ? Math.round(a.adValuePerMonth) : null;
  }
  const ga = await (await import("./analytics.server")).latestReportFor(siteId).catch(() => null);
  if (ga?.channels) {
    const { shares, SEARCH_KEYS } = await import("../channels");
    const list = shares(ga.channels, "leads");
    out.searchLeadShare = list.length
      ? list.filter((s) => SEARCH_KEYS.includes(s.key)).reduce((n, s) => n + s.share, 0)
      : null;
  }
  const { clicksFor } = await import("./all-sites.server");
  out.clicks28 = (await clicksFor(siteId).catch(() => null))?.now ?? null;
  const actions = await import("./actions.server");
  const { rankActions } = await import("../actions");
  const list = await actions
    .candidates(user, { id: siteId, url: out.siteUrl ?? "" })
    .catch(() => []);
  out.problems = rankActions(list, new Set(), 3).map((x) => x.title);
  return out;
}

export async function workState(user: User): Promise<WorkState> {
  const last = await first<{ created_at: Date | string }>(
    "SELECT created_at FROM partner_applications WHERE user_id = ? ORDER BY id DESC LIMIT 1",
    [user.id],
  ).catch(() => null);
  return {
    prefill: await prefillFor(user),
    waitlist: process.env["PARTNER_WAITLIST"]?.trim() === "1",
    lastApplied: last ? new Date(last.created_at).toISOString() : null,
  };
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Saves the application and emails it to the ForgeXD inbox. One a day per account. */
export async function apply(user: User, input: Application): Promise<void> {
  if (user.role !== "owner") throw new PartnerError("Only the account owner can apply.");
  const problem = applicationProblem(input);
  if (problem) throw new PartnerError(problem);
  const recent = await first(
    "SELECT id FROM partner_applications WHERE user_id = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY",
    [user.id],
  );
  if (recent)
    throw new PartnerError("We already have your application from today. We will be in touch.");
  const prefill = await prefillFor(user).catch(
    () =>
      ({
        siteUrl: null,
        missedClicksPerMonth: null,
        adValuePerMonth: null,
        clicks28: null,
        problems: [],
      }) as Prefill,
  );
  const clean: Application = {
    goal: input.goal.trim().slice(0, 2000),
    budget: input.budget,
    timeline: input.timeline,
    interest: input.interest,
    notes: (input.notes ?? "").trim().slice(0, 2000),
  };
  const siteId = await activeSiteId(user.id);
  await exec(
    "INSERT INTO partner_applications (user_id, site_id, data, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP())",
    [user.id, siteId, JSON.stringify({ ...clean, prefill, plan: user.plan })],
  );
  // A first read for the reply: what the budget allows, in the offer's own terms.
  const fit =
    clean.budget === "Under $1,000 a month"
      ? "Below partnership pricing: offer the Growth Roadmap ($750) first"
      : clean.budget === "$1,000 to $2,500 a month"
        ? clean.interest === "ForgeXD does the work"
          ? "Fits a Growth Partnership; Growth Engine starts at $2,500"
          : "Fits a Growth Partnership"
        : clean.budget === "Not sure yet"
          ? "Budget not set: start with the Growth Roadmap"
          : "Fits Growth Engine or Scale";
  const lines: Array<[string, string]> = [
    ["Fit", fit],
    ["From", `${user.name ?? ""} <${user.email}>`.trim()],
    ["Plan", user.plan],
    ["Site", prefill.siteUrl ?? "None"],
    ["Clicks, 28 days", prefill.clicks28 === null ? "Unknown" : String(prefill.clicks28)],
    [
      "Missed clicks a month",
      prefill.missedClicksPerMonth === null
        ? "No report yet"
        : String(prefill.missedClicksPerMonth),
    ],
    [
      "Click value missed a month",
      prefill.adValuePerMonth === null ? "Not priced" : `$${prefill.adValuePerMonth}`,
    ],
    ["Top problems", prefill.problems.join("; ") || "None listed"],
    [
      "Leads from search, 12 months",
      prefill.searchLeadShare == null ? "Unknown" : `${Math.round(prefill.searchLeadShare * 100)}%`,
    ],
    ["Goal", clean.goal],
    ["Budget", clean.budget],
    ["Start", clean.timeline],
    ["Wants", clean.interest],
    ["Notes", clean.notes || "None"],
  ];
  const { sendMail, alertAddress } = await import("./mail.server");
  await sendMail(
    alertAddress(),
    `Work with ForgeXD: application from ${prefill.siteUrl ?? user.email}`,
    {
      text: lines.map(([k, v]) => `${k}: ${v}`).join("\n"),
      html: `<table cellpadding="6" style="font-family:sans-serif;font-size:14px">${lines
        .map(
          ([k, v]) =>
            `<tr><td style="color:#666;vertical-align:top">${esc(k)}</td><td>${esc(v)}</td></tr>`,
        )
        .join("")}</table>`,
    },
    // Reply goes straight to the applicant.
    user.email,
  ).catch((error) => console.error("Emailing a partner application failed:", error));
}
