// Dynamic XML sitemap served at /sitemap.xml (wired up in src/server.ts).
// Pages come from the route files (site-pages.ts), so a new page is listed as
// soon as it is deployed; blog posts come live from WordPress, so a new article
// appears within 15 minutes of being published, with no rebuild or redeploy.
import { absoluteUrl } from "./site-url";
import { pageRhythm, publicPaths } from "./site-pages";

const CMS_URL = "https://cms.forgexd.co.za";
const CACHE_TTL_MS = 15 * 60 * 1000;
const PAGE_SIZE = 100;
const MAX_PAGES = 20;

export type SitemapPost = {
  slug: string;
  excerpt?: { rendered?: string };
  date_gmt?: string;
  modified_gmt?: string;
  title?: { rendered?: string };
  _embedded?: { "wp:featuredmedia"?: Array<{ source_url?: string }> };
};

const escapeXml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const toW3cDate = (gmt?: string) => (gmt ? `${gmt}Z` : undefined);

async function fetchPostPage(page: number) {
  const query = new URLSearchParams({
    per_page: String(PAGE_SIZE),
    page: String(page),
    status: "publish",
    orderby: "modified",
    order: "desc",
    _embed: "wp:featuredmedia",
    _fields: "slug,date_gmt,modified_gmt,title,excerpt,_links,_embedded",
  });
  const response = await fetch(`${CMS_URL}/wp-json/wp/v2/posts?${query}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`WordPress sitemap fetch failed [${response.status}]`);
  const totalPages = Number(response.headers.get("X-WP-TotalPages") ?? "1") || 1;
  return { posts: (await response.json()) as SitemapPost[], totalPages };
}

async function fetchAllPosts(): Promise<SitemapPost[]> {
  const first = await fetchPostPage(1);
  const pages = Math.min(first.totalPages, MAX_PAGES);
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => fetchPostPage(i + 2)));
  return [first, ...rest].flatMap((p) => p.posts).filter((p) => p.slug !== "hello-world");
}

function urlEntry(
  loc: string,
  opts: {
    lastmod?: string | undefined;
    changefreq?: string | undefined;
    priority?: string | undefined;
    image?: string | undefined;
  },
) {
  return [
    "  <url>",
    `    <loc>${escapeXml(loc)}</loc>`,
    opts.lastmod ? `    <lastmod>${opts.lastmod}</lastmod>` : "",
    opts.changefreq ? `    <changefreq>${opts.changefreq}</changefreq>` : "",
    opts.priority ? `    <priority>${opts.priority}</priority>` : "",
    opts.image
      ? `    <image:image><image:loc>${escapeXml(opts.image)}</image:loc></image:image>`
      : "",
    "  </url>",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildXml(posts: SitemapPost[]): string {
  const newestPost = posts
    .map((p) => toW3cDate(p.modified_gmt ?? p.date_gmt))
    .filter((d): d is string => Boolean(d))
    .sort()
    .at(-1);

  const pageEntries = publicPaths().map((path) =>
    urlEntry(absoluteUrl(path), {
      // The journal index changes whenever a post does.
      lastmod: path === "/blog" ? newestPost : undefined,
      ...pageRhythm(path),
    }),
  );

  const postEntries = posts.map((post) =>
    urlEntry(absoluteUrl(`/blog/${post.slug}`), {
      lastmod: toW3cDate(post.modified_gmt ?? post.date_gmt),
      changefreq: "monthly",
      priority: "0.7",
      image: post._embedded?.["wp:featuredmedia"]?.[0]?.source_url,
    }),
  );

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...pageEntries,
    ...postEntries,
    "</urlset>",
    "",
  ].join("\n");
}

let cachedPosts: { at: number; posts: SitemapPost[] } | undefined;
let postsInFlight: Promise<SitemapPost[]> | undefined;

/** Published posts, shared by the sitemap and llms.txt, refreshed every 15 minutes. */
export async function publishedPosts(): Promise<SitemapPost[]> {
  if (cachedPosts && Date.now() - cachedPosts.at < CACHE_TTL_MS) return cachedPosts.posts;
  postsInFlight ??= fetchAllPosts()
    .then((posts) => {
      cachedPosts = { at: Date.now(), posts };
      return posts;
    })
    .catch((error) => {
      if (cachedPosts) return cachedPosts.posts;
      throw error;
    })
    .finally(() => {
      postsInFlight = undefined;
    });
  return postsInFlight;
}

let cachedXml: { at: number; xml: string } | undefined;
let inFlight: Promise<string> | undefined;

async function getSitemapXml(): Promise<string> {
  if (cachedXml && Date.now() - cachedXml.at < CACHE_TTL_MS) return cachedXml.xml;
  inFlight ??= publishedPosts()
    .then((posts) => {
      const xml = buildXml(posts);
      cachedXml = { at: Date.now(), xml };
      return xml;
    })
    .finally(() => {
      inFlight = undefined;
    });
  return inFlight;
}

export async function sitemapResponse(method: string): Promise<Response> {
  try {
    const xml = await getSitemapXml();
    return new Response(method === "HEAD" ? null : xml, {
      status: 200,
      headers: {
        "content-type": "application/xml; charset=utf-8",
        "cache-control": "public, max-age=900",
      },
    });
  } catch (error) {
    // Serve the last good sitemap during a CMS outage; with none, ask crawlers
    // to retry rather than handing them a sitemap that is missing every post.
    console.error("Sitemap build failed:", error);
    if (cachedXml) {
      return new Response(method === "HEAD" ? null : cachedXml.xml, {
        status: 200,
        headers: {
          "content-type": "application/xml; charset=utf-8",
          "cache-control": "public, max-age=300",
        },
      });
    }
    return new Response("Sitemap temporarily unavailable", {
      status: 503,
      headers: { "retry-after": "300", "content-type": "text/plain; charset=utf-8" },
    });
  }
}
