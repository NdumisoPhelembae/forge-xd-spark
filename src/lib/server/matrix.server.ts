// Competitor Keyword Matrix, per site. Pro and above. Keywords are checked
// weekly against stored SERPs (shared across accounts for 7 days), and each
// check is saved as a snapshot so positions can be compared over time.
// Server only.
import { keywordPool } from "./addons.server";
import type { SerpFeatures } from "../serp-features";
import { exec, first, rows } from "./db.server";
import {
  classifyGap,
  cleanKeyword,
  guessIntent,
  hostKey,
  INTENTS,
  priorityFor,
  rankFor,
  COUNTRIES,
  type Device,
  type GapType,
  type Intent,
  type MatrixRow,
} from "../matrix";
import { PLANS, planFor, type PlanId } from "../plans";
import { activeSiteId } from "./sites.server";
import * as dfs from "./dataforseo.server";

export class MatrixError extends Error {}

type User = { id: number; plan: PlanId };
const SNAPSHOT_DAYS = 6;
const MANUAL_DAYS = 7;
const RETENTION_MONTHS = 36;

/** How far back the matrix shows history: 36 months on Agency (Ndumiso, 30 November 2026). */
export function matrixHistoryMonths(plan: PlanId): number {
  if (plan === "agency" || plan === "enterprise") return 36;
  const h = planFor(plan).limits.historyMonths;
  return typeof h === "number" ? h : 0;
}

export function matrixAvailable(plan: PlanId): boolean {
  return planFor(plan).limits.competitorKeywords > 0;
}

/**
 * Internal monthly paid data budget per account (guide: Agency $25). Free is $0: nothing on
 * Free may cost paid data (Ndumiso, 4 December 2026). Paid plans are to be revised.
 */
/**
 * The paid data hard cap a month: 20% of the plan's monthly price (Ndumiso's
 * rule, 4 December 2026: aim for 10 to 15%, never above 20%). Add-on packs raise
 * it by 20% of their price, inside checkBudget.
 */
export function monthlyBudget(plan: PlanId): number {
  if (plan === "free") return 0;
  if (plan === "enterprise") return monthlyBudget("agency");
  const price = PLANS[plan].monthlyUsd ?? 0;
  return Math.round(price * 0.2 * 100) / 100;
}

/**
 * Extra countries a site can be tracked in beyond its main market. Each keyword
 * counts once per country against the keyword allowance and costs a search per
 * country, so the monthly data budget covers it.
 */
export function extraCountriesAllowed(plan: PlanId): number {
  if (plan === "agency" || plan === "enterprise") return 4;
  return plan === "pro" ? 2 : 0;
}

type Settings = {
  location: number;
  device: Device;
  competitors: string[];
  /** Extra countries tracked beside the main one. */
  extraLocations: number[];
};

/** Every country a site is tracked in, main first. */
const allLocations = (s: Settings) => [s.location, ...s.extraLocations];

/** Keyword slots used: each keyword counts once per country. */
async function slotsUsed(where: "site" | "user", id: number): Promise<number> {
  const list = await rows<{ site_id: number; n: number; extras: number }>(
    `SELECT k.site_id, COUNT(*) AS n,
        (SELECT COUNT(*) FROM matrix_locations l WHERE l.site_id = k.site_id) AS extras
       FROM matrix_keywords k WHERE ${where === "site" ? "k.site_id" : "k.user_id"} = ?
      GROUP BY k.site_id`,
    [id],
  );
  return list.reduce((sum, r) => sum + Number(r.n) * (1 + Number(r.extras)), 0);
}

async function siteFor(user: User): Promise<{ id: number; host: string }> {
  if (!matrixAvailable(user.plan))
    throw new MatrixError("The Competitor Keyword Matrix is on Pro and above.");
  const id = await activeSiteId(user.id);
  const site = id
    ? await first<{ id: number; url: string }>("SELECT id, url FROM sites WHERE id = ?", [id])
    : null;
  if (!site) throw new MatrixError("Add a site first.");
  return { id: Number(site.id), host: hostKey(site.url) };
}

