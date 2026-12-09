// One card per area on the Progress tab (9 December 2026): the headline number,
// a small trend where history is real, and Open. A preview of the account, so
// the owner sees every area at once and opens the one that needs attention.
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { getOverviewCards } from "../../lib/insights-api";
import type { OverviewCard } from "../../lib/server/overview-cards.server";
import { Sparkline } from "./Sparkline";

export function OverviewCards({ onOpen }: { onOpen: (tab: OverviewCard["tab"]) => void }) {
  const [cards, setCards] = useState<OverviewCard[]>([]);
  useEffect(() => {
    let live = true;
    getOverviewCards()
      .then((c) => live && setCards(c))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!cards.length) return null;
  return (
    <section aria-label="Your areas at a glance" className="mt-10">
      <p className="t-label text-muted-foreground">Your areas at a glance</p>
      <div
        className={`mt-3 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-2 ${
          cards.length >= 4 ? "lg:grid-cols-4" : cards.length === 3 ? "lg:grid-cols-3" : ""
        }`}
      >
        {cards.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onOpen(c.tab)}
            className="group flex flex-col bg-card p-5 text-left transition-colors hover:bg-background"
          >
            <span className="t-label text-brand-orange">{c.area}</span>
            <span className="t-number mt-3">{c.value}</span>
            <span className="mt-1 text-sm text-muted-foreground">{c.detail}</span>
            {c.trend && (
              <Sparkline
                values={c.trend}
                lowerIsBetter={c.lowerIsBetter ?? false}
                label={`${c.area}, recent trend`}
                className="mt-3"
              />
            )}
            <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-semibold group-hover:text-brand-orange">
              Open <ArrowRight size={15} aria-hidden />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
