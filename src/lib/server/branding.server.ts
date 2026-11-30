// White-label report branding (Agency). The agency's name, logo, colour and a
// contact line replace ForgeXD on printed and PDF reports. Stored per account,
// so team members print with the agency's branding too. Server only.
import { exec, first } from "./db.server";
import { planFor, type PlanId } from "../plans";
import type { AppUser } from "./accounts.server";

export class BrandingError extends Error {}

export type Branding = { name: string; logo: string | null; color: string; contact: string };

const MAX_LOGO = 300_000; // characters of the data address, about 220 KB of image
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;

export function brandingAvailable(plan: PlanId): boolean {
  return planFor(plan).limits.whiteLabel;
}

/** The account's branding, or null when the plan has none or it is not set up. */
export async function brandingFor(userId: number, plan: PlanId): Promise<Branding | null> {
  if (!brandingAvailable(plan)) return null;
  const row = await first<{ name: string; logo: string | null; color: string; contact: string }>(
    "SELECT name, logo, color, contact FROM white_label WHERE user_id = ?",
    [userId],
  );
  return row ? { name: row.name, logo: row.logo, color: row.color, contact: row.contact } : null;
}

export function cleanBranding(input: unknown): Branding {
  const d = (input ?? {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) =>
    typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
  const name = text(d["name"], 120);
  if (!name) throw new BrandingError("Enter the name to show on reports.");
  const color =
    typeof d["color"] === "string" && COLOR.test(d["color"]) ? d["color"].toLowerCase() : "";
  if (!color) throw new BrandingError("Choose a colour.");
  let logo: string | null = null;
  if (typeof d["logo"] === "string" && d["logo"]) {
    if (d["logo"].length > MAX_LOGO || !LOGO.test(d["logo"]))
      throw new BrandingError("Use a PNG, JPG or WebP logo under 200 KB.");
    logo = d["logo"];
  }
  return { name, logo, color, contact: text(d["contact"], 200) };
}

export async function saveBranding(user: AppUser, input: unknown): Promise<void> {
  if (user.role !== "owner")
    throw new BrandingError("Only the account owner can change report branding.");
  if (!brandingAvailable(user.plan)) throw new BrandingError("White-label reports are on Agency.");
  const b = cleanBranding(input);
  await exec(
    `INSERT INTO white_label (user_id, name, logo, color, contact) VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE name = VALUES(name), logo = VALUES(logo), color = VALUES(color), contact = VALUES(contact)`,
    [user.id, b.name, b.logo, b.color, b.contact],
  );
}

export async function clearBranding(user: AppUser): Promise<void> {
  if (user.role !== "owner")
    throw new BrandingError("Only the account owner can change report branding.");
  await exec("DELETE FROM white_label WHERE user_id = ?", [user.id]);
}
