// The header and footer printed on reports (Save as PDF). Agency accounts with
// report branding show their own name, logo and colour; everyone else shows
// ForgeXD. Screen views are unchanged: these only appear in print.
import { useContext } from "react";
import logoAsset from "../../assets/forgexd-logo-cropped.png";
import { BrandingContext } from "./branding-context";

export function PrintHeader({
  title,
  subtitle,
  preview = false,
}: {
  title: string;
  subtitle?: string;
  /** Show on screen too (the branding page's preview). */
  preview?: boolean;
}) {
  const brand = useContext(BrandingContext);
  const show = preview ? "flex" : "hidden print:flex";
  if (!brand) {
    return (
      <div
        className={`mb-8 ${show} items-center justify-between border-b border-foreground/20 pb-4`}
      >
        <span className="bg-brand-ink px-3 py-2">
          <img src={logoAsset} alt="ForgeXD" className="h-7 w-auto" />
        </span>
        <p className="text-right text-sm font-semibold">
          {title}
          {subtitle && <span className="block font-normal text-muted-foreground">{subtitle}</span>}
        </p>
      </div>
    );
  }
  return (
    <div
      className={`mb-8 ${show} items-center justify-between gap-6 border-b-4 pb-4`}
      style={{ borderColor: brand.color }}
    >
      <div className="flex items-center gap-4">
        {brand.logo && (
          <img
            src={brand.logo}
            alt={brand.name}
            className="h-12 w-auto max-w-[220px] object-contain"
          />
        )}
        {!brand.logo && (
          <p className="font-display text-2xl font-medium" style={{ color: brand.color }}>
            {brand.name}
          </p>
        )}
      </div>
      <p className="text-right text-sm font-semibold">
        {title}
        {subtitle && <span className="block font-normal text-muted-foreground">{subtitle}</span>}
      </p>
    </div>
  );
}

export function PrintFooter({ preview = false }: { preview?: boolean }) {
  const brand = useContext(BrandingContext);
  return (
    <div
      className={`mt-10 ${preview ? "block" : "hidden print:block"} border-t border-foreground/20 pt-3 text-xs text-muted-foreground`}
    >
      {brand ? (
        <>
          Prepared by{" "}
          <span className="font-semibold" style={{ color: brand.color }}>
            {brand.name}
          </span>
          {brand.contact && ` · ${brand.contact}`}
        </>
      ) : (
        <>Prepared with ForgeXD SEO Intelligence · forgexd.studio</>
      )}
    </div>
  );
}
