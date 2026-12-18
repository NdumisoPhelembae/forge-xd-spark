// Feedback and suggestions (18 December 2026): one short form behind a quiet
// button in SEO Intelligence and after a free on page audit, so people can
// tell ForgeXD what works, what is missing and what is broken. Entries show on
// the admin's Feedback tab. Shared by the browser and the server; the cleaning
// here is the only thing that decides what is stored.

export const FEEDBACK_KINDS = ["feedback", "suggestion", "bug"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_KIND_NAME: Record<FeedbackKind, string> = {
  feedback: "Feedback",
  suggestion: "Suggestion",
  bug: "Something broke",
};

/** What each choice asks for, shown under the choices. */
export const FEEDBACK_KIND_PROMPT: Record<FeedbackKind, string> = {
  feedback: "What works for you, and what does not?",
  suggestion: "What should we add or change?",
  bug: "What happened, and what did you expect to happen?",
};

export const FEEDBACK_TOOLS = ["seo-intelligence", "free-audit"] as const;
export type FeedbackTool = (typeof FEEDBACK_TOOLS)[number];

export const FEEDBACK_TOOL_NAME: Record<FeedbackTool, string> = {
  "seo-intelligence": "SEO Intelligence",
  "free-audit": "Free SEO audit",
};

export const FEEDBACK_STATUSES = ["new", "read", "done"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_STATUS_NAME: Record<FeedbackStatus, string> = {
  new: "New",
  read: "Read",
  done: "Done",
};

export const MIN_FEEDBACK_MESSAGE = 5;
export const MAX_FEEDBACK_MESSAGE = 2000;
/** Entries are deleted after two years, like contact form messages. */
export const FEEDBACK_RETENTION_DAYS = 730;

export type FeedbackInput = {
  kind: FeedbackKind;
  tool: FeedbackTool;
  /** Where in the tool, such as the SEO Intelligence tab open at the time. */
  area: string | null;
  /** The page path only, never a query or a full address. */
  page: string | null;
  message: string;
  /** Only when the person typed one, so we can reply. */
  email: string | null;
};

export type FeedbackCheck = { ok: true; value: FeedbackInput } | { ok: false; error: string };

const obj = (d: unknown) =>
  (typeof d === "object" && d !== null ? d : {}) as Record<string, unknown>;

/** Replaces control characters, except the ones in keep, with the given text. */
function controls(text: string, by: string, keep = ""): string {
  let out = "";
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    out += (code < 32 || code === 127) && !keep.includes(ch) ? by : ch;
  }
  return out;
}

/** A plain, single line label: no control characters, trimmed and cut short. */
function line(value: unknown, max: number): string | null {
  const text = controls(String(value ?? ""), " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  return text || null;
}

/** The path of a forgexd.studio page, without its query or hash. */
export function cleanFeedbackPage(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  const path = raw
    .split(/[?#]/)[0]!
    .replace(/[^A-Za-z0-9/._~-]/g, "")
    .slice(0, 120);
  return path || null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Checks a form sent from the browser and keeps only the fields above. */
export function cleanFeedback(input: unknown): FeedbackCheck {
  const d = obj(input);
  const kind = FEEDBACK_KINDS.find((k) => k === d["kind"]);
  if (!kind) return { ok: false, error: "Choose feedback, a suggestion or something broke." };
  const tool = FEEDBACK_TOOLS.find((t) => t === d["tool"]);
  if (!tool) return { ok: false, error: "This form is not linked to a tool. Reload the page." };
  const message = controls(String(d["message"] ?? "").replace(/\r\n?/g, "\n"), "", "\t\n").trim();
  if (message.length < MIN_FEEDBACK_MESSAGE)
    return { ok: false, error: "Add a few words so we know what you mean." };
  if (message.length > MAX_FEEDBACK_MESSAGE)
    return {
      ok: false,
      error: `Keep it under ${MAX_FEEDBACK_MESSAGE.toLocaleString("en-US")} characters.`,
    };
  const rawEmail = String(d["email"] ?? "")
    .trim()
    .toLowerCase();
  if (rawEmail && (rawEmail.length > 320 || !EMAIL.test(rawEmail)))
    return {
      ok: false,
      error: "Check the email address, or leave it empty if you do not need a reply.",
    };
  return {
    ok: true,
    value: {
      kind,
      tool,
      area: line(d["area"], 40),
      page: cleanFeedbackPage(d["page"]),
      message,
      email: rawEmail || null,
    },
  };
}
