import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Menu, X } from "lucide-react";
import logoAsset from "../assets/forgexd-logo-cropped.png";

const NAV_ITEMS = [
  { label: "Services", href: "/#services" },
  { label: "About", to: "/about" as const },
  { label: "Blog", to: "/blog" as const },
  { label: "Free SEO Audit", to: "/tools/free-on-page-seo-audit-tool" as const },
  { label: "SEO Intelligence", to: "/seo-intelligence" as const },
  { label: "Approach", href: "/#approach" },
  { label: "Contact", to: "/contact" as const },
];

export function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="relative z-20">
      <div className="mx-auto flex max-w-[1400px] items-center justify-between px-5 py-6 md:px-10 lg:px-16">
        <Link to="/" aria-label="ForgeXD home" onClick={() => setMenuOpen(false)}>
          <img src={logoAsset} alt="ForgeXD logo" className="h-[50px] w-auto md:h-[60px]" />
        </Link>
        <nav
          className="hidden items-center gap-8 text-sm text-primary-foreground/70 xl:flex"
          aria-label="Main navigation"
        >
          {NAV_ITEMS.map((item) =>
            "to" in item ? (
              <Link
                key={item.label}
                className="hover:text-primary-foreground"
                activeProps={{ className: "text-brand-orange" }}
                to={item.to}
              >
                {item.label}
              </Link>
            ) : (
              <a key={item.label} className="hover:text-primary-foreground" href={item.href}>
                {item.label}
              </a>
            ),
          )}
        </nav>
        <Link to="/contact" className="btn btn-secondary hidden xl:inline-flex">
          Start a project{" "}
          <span className="btn-icon">
            <ArrowUpRight size={18} strokeWidth={2.5} aria-hidden />
          </span>
        </Link>
        <button
          type="button"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
          className="flex h-10 w-10 items-center justify-center border border-primary-foreground/30 text-primary-foreground transition-colors hover:border-brand-orange hover:text-brand-orange xl:hidden"
        >
          {menuOpen ? <X size={19} /> : <Menu size={19} />}
        </button>
      </div>

      {menuOpen && (
        <div className="absolute inset-x-0 top-full border-y border-primary-foreground/15 bg-brand-ink/95 backdrop-blur xl:hidden">
          <nav className="flex flex-col px-5 py-4" aria-label="Mobile navigation">
            {NAV_ITEMS.map((item) =>
              "to" in item ? (
                <Link
                  key={item.label}
                  className="border-b border-primary-foreground/10 py-4 text-base text-primary-foreground/85"
                  activeProps={{ className: "text-brand-orange" }}
                  to={item.to}
                  onClick={() => setMenuOpen(false)}
                >
                  {item.label}
                </Link>
              ) : (
                <a
                  key={item.label}
                  className="border-b border-primary-foreground/10 py-4 text-base text-primary-foreground/85"
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                >
                  {item.label}
                </a>
              ),
            )}
            <Link
              to="/contact"
              onClick={() => setMenuOpen(false)}
              className="btn btn-secondary mt-4 justify-center"
            >
              Start a project{" "}
              <span className="btn-icon">
                <ArrowUpRight size={18} strokeWidth={2.5} aria-hidden />
              </span>
            </Link>
          </nav>
        </div>
      )}
    </header>
  );
}
