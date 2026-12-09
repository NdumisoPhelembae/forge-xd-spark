import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import ghostTradersLogo from "../assets/ghosttraders-client-logo.png";
import flourBloomLogo from "../assets/flour-bloom-client-logo.png";

type Client = {
  name: string;
  logo: string;
  /** Logo height class for each file. */
  logoClass: string;
  /** GhostTraders and Flour Bloom sit on pure black; MSN Organics and KGAKGATHU have dark logos, so they sit on white. */
  lightPanel?: boolean;
  industry: string;
  headline: string;
  copy: string;
  services: string[];
  link?: { href: string; label: string };
  /** A ForgeXD case study about this client, on this site. */
  caseStudy?: "/case-studies/ghosttraders";
};

const CLIENTS: Client[] = [
  {
    name: "GhostTraders",
    logo: ghostTradersLogo,
    logoClass: "h-28",
    industry: "Financial Education & Trading",
    headline: "Building a digital trading education ecosystem.",
    copy: "Digital strategy, website development, SEO and e-learning experiences designed to support audience growth and education.",
    services: ["Web Design & Development", "SEO", "E-commerce", "Digital Strategy", "E-learning"],
    link: { href: "https://ghosttraders.co", label: "Visit GhostTraders" },
    caseStudy: "/case-studies/ghosttraders",
  },
  {
    name: "Flour Bloom",
    logo: flourBloomLogo,
    logoClass: "h-28",
    industry: "Celebrations & Hospitality",
    headline: "Creating a luxury digital celebration experience.",
    copy: "A bespoke website and brand experience featuring celebration planning, a build your celebration configurator and Bloom Stories.",
    services: [
      "Web Design & Development",
      "UX & UI",
      "Digital Strategy",
      "Brand Experience",
      "Brand Identity",
      "Brand Positioning Strategy",
    ],
  },
  {
    name: "MSN Organics",
    logo: "https://cms.forgexd.co.za/wp-content/uploads/2026/12/MSN-Logo-Transparent.webp",
    lightPanel: true,
    logoClass: "h-28",
    industry: "Natural Wellness",
    headline: "Building a natural product identity.",
    copy: "Branding and product packaging concepts for the natural wellness market.",
    services: ["Brand Identity", "Packaging Design"],
  },
  {
    name: "KGAKGATHU",
    logo: "https://cms.forgexd.co.za/wp-content/uploads/2026/12/KGAKGATHU-LOGO-TRANSPARENT.webp",
    lightPanel: true,
    logoClass: "h-20",
    industry: "Natural Health & Wellness",
    headline: "Creating a distinctive product presence.",
    copy: "Product packaging and visual branding for natural health products.",
    services: ["Packaging Design", "Visual Branding"],
    link: {
      href: "https://maps.app.goo.gl/tLcVwDUZpfQdvznU6",
      label: "Find KGAKGATHU on Google",
    },
  },
];

export function ClientsSection() {
  return (
    <section aria-labelledby="clients-heading" className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
      <div className="mx-auto max-w-[1400px]">
        <div className="mb-14">
          <p className="eyebrow mb-4 text-brand-orange">Selected partnerships</p>
          <h2 id="clients-heading" className="type-h2">
            Brands we&rsquo;ve worked with.
          </h2>
          <p className="type-lead mt-6 text-muted-foreground">
            Different industries. Different challenges. Thoughtful digital solutions.
          </p>
        </div>

        <ul className="grid gap-6 md:grid-cols-2">
          {CLIENTS.map((client) => (
            <li key={client.name} className="flex flex-col border border-foreground/15 bg-card">
              <div
                className={`flex h-48 items-center justify-center border-b border-foreground/15 px-8 ${
                  client.lightPanel ? "bg-white" : "bg-black"
                }`}
              >
                <img
                  src={client.logo}
                  alt={`${client.name} logo`}
                  loading="lazy"
                  className={`${client.logoClass} w-auto max-w-full object-contain`}
                />
              </div>
              <div className="flex flex-1 flex-col p-8">
                <p className="eyebrow text-brand-orange">{client.industry}</p>
                <h3 className="type-h3 mt-3">{client.headline}</h3>
                <p className="type-body mt-4 text-muted-foreground">{client.copy}</p>
                <ul
                  className="mt-6 flex flex-wrap gap-2"
                  aria-label={`What we did for ${client.name}`}
                >
                  {client.services.map((service) => (
                    <li
                      key={service}
                      className="type-small border border-foreground/20 px-3 py-2 font-semibold"
                    >
                      {service}
                    </li>
                  ))}
                </ul>
                {(client.caseStudy || client.link) && (
                  <div className="mt-auto flex flex-wrap items-center gap-x-6 gap-y-2 pt-8">
                    {client.caseStudy && (
                      <Link
                        to={client.caseStudy}
                        className="inline-flex items-center gap-2 text-sm font-semibold text-brand-orange hover:underline"
                      >
                        Read the case study
                        <ArrowUpRight size={16} aria-hidden />
                      </Link>
                    )}
                    {client.link && (
                      <a
                        href={client.link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 text-sm font-semibold text-brand-orange hover:underline"
                      >
                        {client.link.label}
                        <ArrowUpRight size={16} aria-hidden />
                      </a>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
