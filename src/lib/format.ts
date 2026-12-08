// One way to show dates and numbers across SEO Intelligence. Fixed month names
// (no "Sept" from some browsers), dates read in UTC so a date never shifts a day
// with the visitor's time zone, and numbers grouped the same on every computer.
// Safe on the client and the server.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parts(input: string | Date): { y: number; m: number; d: number } | null {
  const d =
    input instanceof Date
      ? input
      : new Date(/^\d{4}-\d{2}-\d{2}$/.test(input) ? `${input}T00:00:00Z` : input);
  if (Number.isNaN(d.getTime())) return null;
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
}

/** 24 Sep 2026, or 24 Sep without the year. */
export function fmtDate(input: string | Date | null | undefined, year = true): string {
  if (!input) return "";
  const p = parts(input);
  if (!p) return "";
  return `${p.d} ${MONTHS[p.m]}${year ? ` ${p.y}` : ""}`;
}

/** Sep 26: a month for chart labels. */
export function fmtMonth(input: string | Date): string {
  const p = parts(input);
  return p ? `${MONTHS[p.m]} ${String(p.y).slice(2)}` : "";
}

/** 12,345: the same grouping on every computer. */
export function fmtNum(n: number, decimals = 0): string {
  return n.toLocaleString("en-GB", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** "1 day", "3 days". */
export function plural(n: number, word: string, many = `${word}s`): string {
  return `${fmtNum(n)} ${n === 1 ? word : many}`;
}

const FILES: Record<string, string> = {
  pdf: "PDF",
  doc: "Word file",
  docx: "Word file",
  xls: "Spreadsheet",
  xlsx: "Spreadsheet",
  csv: "Spreadsheet",
  ppt: "Slides",
  pptx: "Slides",
  zip: "Download",
};

/** "PDF" for a file people download rather than an article, or null for a normal page. */
export function fileKind(url: string): string | null {
  const ext = url
    .replace(/[?#].*$/, "")
    .match(/\.([a-z0-9]{2,4})$/i)?.[1]
    ?.toLowerCase();
  return ext ? (FILES[ext] ?? null) : null;
}

/**
 * A moment (not a calendar day) in the reader's own time zone, such as when
 * something was sent: "9 Dec 2026". Only for screens drawn in the browser.
 */
export function localDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
