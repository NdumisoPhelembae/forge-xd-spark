// The owner's admin (Ndumiso, 7 December 2026): who uses the platform, what
// each account costs, and removing an account, without touching code. Only the
// owner emails (ADMIN_EMAILS, else the billing owner list) can open it. It reads
// the app's own database, so nothing has to be kept in sync. Server only.
import { exec, first, rows } from "./db.server";
import { OWNER_EMAILS } from "./billing.server";
import { planFor, type PlanId } from "../plans";

export class AdminError extends Error {}

/** The emails that can open the admin. */
export function adminEmails(): string[] {
  const set = (process.env["ADMIN_EMAILS"] ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return set.length ? set : OWNER_EMAILS;
}

export function isAdmin(email: string | null | undefined): boolean {
  return Boolean(email) && adminEmails().includes(email!.trim().toLowerCase());
}

export type AdminOverview = {
  users: { total: number; new7: number; new30: number; active7: number; active30: number };
  plans: Array<{ plan: string; users: number }>;
  paying: { subscribers: number; mrrUsd: number; cancelling: number; test: number };
  signups: Array<{ day: string; users: number }>;
  connected: { searchConsole: number; analytics: number; sites: number };
  cost: { dataMonthUsd: number; aiMonthUsd: number };
  /** Paid data health: paused until, failures in a row, the last error from the provider. */
  /** When Google was last checked for each paid site's keywords. */
  googleChecks: import("../last-check").SiteChecks[];
  dataHealth: {
    pausedUntil: string | null;
    failures: number;
    lastError: string | null;
    /** The data account's balance in dollars at the last hourly read. */
    balance: number | null;
    balanceAt: string | null;
    balanceLevel: "ok" | "low" | "empty" | null;
  };
  backup: { lastAt: string | null; offsite: boolean };
  /** Addresses users mark as not meant for search, most sites first: candidates for the built-in rules. */
  skips: { pattern: string; sites: number }[];
};

const month = () => new Date().toISOString().slice(0, 7);

export async function adminOverview(): Promise<AdminOverview> {
  const u = await first<{
    total: number;
    new7: number;
    new30: number;
  }>(
    `SELECT COUNT(*) AS total,
       SUM(created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS new7,
       SUM(created_at > UTC_TIMESTAMP() - INTERVAL 30 DAY) AS new30
     FROM users`,
  );
  const active = await first<{ a7: number; a30: number }>(
    `SELECT COUNT(DISTINCT CASE WHEN last_seen_at > UTC_TIMESTAMP() - INTERVAL 7 DAY THEN user_id END) AS a7,
       COUNT(DISTINCT CASE WHEN last_seen_at > UTC_TIMESTAMP() - INTERVAL 30 DAY THEN user_id END) AS a30
     FROM sessions`,
  );
  const plans = await rows<{ plan: string; users: number }>(
    "SELECT plan, COUNT(*) AS users FROM users GROUP BY plan ORDER BY users DESC",
  );
  const subs = await rows<{
    plan: string;
    billing_interval: string;
    status: string;
    cancel_at_period_end: number;
    livemode: number | null;
  }>(
    "SELECT plan, billing_interval, status, cancel_at_period_end, livemode FROM subscriptions WHERE status IN ('active', 'trialing', 'past_due')",
  );
  let subscribers = 0;
  let mrr = 0;
  let cancelling = 0;
  let test = 0;
  for (const s of subs) {
    if (!s.livemode) {
      test += 1;
      continue;
    }
    subscribers += 1;
    if (s.cancel_at_period_end) cancelling += 1;
    const p = planFor(s.plan as PlanId);
    mrr += s.billing_interval === "year" ? (p.yearlyUsd ?? 0) / 12 : (p.monthlyUsd ?? 0);
  }
  const signups = await rows<{ day: string; users: number }>(
    `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, COUNT(*) AS users FROM users
      WHERE created_at > UTC_TIMESTAMP() - INTERVAL 30 DAY GROUP BY day ORDER BY day`,
  );
  const connected = await first<{ gsc: number; ga: number; sites: number }>(
    `SELECT
       (SELECT COUNT(*) FROM google_connections WHERE scope LIKE '%webmasters.readonly%') AS gsc,
       (SELECT COUNT(*) FROM google_analytics_connections) AS ga,
       (SELECT COUNT(*) FROM sites) AS sites`,
  );
  const data = await first<{ c: number | null }>(
    "SELECT SUM(cost) AS c FROM dfs_spend WHERE user_id = 0 AND DATE_FORMAT(day, '%Y-%m') = ?",
    [month()],
  );
  const ai = await first<{ c: number | null }>(
    "SELECT SUM(cost) AS c FROM claude_spend WHERE DATE_FORMAT(day, '%Y-%m') = ?",
    [month()],
  );
  const health = await first<{
    paused_until: Date | string | null;
    failures: number;
    last_error: string | null;
    balance: number | null;
    balance_at: Date | string | null;
    balance_level: "ok" | "low" | "empty" | null;
  }>(
    "SELECT paused_until, failures, last_error, balance, balance_at, balance_level FROM dfs_health WHERE id = 1",
  ).catch(() => null);
  const { lastBackup } = await import("./backup.server");
  const backup = await lastBackup().catch(() => null);
  const skips = await rows<{ pattern: string; sites: number }>(
    `SELECT pattern, COUNT(DISTINCT site_id) AS sites FROM audit_skips
      GROUP BY pattern ORDER BY sites DESC, pattern LIMIT 10`,
  ).catch(() => []);
  return {
    googleChecks: await (await import("./data-checks.server")).siteChecks().catch((error) => {
      console.error("Reading the last Google checks failed:", error);
      return [];
    }),
    skips: skips.map((r) => ({ pattern: r.pattern, sites: Number(r.sites) })),
    dataHealth: {
      pausedUntil:
        health?.paused_until && new Date(health.paused_until).getTime() > Date.now()
          ? new Date(health.paused_until).toISOString()
          : null,
      failures: Number(health?.failures ?? 0),
      lastError: health?.last_error ?? null,
      balance: health?.balance == null ? null : Number(health.balance),
      balanceAt: health?.balance_at ? new Date(health.balance_at).toISOString() : null,
      balanceLevel: health?.balance_level ?? null,
    },
    backup: { lastAt: backup?.at ?? null, offsite: Boolean(backup?.offsite) },
    users: {
      total: Number(u?.total ?? 0),
      new7: Number(u?.new7 ?? 0),
      new30: Number(u?.new30 ?? 0),
      active7: Number(active?.a7 ?? 0),
      active30: Number(active?.a30 ?? 0),
    },
    plans: plans.map((p) => ({ plan: p.plan, users: Number(p.users) })),
    paying: { subscribers, mrrUsd: Math.round(mrr * 100) / 100, cancelling, test },
    signups: signups.map((s) => ({ day: s.day, users: Number(s.users) })),
    connected: {
      searchConsole: Number(connected?.gsc ?? 0),
      analytics: Number(connected?.ga ?? 0),
      sites: Number(connected?.sites ?? 0),
    },
    cost: { dataMonthUsd: Number(data?.c ?? 0), aiMonthUsd: Number(ai?.c ?? 0) },
  };
}

export type AdminUserRow = {
  id: number;
  email: string;
  name: string | null;
  plan: string;
  createdAt: string;
  lastSeenAt: string | null;
  sites: number;
  searchConsole: boolean;
  subscription: string | null;
  dataMonthUsd: number;
  aiCreditsMonth: number;
};

const SORTS = {
  newest: "u.created_at DESC",
  active: "last_seen IS NULL, last_seen DESC",
  cost: "data_cost DESC, u.created_at DESC",
} as const;
export type AdminSort = keyof typeof SORTS;

export async function adminUsers(opts: {
  search?: string;
  plan?: string;
  sort?: AdminSort;
  page?: number;
  /** Only accounts with ("yes") or without ("no") Search Console connected. */
  gsc?: "" | "yes" | "no";
}): Promise<{ users: AdminUserRow[]; total: number; pageSize: number }> {
  const pageSize = 50;
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.search?.trim()) {
    where.push(
      "(u.email LIKE ? OR u.name LIKE ? OR EXISTS (SELECT 1 FROM sites x WHERE x.user_id = u.id AND x.url LIKE ?))",
    );
    const q = `%${opts.search.trim().replace(/[%_]/g, "\\$&")}%`;
    params.push(q, q, q);
  }
  if (opts.plan?.trim()) {
    where.push("u.plan = ?");
    params.push(opts.plan.trim());
  }
  if (opts.gsc === "yes" || opts.gsc === "no")
    where.push(
      `${opts.gsc === "no" ? "NOT " : ""}EXISTS (SELECT 1 FROM google_connections g2 WHERE g2.user_id = u.id AND g2.scope LIKE '%webmasters.readonly%')`,
    );
  const filter = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = await first<{ n: number }>(`SELECT COUNT(*) AS n FROM users u ${filter}`, params);
  const page = Math.max(0, Math.floor(opts.page ?? 0));
  const list = await rows<{
    id: number;
    email: string;
    name: string | null;
    plan: string;
    created_at: Date | string;
    last_seen: Date | string | null;
    sites: number;
    gsc: number;
    status: string | null;
    livemode: number | null;
    data_cost: number | null;
    ai_used: number | null;
  }>(
    `SELECT u.id, u.email, u.name, u.plan, u.created_at,
       (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen,
       (SELECT COUNT(*) FROM sites x WHERE x.user_id = u.id) AS sites,
       (SELECT COUNT(*) FROM google_connections g WHERE g.user_id = u.id AND g.scope LIKE '%webmasters.readonly%') AS gsc,
       sub.status, sub.livemode,
       (SELECT SUM(d.cost) FROM dfs_spend d WHERE d.user_id = u.id AND DATE_FORMAT(d.day, '%Y-%m') = ?) AS data_cost,
       (SELECT -SUM(l.credits) FROM ai_credit_ledger l WHERE l.user_id = u.id AND l.kind = 'use'
          AND DATE_FORMAT(l.created_at, '%Y-%m') = ?) AS ai_used
     FROM users u LEFT JOIN subscriptions sub ON sub.user_id = u.id
     ${filter}
     ORDER BY ${SORTS[opts.sort ?? "newest"] ?? SORTS.newest}
     LIMIT ${pageSize} OFFSET ${page * pageSize}`,
    [month(), month(), ...params],
  );
  return {
    total: Number(total?.n ?? 0),
    pageSize,
    users: list.map((r) => ({
      id: Number(r.id),
      email: r.email,
      name: r.name,
      plan: r.plan,
      createdAt: new Date(r.created_at).toISOString(),
      lastSeenAt: r.last_seen ? new Date(r.last_seen).toISOString() : null,
      sites: Number(r.sites),
      searchConsole: Number(r.gsc) > 0,
      subscription: r.status ? `${r.status}${r.livemode ? "" : " (test)"}` : null,
      dataMonthUsd: Number(r.data_cost ?? 0),
      aiCreditsMonth: Math.max(0, Number(r.ai_used ?? 0)),
    })),
  };
}