export async function settingsFor(siteId: number): Promise<Settings | null> {
  const row = await first<{ location: number; device: string; competitors: string }>(
    "SELECT location, device, competitors FROM matrix_settings WHERE site_id = ?",
    [siteId],
  );
  if (!row) return null;
  const extras = await rows<{ location: number }>(
    "SELECT location FROM matrix_locations WHERE site_id = ? ORDER BY location",
    [siteId],
  );
  return {
    location: Number(row.location),
    device: row.device === "desktop" ? "desktop" : "mobile",
    competitors: JSON.parse(row.competitors) as string[],
    extraLocations: extras.map((e) => Number(e.location)).filter((l) => l !== Number(row.location)),
  };
}

export async function saveSettings(
  user: User,
  input: { location: unknown; device: unknown; competitors: unknown; extraLocations?: unknown },
): Promise<void> {
  const site = await siteFor(user);
  const location = Number(input.location);
  if (!COUNTRIES.some((c) => c.code === location)) throw new MatrixError("Choose a country.");
  const device: Device = input.device === "desktop" ? "desktop" : "mobile";
  const limit = planFor(user.plan).limits.competitorsPerSite;
  const list = (Array.isArray(input.competitors) ? input.competitors : [])
    .map((c) => hostKey(String(c ?? "")))
    .filter((c) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(c) && c !== site.host);
  const competitors = [...new Set(list)];
  if (competitors.length > limit)
    throw new MatrixError(`Track up to ${limit} competitors per site.`);
  const old = await settingsFor(site.id);
  const extras = [
    ...new Set(
      (Array.isArray(input.extraLocations) ? input.extraLocations : (old?.extraLocations ?? []))
        .map(Number)
        .filter((l) => l !== location && COUNTRIES.some((c) => c.code === l)),
    ),
  ];
  const allowed = extraCountriesAllowed(user.plan);
  if (extras.length > allowed)
    throw new MatrixError(
      allowed
        ? `Track up to ${allowed} more countries per site on your plan.`
        : "Tracking more than one country is on Pro and Agency.",
    );
  // Each keyword counts once per country, so more countries must still fit the allowance.
  if (extras.length > (old?.extraLocations.length ?? 0)) {
    const keywords = Number(
      (
        await first<{ n: number }>("SELECT COUNT(*) AS n FROM matrix_keywords WHERE site_id = ?", [
          site.id,
        ])
      )?.n ?? 0,
    );
    const limits = planFor(user.plan).limits;
    const siteSlots = keywords * (1 + extras.length);
    const accountSlots =
      (await slotsUsed("user", user.id)) - (await slotsUsed("site", site.id)) + siteSlots;
    if (
      siteSlots > limits.competitorKeywordsPerSite ||
      accountSlots > (await keywordPool(user.id, user.plan))
    )
      throw new MatrixError(
        `${keywords} keywords in ${1 + extras.length} countries count as ${siteSlots}, more than your plan allows. Track fewer keywords or countries.`,
      );
  }
  await exec(
    `INSERT INTO matrix_settings (site_id, location, device, competitors) VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE location = VALUES(location), device = VALUES(device), competitors = VALUES(competitors)`,
    [site.id, location, device, JSON.stringify(competitors)],
  );
  await exec("DELETE FROM matrix_locations WHERE site_id = ?", [site.id]);
  for (const l of extras)
    await exec("INSERT IGNORE INTO matrix_locations (site_id, location) VALUES (?, ?)", [
      site.id,
      l,
    ]);
  // A new country or device needs new results; new competitors are read from stored SERPs.
  const added =
    !old ||
    old.location !== location ||
    old.device !== device ||
    extras.some((l) => !old.extraLocations.includes(l));
  if (added) await refreshSite(user, site.id).catch(() => 0);
  else await snapshotSite(site.id, true);
}

