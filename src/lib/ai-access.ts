// Can AI assistants reach the site? robots.txt rules per AI crawler, and
// whether the server refuses requests that identify as one. Shared by the
// GEO page check and Citation Readiness; pure, so it runs anywhere.
//
// Crawlers are grouped by what they do. Search crawlers build the indexes
// assistants cite from; user crawlers fetch a page when someone asks about it;
// training crawlers collect data for models. Blocking training is a business
// choice and does not stop citations, so it is reported but never scored.
import type { GeoCheckItem } from "./geo-check";

export type AiAgent = {
  token: string;
  powers: string;
  kind: "search" | "user" | "training";
};

export const AI_AGENTS: AiAgent[] = [
  { token: "Googlebot", powers: "Google Search, AI Overviews and AI Mode", kind: "search" },
  { token: "Bingbot", powers: "Bing and Copilot, and results ChatGPT draws on", kind: "search" },
  { token: "OAI-SearchBot", powers: "ChatGPT search", kind: "search" },
  { token: "Claude-SearchBot", powers: "Claude search", kind: "search" },
  { token: "PerplexityBot", powers: "Perplexity", kind: "search" },
  { token: "ChatGPT-User", powers: "ChatGPT opening a page someone asks about", kind: "user" },
  { token: "Claude-User", powers: "Claude opening a page someone asks about", kind: "user" },
  { token: "GPTBot", powers: "OpenAI model training", kind: "training" },
  { token: "ClaudeBot", powers: "Anthropic model training", kind: "training" },
  { token: "Google-Extended", powers: "Gemini model training", kind: "training" },
];

export type AccessInput = {
  /** The robots.txt text, null when there is none or it could not be read. */
  robots: string | null;
  robotsStatus: "found" | "missing" | "error";
  /** Requests identifying as an AI crawler that the server refused, when a normal request worked. */
  refused: Array<{ token: string; status: number }>;
};

type Group = { agents: string[]; allow: string[]; disallow: string[] };

/** robots.txt as groups of user agents with their rules (RFC 9309). */
export function robotsGroups(text: string): Group[] {
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (key === "user-agent") {
      if (!lastWasAgent || !current) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "disallow" && value) current.disallow.push(value);
    if (key === "allow" && value) current.allow.push(value);
  }
  return groups;
}

function matches(rule: string, path: string): boolean {
  const anchored = rule.endsWith("$");
  const body = (anchored ? rule.slice(0, -1) : rule)
    .split("*")
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`).test(path);
}

/**
 * Whether a crawler may fetch a path: the groups naming it, or the * group when
 * none do. Longest matching rule wins; Allow wins a tie.
 */
export function agentAllowed(groups: Group[], token: string, path: string): boolean {
  const name = token.toLowerCase();
  let rules = groups.filter((g) => g.agents.includes(name));
  if (!rules.length) rules = groups.filter((g) => g.agents.includes("*"));
  let best = -1;
  let allowed = true;
  for (const g of rules) {
    for (const r of g.disallow)
      if (matches(r, path) && r.length > best) {
        best = r.length;
        allowed = false;
      }
    for (const r of g.allow)
      if (matches(r, path) && r.length >= best) {
        best = r.length;
        allowed = true;
      }
  }
  return allowed;
}

/** The GEO check: can the AI search and user crawlers read this address? */
export function crawlerAccess(input: AccessInput, url: string): GeoCheckItem {
  const base = { id: "ai-crawlers", label: "AI crawlers are allowed in" };
  let path = "/";
  try {
    const u = new URL(url);
    path = u.pathname + u.search;
  } catch {
    // Keep the homepage.
  }
  const groups = input.robots ? robotsGroups(input.robots) : [];
  const blocked = AI_AGENTS.filter((a) => !agentAllowed(groups, a.token, path));
  const blockedSearch = blocked.filter((a) => a.kind === "search");
  const blockedUser = blocked.filter((a) => a.kind === "user");
  const blockedTraining = blocked.filter((a) => a.kind === "training");
  const refused = input.refused.filter((r) => !blocked.some((b) => b.token === r.token));
  const note = blockedTraining.length
    ? ` Training crawlers blocked (${blockedTraining.map((a) => a.token).join(", ")}): that is your choice and does not stop citations.`
    : "";
  const examples = [
    ...blockedSearch.map(
      (a) => `${a.token} is blocked in robots.txt, so ${a.powers} cannot read it`,
    ),
    ...blockedUser.map((a) => `${a.token} is blocked in robots.txt (${a.powers})`),
    ...refused.map(
      (r) =>
        `Your server answered HTTP ${r.status} to a request identifying as ${r.token}, while a normal request worked`,
    ),
  ];
  const withList = (item: GeoCheckItem): GeoCheckItem =>
    examples.length
      ? {
          ...item,
          examples: {
            label: "What is blocked",
            items: examples.slice(0, 6),
            more: Math.max(0, examples.length - 6),
          },
        }
      : item;

  if (blockedSearch.some((a) => a.token === "Googlebot") || blockedSearch.length >= 2)
    return withList({
      ...base,
      rating: "weak",
      found: `robots.txt blocks ${blockedSearch.length} of the search crawlers AI assistants rely on.${note}`,
      fix: "Remove the Disallow rules for the search crawlers listed below (or the rule under User-agent: * that covers them). Nothing else on this list matters until they can read the site.",
    });
  if (input.robotsStatus === "error")
    return withList({
      ...base,
      rating: "developing",
      found:
        "robots.txt answered with a server error. Google pauses crawling a site whose robots.txt fails, and other crawlers may do the same.",
      fix: "Make /robots.txt return a normal page (or a 404 if you have none). Ask your host if you are not sure why it fails.",
    });
  if (blockedSearch.length || blockedUser.length || refused.length)
    return withList({
      ...base,
      rating: "developing",
      found: `${
        blockedSearch.length + blockedUser.length
          ? "Some AI crawlers are blocked in robots.txt."
          : "robots.txt allows the AI crawlers,"
      }${refused.length ? " and your server refused a request identifying as an AI crawler, which usually means bot protection or a firewall rule blocks it." : ""}${note}`,
      fix: refused.length
        ? "Check your firewall or bot protection settings for AI crawler blocking, and allow the search crawlers (OAI-SearchBot, Claude-SearchBot, PerplexityBot). Also remove any robots.txt rules listed below."
        : "Allow the crawlers listed below in robots.txt so every assistant can read and cite the site.",
    });
  return {
    ...base,
    rating: "strong",
    found:
      input.robotsStatus === "found"
        ? `robots.txt lets the search crawlers behind Google, Bing, ChatGPT, Claude and Perplexity read this page.${note}`
        : "There is no robots.txt rule blocking anyone, so every AI crawler may read this page.",
    fix: null,
  };
}
