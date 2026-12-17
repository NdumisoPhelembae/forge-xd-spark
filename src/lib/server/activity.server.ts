// Records how each account uses SEO Intelligence, for the owner's admin
// (Ndumiso, 17 December 2026). See src/lib/activity.ts for what is kept and
// what is never kept. Recording never breaks what the person was doing: every
// failure is logged and ignored. Server only.
import { exec, first } from "./db.server";
import { requestContext } from "./request-context.server";
import { deviceFor, isBot, uaFamily, type ActionName } from "../activity";

/** A visit ends after 30 minutes without activity, as in the app counts. */
const VISIT_GAP_MIN = 30;
/** Usage records are kept 13 months, then deleted. */
export const KEEP_MONTHS = 13;

/**
 * Something the person did, in the account they were working in. The person is
 * the one signed in for this request (a team member or client in someone
 * else's account), else the account owner.
 */
export async function logAction(
  accountId: number,
  name: ActionName,
  detail?: string | null,
): Promise<void> {
  try {
    const actor = requestContext()?.actor;
    const person = actor && actor.ownerId === accountId ? actor.personId : accountId;
    await exec(
      "INSERT INTO user_activity (user_id, account_id, kind, name, detail) VALUES (?, ?, 'action', ?, ?)",
      [person, accountId, name, detail ? detail.slice(0, 120) : null],
    );
  } catch (error) {
    console.error("Recording activity failed:", error);
  }
}

export type VisitInput = {
  personId: number;
  accountId: number;
  /** The tab open in the app, if any. */
  tab: string | null;
  userAgent: string;
  width?: unknown;
  timeZone?: unknown;
  language?: unknown;
};

const ZONE_RE = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/;

/**
 * The app was opened or a tab was opened. Starts a new visit (with the device)
 * after 30 minutes without activity. The same tab twice within a minute counts once.
 */
export async function recordVisit(input: VisitInput): Promise<void> {
  if (isBot(input.userAgent)) return;
  try {
    const last = await first<{ at: Date | string; kind: string; name: string; recent: number }>(
      `SELECT at, kind, name, at > UTC_TIMESTAMP() - INTERVAL 1 MINUTE AS recent
         FROM user_activity
        WHERE user_id = ? AND at > UTC_TIMESTAMP() - INTERVAL ${VISIT_GAP_MIN} MINUTE
        ORDER BY id DESC LIMIT 1`,
      [input.personId],
    );
    if (!last) {
      const { browser, os } = uaFamily(input.userAgent);
      const tz =
        typeof input.timeZone === "string" &&
        input.timeZone.length <= 50 &&
        ZONE_RE.test(input.timeZone)
          ? input.timeZone
          : null;
      const lang =
        typeof input.language === "string" && /^[a-z]{2,3}\b/i.test(input.language)
          ? input.language.slice(0, 3).split("-")[0]!.toLowerCase()
          : null;
      await exec(
        `INSERT INTO user_activity (user_id, account_id, kind, name, device, browser, os, tz, lang)
         VALUES (?, ?, 'visit', 'visit', ?, ?, ?, ?, ?)`,
        [
          input.personId,
          input.accountId,
          deviceFor(input.width, input.userAgent),
          browser,
          os,
          tz,
          lang,
        ],
      );
    }
    if (!input.tab || !/^[a-z]{2,20}$/.test(input.tab)) return;
    if (last && Number(last.recent) && last.kind === "tab" && last.name === input.tab) return;
    await exec(
      "INSERT INTO user_activity (user_id, account_id, kind, name) VALUES (?, ?, 'tab', ?)",
      [input.personId, input.accountId, input.tab],
    );
  } catch (error) {
    console.error("Recording a visit failed:", error);
  }
}

/** Runs daily with the other clean ups. */
export async function purgeOldActivity(): Promise<void> {
  await exec(
    `DELETE FROM user_activity WHERE at < UTC_TIMESTAMP() - INTERVAL ${KEEP_MONTHS} MONTH`,
  );
  await exec(`DELETE FROM sign_ins WHERE at < UTC_TIMESTAMP() - INTERVAL ${SIGN_IN_MONTHS} MONTH`);
}

/** Sign in history is kept 12 months, for security and support. */
export const SIGN_IN_MONTHS = 12;

/** A sign in: when, the IP address and the browser string, for the admin. */
export async function recordSignIn(
  userId: number,
  ip: string | null,
  userAgent: string | null,
): Promise<void> {
  try {
    const ua = userAgent ?? "";
    const { browser, os } = uaFamily(ua);
    const address = ip && /^[0-9a-fA-F.:]{3,45}$/.test(ip) ? ip : null;
    await exec(
      "INSERT INTO sign_ins (user_id, ip, user_agent, device, browser, os) VALUES (?, ?, ?, ?, ?, ?)",
      [
        userId,
        address,
        ua ? ua.slice(0, 512) : null,
        ua ? deviceFor(undefined, ua) : null,
        browser,
        os,
      ],
    );
  } catch (error) {
    console.error("Recording a sign in failed:", error);
  }
}