export async function addKeywords(
  user: User,
  raw: string[],
): Promise<{ added: number; queued: number }> {
  const site = await siteFor(user);
  const settings = await settingsFor(site.id);
  if (!settings) throw new MatrixError("Choose the country and competitors first.");
  const limits = planFor(user.plan).limits;
  const words = [...new Set(raw.map(cleanKeyword).filter((k) => k.length >= 2))];
  // Slots: each keyword counts once per country the site is tracked in.
  const countries = 1 + settings.extraLocations.length;
  const siteCount = await slotsUsed("site", site.id);
  const accountCount = await slotsUsed("user", user.id);
  const existing = new Set(
    (
      await rows<{ keyword: string }>("SELECT keyword FROM matrix_keywords WHERE site_id = ?", [
        site.id,
      ])
    ).map((r) => r.keyword),
  );
  const fresh = words.filter((w) => !existing.has(w));
  const room = Math.floor(
    Math.min(
      limits.competitorKeywordsPerSite - siteCount,
      (await keywordPool(user.id, user.plan)) - accountCount,
    ) / countries,
  );
  if (fresh.length > room) {
    throw new MatrixError(
      room <= 0
        ? `You are tracking the most keywords your plan allows (${limits.competitorKeywordsPerSite} for this site${countries > 1 ? `, counting each of ${countries} countries` : ""}).`
        : `Only ${room} more keyword${room === 1 ? "" : "s"} fit on your plan${countries > 1 ? ` across ${countries} countries` : ""}. Remove some or add fewer.`,
    );
  }
  const brand = [site.host.split(".")[0] ?? ""];
  for (const k of fresh) {
    await exec(
      "INSERT IGNORE INTO matrix_keywords (site_id, user_id, keyword, intent) VALUES (?, ?, ?, ?)",
      [site.id, user.id, k, guessIntent(k, brand)],
    );
  }
  let queued = 0;
  for (const location of allLocations(settings))
    queued += await dfs.requestSerps(
      user.id,
      monthlyBudget(user.plan),
      fresh,
      location,
      settings.device,
    );
  await snapshotSite(site.id);
  return { added: fresh.length, queued };
}

export async function setIntent(user: User, keywordId: number, intent: unknown): Promise<void> {
  const site = await siteFor(user);
  if (!(INTENTS as readonly string[]).includes(intent as string))
    throw new MatrixError("Choose an intent.");
  await exec("UPDATE matrix_keywords SET intent = ? WHERE id = ? AND site_id = ?", [
    intent,
    keywordId,
    site.id,
  ]);
}

export async function removeKeyword(user: User, keywordId: number): Promise<void> {
  const site = await siteFor(user);
  await exec("DELETE FROM matrix_keywords WHERE id = ? AND site_id = ?", [keywordId, site.id]);
}

/** Agency: one manual refresh per keyword per week. */
export async function refreshKeyword(user: User, keywordId: number): Promise<void> {
  const site = await siteFor(user);
  if (user.plan !== "agency" && user.plan !== "enterprise")
    throw new MatrixError("Manual refreshes are on Agency. Pro refreshes every week on its own.");
  const row = await first<{ keyword: string; recent: number }>(
    `SELECT keyword, (last_manual IS NOT NULL AND last_manual > UTC_TIMESTAMP() - INTERVAL ? DAY) AS recent
       FROM matrix_keywords WHERE id = ? AND site_id = ?`,
    [MANUAL_DAYS, keywordId, site.id],
  );
  if (!row) throw new MatrixError("That keyword was not found.");
  if (Number(row.recent))
    throw new MatrixError("This keyword was refreshed by hand in the last 7 days.");
  const settings = (await settingsFor(site.id))!;
  if (await dfs.freshSerp(row.keyword, settings.location, settings.device, 1))
    throw new MatrixError(
      "This keyword was checked in the last 24 hours. Search results rarely change faster.",
    );
  for (const location of allLocations(settings))
    await dfs.requestSerps(
      user.id,
      monthlyBudget(user.plan),
      [row.keyword],
      location,
      settings.device,
      fetch,
      true,
    );
  await exec("UPDATE matrix_keywords SET last_manual = UTC_TIMESTAMP() WHERE id = ?", [keywordId]);
}

