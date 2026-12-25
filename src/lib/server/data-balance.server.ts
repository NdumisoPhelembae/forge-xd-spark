// Watches the data account's balance and emails the ForgeXD inbox before it
// runs out (Ndumiso, 25 December 2026: the balance ran out unnoticed and the
// weekly Google checks stopped). Reading the balance is free. Runs hourly.
// For the owner only: nothing here is shown to customers. Server only.
import { exec, first } from "./db.server";

export type BalanceLevel = "ok" | "low" | "empty";

/** Under this many dollars the checks are about to stop: one site's weekly check costs about $0.06. */
const EMPTY_USD = 0.1;
/** Reminders while it stays there: every 3 days when low, daily when empty. */
const REMIND_HOURS = { low: 72, empty: 24 } as const;
const SEVERITY = { ok: 0, low: 1, empty: 2 } as const;

/** The balance that counts as low, in dollars. */
export function lowBalance(): number {
  const v = Number(process.env["DATAFORSEO_LOW_BALANCE_USD"]);
  return Number.isFinite(v) && v > 0 ? v : 10;
}

export function balanceLevel(balance: number, low = lowBalance()): BalanceLevel {
  if (balance < EMPTY_USD) return "empty";
  return balance < low ? "low" : "ok";
}

/** Whether to email now: when it gets worse, then a reminder while it stays there. */
export function shouldEmail(
  level: BalanceLevel,
  before: BalanceLevel | null,
  emailedAt: Date | null,
  now = new Date(),
): boolean {
  if (level === "ok") return false;
  if (!emailedAt || SEVERITY[level] > SEVERITY[before ?? "ok"]) return true;
  return now.getTime() - emailedAt.getTime() >= REMIND_HOURS[level] * 3_600_000;
}

/** Reads the balance, saves it for the admin and emails when it is low or empty. */
export async function checkBalance(f: typeof fetch = fetch): Promise<BalanceLevel | null> {
  const { dfs, dfsConfigured } = await import("./dataforseo.server");
  if (!dfsConfigured()) return null;
  const { tasks } = await dfs("/appendix/user_data", undefined, f);
  const result = (tasks[0]?.result ?? []) as Array<{ money?: { balance?: unknown } }>;
  const balance = result[0]?.money?.balance;
  // An answer without a balance says nothing about the money: no alarm from it.
  if (typeof balance !== "number" || !Number.isFinite(balance)) {
    console.error("The data account's balance could not be read from its answer.");
    return null;
  }
  const level = balanceLevel(balance);
  const row = await first<{ level: BalanceLevel | null; emailed: Date | string | null }>(
    "SELECT balance_level AS level, balance_emailed_at AS emailed FROM dfs_health WHERE id = 1",
  );
  let emailed = false;
  if (shouldEmail(level, row?.level ?? null, row?.emailed ? new Date(row.emailed) : null))
    emailed = await emailOwner(level, balance);
  // A failed email leaves the time as it was, so the next hour tries again.
  await exec(
    `INSERT INTO dfs_health (id, balance, balance_at, balance_level, balance_emailed_at)
       VALUES (1, ?, UTC_TIMESTAMP(), ?, IF(?, UTC_TIMESTAMP(), NULL))
     ON DUPLICATE KEY UPDATE balance = VALUES(balance), balance_at = VALUES(balance_at),
       balance_level = VALUES(balance_level),
       balance_emailed_at = CASE WHEN ? THEN UTC_TIMESTAMP() WHEN ? = 'ok' THEN NULL
         ELSE balance_emailed_at END`,
    [balance, level, emailed ? 1 : 0, emailed ? 1 : 0, level],
  );
  return level;
}

async function emailOwner(level: BalanceLevel, balance: number): Promise<boolean> {
  const { alertAddress, renderEmail, sendMail } = await import("./mail.server");
  const left = `$${Math.max(0, balance).toFixed(2)}`;
  const subject =
    level === "empty"
      ? "DataForSEO balance is empty: Google checks have stopped"
      : `DataForSEO balance is low: ${left} left`;
  return sendMail(
    alertAddress(),
    `[SEO Intelligence] ${subject}`,
    renderEmail({
      heading: subject,
      paragraphs: [
        level === "empty"
          ? `There is ${left} left on the DataForSEO account. The weekly Google checks, competitor positions, search volumes, backlinks and AI answers cannot update until it is topped up. Saved data keeps showing meanwhile.`
          : `There is ${left} left on the DataForSEO account. When it reaches zero, the weekly Google checks, competitor positions, search volumes, backlinks and AI answers stop updating.`,
        "Log in and click Add Funds. Checks carry on by themselves within an hour or two of the top up.",
      ],
      button: { label: "Top up DataForSEO", url: "https://app.dataforseo.com" },
    }),
  ).catch(() => false);
}