export type AdminUserDetail = {
  user: AdminUserRow & { googleSub: string };
  sites: Array<{
    url: string;
    property: string | null;
    createdAt: string;
    /** When the first Search Console data arrived, and the last daily update. */
    firstSyncAt: string | null;
    lastSyncAt: string | null;
    /** Days of Search Console history saved (a count of days, no traffic figures). */
    historyDays: number;
    /** Search Console had no data for the property at the last check. */
    empty: boolean;
  }>;
  /** Sign ins, newest first: IP address and browser, for security and support. */
  signIns: Array<{
    at: string;
    ip: string | null;
    userAgent: string | null;
    device: string | null;
    browser: string | null;
    os: string | null;
  }>;
  /**
   * Since when the owner lets ForgeXD see their Search Console numbers, and each
   * site's clicks and impressions for the last 28 days against the 28 before.
   * Null unless they switched it on: Google's rules require their agreement.
   */
  traffic: {
    since: string;
    sites: Array<{
      url: string;
      clicks: number;
      impressions: number;
      prevClicks: number;
      prevImpressions: number;
    }>;
  } | null;
  /** Google connections: when they were made. No Google data. */
  google: { searchConsoleSince: string | null; analyticsSince: string | null };
  /** Usage from user_activity: devices, visits, tools and a timeline. */
  usage: {
    visits30: number;
    visitsAll: number;
    lastActiveAt: string | null;
    devices: Array<{
      device: string;
      browser: string | null;
      os: string | null;
      visits: number;
      lastAt: string;
    }>;
    places: string[];
    tabs: Array<{ key: string; value: number }>;
    timeline: Array<{
      at: string;
      kind: string;
      name: string;
      detail: string | null;
      device: string | null;
    }>;
  };
  subscription: {
    plan: string;
    interval: string;
    status: string;
    periodEnd: string | null;
    cancelling: boolean;
    test: boolean;
  } | null;
  dataByFeature: Array<{ feature: string; cost: number }>;
  aiByFeature: Array<{ feature: string; credits: number }>;
  topupCredits: number;
};

