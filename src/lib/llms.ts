// llms.txt and robots.txt, served by the app itself (8 December 2026), so both
// always name the live domain and list every page without hand editing.
//
// llms.txt follows llmstxt.org: a title, a one line summary, then sections of
// links with a short description each. Page names and descriptions are read
// from each page's own title and meta description, so they never drift from
// the site; articles come live from WordPress.
import { SITE_NAME, SITE_URL, absoluteUrl } from "./site-url";
import { publicPaths } from "./site-pages";
import { publishedPosts } from "./sitemap";

const CACHE_TTL_MS = 60 * 60 * 1000;
const USAGE =
  "Usage: you may read, summarise and cite ForgeXD's pages with a link to the source. You may not reproduce the site, the SEO Intelligence tool or its methods, use them to train AI models, or use them to build a competing product. Terms: https://forgexd.studio/terms";
const SUMMARY =
  "ForgeXD is a digital strategy, design, development and growth studio. It helps ambitious businesses worldwide with UX and UI design, web design and development, SEO and content strategy, and digital business strategy, and builds ForgeXD SEO Intelligence, a tool that turns Google Search Console data into a ranked list of fixes.";

const decode = (s: string) =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/&#x27;|&#039;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#8217;|&rsquo;/g, "'")
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, ",")
    .replace(/&hellip;|&#8230;/g, "...")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** Reads a page's title and meta description from its own HTML. */
export function readMeta(html: string): { title: string | null; description: string | null } {
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1];
  const tag = (html.match(/<meta\b[^>]*>/gi) ?? []).find((t) =>
    /\bname\s*=\s*["']description["']/i.test(t),
  );
  const description = tag ? /\bcontent\s*=\s*"([^"]*)"/i.exec(tag)?.[1] : undefined;
  return {
    title: title ? decode(title).replace(/\s*\|\s*ForgeXD.*$/i, "") || null : null,
    description: description ? decode(description) : null,
  };
}

/** A readable name from an address, for a page whose HTML could not be read. */
const nameFromPath = (path: string) =>
  path === "/"
    ? "Home"
    : path
        .split("/")
        .filter(Boolean)
        .at(-1)!
        .replace(/-/g, " ")
        .replace(/^./, (c) => c.toUpperCase());

async function pageMeta(path: string) {
  try {
    // Ask this server directly, as the live domain, so no redirect applies.
    const host = new URL(SITE_URL).host;
    const res = await fetch(`http://127.0.0.1:${process.env["PORT"] ?? "3000"}${path}`, {
      headers: { "x-forwarded-host": host, "x-forwarded-proto": "https", accept: "text/html" },
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(String(res.status));
    return readMeta(await res.text());
  } catch {
    return { title: null, description: null };
  }
}

const line = (name: string, url: string, description?: string | null) =>
  `- [${name}](${url})${description ? `: ${description}` : ""}`;

function section(path: string): string {
  if (path === "/privacy-policy" || path === "/terms") return "Optional";
  if (path.startsWith("/services/")) return "Services";
  if (path.startsWith("/tools/") || path === "/seo-intelligence") return "Tools";
  if (path === "/blog") return "Journal";
  if (["/", "/about", "/contact"].includes(path)) return "ForgeXD";
  return "Pages";
}

const ORDER = ["ForgeXD", "Services", "Tools", "Pages", "Journal", "Optional"];

export async function buildLlms(): Promise<string> {
  const paths = publicPaths();
  const metas = await Promise.all(paths.map(pageMeta));
  const groups = new Map<string, string[]>();
  paths.forEach((path, i) => {
    const m = metas[i]!;
    const list = groups.get(section(path)) ?? [];
    list.push(line(m.title ?? nameFromPath(path), absoluteUrl(path), m.description));
    groups.set(section(path), list);
  });
  const posts = await publishedPosts().catch(() => []);
  const journal = groups.get("Journal") ?? [];
  for (const p of posts.slice(0, 100)) {
    const excerpt = decode(p.excerpt?.rendered ?? "");
    journal.push(
      line(
        decode(p.title?.rendered ?? "") || nameFromPath(`/${p.slug}`),
        absoluteUrl(`/blog/${p.slug}`),
        excerpt.length > 220 ? `${excerpt.slice(0, 217).replace(/\s+\S*$/, "")}...` : excerpt,
      ),
    );
  }
  if (journal.length) groups.set("Journal", journal);
  return [
    `# ${SITE_NAME}`,
    "",
    `> ${SUMMARY}`,
    "",
    USAGE,
    "",
    "Founded by Ndumiso Khoza. Contact: hello@forgexd.studio",
    "",
    ...ORDER.filter((s) => groups.get(s)?.length).flatMap((s) => [
      `## ${s}`,
      "",
      ...groups.get(s)!,
      "",
    ]),
  ].join("\n");
}

let cached: { at: number; text: string } | undefined;
let inFlight: Promise<string> | undefined;

export async function llmsResponse(method: string): Promise<Response> {
  if (!cached || Date.now() - cached.at > CACHE_TTL_MS)
    try {
      inFlight ??= buildLlms().finally(() => {
        inFlight = undefined;
      });
      cached = { at: Date.now(), text: await inFlight };
    } catch (error) {
      console.error("llms.txt build failed:", error);
      if (!cached)
        return new Response("llms.txt temporarily unavailable", {
          status: 503,
          headers: { "retry-after": "300", "content-type": "text/plain; charset=utf-8" },
        });
    }
  return new Response(method === "HEAD" ? null : cached!.text, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}

/**
 * robots.txt: every crawler may read the public site, including search and AI
 * assistants; private and system addresses are left out; the sitemap is named
 * on the live domain.
 */
export function robotsTxt(): string {
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /app",
    "Disallow: /admin",
    "Disallow: /r/",
    "Disallow: /audit/",
    "Disallow: /api/",
    "Disallow: /mcp",
    "Disallow: /embed/",
    "Disallow: /draft",
    "",
    `Sitemap: ${absoluteUrl("/sitemap.xml")}`,
    "",
  ].join("\n");
}
