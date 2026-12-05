import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";

/**
 * Home hero: the text and buttons stay fixed while the background slides
 * crossfade behind them, each with a slow drift. Add or swap slides here.
 */
const SLIDES = [
  {
    src: "https://cms.forgexd.co.za/wp-content/uploads/2026/12/Inclusive-Geometric-Design-Collaboration.webp",
    alt: "A diverse team planning a digital project together around a table of sketches and sticky notes",
  },
  {
    src: "https://cms.forgexd.co.za/wp-content/uploads/2026/11/Creative-Team-Collaboration-with-Mandala-Graphics.png",
    alt: "A creative team collaborating in front of African geometric artwork",
  },
  {
    src: "https://cms.forgexd.co.za/wp-content/uploads/2026/12/Creative-Team-Collaboration-with-Mandala-Graphics.webp",
    alt: "A creative team collaborating in front of mandala inspired graphics",
  },
];

const SLIDE_MS = 6500;

export function HomeHero({ header }: { header: ReactNode }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setActive((i) => (i + 1) % SLIDES.length), SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [active, paused]);

  return (
    <section
      className="relative flex min-h-svh flex-col overflow-hidden bg-brand-ink text-white"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      aria-roledescription="carousel"
      aria-label="ForgeXD highlights"
    >
      <div className="absolute inset-0" aria-hidden="true">
        {SLIDES.map((slide, index) => (
          <img
            key={slide.src}
            src={slide.src}
            alt=""
            loading={index === 0 ? "eager" : "lazy"}
            fetchPriority={index === 0 ? "high" : "low"}
            className={`hero-slide absolute inset-0 h-full w-full object-cover transition-opacity duration-[1400ms] ease-out ${
              index === active ? "hero-slide-active opacity-100" : "opacity-0"
            }`}
          />
        ))}
      </div>
      {/* Dark overlay, heaviest on the text side. */}
      <div className="hero-overlay absolute inset-0" aria-hidden="true" />

      {header}

      <div
        id="top"
        className="relative z-10 mx-auto flex w-full max-w-[1400px] flex-1 flex-col justify-center px-5 pb-28 pt-12 md:px-10 md:pt-16 lg:px-16"
      >
        <div className="max-w-[820px]">
          <h1 className="font-display text-[2.6rem] font-bold leading-[1.12] tracking-[-0.01em] md:text-6xl lg:text-[4.5rem]">
            We Shape Digital Experiences for what’s Next
          </h1>
          <p className="mt-8 max-w-[680px] text-base leading-[1.45] text-white md:text-xl">
            We turn business challenges and ambitious ideas into purposeful digital experiences,
            bringing strategy, design, technology and growth together to move your business forward.
          </p>
          <div className="mt-14 flex flex-wrap items-center gap-5 md:mt-20 md:gap-[39px]">
            <a
              href="#services"
              className="box-border flex h-[46px] items-center gap-2 border border-[#7C845E] p-[10px] text-base font-semibold text-white transition-colors hover:border-brand-orange md:text-lg"
            >
              Explore our work
              <span className="flex h-[26px] w-[26px] items-center justify-center bg-brand-orange">
                <ArrowUpRight size={18} strokeWidth={2.5} />
              </span>
            </a>
            <Link
              to="/contact"
              className="box-border flex h-[46px] items-center gap-2 border border-[#D9D9D9] p-[10px] text-base font-semibold text-white transition-colors hover:border-brand-orange hover:text-brand-orange md:text-lg"
            >
              Start a project
              <ArrowUpRight size={20} strokeWidth={2.25} />
            </Link>
          </div>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-8 z-10 flex justify-center gap-[9px]">
        {SLIDES.map((slide, index) => (
          <button
            key={slide.src}
            type="button"
            onClick={() => setActive(index)}
            aria-label={`Show slide ${index + 1} of ${SLIDES.length}`}
            aria-current={index === active}
            className={`h-[26px] w-[26px] rounded-full transition-colors ${
              index === active ? "bg-brand-orange" : "bg-white/55 hover:bg-white/80"
            }`}
          />
        ))}
      </div>
    </section>
  );
}
