// Reads what decides whether AI assistants can reach a site: robots.txt, and
// whether the server refuses requests that identify as an AI crawler (bot
// protection and firewalls often block them by name). Cached for an hour per
// site. Server only.
import { fetchRobotsTxt, statusAs } from "../page-fetch.server";
import type { AccessInput } from "../ai-access";

const PROBES = [
  {
    token: "OAI-SearchBot",
    ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; OAI-SearchBot/1.3; +https://openai.com/searchbot)",
  },
  {
    token: "Claude-SearchBot",
    ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +claude-searchbot@anthropic.com)",
  },
  {
    token: "PerplexityBot",
    ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
  },
];
const REFUSED = new Set([401, 403, 406, 429, 451, 503]);
const cache = new Map<string, { at: number; value: AccessInput }>();

export async function accessFor(origin: string): Promise<AccessInput> {
  const key = origin.toLowerCase().replace(/\/+$/, "");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.value;
  const robots = await fetchRobotsTxt(key);
  const home = `${key}/`;
  const normal = await statusAs(
    home,
    "Mozilla/5.0 (compatible; ForgeXD-SEO-Audit/1.0; +https://forgexd.studio)",
  );
  const refused: AccessInput["refused"] = [];
  // Only meaningful when an ordinary request gets through.
  if (normal !== null && normal < 400) {
    for (const p of PROBES) {
      const status = await statusAs(home, p.ua);
      if (status !== null && REFUSED.has(status)) refused.push({ token: p.token, status });
    }
  }
  const value: AccessInput = { robots: robots.text, robotsStatus: robots.status, refused };
  if (cache.size > 500) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}
