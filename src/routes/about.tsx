import { Link, createFileRoute } from "@tanstack/react-router";
import { FooterLinks } from "../components/FooterLinks";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import logoAsset from "../assets/forgexd-logo-cropped.png";
import heroImage from "../assets/about-hero.jpg";
import { canonicalLink, socialMeta, personSchema } from "../lib/site";

export const Route = createFileRoute("/about")({
  head: () => ({
    links: [canonicalLink("/about")],
    meta: [
      ...socialMeta("/about"),
      { "script:ld+json": { "@context": "https://schema.org", ...personSchema } },
      { title: "About ForgeXD | We Forge What's Next" },
      {
        name: "description",
        content:
          "ForgeXD is a digital studio helping businesses turn ideas, challenges and opportunities into better digital experiences. Strategy, design, build and scale: one studio, connected thinking.",
      },
      { property: "og:title", content: "About ForgeXD | We Forge What's Next" },
      {
        property: "og:description",
        content:
          "A digital studio built from doing. We believe good digital work should solve a business problem, not just look good.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: About,
});

const beliefs = [
  { number: "01", title: "Clarity", copy: "Remove complexity. Make the important things obvious." },
  { number: "02", title: "Purpose", copy: "Every decision should serve a real objective." },
  { number: "03", title: "Craft", copy: "Details matter because they shape the experience." },
  { number: "04", title: "Progress", copy: "Build foundations that can evolve with the business." },
];

const steps = [
  { number: "01", title: "Strategy", copy: "Understand the challenge. Find the opportunity." },
  { number: "02", title: "Design", copy: "Shape purposeful experiences around real needs." },
  { number: "03", title: "Build", copy: "Turn considered ideas into working digital solutions." },
  { number: "04", title: "Scale", copy: "Refine, optimise and create room for growth." },
];

const audiences = [
  {
    title: "Founders",
    copy: "Turning an idea into something real.",
    cta: "How we help founders",
    href: "/services/digital-business-launch-package" as const,
  },
  {
    title: "Growing businesses",
    copy: "Improving the digital experience as the business evolves.",
    cta: "How we help growing businesses",
    href: "/services/web-design-development" as const,
  },
  {
    title: "Established businesses",
    copy: "Fixing, modernising and strengthening existing digital foundations.",
    cta: "How we help established businesses",
    href: "/services/seo-content-strategy" as const,
  },
];

function About() {
  return (
    <main className="overflow-hidden bg-background text-foreground">
      {/* Hero */}
      <section className="relative bg-brand-ink text-primary-foreground">
        <img
          src={heroImage}
          alt="Designer's desk in warm evening light with a laptop and coffee mug"
          width={1536}
          height={1024}
          className="absolute inset-0 h-full w-full object-cover opacity-60"
        />
        <div className="service-hero-overlay absolute inset-0" />

        <header className="relative z-10 mx-auto flex max-w-[1400px] items-center justify-between px-5 py-6 md:px-10 lg:px-16">
          <Link to="/" aria-label="ForgeXD home">
            <img src={logoAsset} alt="ForgeXD logo" className="h-[50px] w-auto md:h-[60px]" />
          </Link>
          <Link
            to="/"
            className="flex items-center gap-2 text-sm font-semibold text-primary-foreground/70 transition-colors hover:text-brand-orange"
          >
            <ArrowLeft size={17} /> Back to home
          </Link>
        </header>

        <div className="relative z-10 mx-auto flex min-h-[600px] max-w-[1400px] items-end px-5 pb-16 pt-20 md:min-h-[640px] md:px-10 md:pb-20 lg:px-16">
          <div>
            <p className="eyebrow mb-4 text-brand-orange">About ForgeXD</p>
            <h1 className="type-h1">We forge what&rsquo;s next.</h1>
            <p className="type-lead mt-8 max-w-2xl text-primary-foreground/70">
              ForgeXD is a digital studio helping businesses turn ideas, challenges and
              opportunities into better digital experiences.
            </p>
            <div className="mt-9 flex flex-col gap-4 sm:flex-row">
              <Link to="/contact" className="btn btn-primary">
                Start a project <ArrowUpRight size={20} aria-hidden />
              </Link>
              <a href="/#services" className="btn btn-secondary">
                See our work{" "}
                <span className="btn-icon">
                  <ArrowUpRight size={18} strokeWidth={2.5} aria-hidden />
                </span>
              </a>
            </div>
            <div className="mt-12 hidden flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold uppercase tracking-wide text-primary-foreground/70 sm:flex">
              {["Strategy", "Design", "Build", "Scale"].map((step, index) => (
                <span key={step} className="flex items-center gap-4">
                  {index > 0 && (
                    <span aria-hidden="true" className="h-px w-8 bg-primary-foreground/30" />
                  )}
                  {step}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* The story */}
      <section className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <p className="eyebrow mb-4 text-brand-orange">The story</p>
          <h2 className="type-h2">Built from doing.</h2>
          <div className="mt-10 max-w-5xl">
            <p className="type-statement max-w-4xl text-foreground">
              ForgeXD grew from years of building digital businesses, exploring technology and
              creating digital ecosystems that bring people, products and opportunities together.
            </p>
            <p className="type-lead mt-8 max-w-4xl border-l-2 border-brand-orange pl-6 text-muted-foreground">
              Founded by Ndumiso Khoza, ForgeXD is shaped by years of experience across web
              development, e commerce, digital education, SEO and digital strategy. Along the way,
              one thing became increasingly clear: building a digital presence is only the
              beginning. Businesses need connected digital systems that attract the right audiences,
              create meaningful experiences and turn visibility into sustainable growth.
            </p>
            <p className="type-statement mt-8 max-w-3xl text-foreground">
              That thinking became the foundation of ForgeXD.
            </p>
            <p className="type-lead mt-8 max-w-5xl text-muted-foreground">
              We bring design, technology and strategy together, with search visibility and SEO at
              the heart of our growth philosophy, helping ambitious businesses build stronger
              digital foundations and move forward with purpose.
            </p>
          </div>
        </div>
      </section>

      {/* Point of view */}
      <section className="border-y border-foreground/15 bg-brand-ink px-5 py-20 text-primary-foreground md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <div className="mb-14">
            <p className="eyebrow mb-4 text-brand-orange">Our point of view</p>
            <h2 className="type-h2 max-w-none">
              We don&rsquo;t believe in digital for digital&rsquo;s sake.
            </h2>
          </div>
          <div className="type-lead mb-14 max-w-2xl space-y-2 text-primary-foreground/70">
            <p>We believe technology should make things clearer.</p>
            <p>Design should make things easier.</p>
            <p>Strategy should make decisions better.</p>
            <p>And every digital investment should have a reason behind it.</p>
          </div>
          <div className="grid border-t border-primary-foreground/15 md:grid-cols-4">
            {beliefs.map(({ number, title, copy }) => (
              <div
                key={number}
                className="border-b border-primary-foreground/15 py-8 md:border-b-0 md:border-r md:px-6 md:first:pl-0 md:last:border-r-0"
              >
                <span className="text-xs font-bold text-brand-orange">{number}</span>
                <h3 className="type-h3 mt-6">{title}</h3>
                <p className="type-body mt-3 text-primary-foreground/70">{copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How we work */}
      <section className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <div className="mb-14">
            <div>
              <p className="eyebrow mb-4 text-brand-orange">How we work</p>
              <h2 className="type-h2">One studio. Connected thinking.</h2>
            </div>
            <p className="type-body mt-6 max-w-2xl text-muted-foreground">
              We bring strategy, design, technology and growth together so every part of your
              digital presence supports the next.
            </p>
          </div>
          <div className="grid gap-10 md:grid-cols-4 md:gap-6">
            {steps.map(({ number, title, copy }, index) => (
              <div key={number} className="relative">
                <div className="flex items-center gap-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-orange text-xs font-bold text-primary-foreground">
                    {number}
                  </span>
                  {index < steps.length - 1 && (
                    <ArrowRight
                      aria-hidden="true"
                      className="hidden text-brand-orange md:block"
                      size={20}
                    />
                  )}
                </div>
                <h3 className="type-h3 mt-6">{title}</h3>
                <p className="type-body mt-3 text-muted-foreground">{copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Who we work with */}
      <section className="bg-brand-ink px-5 py-20 text-primary-foreground md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto max-w-[1400px]">
          <div className="mb-14">
            <div>
              <p className="eyebrow mb-4 text-brand-orange">Who we work with</p>
              <h2 className="type-h2">Built for businesses moving forward.</h2>
            </div>
            <p className="type-body mt-6 max-w-2xl text-primary-foreground/70">
              We work with founders, growing businesses and established companies who want to make
              better use of digital to achieve their goals.
            </p>
          </div>
          <div className="grid border-t border-primary-foreground/15 md:grid-cols-3">
            {audiences.map(({ title, copy, cta, href }) => (
              <div
                key={title}
                className="border-b border-primary-foreground/15 py-8 md:border-b-0 md:border-r md:px-6 md:first:pl-0 md:last:border-r-0"
              >
                <h3 className="type-h3">{title}</h3>
                <p className="type-body mt-4 text-primary-foreground/70">{copy}</p>
                <Link
                  to={href}
                  className="mt-6 inline-flex items-center gap-2 border-t-2 border-brand-orange pt-4 text-sm font-semibold text-brand-orange transition-colors hover:text-primary-foreground"
                >
                  {cta} <ArrowUpRight size={16} aria-hidden />
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Philosophy */}
      <section className="px-5 py-20 md:px-10 md:py-28 lg:px-16">
        <div className="mx-auto grid max-w-[1400px] gap-12 lg:grid-cols-2 lg:items-center lg:gap-20">
          <div className="relative">
            <img
              src="https://cms.forgexd.co.za/wp-content/uploads/2026/11/Inclusive-Geometric-Design-Collaboration.png"
              alt="Team collaborating over an inclusive geometric design"
              loading="lazy"
              width={1536}
              height={1024}
              className="aspect-[3/2] w-full object-cover"
            />
            <div className="absolute bottom-0 left-0 h-2 w-1/3 bg-brand-orange" />
          </div>
          <div>
            <p className="eyebrow mb-4 text-brand-orange">The ForgeXD philosophy</p>
            <h2 className="type-h2">But what your business needs next.</h2>
            <div className="type-lead mt-8 space-y-2 text-muted-foreground">
              <p>Not just what exists today.</p>
              <p>Not just what looks good today.</p>
              <p>But what your business needs next.</p>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="relative overflow-hidden bg-brand-ink px-5 py-20 text-primary-foreground md:px-10 md:py-28 lg:px-16">
        <div className="signature-cta-overlay absolute inset-0" />
        <div className="relative mx-auto max-w-[1400px]">
          <div>
            <p className="eyebrow mb-4 text-brand-orange">Ready to move forward</p>
            <h2 className="type-h2">Let&rsquo;s build what&rsquo;s next.</h2>
            <p className="type-body mt-6 max-w-2xl text-primary-foreground/70">
              Tell us where you are, where you want to go, and what needs to change.
            </p>
            <div className="mt-8 flex flex-col gap-4 sm:flex-row">
              <Link to="/contact" className="btn btn-primary">
                Start a project <ArrowUpRight size={20} aria-hidden />
              </Link>
              <Link to="/contact" className="btn btn-secondary">
                Book a call{" "}
                <span className="btn-icon">
                  <ArrowUpRight size={18} strokeWidth={2.5} aria-hidden />
                </span>
              </Link>
            </div>
          </div>
        </div>
        <footer className="relative mx-auto mt-20 flex max-w-[1400px] flex-col gap-4 border-t border-primary-foreground/20 pt-8 text-sm text-primary-foreground/70 sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 ForgeXD</span>
          <FooterLinks />
        </footer>
      </section>
    </main>
  );
}
