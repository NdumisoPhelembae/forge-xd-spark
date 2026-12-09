// What a lead is worth for one site: the owner's lead value and the site's
// latest Analytics channels. Server only. Logic: src/lib/lead-worth.ts.
import { first } from "./db.server";
import { valuePerLead, type LeadValue } from "../lead-worth";
import type { ChannelReport } from "../channels";

export async function siteLeadValue(
  siteId: number,
  channels?: ChannelReport | null,
): Promise<LeadValue | null> {
  const site = await first<{ lead_value_usd: number | null }>(
    "SELECT lead_value_usd FROM sites WHERE id = ?",
    [siteId],
  );
  let report = channels;
  if (report === undefined) {
    const { latestReportFor } = await import("./analytics.server");
    report = (await latestReportFor(siteId).catch(() => null))?.channels ?? null;
  }
  const entered =
    site?.lead_value_usd === null || site?.lead_value_usd === undefined
      ? null
      : Number(site.lead_value_usd);
  return valuePerLead(report, entered);
}
