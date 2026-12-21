// The public pages of forgexd.studio, read from the route files themselves, so
// a new page shows up in the sitemap and llms.txt as soon as it is deployed,
// with no list to remember to update (8 December 2026).
//
// Every file in src/routes becomes a page except the ones below: the app,
// admin and widget screens, and routes with a parameter ($slug, $token), which
// are either private or listed from their own source (blog posts come from
// WordPress). A page that should never be indexed goes in NOT_LISTED.

const NOT_LISTED = new Set(["__root", "app", "admin", "draft", "embed.seo-audit"]);

/** Used only where the route files cannot be listed (tests run outside the build). */
const FALLBACK = [
  "/",
  "/about",
  "/blog",
  "/case-studies/ghosttraders",
  "/contact",
  "/privacy-policy",
  "/seo-intelligence",
  "/services/digital-business-launch-package",
  "/services/seo-content-strategy",
  "/services/ux-ui-design",
  "/services/web-design-development",
  "/terms",
  "/tools/free-on-page-seo-audit-tool",
];

/** A route file name to its address: blog.index → /blog, services.ux-ui-design → /services/ux-ui-design. */
export function pathForRouteFile(name: string): string | null {
  if (NOT_LISTED.has(name) || name.includes("$") || name.startsWith("_")) return null;
  if (name === "index") return "/";
  return `/${name.replace(/\.index$/, "").replace(/\./g, "/")}`;
}

export function publicPaths(): string[] {
  let files: string[] = [];
  try {
    files = Object.keys(import.meta.glob("../routes/*.tsx"));
  } catch {
    files = [];
  }
  const paths = files
    .map((f) =>
      pathForRouteFile(
        f
          .split("/")
          .pop()!
          .replace(/\.tsx$/, ""),
      ),
    )
    .filter((p): p is string => Boolean(p));
  return (paths.length ? paths : FALLBACK).sort((a, b) =>
    a === "/" ? -1 : b === "/" ? 1 : a.localeCompare(b),
  );
}

/** How often each kind of page changes, for the sitemap. */
export function pageRhythm(path: string): { changefreq: string; priority: string } {
  if (path === "/") return { changefreq: "weekly", priority: "1.0" };
  if (path === "/blog") return { changefreq: "daily", priority: "0.8" };
  if (path.startsWith("/services/")) return { changefreq: "monthly", priority: "0.9" };
  if (path === "/privacy-policy" || path === "/terms")
    return { changefreq: "yearly", priority: "0.3" };
  return { changefreq: "monthly", priority: "0.7" };
}
