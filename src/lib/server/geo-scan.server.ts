// The GEO site scan: the GEO page check on the homepage and the site's top
// pages, with the site wide access checks (AI crawlers in robots.txt and the
// firewall, and text in the HTML). The server picks and fetches the pages, the
// browser runs the page check (src/lib/geo-check.ts), and the server stores the
// cleaned result with the access checks it reads itself. Uses the monthly
// allowance the Citation Readiness score had. Server only.
import { exec, first } from "./db.server";
import { fetchPublicPage } from "../page-fetch.server";
import { buildScan, cleanScanPages, type SiteScan } from "../ai-visibility";
import { planFor, type PlanId } from "../plans";
import { activeSiteId } from "./sites.server";
import {
  CitationError,
  citationAvailable,
  pagesToRead,
  RUNS_PER_DAY,
  topPages,
  type CitationPage,
  type PagePick,
} from "./citation.server";

export { CitationError as ScanError };

export type StoredScan = { id: number; createdAt: string; scan: SiteScan };

async function siteFor(userId: number): Promise<{ id: number; url: string }> {
  const id = await activeSiteId(userId);
  const site = id
    ? await first<{ id: number; url: string }>("SELECT id, url FROM sites WHERE id = ?", [id])
    : null;
  if (!site) throw new CitationError("Add a site first.");
  return { id: Number(site.id), url: site.url };
}

export function scanAvailable(plan: PlanId): boolean {
  return citationAvailable(plan);
}

export async function startScan(
  user: { id: number; plan: PlanId },
  chosen: string[],
): Promise<{ id: number; pages: CitationPage[]; pick: PagePick }> {
  if (!scanAvailable(user.plan))
    throw new CitationError("Site scans are not included in your plan.");
  const site = await siteFor(user.id);
  let pick: PagePick = "chosen";
  let list = chosen.filter((a) => a.trim());
  if (!list.length) {
    const top = await topPages(user.id, site);
    if (!top)
      throw new CitationError(
        "Connect Search Console or run a site audit so we can pick your top pages, or choose the pages yourself.",
      );
    list = top.urls;
    pick = top.pick;
  }
  const targets = pagesToRead(site.url, list);
  const today = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM geo_scans WHERE site_id = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY",
    [site.id],
  );
  if (Number(today?.n ?? 0) >= RUNS_PER_DAY)
    throw new CitationError(
      `This site has had ${RUNS_PER_DAY} scans in the last 24 hours. Try again tomorrow.`,
    );
  const monthly = planFor(user.plan).limits.citationPerMonth;
  const { consume, refund } = await import("./usage.server");
  if (monthly !== null && !(await consume(user.id, "citation", monthly)).allowed)
    throw new CitationError(
      `Your plan includes ${monthly} site scan${monthly === 1 ? "" : "s"} a month. More are available on the 1st.`,
    );
  const pages = await Promise.all(
    targets.map(async (t): Promise<CitationPage> => {
      const page = await fetchPublicPage(t.url, { checkOgImage: false });
      return page.ok
        ? { url: page.url, kind: t.kind, ok: true, html: page.html }
        : { url: t.url, kind: t.kind, ok: false, error: page.error };
    }),
  );
  if (!pages.some((p) => p.ok)) {
    if (monthly !== null) await refund(user.id, "citation");
    throw new CitationError(
      "None of the pages could be loaded. Check the site is online and try again.",
    );
  }
  const inserted = await exec("INSERT INTO geo_scans (user_id, site_id) VALUES (?, ?)", [
    user.id,
    site.id,
  ]);
  return { id: Number(inserted.insertId), pages, pick };
}

/** Stores the browser's page checks with the access checks read here. */
export async function saveScan(
  user: { id: number },
  id: number,
  input: unknown,
): Promise<StoredScan> {
  if (!Number.isInteger(id)) throw new CitationError("That scan was not found.");
  const row = await first<{ site_id: number; created_at: Date | string; url: string }>(
    `SELECT g.site_id, g.created_at, s.url FROM geo_scans g JOIN sites s ON s.id = g.site_id
      WHERE g.id = ? AND g.user_id = ? AND g.result IS NULL`,
    [id, user.id],
  );
  if (!row) throw new CitationError("That scan was not found or is already saved.");
  const pages = cleanScanPages(input);
  if (!pages.length) throw new CitationError("No pages were read.");
  const origin = `https://${row.url.replace(/^https?:\/\//, "").split("/")[0]}`;
  const { accessFor } = await import("./ai-access.server");
  const access = await accessFor(origin).catch(() => null);
  const scan = buildScan(pages, access);
  await exec("UPDATE geo_scans SET result = ? WHERE id = ?", [JSON.stringify(scan), id]);
  return { id, createdAt: new Date(row.created_at).toISOString(), scan };
}

export async function latestScan(siteId: number): Promise<StoredScan | null> {
  const row = await first<{ id: number; result: string; created_at: Date | string }>(
    "SELECT id, result, created_at FROM geo_scans WHERE site_id = ? AND result IS NOT NULL ORDER BY id DESC LIMIT 1",
    [siteId],
  );
  if (!row) return null;
  try {
    return {
      id: Number(row.id),
      createdAt: new Date(row.created_at).toISOString(),
      scan: JSON.parse(row.result) as SiteScan,
    };
  } catch {
    return null;
  }
}
