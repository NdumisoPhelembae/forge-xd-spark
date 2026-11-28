import { type ReactNode } from "react";
import { SiteHeader } from "./SiteHeader";
import { FooterLinks } from "./FooterLinks";

export type LegalSection = { id: string; title: string; body: ReactNode };

// Shared layout for the privacy policy and terms: a dark header band, a
// contents list and the sections, in the site's reading sizes.
export function LegalPage({
  label,
  title,
  intro,
  updated,
  sections,
}: {
  label: string;
  title: string;
  intro: ReactNode;
  updated: string;
  sections: LegalSection[];
}) {
  return (
    <main className="bg-background text-foreground">
      <section className="bg-brand-ink text-primary-foreground">
        <SiteHeader />
        <div className="mx-auto max-w-[1400px] px-5 pb-16 pt-14 md:px-10 md:pb-20 lg:px-16">
          <p className="mb-5 text-xs font-semibold uppercase text-brand-orange">{label}</p>
          <h1 className="max-w-4xl font-display text-4xl font-medium leading-[1.08] md:text-6xl">
            {title}
          </h1>
          <div className="mt-8 max-w-2xl text-lg leading-8 text-primary-foreground/72">{intro}</div>
          <p className="mt-8 text-xs font-semibold uppercase text-primary-foreground/55">
            Last updated {updated}
          </p>
        </div>
      </section>

      <section className="px-5 py-16 md:px-10 md:py-24 lg:px-16">
        <div className="mx-auto grid max-w-[1400px] gap-12 lg:grid-cols-[280px_1fr] lg:gap-20">
          <nav aria-label="Contents" className="lg:sticky lg:top-8 lg:self-start">
            <p className="mb-4 text-xs font-bold uppercase text-brand-orange">Contents</p>
            <ol className="space-y-2 text-sm text-muted-foreground">
              {sections.map((section, index) => (
                <li key={section.id}>
                  <a href={`#${section.id}`} className="hover:text-brand-orange">
                    {index + 1}. {section.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <div className="max-w-3xl space-y-14">
            {sections.map((section, index) => (
              <section key={section.id} id={section.id} className="scroll-mt-8">
                <h2 className="font-display text-2xl font-medium leading-tight md:text-3xl">
                  {index + 1}. {section.title}
                </h2>
                <div className="legal-body mt-5 space-y-4 text-lg leading-8 text-muted-foreground">
                  {section.body}
                </div>
              </section>
            ))}
          </div>
        </div>
      </section>

      <footer className="bg-brand-ink px-5 py-10 text-sm text-primary-foreground/55 md:px-10 lg:px-16">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 ForgeXD</span>
          <FooterLinks />
        </div>
      </footer>
    </main>
  );
}
