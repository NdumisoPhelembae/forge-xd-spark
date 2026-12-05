// The Google updates tab: the site's saved Search Console history for the
// graph, every Google update with this site's before and after, and notes on
// the graph. Every plan gets all of it (Free since 4 December 2026), except
// that Free leaves out the competitor and AI Overview parts (they come from paid
// Google search checks) and the client report, which is Pro and up. Server only.
import { background, exec, first, rows } from "./db.server";
import type { PlanId } from "../plans";
import { liveSite } from "./search-console.server";
import { updateProfile } from "../update-profile";
import { toWeeks } from "../progress";
import type { ArchiveDay } from "./gsc-archive.server";
import type { UpdatesView } from "./google-updates.server";

export class UpdatesTabError extends Error {}

export type Note = { id: number; on: string; text: string };

export type UpdatesTabState = {
  access: "full" | "glimpse";
  report: boolean;
  connected: boolean;
  siteUrl: string | null;
  /** Saved daily history, oldest first. */
  days: ArchiveDay[];
  /** The first saved day; Google keeps 16 months, the tool keeps everything after. */
  archiveFrom: string | null;
  /** The first fill is still running. */
  loading: boolean;
  /** The longest view the plan shows, in months; null for no limit. Free: 12. */
  maxMonths: number | null;
  updates: UpdatesView | null;
  notes: Note[];
  /** Free plans: one line from the profile, the rest locked. */
  teaser: string | null;
};

const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
const FULL_PLANS: PlanId[] = ["free", "starter", "pro", "agency", "enterprise"];
const REPORT_PLANS: PlanId[] = ["pro", "agency", "enterprise"];

export async function notesFor(siteId: number): Promise<Note[]> {
  const list = await rows<{ id: number; noted_on: Date | string; text: string }>(
    "SELECT id, noted_on, text FROM site_notes WHERE site_id = ? ORDER BY noted_on DESC, id DESC LIMIT 200",
    [siteId],
  );
  return list.map((n) => ({ id: Number(n.id), on: iso(n.noted_on), text: n.text }));
}

export async function updatesTabFor(user: { id: number; plan: PlanId }): Promise<UpdatesTabState> {
  const full = FULL_PLANS.includes(user.plan);
  const site = await liveSite(user.id);
  const base: UpdatesTabState = {
    access: full ? "full" : "glimpse",
    report: REPORT_PLANS.includes(user.plan),
    connected: Boolean(site?.gsc_property),
    siteUrl: site?.url ?? null,
    days: [],
    archiveFrom: null,
    loading: false,
    maxMonths: user.plan === "free" ? 12 : null,
    updates: null,
    notes: [],
    teaser: null,
  };
  if (!site?.gsc_property) return base;
  const siteId = Number(site.id);
  const archive = await import("./gsc-archive.server");
  const from = await archive.archiveStart(siteId);
  if (!from) {
    // First visit before the hourly job reached this site: start the fill now.
    const state = await first("SELECT site_id FROM gsc_archive_state WHERE site_id = ?", [siteId]);
    if (!state) background(() => archive.archiveSite(siteId));
    base.loading = true;
  }
  const { updatesFor, monthsAgo, FREE_UPDATE_MONTHS } = await import("./google-updates.server");
  // Free shows the last 12 months; paid plans everything saved.
  const earliest = base.maxMonths ? monthsAgo(FREE_UPDATE_MONTHS) : null;
  const sixMonthsAgo = new Date(Date.now() - 183 * 86_400_000).toISOString().slice(0, 10);
  const start = !full ? sixMonthsAgo : earliest && from && earliest > from ? earliest : from;
  const days = from && start ? await archive.dailyTotals(siteId, start) : [];
  const updates = await updatesFor(user).catch((error) => {
    console.error("Google updates failed:", error);
    return null;
  });
  let teaser: string | null = null;
  let shown =
    updates && earliest
      ? { ...updates, updates: updates.updates.filter((u) => u.begin >= earliest) }
      : updates;
  if (!full && updates) {
    const profile = updateProfile(
      updates.updates.map((u) => ({ ...u, impact: u.impact?.impact ?? null })),
      toWeeks(days),
      "2000-01-01",
      "So far",
    );
    teaser =
      profile.byKind.find((k) => k.lost > 0)?.sentence ?? profile.byKind[0]?.sentence ?? null;
    // The latest update with a result stays open; the rest are listed without results.
    const latest = updates.updates.find((u) => u.impact)?.id;
    shown = {
      ...updates,
      updates: updates.updates.map((u) => (u.id === latest ? u : { ...u, impact: null })),
    };
  }
  // Competitor moves and AI Overview changes come from paid Google search checks.
  if (user.plan === "free" && shown)
    shown = {
      ...shown,
      updates: shown.updates.map((u) =>
        u.impact
          ? {
              ...u,
              impact: {
                ...u.impact,
                impact: { ...u.impact.impact, competitors: null, aiOverview: null },
              },
            }
          : u,
      ),
    };
  return {
    ...base,
    days,
    archiveFrom: from,
    updates: shown,
    notes: await notesFor(siteId),
    teaser,
  };
}

export async function addNote(
  user: { id: number; plan: PlanId },
  input: Record<string, unknown>,
): Promise<void> {
  const site = await liveSite(user.id);
  if (!site) throw new UpdatesTabError("Add a site first.");
  const on = String(input["on"] ?? "");
  const text = String(input["text"] ?? "")
    .trim()
    .slice(0, 200);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on)))
    throw new UpdatesTabError("Choose a date.");
  if (on > new Date().toISOString().slice(0, 10))
    throw new UpdatesTabError("Notes are for days that have happened.");
  if (!text) throw new UpdatesTabError("Write what happened, for example Moved to new hosting.");
  const count = await first<{ n: number }>(
    "SELECT COUNT(*) AS n FROM site_notes WHERE site_id = ?",
    [site.id],
  );
  if (Number(count?.n ?? 0) >= 200)
    throw new UpdatesTabError("A site can keep 200 notes. Remove an old one first.");
  await exec("INSERT INTO site_notes (site_id, noted_on, text) VALUES (?, ?, ?)", [
    site.id,
    on,
    text,
  ]);
}

export async function deleteNote(user: { id: number }, id: number): Promise<void> {
  const site = await liveSite(user.id);
  if (site) await exec("DELETE FROM site_notes WHERE id = ? AND site_id = ?", [id, site.id]);
}
