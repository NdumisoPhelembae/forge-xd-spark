// Which Google Analytics traffic sources are AI assistants, and how the
// Analytics tab rolls them up. Shared by the server and the browser.
//
// Limits worth knowing: visits from an assistant's app or a copied link often
// carry no referrer and land in Direct, and clicks from Google's own AI
// Overviews and AI Mode are counted as ordinary Google organic. So these
// figures are a floor, not the whole of AI traffic.

export type Assistant =
  | "ChatGPT"
  | "Perplexity"
  | "Claude"
  | "Gemini"
  | "Copilot"
  | "Meta AI"
  | "DeepSeek"
  | "Grok"
  | "Mistral"
  | "You.com";

/** Session source hosts per assistant, matched on the end of the host. */
const SOURCES: Array<{ assistant: Assistant; hosts: string[] }> = [
  { assistant: "ChatGPT", hosts: ["chatgpt.com", "chat.openai.com", "openai.com"] },
  { assistant: "Perplexity", hosts: ["perplexity.ai"] },
  { assistant: "Claude", hosts: ["claude.ai"] },
  { assistant: "Gemini", hosts: ["gemini.google.com", "bard.google.com"] },
  { assistant: "Copilot", hosts: ["copilot.microsoft.com", "copilot.cloud.microsoft"] },
  { assistant: "Meta AI", hosts: ["meta.ai"] },
  { assistant: "DeepSeek", hosts: ["deepseek.com"] },
  { assistant: "Grok", hosts: ["grok.com"] },
  { assistant: "Mistral", hosts: ["chat.mistral.ai"] },
  { assistant: "You.com", hosts: ["you.com"] },
];

export const ASSISTANTS: Assistant[] = SOURCES.map((s) => s.assistant);

/** The assistant behind a session source, or null when it is not one. */
export function assistantFor(source: string): Assistant | null {
  let host = source.trim().toLowerCase();
  // Sources are usually bare hosts, but some arrive as full addresses.
  if (host.includes("/")) {
    try {
      host = new URL(host.includes("://") ? host : `https://${host}`).hostname;
    } catch {
      return null;
    }
  }
  host = host.replace(/^www\./, "");
  for (const s of SOURCES)
    if (s.hosts.some((h) => host === h || host.endsWith(`.${h}`))) return s.assistant;
  return null;
}

/** A Google Analytics filter regex that catches every assistant source (checked again with assistantFor). */
export const AI_SOURCE_REGEX = SOURCES.flatMap((s) => s.hosts)
  .map((h) => h.replace(/\./g, "\\."))
  .join("|");

export type Ga4Row = {
  source: string;
  page: string;
  /** 0 for the last 28 days, 1 for the 28 days before. */
  range: 0 | 1;
  sessions: number;
  engaged: number;
  keyEvents: number;
};

export type AiPage = {
  page: string;
  sessions: number;
  prevSessions: number;
  engaged: number;
  keyEvents: number;
  assistants: Assistant[];
  /** Visits per assistant, so the page list can be filtered (reports from 1 December 2026). */
  byAssistant?: Partial<
    Record<Assistant, { sessions: number; prevSessions: number; keyEvents: number }>
  >;
};

export type AiSummary = {
  sessions: number;
  prevSessions: number;
  engaged: number;
  keyEvents: number;
  byAssistant: Array<{
    assistant: Assistant;
    sessions: number;
    prevSessions: number;
    keyEvents: number;
  }>;
  pages: AiPage[];
};

/** Rolls source and landing page rows up into totals, assistants and pages. */
export function summariseAi(rows: Ga4Row[]): AiSummary {
  const out: AiSummary = {
    sessions: 0,
    prevSessions: 0,
    engaged: 0,
    keyEvents: 0,
    byAssistant: [],
    pages: [],
  };
  const byAssistant = new Map<Assistant, AiSummary["byAssistant"][number]>();
  const pages = new Map<string, AiPage & { seen: Set<Assistant> }>();
  for (const r of rows) {
    const assistant = assistantFor(r.source);
    if (!assistant) continue;
    const a = byAssistant.get(assistant) ?? {
      assistant,
      sessions: 0,
      prevSessions: 0,
      keyEvents: 0,
    };
    byAssistant.set(assistant, a);
    const key = cleanPage(r.page);
    const p =
      pages.get(key) ??
      ({
        page: key,
        sessions: 0,
        prevSessions: 0,
        engaged: 0,
        keyEvents: 0,
        assistants: [],
        byAssistant: {},
        seen: new Set<Assistant>(),
      } as AiPage & { seen: Set<Assistant> });
    pages.set(key, p);
    const pa = (p.byAssistant![assistant] ??= { sessions: 0, prevSessions: 0, keyEvents: 0 });
    if (r.range === 1) {
      out.prevSessions += r.sessions;
      a.prevSessions += r.sessions;
      p.prevSessions += r.sessions;
      pa.prevSessions += r.sessions;
      continue;
    }
    out.sessions += r.sessions;
    out.engaged += r.engaged;
    out.keyEvents += r.keyEvents;
    a.sessions += r.sessions;
    a.keyEvents += r.keyEvents;
    p.sessions += r.sessions;
    p.engaged += r.engaged;
    p.keyEvents += r.keyEvents;
    pa.sessions += r.sessions;
    pa.keyEvents += r.keyEvents;
    p.seen.add(assistant);
  }
  out.byAssistant = [...byAssistant.values()]
    .filter((a) => a.sessions || a.prevSessions)
    .sort((x, y) => y.sessions - x.sessions || y.prevSessions - x.prevSessions);
  out.pages = [...pages.values()]
    .filter((p) => p.sessions || p.prevSessions)
    .map(({ seen, ...p }) => ({ ...p, assistants: ASSISTANTS.filter((a) => seen.has(a)) }))
    .sort((x, y) => y.sessions - x.sessions || y.prevSessions - x.prevSessions);
  return out;
}

/** Landing pages as Google Analytics reports them, without query strings, so variants group. */
export function cleanPage(page: string): string {
  const p = page.trim();
  if (!p || p === "(not set)") return "(not set)";
  const path = p.split(/[?#]/)[0] ?? p;
  return path || "/";
}

/** Share of visits that became key events, or null when there were none to judge. */
export function conversionRate(sessions: number, keyEvents: number): number | null {
  return sessions > 0 ? keyEvents / sessions : null;
}
