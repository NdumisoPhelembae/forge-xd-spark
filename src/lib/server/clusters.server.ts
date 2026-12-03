// Cluster architecture audit (Topical Authority Playbook), per site. Pro and
// above. Server only.
import { exec, first, rows } from "./db.server";
import { fetchPublicPage, validateTarget } from "../page-fetch.server";
import {
  MAX_CLUSTERS,
  MAX_POSTS,
  POST_TYPES,
  analyseCluster,
  guessType,
  linkKey,
  type ClusterResult,
  type PageScan,
  type PostType,
} from "../clusters";
import { parsePage } from "../site-audit";
import { planFor, type PlanId } from "../plans";
import { activeSiteId } from "./sites.server";

export class ClusterError extends Error {}

type User = { id: number; plan: PlanId };
const COOLDOWN_SECONDS = 120;

export type ClusterView = {
  id: number;
  name: string;
  destination: string;
  posts: Array<{ id: number; url: string; title: string; type: PostType }>;
  result: ClusterResult | null;
  /** Content calendar items tagged with this cluster that are not live yet. */
  planned?: Array<{ id: number; headline: string; status: string; publishOn: string | null }>;
};

export function clustersAvailable(plan: PlanId): boolean {
  return planFor(plan).limits.clusterAudit;
}

