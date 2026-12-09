import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { FooterLinks } from "../components/FooterLinks";
import { HomeHero } from "../components/HomeHero";
import { SiteHeader } from "../components/SiteHeader";
import { canonicalLink, socialMeta } from "../lib/site";
import ghostTradersLogo from "../assets/ghosttraders-client-logo.png";
import msnOrganicsLogo from "../assets/msn-organics-client-logo.webp";
import kgakgathuLogo from "../assets/kgakgathu-client-logo.webp";
import flourBloomLogo from "../assets/flour-bloom-client-logo.png";

export const Route = createFileRoute("/")({
  head: () => ({
    links: [canonicalLink("/")],
    meta: [
      ...socialMeta("/"),
      { title: "ForgeXD | Web Design, UX/UI & Digital Strategy" },
      {
        name: "description",
        content:
          "ForgeXD is a digital agency creating websites, UX/UI design, SEO and business strategies for ambitious brands.",
      },
      { property: "og:title", content: "ForgeXD | Forge What’s Next" },
      {
        property: "og:description",
        content: "Web design, UX/UI design, business strategy and SEO for ambitious brands.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const services = [
    {
      number: "01",
      title: "Web Design & Development",
      description:
        "Digital experiences designed around your customers, built around your goals and ready to grow with your business.",
      href: "/services/web-design-development",
    },
    {
      number: "02",
      title: "UX & UI Design",
      description:
        "We turn complex ideas into intuitive, purposeful experiences that make every interaction count.",
      href: "/services/ux-ui-design",
    },
    {
      number: "03",
      title: "Digital Business Strategy",
      description:
        "Clear direction to align your business goals, digital opportunities and the decisions that move you forward.",
      href: "/contact",
    },
    {
      number: "04",
      title: "Digital Business Launch",
      description:
        "Everything you need to establish your digital foundation and take your business from idea to online presence.",
      href: "/services/digital-business-launch-package",
    },
    {
      number: "05",
      title: "SEO & Content Strategy",
      description:
        "Connect your business with the right searches through purposeful content, technical foundations and sustainable visibility.",
      href: "/services/seo-content-strategy",
    },
  ];

  return (
    <main className="overflow-hidden bg-background text-foreground">
      <HomeHero header={<SiteHeader />} />

      <section
        aria-label="Businesses we have worked with"
        className="border-b border-foreground/10 px-5 py-5 md:px-10 lg:px-16"
      >
        <h2 className="sr-only">Businesses we have worked with</h2>
        <ul className="mx-auto grid max-w-[1400px] grid-cols-2 items-center gap-x-8 gap-y-4 md:grid-cols-4">
          <li className="flex h-24 items-center justify-center">
            <img
              src={ghostTradersLogo}
              alt="Ghost Traders"
              className="max-h-20 max-w-40 object-contain"
              loading="lazy"
            />
          </li>
          <li className="flex h-24 items-center justify-center">
            <img
              src={msnOrganicsLogo}
              alt="MSN Organics"
              className="max-h-20 max-w-40 object-contain"
              loading="lazy"
            />
          </li>
          <li className="flex h-24 items-center justify-center">
            <img
              src={kgakgathuLogo}
              alt="KGAKGATHU"
              className="max-h-20 max-w-40 object-contain"
              loading="lazy"
            />
          </li>
          <li className="flex h-24 items-center justify-center">
            <img
              src={flourBloomLogo}
              alt="Flour Bloom"
              className="max-h-20 max-w-40 object-contain brightness-75"
              loading="lazy"
            />
          </li>
        </ul>
      </section>

      <section id="services" className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <div className="mb-14">
            <p className="mb-6 text-xs font-medium uppercase tracking-[0.02em] text-brand-orange md:text-sm">
              What we do
            </p>
            <h2 className="font-display text-4xl font-semibold leading-tight md:text-6xl">
              Built to create Momentum
            </h2>
            <p className="mt-7 max-w-[600px] text-base leading-[1.45] text-foreground/85 md:text-lg">
              From the first challenge to what comes next, we connect strategy, design and
              technology to turn ambitious ideas into meaningful digital progress.
            </p>
          </div>
          <div>
            {services.map(({ number, title, description, href }) => {
              const rowClassName =
                "service-link group grid gap-3 border-b border-foreground/15 py-8 last:border-b-0 md:grid-cols-[65px_1fr_1fr_56px] md:items-center md:gap-4";
              const row = (
                <>
                  <span className="text-sm font-medium text-brand-orange">{number}</span>
                  <h3 className="font-display text-2xl font-semibold md:text-3xl">{title}</h3>
                  <p className="max-w-[540px] text-sm leading-[1.45] text-foreground">
                    {description}
                  </p>
                  <ArrowUpRight className="service-arrow text-foreground" size={20} />
                </>
              );
              if (href === "/services/web-design-development")
                return (
                  <Link key={number} to="/services/web-design-development" className={rowClassName}>
                    {row}
                  </Link>
                );
              if (href === "/services/ux-ui-design")
                return (
                  <Link key={number} to="/services/ux-ui-design" className={rowClassName}>
                    {row}
                  </Link>
                );
              if (href === "/services/digital-business-launch-package")
                return (
                  <Link
                    key={number}
                    to="/services/digital-business-launch-package"
                    className={rowClassName}
                  >
                    {row}
                  </Link>
                );
              if (href === "/services/seo-content-strategy")
                return (
                  <Link key={number} to="/services/seo-content-strategy" className={rowClassName}>
                    {row}
                  </Link>
                );
              if (href === "/contact")
                return (
                  <Link key={number} to="/contact" className={rowClassName}>
                    {row}
                  </Link>
                );
              return (
                <a key={number} href={href} className={rowClassName}>
                  {row}
                </a>
              );
            })}
          </div>
        </div>
      </section>

      <section
        id="approach"
        className="bg-brand-olive px-5 py-20 text-secondary-foreground md:px-10 md:py-28 lg:px-16"
      >
        <div className="mx-auto grid max-w-[1400px] gap-16 lg:grid-cols-[1fr_1.4fr]">
          <div>
            <p className="mb-4 text-xs font-bold uppercase text-brand-orange">Our approach</p>
            <h2 className="font-display text-4xl font-medium leading-tight md:text-6xl">
              Clarity before complexity.
            </h2>
          </div>
          <div className="grid gap-px bg-secondary-foreground/15 sm:grid-cols-3">
            {[
              ["Discover", "We find the real opportunity."],
              ["Design", "We make every choice intentional."],
              ["Deliver", "We launch, learn and improve."],
            ].map(([title, copy], index) => (
              <div key={title} className="bg-brand-olive p-7 md:min-h-56">
                <span className="text-xs text-brand-silver">0{index + 1}</span>
                <h3 className="mt-12 font-display text-2xl">{title}</h3>
                <p className="mt-3 text-sm leading-6 text-secondary-foreground/70">{copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        id="contact"
        className="bg-brand-ink px-5 py-20 text-primary-foreground md:px-10 md:py-28 lg:px-16"
      >
        <div className="mx-auto max-w-[1400px]">
          <p className="mb-5 text-xs font-bold uppercase text-brand-orange">
            Start something meaningful
          </p>
          <h2 className="font-display text-4xl font-medium leading-tight md:text-6xl">
            Let’s forge what’s next.
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-7 text-primary-foreground/65">
            Have a challenge worth solving? Let’s explore what we can build together.
          </p>
          <div className="mt-7 border-b border-primary-foreground/30 pb-8">
            <Link
              to="/contact"
              className="box-border inline-flex h-[46px] items-center gap-2 border border-primary-foreground/30 p-[10px] text-base font-semibold text-primary-foreground transition-colors hover:border-brand-orange md:text-lg"
            >
              Book a call
              <span className="flex h-[26px] w-[26px] items-center justify-center bg-brand-orange">
                <ArrowUpRight size={18} strokeWidth={2.5} />
              </span>
            </Link>
          </div>
          <footer className="mt-8 flex flex-col gap-4 text-sm text-primary-foreground/55 sm:flex-row sm:items-center sm:justify-between">
            <span>© 2026 ForgeXD</span>
            <FooterLinks />
          </footer>
        </div>
      </section>
    </main>
  );
}