export async function adminUser(id: number): Promise<AdminUserDetail | null> {
  const base = await first<{ email: string; google_sub: string }>(
    "SELECT email, google_sub FROM users WHERE id = ?",
    [id],
  );
  if (!base) return null;
  const row = (await adminUsers({ search: base.email })).users.find((u) => u.id === id);
  if (!row) return null;
  const sites = await rows<{
    url: string;
    gsc_property: string | null;
    created_at: Date | string;
    backfilled_at: Date | string | null;
    daily_at: Date | string | null;
    gsc_empty_at: Date | string | null;
    history: number;
  }>(
    `SELECT s.url, s.gsc_property, s.created_at, st.backfilled_at, st.daily_at, s.gsc_empty_at,
        (SELECT COUNT(DISTINCT d.day) FROM gsc_daily d WHERE d.site_id = s.id) AS history
       FROM sites s LEFT JOIN gsc_archive_state st ON st.site_id = s.id
      WHERE s.user_id = ? ORDER BY s.id`,
    [id],
  );
  const iso = (v: Date | string | null | undefined) => (v ? new Date(v).toISOString() : null);
  const google = await first<{ gsc: Date | string | null; ga: Date | string | null }>(
    `SELECT
       (SELECT connected_at FROM google_connections WHERE user_id = ? AND scope LIKE '%webmasters.readonly%') AS gsc,
       (SELECT MIN(at) FROM user_activity WHERE account_id = ? AND name = 'ga_connected') AS ga`,
    [id, id],
  );
  const visits = await first<{ all_v: number; v30: number; last_at: Date | string | null }>(
    `SELECT SUM(kind = 'visit') AS all_v,
        SUM(kind = 'visit' AND at > UTC_TIMESTAMP() - INTERVAL 30 DAY) AS v30, MAX(at) AS last_at
       FROM user_activity WHERE user_id = ?`,
    [id],
  );
  const devices = await rows<{
    device: string;
    browser: string | null;
    os: string | null;
    visits: number;
    last_at: Date | string;
  }>(
    `SELECT device, browser, os, COUNT(*) AS visits, MAX(at) AS last_at FROM user_activity
      WHERE user_id = ? AND kind = 'visit' AND device IS NOT NULL
      GROUP BY device, browser, os ORDER BY last_at DESC LIMIT 8`,
    [id],
  );
  const zones = await rows<{ tz: string }>(
    `SELECT tz FROM user_activity WHERE user_id = ? AND kind = 'visit' AND tz IS NOT NULL
      GROUP BY tz ORDER BY MAX(at) DESC LIMIT 5`,
    [id],
  );
  const tabs = await rows<{ name: string; c: number }>(
    `SELECT name, COUNT(*) AS c FROM user_activity
      WHERE user_id = ? AND kind = 'tab' AND at > UTC_TIMESTAMP() - INTERVAL 90 DAY
      GROUP BY name ORDER BY c DESC LIMIT 12`,
    [id],
  );
  const timeline = await rows<{
    at: Date | string;
    kind: string;
    name: string;
    detail: string | null;
    device: string | null;
  }>(
    `SELECT at, kind, name, detail, device FROM user_activity
      WHERE user_id = ? OR account_id = ? ORDER BY id DESC LIMIT 60`,
    [id, id],
  );
  const { placeForZone } = await import("../zone-country");
  const signIns = await rows<{
    at: Date | string;
    ip: string | null;
    user_agent: string | null;
    device: string | null;
    browser: string | null;
    os: string | null;
  }>(
    "SELECT at, ip, user_agent, device, browser, os FROM sign_ins WHERE user_id = ? ORDER BY id DESC LIMIT 20",
    [id],
  );
  const access = await first<{ s: Date | string | null }>(
    "SELECT support_access_at AS s FROM users WHERE id = ?",
    [id],
  );
  // Only with the owner's agreement (Google's rules for Search Console data).
  const traffic = access?.s
    ? await rows<{ url: string; c: number; i: number; pc: number; pi: number }>(
        `SELECT s.url,
            COALESCE(SUM(CASE WHEN d.day > UTC_DATE() - INTERVAL 28 DAY THEN d.clicks END), 0) AS c,
            COALESCE(SUM(CASE WHEN d.day > UTC_DATE() - INTERVAL 28 DAY THEN d.impressions END), 0) AS i,
            COALESCE(SUM(CASE WHEN d.day <= UTC_DATE() - INTERVAL 28 DAY THEN d.clicks END), 0) AS pc,
            COALESCE(SUM(CASE WHEN d.day <= UTC_DATE() - INTERVAL 28 DAY THEN d.impressions END), 0) AS pi
           FROM sites s LEFT JOIN gsc_daily d ON d.site_id = s.id AND d.day > UTC_DATE() - INTERVAL 56 DAY
          WHERE s.user_id = ? AND s.gsc_property IS NOT NULL
          GROUP BY s.id, s.url ORDER BY s.id`,
        [id],
      )
    : null;
  const sub = await first<{
    plan: string;
    billing_interval: string;
    status: string;
    current_period_end: Date | string | null;
    cancel_at_period_end: number;
    livemode: number | null;
  }>(
    "SELECT plan, billing_interval, status, current_period_end, cancel_at_period_end, livemode FROM subscriptions WHERE user_id = ?",
    [id],
  );
  const data = await rows<{ feature: string; cost: number }>(
    `SELECT feature, SUM(cost) AS cost FROM dfs_spend_feature
      WHERE user_id = ? AND DATE_FORMAT(day, '%Y-%m') = ? GROUP BY feature ORDER BY cost DESC`,
    [id, month()],
  );
  const ai = await rows<{ feature: string; credits: number }>(
    `SELECT feature, -SUM(credits) AS credits FROM ai_credit_ledger
      WHERE user_id = ? AND kind = 'use' AND DATE_FORMAT(created_at, '%Y-%m') = ?
      GROUP BY feature ORDER BY credits DESC`,
    [id, month()],
  );
  const topup = await first<{ topup: number }>(
    "SELECT topup FROM ai_credit_state WHERE user_id = ?",
    [id],
  );
  return {
    user: { ...row, googleSub: base.google_sub },
    sites: sites.map((s) => ({
      url: s.url,
      property: s.gsc_property,
      createdAt: new Date(s.created_at).toISOString(),
      firstSyncAt: iso(s.backfilled_at),
      lastSyncAt: iso(s.daily_at),
      historyDays: Number(s.history ?? 0),
      empty: Boolean(s.gsc_empty_at) && !s.backfilled_at,
    })),
    google: { searchConsoleSince: iso(google?.gsc), analyticsSince: iso(google?.ga) },
    signIns: signIns.map((s) => ({
      at: new Date(s.at).toISOString(),
      ip: s.ip,
      userAgent: s.user_agent,
      device: s.device,
      browser: s.browser,
      os: s.os,
    })),
    traffic:
      access?.s && traffic
        ? {
            since: new Date(access.s).toISOString(),
            sites: traffic.map((t) => ({
              url: t.url,
              clicks: Number(t.c),
              impressions: Number(t.i),
              prevClicks: Number(t.pc),
              prevImpressions: Number(t.pi),
            })),
          }
        : null,
    usage: {
      visits30: Number(visits?.v30 ?? 0),
      visitsAll: Number(visits?.all_v ?? 0),
      lastActiveAt: iso(visits?.last_at),
      devices: devices.map((d) => ({
        device: d.device,
        browser: d.browser,
        os: d.os,
        visits: Number(d.visits),
        lastAt: new Date(d.last_at).toISOString(),
      })),
      places: [...new Set(zones.map((z) => placeForZone(z.tz).country))],
      tabs: tabs.map((t) => ({ key: t.name, value: Number(t.c) })),
      timeline: timeline.map((t) => ({
        at: new Date(t.at).toISOString(),
        kind: t.kind,
        name: t.name,
        detail: t.detail,
        device: t.device,
      })),
    },
    subscription: sub
      ? {
          plan: sub.plan,
          interval: sub.billing_interval,
          status: sub.status,
          periodEnd: sub.current_period_end ? new Date(sub.current_period_end).toISOString() : null,
          cancelling: Boolean(sub.cancel_at_period_end),
          test: !sub.livemode,
        }
      : null,
    dataByFeature: data.map((d) => ({ feature: d.feature, cost: Number(d.cost) })),
    aiByFeature: ai.map((a) => ({ feature: a.feature, credits: Number(a.credits) })),
    topupCredits: Number(topup?.topup ?? 0),
  };
}