export async function suggestCompetitors(user: User) {
  const site = await siteFor(user);
  const settings = await settingsFor(site.id);
  if (!settings) throw new MatrixError("Choose the country first.");
  const row = await first<{ discovered: string | null; recent: number }>(
    `SELECT discovered, (discovered_at IS NOT NULL AND discovered_at > UTC_TIMESTAMP() - INTERVAL 30 DAY) AS recent
       FROM matrix_settings WHERE site_id = ?`,
    [site.id],
  );
  if (row?.discovered && Number(row.recent))
    return JSON.parse(row.discovered) as Awaited<ReturnType<typeof dfs.discoverCompetitors>>;
  const found = await dfs.discoverCompetitors(
    user.id,
    monthlyBudget(user.plan),
    site.host,
    settings.location,
  );
  await exec(
    "UPDATE matrix_settings SET discovered = ?, discovered_at = UTC_TIMESTAMP() WHERE site_id = ?",
    [JSON.stringify(found), site.id],
  );
  return found;
}

// ---------- snapshots ----------

/** Saves a snapshot for each keyword and country with a stored SERP and no snapshot in the last 6 days. */
export async function snapshotSite(siteId: number, replaceToday = false): Promise<number> {
  const settings = await settingsFor(siteId);
  if (!settings) return 0;
  let saved = 0;
  for (const location of allLocations(settings))
    saved += await snapshotCountry(siteId, settings, location, replaceToday);
  return saved;
}

async function snapshotCountry(
  siteId: number,
  settings: Settings,
  location: number,
  replaceToday: boolean,
): Promise<number> {
  const site = await first<{ url: string }>("SELECT url FROM sites WHERE id = ?", [siteId]);
  if (!site) return 0;
  const host = hostKey(site.url);
  const keywords = await rows<{ id: number; keyword: string; last: Date | string | null }>(
    `SELECT k.id, k.keyword, MAX(s.captured_on) AS last FROM matrix_keywords k
       LEFT JOIN matrix_snapshots s ON s.keyword_id = k.id AND s.checked IS NOT NULL AND s.location = ?
      WHERE k.site_id = ? GROUP BY k.id, k.keyword`,
    [location, siteId],
  );
  let saved = 0;
  for (const k of keywords) {
    const lastDay = k.last ? new Date(k.last).getTime() : 0;
    const due = !lastDay || Date.now() - lastDay > SNAPSHOT_DAYS * 86_400_000;
    if (!due && !replaceToday) continue;
    const serp = await dfs.freshSerp(k.keyword, location, settings.device);
    if (!serp) continue;
    const you = rankFor(serp.items, host);
    const yourUrl = you === null ? null : (serp.items.find((i) => i.rank === you)?.url ?? null);
    const comps = settings.competitors.map((d) => ({ domain: d, rank: rankFor(serp.items, d) }));
    const gap = classifyGap(
      you,
      comps.map((c) => c.rank),
    );
    const day = serp.fetchedAt.slice(0, 10);
    await exec(
      `INSERT INTO matrix_snapshots (keyword_id, location, captured_on, you, your_url, competitors, gap, checked) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE you = VALUES(you), your_url = VALUES(your_url), competitors = VALUES(competitors), gap = VALUES(gap), checked = VALUES(checked)`,
      [
        k.id,
        location,
        day,
        you,
        yourUrl,
        JSON.stringify(comps),
        gap,
        Math.max(0, ...serp.items.map((i) => i.rank)),
      ],
    );
    saved += 1;
  }
  return saved;
}

/** Queues SERPs for a site's keywords that are due, then saves what is already stored. */
export async function refreshSite(user: User, siteId: number): Promise<number> {
  const settings = await settingsFor(siteId);
  if (!settings) return 0;
  let queued = 0;
  for (const location of allLocations(settings)) {
    const due = await rows<{ keyword: string }>(
      // Due: no full depth snapshot (checked is set) in this country in the last 6 days.
      `SELECT k.keyword FROM matrix_keywords k LEFT JOIN matrix_snapshots s
          ON s.keyword_id = k.id AND s.checked IS NOT NULL AND s.location = ?
        WHERE k.site_id = ? GROUP BY k.id, k.keyword
       HAVING MAX(s.captured_on) IS NULL OR MAX(s.captured_on) < UTC_DATE() - INTERVAL ? DAY`,
      [location, siteId, SNAPSHOT_DAYS],
    );
    queued += await dfs.requestSerps(
      user.id,
      monthlyBudget(user.plan),
      due.map((d) => d.keyword),
      location,
      settings.device,
    );
  }
  await snapshotSite(siteId);
  return queued;
}

