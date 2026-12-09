// Page checks (9 December 2026): one page checked for one search. The first
// comes from the free on-page audit a visitor ran before signing up; it is kept
// in the browser across Google sign in and saved to the account on arrival.
// Pure, safe on the client and the server.

export type PageCheckFix = { title: string; message: string };

export type PendingFreeAudit = {
  url: string;
  keyphrase: string;
  score: number;
  band: string;
  fixes: PageCheckFix[];
  checkedAt: string;
};

export const PENDING_KEY = "forgexd.freeAudit";
/** A free audit older than this is not carried into an account. */
export const PENDING_DAYS = 7;

/** Cleans a pending audit from the browser, or null when it is not one. */
export function cleanPending(raw: unknown, now = Date.now()): PendingFreeAudit | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const url = typeof r["url"] === "string" ? r["url"].trim().slice(0, 2048) : "";
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  } catch {
    return null;
  }
  const keyphrase = typeof r["keyphrase"] === "string" ? r["keyphrase"].trim().slice(0, 300) : "";
  const score = Number(r["score"]);
  const band = typeof r["band"] === "string" ? r["band"].trim().slice(0, 60) : "";
  const checkedAt = typeof r["checkedAt"] === "string" ? r["checkedAt"] : "";
  const at = Date.parse(checkedAt);
  if (!keyphrase || !band || !Number.isFinite(score) || score < 0 || score > 100) return null;
  if (!Number.isFinite(at) || at > now + 60_000 || now - at > PENDING_DAYS * 86_400_000)
    return null;
  const fixes = (Array.isArray(r["fixes"]) ? r["fixes"] : [])
    .slice(0, 5)
    .map((f) => {
      const x = (f ?? {}) as Record<string, unknown>;
      return {
        title: typeof x["title"] === "string" ? x["title"].slice(0, 200) : "",
        message: typeof x["message"] === "string" ? x["message"].slice(0, 500) : "",
      };
    })
    .filter((f) => f.title);
  return {
    url,
    keyphrase,
    score: Math.round(score),
    band,
    fixes,
    checkedAt: new Date(at).toISOString(),
  };
}