/**
 * Removes an account and everything saved for it. A live subscription is
 * cancelled in Stripe first, at once, so it is never billed again. The admin
 * types the account's email to confirm; owner accounts cannot be removed here.
 */
export async function removeUser(
  adminEmail: string,
  id: number,
  confirmEmail: string,
): Promise<void> {
  const user = await first<{ email: string }>("SELECT email FROM users WHERE id = ?", [id]);
  if (!user) throw new AdminError("This account no longer exists.");
  if (user.email.trim().toLowerCase() !== confirmEmail.trim().toLowerCase())
    throw new AdminError("Type the account's email exactly to confirm.");
  if (isAdmin(user.email)) throw new AdminError("Admin accounts cannot be removed here.");
  const sub = await first<{ subscription_id: string; status: string; provider: string }>(
    "SELECT subscription_id, status, provider FROM subscriptions WHERE user_id = ?",
    [id],
  );
  if (
    sub &&
    sub.provider === "stripe" &&
    !["canceled", "incomplete_expired"].includes(sub.status)
  ) {
    const { stripe, stripeConfigured } = await import("./billing.server");
    if (stripeConfigured()) {
      try {
        await stripe("DELETE", `/subscriptions/${sub.subscription_id}`);
      } catch (error) {
        // Already gone in Stripe (404) is fine; anything else stops the removal.
        if ((error as { status?: number }).status !== 404)
          throw new AdminError(
            "The subscription could not be cancelled in Stripe, so the account was kept. Cancel it in Stripe first, then try again.",
          );
      }
    }
  }
  await exec("DELETE FROM users WHERE id = ?", [id]);
  await exec(
    "INSERT INTO admin_log (admin_email, action, detail, created_at) VALUES (?, 'remove_user', ?, UTC_TIMESTAMP())",
    [adminEmail, `Removed account ${id} (${user.email})`],
  );
}

/** Emails the admins when someone signs up, with the running total. Never throws. */
export async function announceSignup(userId: number, email: string, name: string | null) {
  try {
    const { sendMail, renderEmail, appUrl } = await import("./mail.server");
    const total = await first<{ n: number }>("SELECT COUNT(*) AS n FROM users");
    for (const to of adminEmails()) {
      if (to === email.trim().toLowerCase()) continue;
      await sendMail(
        to,
        `[SEO Intelligence] New sign up: ${email}`,
        renderEmail({
          heading: "Someone just signed up",
          paragraphs: [
            `${name ? `${name} (${email})` : email} created a free account.`,
            `That makes ${Number(total?.n ?? 0).toLocaleString("en-US")} accounts in total. Account number ${userId}.`,
          ],
          button: { label: "Open the admin", url: appUrl("/admin") },
        }),
      );
    }
  } catch (error) {
    console.error("Sign up email failed:", error);
  }
}
