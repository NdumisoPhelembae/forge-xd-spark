// What SEO Intelligence records about how each account uses it, for the owner's
// admin (Ndumiso, 17 December 2026). Linked to the account, unlike the
// anonymous SEO Audit app counts. Kept: the tab or action, the device type,
// browser and system family, time zone and language. Never kept: the IP
// address, the full browser string, or anything typed. Client safe.

/** Tabs people open in the app. Unknown ids are stored as they are, if they look like a tab. */
export const TAB_NAME: Record<string, string> = {
  gap: "Visibility Gap",
  opportunities: "Opportunities",
  progress: "Progress",
  report: "Reports",
  updates: "Google updates",
  ctr: "CTR Optimization",
  changes: "Changes",
  cannibal: "Cannibalisation",
  groups: "Content groups",
  allsites: "All sites",
  bing: "Bing",
  work: "Work with ForgeXD",
  sales: "Sales by channel",
  geo: "GEO",
  gaps: "Content calendar",
  mentions: "Mentions",
  reviews: "Reviews",
  listening: "Listening log",
  audit: "Site audit",
  clusters: "Clusters",
  matrix: "Competitors",
  aianswers: "AI answers",
  aigap: "AI visibility gap",
  backlinks: "Backlinks",
  aivisits: "AI visits",
  landing: "Landing pages",
  team: "Team",
  branding: "Branding",
  assistants: "AI assistants",
  billing: "Plan and billing",
  analytics: "Google Analytics",
};

/** Things people do, recorded on the server where they happen. */
export const ACTION_NAME = {
  signed_up: "Signed up",
  signed_in: "Signed in",
  site_added: "Added a site",
  gsc_connected: "Connected Search Console",
  ga_connected: "Connected Google Analytics",
  gsc_disconnected: "Disconnected Search Console",
  gsc_lapsed: "Search Console access ended on Google's side",
  first_sync: "First Search Console data arrived",
  crawl_started: "Started a site audit",
  ctr_draft: "Saved a CTR rewrite",
  ctr_test: "Started a CTR test",
  report_shared: "Shared a report",
  ai_used: "Used an AI feature",
  plan_changed: "Plan changed",
  support_on: "Let ForgeXD see their Search Console numbers",
  support_off: "Stopped ForgeXD seeing their Search Console numbers",
} as const;
export type ActionName = keyof typeof ACTION_NAME;

/** The steps every account should get through, in order, for the admin funnel. */
export const FUNNEL: Array<{ key: string; name: string }> = [
  { key: "signed_up", name: "Signed up" },
  { key: "site_added", name: "Added a site" },
  { key: "gsc_connected", name: "Connected Search Console" },
  { key: "first_sync", name: "Data arrived" },
  { key: "used", name: "Opened a tool in their first 7 days" },
  { key: "paid", name: "Paying" },
];

export const DEVICE_NAME: Record<string, string> = {
  mobile: "Phone",
  tablet: "Tablet",
  desktop: "Computer",
};

/** Device class from the window width, else from the browser string. */
export function deviceFor(width: unknown, ua: string): "mobile" | "tablet" | "desktop" {
  const w = Number(width);
  if (Number.isFinite(w) && w > 0 && w <= 10_000) {
    if (w < 640) return "mobile";
    if (w < 1024) return "tablet";
    return "desktop";
  }
  if (/iPad|Tablet/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|Android/i.test(ua)) return "mobile";
  return "desktop";
}

/** Browser and system family from a browser string. Only the family names are kept. */
export function uaFamily(ua: string): { browser: string | null; os: string | null } {
  let browser: string | null = null;
  if (/Edg\//.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/.test(ua)) browser = "Opera";
  else if (/SamsungBrowser/.test(ua)) browser = "Samsung Internet";
  else if (/FBAN|FBAV|Instagram/.test(ua)) browser = "In app (Facebook or Instagram)";
  else if (/Firefox\/|FxiOS/.test(ua)) browser = "Firefox";
  else if (/Chrome\/|CriOS/.test(ua)) browser = "Chrome";
  else if (/Safari\//.test(ua)) browser = "Safari";
  let os: string | null = null;
  if (/iPhone|iPad|iPod/.test(ua)) os = "iOS";
  else if (/Android/.test(ua)) os = "Android";
  else if (/Windows/.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/.test(ua)) os = "macOS";
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if (/Linux/.test(ua)) os = "Linux";
  return { browser, os };
}

/** Crawlers, previews and test robots: not recorded. */
export function isBot(ua: string): boolean {
  return (
    !ua ||
    /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|monitor|uptime|curl|wget|python|axios|node-fetch|go-http|java\//i.test(
      ua,
    )
  );
}
