// Seen: impressions in Google's AI Overviews and AI Mode, from the Search
// Console Generative AI report's export. Google has not put this report in the
// Search Console API, so the user uploads the export; each upload is kept, so
// later uploads show the change. Server only.
import { exec, rows } from "./db.server";
import { cleanImpressions, type AiImpressions } from "../ai-visibility";

export type StoredImpressions = {
  current: AiImpressions;
  uploadedAt: string;
  previous: AiImpressions | null;
};

export async function saveImpressions(siteId: number, input: unknown): Promise<AiImpressions> {
  const data = cleanImpressions(input);
  if (!data) throw new Error("No impressions were found in that export.");
  await exec(
    "INSERT INTO ai_impressions (site_id, data, uploaded_at) VALUES (?, ?, UTC_TIMESTAMP())",
    [siteId, JSON.stringify(data)],
  );
  return data;
}

export async function latestImpressions(siteId: number): Promise<StoredImpressions | null> {
  const list = await rows<{ data: string; uploaded_at: Date | string }>(
    "SELECT data, uploaded_at FROM ai_impressions WHERE site_id = ? ORDER BY id DESC LIMIT 2",
    [siteId],
  );
  if (!list[0]) return null;
  try {
    return {
      current: JSON.parse(list[0].data) as AiImpressions,
      uploadedAt: new Date(list[0].uploaded_at).toISOString(),
      previous: list[1] ? (JSON.parse(list[1].data) as AiImpressions) : null,
    };
  } catch {
    return null;
  }
}