async function siteFor(user: User): Promise<{ id: number; host: string }> {
  if (!clustersAvailable(user.plan))
    throw new ClusterError("The cluster audit is on Pro and above.");
  const id = await activeSiteId(user.id);
  const site = id
    ? await first<{ id: number; url: string }>("SELECT id, url FROM sites WHERE id = ?", [id])
    : null;
  if (!site) throw new ClusterError("Add a site first.");
  return {
    id: Number(site.id),
    host: site.url
      .replace(/^https?:\/\//, "")
      .split("/")[0]!
      .toLowerCase()
      .replace(/^www\./, ""),
  };
}

/** Accepts only addresses on the site itself. */
export function siteAddress(raw: string, host: string): string {
  const typed = raw.trim();
  let url: URL;
  try {
    url = validateTarget(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`);
  } catch {
    throw new ClusterError(`"${typed.slice(0, 80)}" is not a valid web address.`);
  }
  if (url.hostname.toLowerCase().replace(/^www\./, "") !== host)
    throw new ClusterError(`${url.hostname} is not part of ${host}. Use pages from this site.`);
  url.hash = "";
  return url.href;
}

async function ownCluster(user: User, id: number): Promise<{ id: number; siteHost: string }> {
  const site = await siteFor(user);
  const row = await first<{ id: number }>(
    "SELECT id FROM clusters WHERE id = ? AND user_id = ? AND site_id = ?",
    [id, user.id, site.id],
  );
  if (!row) throw new ClusterError("That cluster was not found.");
  return { id: Number(row.id), siteHost: site.host };
}

export async function listClusters(user: User): Promise<ClusterView[]> {
  const site = await siteFor(user);
  const list = await rows<{ id: number; name: string; destination: string; result: string | null }>(
    "SELECT id, name, destination, result FROM clusters WHERE site_id = ? AND user_id = ? ORDER BY id",
    [site.id, user.id],
  );
  if (!list.length) return [];
  const posts = await rows<{
    id: number;
    cluster_id: number;
    url: string;
    title: string;
    type: string;
  }>(
    `SELECT id, cluster_id, url, title, type FROM cluster_posts
      WHERE cluster_id IN (${list.map(() => "?").join(",")}) ORDER BY id`,
    list.map((c) => c.id),
  );
  const planned = await rows<{
    id: number;
    cluster_id: number;
    headline: string;
    status: string;
    publish_on: Date | string | null;
  }>(
    `SELECT id, cluster_id, headline, status, publish_on FROM calendar_items
      WHERE site_id = ? AND status <> 'Published' AND cluster_id IN (${list.map(() => "?").join(",")})
      ORDER BY publish_on IS NULL, publish_on, id`,
    [site.id, ...list.map((c) => c.id)],
  ).catch(() => []);
  return list.map((c) => {
    let result: ClusterResult | null = null;
    try {
      result = c.result ? (JSON.parse(c.result) as ClusterResult) : null;
    } catch {
      result = null;
    }
    return {
      id: Number(c.id),
      name: c.name,
      destination: c.destination,
      posts: posts
        .filter((p) => Number(p.cluster_id) === Number(c.id))
        .map((p) => ({ id: Number(p.id), url: p.url, title: p.title, type: p.type as PostType })),
      result,
      planned: planned
        .filter((p) => Number(p.cluster_id) === Number(c.id))
        .map((p) => ({
          id: Number(p.id),
          headline: p.headline,
          status: p.status,
          publishOn: p.publish_on
            ? (p.publish_on instanceof Date
                ? p.publish_on.toISOString()
                : String(p.publish_on)
              ).slice(0, 10)
            : null,
        })),
    };
  });
}

function cleanName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  if (!name)
    throw new ClusterError(
      'Name the cluster after the offer it sells, for example "SEO services".',
    );
  return name;
}

export async function createCluster(
  user: User,
  input: { name: unknown; destination: unknown },
): Promise<number> {
  const site = await siteFor(user);
  const name = cleanName(input.name);
  const destination = siteAddress(String(input.destination ?? ""), site.host);
  const count = await first<{ n: number }>("SELECT COUNT(*) AS n FROM clusters WHERE site_id = ?", [
    site.id,
  ]);
  if (Number(count?.n ?? 0) >= MAX_CLUSTERS)
    throw new ClusterError(`A site can have up to ${MAX_CLUSTERS} clusters.`);
  const result = await exec(
    "INSERT INTO clusters (user_id, site_id, name, destination) VALUES (?, ?, ?, ?)",
    [user.id, site.id, name, destination],
  );
  return Number(result.insertId);
}

export async function updateCluster(
  user: User,
  id: number,
  input: { name: unknown; destination: unknown },
): Promise<void> {
  const c = await ownCluster(user, id);
  await exec("UPDATE clusters SET name = ?, destination = ?, result = NULL WHERE id = ?", [
    cleanName(input.name),
    siteAddress(String(input.destination ?? ""), c.siteHost),
    c.id,
  ]);
}

export async function deleteCluster(user: User, id: number): Promise<void> {
  const c = await ownCluster(user, id);
  await exec("DELETE FROM clusters WHERE id = ?", [c.id]);
}

/** Adds posts by address; each title is read and its type guessed from the title. */
export async function addPosts(
  user: User,
  id: number,
  urls: string[],
  fetcher = fetchPublicPage,
): Promise<{ added: number; skipped: string[] }> {
  const c = await ownCluster(user, id);
  const existing = await rows<{ url: string }>(
    "SELECT url FROM cluster_posts WHERE cluster_id = ?",
    [c.id],
  );
  const have = new Set(existing.map((e) => linkKey(e.url)));
  const clean: string[] = [];
  for (const raw of urls.map((u) => u.trim()).filter(Boolean)) {
    const url = siteAddress(raw, c.siteHost);
    if (have.has(linkKey(url))) continue;
    have.add(linkKey(url));
    clean.push(url);
  }
  if (existing.length + clean.length > MAX_POSTS)
    throw new ClusterError(
      `A cluster holds up to ${MAX_POSTS} posts. The playbook's cluster is 6, plus one brandjacking post.`,
    );
  const skipped: string[] = [];
  let added = 0;
  for (const url of clean) {
    const page = await fetcher(url, { checkOgImage: false });
    const title = page.ok ? parsePage(page.html, page.url).title : "";
    if (!page.ok) skipped.push(`${url}: ${page.error}`);
    await exec("INSERT INTO cluster_posts (cluster_id, url, title, type) VALUES (?, ?, ?, ?)", [
      c.id,
      url,
      title.slice(0, 300),
      guessType(title || url.replace(/[/-]+/g, " ")),
    ]);
    added += 1;
  }
  await exec("UPDATE clusters SET result = NULL WHERE id = ?", [c.id]);
  return { added, skipped };
}

export async function setPostType(
  user: User,
  clusterId: number,
  postId: number,
  type: unknown,
): Promise<void> {
  const c = await ownCluster(user, clusterId);
  if (!(POST_TYPES as readonly string[]).includes(type as string))
    throw new ClusterError("Choose a post type.");
  await exec("UPDATE cluster_posts SET type = ? WHERE id = ? AND cluster_id = ?", [
    type,
    postId,
    c.id,
  ]);
  await exec("UPDATE clusters SET result = NULL WHERE id = ?", [c.id]);
}

export async function removePost(user: User, clusterId: number, postId: number): Promise<void> {
  const c = await ownCluster(user, clusterId);
  await exec("DELETE FROM cluster_posts WHERE id = ? AND cluster_id = ?", [postId, c.id]);
  await exec("UPDATE clusters SET result = NULL WHERE id = ?", [c.id]);
}

async function scan(url: string, fetcher: typeof fetchPublicPage): Promise<PageScan> {
  const page = await fetcher(url, { checkOgImage: false });
  if (!page.ok)
    return {
      url,
      finalUrl: url,
      ok: false,
      error: page.error,
      title: "",
      links: [],
      emailForm: false,
    };
  const parsed = parsePage(page.html, page.url);
  return {
    url,
    finalUrl: page.url,
    ok: true,
    title: parsed.title,
    links: [...new Set(parsed.links.map(linkKey))],
    emailForm: /<form\b[\s\S]{0,4000}?type\s*=\s*["']?email/i.test(page.html),
  };
}

/** Reads the destination and every post, then checks the cluster against the playbook. */
export async function checkCluster(
  user: User,
  id: number,
  fetcher = fetchPublicPage,
): Promise<ClusterResult> {
  const c = await ownCluster(user, id);
  const row = await first<{ destination: string; recent: number }>(
    `SELECT destination, (checked_at IS NOT NULL AND checked_at > UTC_TIMESTAMP() - INTERVAL ? SECOND) AS recent
       FROM clusters WHERE id = ?`,
    [COOLDOWN_SECONDS, c.id],
  );
  if (Number(row?.recent ?? 0))
    throw new ClusterError("This cluster was checked a moment ago. Try again in two minutes.");
  const posts = await rows<{ id: number; url: string; title: string; type: string }>(
    "SELECT id, url, title, type FROM cluster_posts WHERE cluster_id = ? ORDER BY id",
    [c.id],
  );
  if (!posts.length) throw new ClusterError("Add the cluster's posts first.");
  const destination = await scan(row!.destination, fetcher);
  const scans: PageScan[] = [];
  for (let i = 0; i < posts.length; i += 4) {
    scans.push(...(await Promise.all(posts.slice(i, i + 4).map((p) => scan(p.url, fetcher)))));
  }
  const result = analyseCluster({
    destination,
    posts: posts.map((p, i) => ({
      id: Number(p.id),
      url: p.url,
      title: p.title,
      type: p.type as PostType,
      scan: scans[i]!,
    })),
  });
  for (const [i, p] of posts.entries()) {
    const title = scans[i]?.title;
    if (title && title !== p.title)
      await exec("UPDATE cluster_posts SET title = ? WHERE id = ?", [title.slice(0, 300), p.id]);
  }
  await exec("UPDATE clusters SET result = ?, checked_at = UTC_TIMESTAMP() WHERE id = ?", [
    JSON.stringify(result),
    c.id,
  ]);
  return result;
}

// ---------- suggestions from the latest crawl ----------

export type SuggestState =
  | { ready: false; reason: string }
  | { ready: true; crawledAt: string; suggestions: import("../cluster-suggest").Suggestions };

export async function suggest(user: User): Promise<SuggestState> {
  const site = await siteFor(user);
  const row = await first<{ data: string; crawled_at: Date | string }>(
    "SELECT data, crawled_at FROM site_pages WHERE site_id = ?",
    [site.id],
  );
  if (!row) {
    return {
      ready: false,
      reason: "Run a site audit first. Suggestions are built from the pages the crawl finds.",
    };
  }
  const { suggestClusters } = await import("../cluster-suggest");
  const notOffers = await rows<{ url: string }>(
    "SELECT url FROM cluster_not_offers WHERE site_id = ?",
    [site.id],
  );
  const pages = JSON.parse(row.data) as import("../cluster-suggest").InventoryPage[];
  const existing = (await listClusters(user)).map((c) => ({
    name: c.name,
    destination: c.destination,
    posts: c.posts.map((p) => p.url),
  }));
  return {
    ready: true,
    crawledAt: new Date(row.crawled_at).toISOString(),
    suggestions: suggestClusters(
      pages,
      existing,
      site.host,
      notOffers.map((n) => `https://${n.url}`),
    ),
  };
}

/** Turns an approved suggestion into a cluster, with the posts and types the user kept. */
export async function acceptSuggestion(
  user: User,
  input: { name: unknown; destination: unknown; posts: unknown },
): Promise<number> {
  const site = await siteFor(user);
  const list = Array.isArray(input.posts) ? (input.posts as Array<Record<string, unknown>>) : [];
  const posts = list.slice(0, MAX_POSTS + 1).map((p) => ({
    url: siteAddress(String(p?.["url"] ?? ""), site.host),
    title: typeof p?.["title"] === "string" ? p["title"].slice(0, 300) : "",
    type: (POST_TYPES as readonly string[]).includes(p?.["type"] as string)
      ? (p["type"] as PostType)
      : guessType(String(p?.["title"] ?? "")),
  }));
  if (!posts.length) throw new ClusterError("Keep at least one post in the cluster.");
  if (posts.length > MAX_POSTS) throw new ClusterError(`A cluster holds up to ${MAX_POSTS} posts.`);
  const id = await createCluster(user, { name: input.name, destination: input.destination });
  const seen = new Set<string>();
  for (const p of posts) {
    if (seen.has(linkKey(p.url))) continue;
    seen.add(linkKey(p.url));
    await exec("INSERT INTO cluster_posts (cluster_id, url, title, type) VALUES (?, ?, ?, ?)", [
      id,
      p.url,
      p.title,
      p.type,
    ]);
  }
  return id;
}

/** Marks a suggested destination as a blog post, so it is never suggested as an offer again. */
export async function markNotOffer(user: User, rawUrl: unknown): Promise<void> {
  const site = await siteFor(user);
  const { pageKey } = await import("../cluster-suggest");
  const url = siteAddress(String(rawUrl ?? ""), site.host);
  await exec("INSERT IGNORE INTO cluster_not_offers (site_id, url) VALUES (?, ?)", [
    site.id,
    pageKey(url).slice(0, 700),
  ]);
}
