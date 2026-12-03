// Report period names, shared by the Reports tab and the shared report page.
import type { MonthlyReport } from "./server/monthly-report.server";

/** "November 2026", the same on every computer. */
export const monthName = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** "November 2026" or "September to November 2026". */
export function periodName(r: MonthlyReport): string {
  if (!r.month) return "";
  if (r.span === 1 || !r.from) return monthName(r.month);
  const [fy] = r.from.split("-");
  const [ty] = r.month.split("-");
  const start = new Date(`${r.from}-01T00:00:00Z`).toLocaleString("en-GB", {
    month: "long",
    timeZone: "UTC",
  });
  return fy === ty
    ? `${start} to ${monthName(r.month)}`
    : `${monthName(r.from)} to ${monthName(r.month)}`;
}