/** Hourly: weekly refresh for every site, grouped volume lookups, and old snapshot clean up. */
export async function weeklyJob(): Promise<void> {
  if (!dfs.dfsConfigured()) return;
  const sites = await rows<{ site_id: number; user_id: number; plan: string }>(
    `SELECT DISTINCT k.site_id, u.id AS user_id, u.plan FROM matrix_keywords k
       JOIN sites s ON s.id = k.site_id JOIN users u ON u.id = s.user_id`,
  );
  for (const s of sites) {
    const plan = planFor(s.plan).id;
    if (!matrixAvailable(plan)) continue;
    try {
      await refreshSite({ id: Number(s.user_id), plan }, Number(s.site_id));
    } catch (error) {
      if (!(error instanceof dfs.DfsError))
        console.error(`Matrix refresh failed for site ${s.site_id}:`, error);
    }
  }
  const { queueAll } = await import("./gap-cpc.server");
  await queueAll().catch((error) => console.error("Cost per click queue failed:", error));
  await dfs
    .requestVolumes()
    .catch((error) => console.error("Search volume request failed:", error));
  await exec("DELETE FROM matrix_snapshots WHERE captured_on < UTC_DATE() - INTERVAL ? MONTH", [
    RETENTION_MONTHS,
  ]);
  await exec("DELETE FROM dfs_serp WHERE fetched_at < UTC_TIMESTAMP() - INTERVAL ? MONTH", [
    RETENTION_MONTHS,
  ]);
}

/** Every few minutes while tasks are waiting: collect them and save snapshots. */
export async function collectJob(): Promise<void> {
  if (!dfs.dfsConfigured()) return;
  const waiting = await first<{ n: number }>("SELECT COUNT(*) AS n FROM dfs_tasks");
  if (!Number(waiting?.n)) return;
  const got = await dfs.collectReady();
  if (!got.serps.length) return;
  // Tags are country|device|keyword; any site tracking that keyword in that country.
  const sites = await rows<{ site_id: number }>(
    `SELECT DISTINCT k.site_id FROM matrix_keywords k JOIN matrix_settings s ON s.site_id = k.site_id
       LEFT JOIN matrix_locations l ON l.site_id = k.site_id
      WHERE CONCAT(s.location, '|', s.device, '|', k.keyword) IN (${got.serps.map(() => "?").join(",")})
         OR CONCAT(l.location, '|', s.device, '|', k.keyword) IN (${got.serps.map(() => "?").join(",")})`,
    [...got.serps, ...got.serps],
  );
  for (const s of sites) await snapshotSite(Number(s.site_id));
}

// ---------- reading ----------

export type MatrixState = {
  available: boolean;
  configured: boolean;
  siteUrl: string | null;
  settings: Settings | null;
  /** The country the site's search impressions come from most: the default before setup. */
  suggestedLocation?: number | null;
  /** The country the table shows, the main one unless another was chosen. */
  viewing: number | null;
  extraCountries: number;
  limits: { keywords: number; competitors: number; manual: boolean };
  rows: MatrixRow[];
  waiting: number;
  compare: { months: number; options: number[] };
  spend: { month: number; budget: number };
  historyMonths: number;
  /** When Google was last checked for these keywords. Sent to ForgeXD admins only. */
  lastCheck?: import("../last-check").LastCheck;
};

type SnapshotRow = {
  checked?: number | null;
  keyword_id: number;
  captured_on: Date | string;
  you: number | null;
  your_url: string | null;
  competitors: string;
  gap: string;
};

const day = (d: Date | string) =>
  typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);

