// Report branding settings (Agency): the name, logo, colour and contact line
// printed on reports instead of ForgeXD.
import { useRouter } from "@tanstack/react-router";
import { ImageUp, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { clearBrandingFn, saveBrandingFn, type BrandingState } from "../../lib/branding-api";
import { BrandingContext } from "./branding-context";
import { PrintFooter, PrintHeader } from "./ReportBrand";

const INPUT =
  "w-full border border-foreground/20 bg-background px-3 py-2.5 text-base outline-none focus:border-brand-orange";
const PRIMARY =
  "inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";

/** Reads an image, scales it to fit 600 by 240 and returns a PNG data address. */
async function readLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That file could not be read as an image."));
      i.src = url;
    });
    const scale = Math.min(1, 600 / img.width, 240 / img.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function BrandingPanel({
  state,
  onUpgrade,
}: {
  state: BrandingState;
  onUpgrade: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(state.branding?.name ?? "");
  const [color, setColor] = useState(state.branding?.color ?? "#e85410");
  const [contact, setContact] = useState(state.branding?.contact ?? "");
  const [logo, setLogo] = useState<string | null>(state.branding?.logo ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!state.available) {
    return (
      <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
        <p className="text-xs font-bold uppercase text-brand-orange">Report branding</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          Your brand on every report
        </h2>
        <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
          Agency puts your name, logo and colour on the Visibility Gap and Site audit PDFs instead
          of ForgeXD, so you can send them to clients as your own.
        </p>
        <button type="button" onClick={onUpgrade} className={`mt-6 ${PRIMARY}`}>
          See Agency
        </button>
      </section>
    );
  }

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await saveBrandingFn({ data: { branding: { name, color, contact, logo } } });
      if (!r.ok) setError(r.error);
      else {
        setNotice("Saved. Your reports now print with your branding.");
        await router.invalidate();
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const preview = name ? { name, color, contact, logo } : null;

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
      <p className="text-xs font-bold uppercase text-brand-orange">Report branding</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        Your brand on every report
      </h2>
      <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
        When you or your team use Save as PDF on the Visibility Gap or Site audit, the report
        carries your name, logo and colour, and ForgeXD does not appear.
      </p>
      {state.canEdit ? (
        <form onSubmit={save} className="mt-8 grid gap-6 md:grid-cols-2">
          <label className="block">
            <span className="text-sm font-semibold">Name on reports</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your agency"
              className={`mt-2 ${INPUT}`}
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Contact line</span>
            <span className="mt-0.5 block text-sm text-muted-foreground">
              Optional, printed in the footer.
            </span>
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="hello@youragency.com · youragency.com"
              className={`mt-2 ${INPUT}`}
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Brand colour</span>
            <span className="mt-2 flex items-center gap-3">
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-11 w-16 border border-foreground/20 bg-background"
              />
              <input
                value={color}
                onChange={(e) => setColor(e.target.value)}
                aria-label="Colour code"
                className={`${INPUT} max-w-[140px]`}
              />
            </span>
          </label>
          <div>
            <p className="text-sm font-semibold">Logo</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              PNG, JPG or WebP. A wide logo on a light background prints best.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 border border-foreground/25 px-4 py-2.5 text-sm font-semibold hover:border-foreground">
                <ImageUp size={16} /> {logo ? "Replace logo" : "Upload logo"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      setLogo(await readLogo(file));
                    } catch (err) {
                      setError(err instanceof Error ? err.message : "That file could not be read.");
                    }
                  }}
                />
              </label>
              {logo && (
                <button
                  type="button"
                  onClick={() => setLogo(null)}
                  className="text-sm font-semibold text-muted-foreground hover:text-foreground"
                >
                  Remove logo
                </button>
              )}
            </div>
          </div>
          <div className="md:col-span-2 flex flex-wrap gap-3">
            <button type="submit" disabled={busy} className={PRIMARY}>
              {busy && <Loader2 size={16} className="animate-spin" />} Save branding
            </button>
            {state.branding && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const r = await clearBrandingFn().catch(() => null);
                  setBusy(false);
                  if (r?.ok) {
                    setNotice("Removed. Reports print with ForgeXD again.");
                    await router.invalidate();
                  }
                }}
                className="px-3 text-sm font-semibold text-muted-foreground hover:text-foreground"
              >
                Go back to ForgeXD branding
              </button>
            )}
          </div>
        </form>
      ) : (
        <p className="mt-6 text-base">Report branding is set by the account owner.</p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-4 border-l-2 border-brand-orange bg-background px-4 py-3 text-base"
        >
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-4 border-l-2 border-foreground/30 bg-background px-4 py-3 text-base">
          {notice}
        </p>
      )}

      <div className="mt-10">
        <p className="text-xs font-bold uppercase text-muted-foreground">
          Preview of a printed page
        </p>
        <div className="mt-3 border border-foreground/15 bg-white p-6 text-foreground">
          <BrandingContext.Provider value={preview}>
            <PrintHeader title="Visibility Gap report" subtitle="example.com" preview />
            <p className="text-sm text-muted-foreground">The report's content appears here.</p>
            <PrintFooter preview />
          </BrandingContext.Provider>
        </div>
      </div>
    </section>
  );
}