export async function matrixState(
  user: User,
  compareMonths = 3,
  country: number | null = null,
): Promise<MatrixState> {
  const limits = planFor(user.plan).limits;
  const historyMonths = matrixHistoryMonths(user.plan);
  const options = [1, 3, 6, 12, 16, 24, 36].filter((m) => m <= historyMonths);
  const months = options.includes(compareMonths) ? compareMonths : (options[1] ?? options[0] ?? 0);
  const base: MatrixState = {
    available: matrixAvailable(user.plan),
    configured: dfs.dfsConfigured(),
    siteUrl: null,
    settings: null,
    viewing: null,
    extraCountries: extraCountriesAllowed(user.plan),
    limits: {
      keywords: limits.competitorKeywordsPerSite,
      competitors: limits.competitorsPerSite,
      manual: user.plan === "agency" || user.plan === "enterprise",
    },
    rows: [],
    waiting: 0,
    compare: { months, options },
    spend: { month: 0, budget: monthlyBudget(user.plan) },
    historyMonths,
  };
  const id = await activeSiteId(user.id);
  const site = id
    ? await first<{ id: number; url: string }>("SELECT id, url FROM sites WHERE id = ?", [id])
    : null;
  if (!site || !base.available) return { ...base, siteUrl: site?.url ?? null };
  const settings = await settingsFor(Number(site.id));
  if (!settings) {
    const { mainCountry } = await import("./gsc-archive.server");
    base.suggestedLocation = await mainCountry(Number(site.id));
  }
  const viewing =
    settings && country && allLocations(settings).includes(country)
      ? country
      : (settings?.location ?? null);
  const keywords = await rows<{ id: number; keyword: string; intent: string }>(
    "SELECT id, keyword, intent FROM matrix_keywords WHERE site_id = ? ORDER BY keyword",
    [site.id],
  );
  const snaps = keywords.length
    ? await rows<SnapshotRow>(
        `SELECT keyword_id, captured_on, you, your_url, competitors, gap, checked FROM matrix_snapshots
          WHERE location = ? AND keyword_id IN (${keywords.map(() => "?").join(",")}) ORDER BY captured_on DESC`,
        [viewing, ...keywords.map((k) => k.id)],
      )
    : [];
  const volumes = settings
    ? await rows<{ keyword: string; volume: number | null; cpc: number | null }>(
        "SELECT keyword, volume, cpc FROM dfs_volume WHERE location = ?",
        [viewing],
      )
    : [];
  const volumeOf = new Map(volumes.map((v) => [v.keyword, v]));
  // The latest search features per keyword (AI Overview, snippet, ads), newest first.
  const featureRows =
    settings && keywords.length
      ? await rows<{ keyword: string; features: string }>(
          `SELECT keyword, features FROM dfs_serp
            WHERE location = ? AND device = ? AND features IS NOT NULL
              AND keyword IN (${keywords.map(() => "?").join(",")})
            ORDER BY id DESC`,
          [viewing, settings.device, ...keywords.map((k) => k.keyword)],
        )
      : [];
  const featuresOf = new Map<string, SerpFeatures>();
  for (const r of featureRows)
    if (!featuresOf.has(r.keyword))
      try {
        featuresOf.set(r.keyword, JSON.parse(r.features) as SerpFeatures);
      } catch {
        // Skip a broken row.
      }
  const cutoff = new Date();
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  const cutoffDay = cutoff.toISOString().slice(0, 10);
  const rowsOut: MatrixRow[] = keywords.map((k) => {
    const mine = snaps.filter((s) => Number(s.keyword_id) === Number(k.id));
    const latest = mine[0];
    const earlier = mine.find((s) => day(s.captured_on) <= cutoffDay);
    const comps = latest
      ? (JSON.parse(latest.competitors) as Array<{ domain: string; rank: number | null }>)
      : [];
    const v = volumeOf.get(k.keyword);
    const intent = (INTENTS as readonly string[]).includes(k.intent)
      ? (k.intent as Intent)
      : "Informational";
    const gap = latest ? (latest.gap as GapType) : null;
    return {
      keywordId: Number(k.id),
      keyword: k.keyword,
      intent,
      volume: v?.volume === null || v?.volume === undefined ? null : Number(v.volume),
      cpc: v?.cpc === null || v?.cpc === undefined ? null : Math.round(Number(v.cpc) * 100) / 100,
      you: latest?.you ?? null,
      competitors: (settings?.competitors ?? []).map(
        (d) => comps.find((c) => c.domain === d)?.rank ?? null,
      ),
      gap,
      priority: gap ? priorityFor(v?.volume ?? null, intent, gap) : null,
      checkedOn: latest ? day(latest.captured_on) : null,
      before: earlier
        ? { on: day(earlier.captured_on), you: earlier.you, gap: earlier.gap as GapType }
        : null,
      yourUrl: latest?.your_url ?? null,
      checkedTop: latest?.checked ?? null,
      features: featuresOf.get(k.keyword) ?? null,
    };
  });
  const waiting = settings
    ? Number(
        (
          await first<{ n: number }>(
            `SELECT COUNT(*) AS n FROM dfs_tasks t JOIN matrix_keywords k
               ON t.tag = CONCAT(?, '|', ?, '|', k.keyword) WHERE k.site_id = ? AND t.kind = 'serp'`,
            [viewing, settings.device, site.id],
          )
        )?.n ?? 0,
      )
    : 0;
  return {
    ...base,
    siteUrl: site.url,
    settings,
    viewing,
    rows: rowsOut,
    waiting,
    spend: {
      month: Math.round((await dfs.spentThisMonth(user.id)) * 100) / 100,
      budget: monthlyBudget(user.plan),
    },
  };
}

/** Every saved position for one keyword, oldest first, for its history chart. */
export async function keywordHistory(user: User, keywordId: number, country: number | null = null) {
  const site = await siteFor(user);
  const owned = await first("SELECT id FROM matrix_keywords WHERE id = ? AND site_id = ?", [
    keywordId,
    site.id,
  ]);
  if (!owned) throw new MatrixError("That keyword was not found.");
  const months = matrixHistoryMonths(user.plan);
  const settings = await settingsFor(site.id);
  const location =
    settings && country && allLocations(settings).includes(country)
      ? country
      : (settings?.location ?? 0);
  const list = await rows<SnapshotRow>(
    `SELECT keyword_id, captured_on, you, your_url, competitors, gap FROM matrix_snapshots
      WHERE keyword_id = ? AND location = ? AND captured_on >= UTC_DATE() - INTERVAL ? MONTH ORDER BY captured_on`,
    [keywordId, location, months],
  );
  return list.map((s) => ({
    on: day(s.captured_on),
    you: s.you,
    competitors: JSON.parse(s.competitors) as Array<{ domain: string; rank: number | null }>,
    gap: s.gap as GapType,
  }));
}

/** The latest stored top 20 for a tracked keyword, so the user can see exactly what was checked. */
export async function keywordSerp(user: User, keywordId: number, country: number | null = null) {
  const site = await siteFor(user);
  const k = await first<{ keyword: string }>(
    "SELECT keyword FROM matrix_keywords WHERE id = ? AND site_id = ?",
    [keywordId, site.id],
  );
  if (!k) throw new MatrixError("That keyword was not found.");
  const settings = await settingsFor(site.id);
  if (!settings) throw new MatrixError("Choose the country first.");
  const location =
    country && allLocations(settings).includes(country) ? country : settings.location;
  const serp = await dfs.freshSerp(k.keyword, location, settings.device, 3650);
  return serp ? { fetchedAt: serp.fetchedAt, items: serp.items, info: serp.info } : null;
}

// ---------- keyword ideas from competitors' rankings ----------

// Every 60 days from 5 December 2026 (was 30), inside the spending rule.
const IDEAS_DAYS = 60;
const IDEAS_PER_COMPETITOR = 500;
const OWN_KEYWORDS = 1000;
const MAX_IDEAS = 1500;

export type Idea = {
  keyword: string;
  volume: number | null;
  cpc: number | null;
  intent: Intent;
  competitors: Array<{ domain: string; rank: number; url: string }>;
  you: number | null;
};

export type IdeasState = {
  fetchedAt: string | null;
  nextAt: string | null;
  ideas: Array<Idea & { tracked: boolean }>;
};

function toIntent(main: string | null): Intent {
  if (main === "navigational") return "Navigational";
  if (main === "transactional" || main === "commercial") return "Transactional";
  return "Informational";
}

export async function ideasState(user: User): Promise<IdeasState> {
  const site = await siteFor(user);
  const row = await first<{ data: string; fetched_at: Date | string }>(
    "SELECT data, fetched_at FROM matrix_ideas WHERE site_id = ?",
    [site.id],
  );
  if (!row) return { fetchedAt: null, nextAt: null, ideas: [] };
  const tracked = new Set(
    (
      await rows<{ keyword: string }>("SELECT keyword FROM matrix_keywords WHERE site_id = ?", [
        site.id,
      ])
    ).map((r) => r.keyword),
  );
  const fetched = new Date(row.fetched_at);
  return {
    fetchedAt: fetched.toISOString(),
    nextAt: new Date(fetched.getTime() + IDEAS_DAYS * 86_400_000).toISOString(),
    ideas: (JSON.parse(row.data) as Idea[]).map((i) => ({ ...i, tracked: tracked.has(i.keyword) })),
  };
}

/**
 * Pulls what each competitor ranks for in the top 20 (500 searches each) and
 * what the site ranks for, once per site every 30 days, and keeps the searches
 * at least one competitor ranks for, with the site's own position if any.
 */
export async function refreshIdeas(user: User, f: typeof fetch = fetch): Promise<IdeasState> {
  const site = await siteFor(user);
  const settings = await settingsFor(site.id);
  if (!settings?.competitors.length) throw new MatrixError("Add at least one competitor first.");
  const recent = await first<{ fetched_at: Date | string }>(
    "SELECT fetched_at FROM matrix_ideas WHERE site_id = ? AND fetched_at > UTC_TIMESTAMP() - INTERVAL ? DAY",
    [site.id, IDEAS_DAYS],
  );
  if (recent) {
    const next = new Date(new Date(recent.fetched_at).getTime() + IDEAS_DAYS * 86_400_000);
    throw new MatrixError(
      `Keyword ideas were pulled in the last 30 days. The next pull is possible from ${next.toISOString().slice(0, 10)}.`,
    );
  }
  const budget = monthlyBudget(user.plan);
  const own = await dfs.rankedKeywords(
    user.id,
    budget,
    site.host,
    settings.location,
    OWN_KEYWORDS,
    f,
  );
  const ownRank = new Map(own.map((k) => [k.keyword, k.rank]));
  const byKeyword = new Map<string, Idea>();
  for (const domain of settings.competitors) {
    const list = await dfs.rankedKeywords(
      user.id,
      budget,
      domain,
      settings.location,
      IDEAS_PER_COMPETITOR,
      f,
    );
    for (const k of list) {
      const idea =
        byKeyword.get(k.keyword) ??
        ({
          keyword: k.keyword,
          volume: k.volume,
          cpc: k.cpc === null ? null : Math.round(k.cpc * 100) / 100,
          intent: toIntent(k.intent),
          competitors: [],
          you: ownRank.get(k.keyword) ?? null,
        } satisfies Idea);
      if (!idea.competitors.some((c) => c.domain === domain))
        idea.competitors.push({ domain, rank: k.rank, url: k.url });
      byKeyword.set(k.keyword, idea);
    }
  }
  const ideas = [...byKeyword.values()]
    .sort(
      (a, b) => b.competitors.length - a.competitors.length || (b.volume ?? 0) - (a.volume ?? 0),
    )
    .slice(0, MAX_IDEAS);
  await exec(
    `INSERT INTO matrix_ideas (site_id, data, fetched_at) VALUES (?, ?, UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE data = VALUES(data), fetched_at = VALUES(fetched_at)`,
    [site.id, JSON.stringify(ideas)],
  );
  return ideasState(user);
}
