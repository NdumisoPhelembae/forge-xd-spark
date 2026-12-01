// The GEO tab's AI visits card: visits from AI assistants over the last 28
// days, from Google Analytics, above the GEO page check.
import { MousePointerClick } from "lucide-react";
import type { AiVisitsSummary } from "../../lib/geo-overview-api";

const fmt = (n: number) => n.toLocaleString("en-GB");

export function AiVisitsPanel({ visits }: { visits: AiVisitsSummary }) {
  const change =
    visits.status === "ready" && visits.before > 0
      ? Math.round(((visits.now - visits.before) / visits.before) * 100)
      : null;
  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-8">
      <p className="text-xs font-bold uppercase text-brand-orange">Visited</p>
      <p className="mt-2 flex items-center gap-2 text-base font-semibold">
        <MousePointerClick size={16} className="text-brand-orange" /> Visits from AI assistants
      </p>
      {visits.status === "ready" ? (
        <>
          <p className="mt-3 font-display text-3xl font-medium tabular-nums">
            {fmt(visits.now)}{" "}
            <span className="text-base font-normal text-muted-foreground">
              visits in 28 days
              {change !== null && (
                <span className={change >= 0 ? " text-brand-olive" : " text-brand-orange"}>
                  {" "}
                  ({change >= 0 ? "+" : ""}
                  {change}%)
                </span>
              )}
            </span>
          </p>
          {visits.byAssistant.some((a) => a.sessions > 0) && (
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {visits.byAssistant
                .filter((a) => a.sessions > 0)
                .map((a) => `${a.assistant} ${a.sessions}`)
                .join(" · ")}
            </p>
          )}
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            From Google Analytics. A floor: some assistant visits arrive as Direct.
          </p>
        </>
      ) : visits.status === "connect" ? (
        <p className="mt-2 text-base leading-7 text-muted-foreground">
          Connect Google Analytics in the Analytics tab to see the visits ChatGPT, Perplexity,
          Claude and Gemini send you.
        </p>
      ) : (
        <p className="mt-2 text-base leading-7 text-muted-foreground">
          Coming soon: the visits ChatGPT, Perplexity, Claude and Gemini send you, from Google
          Analytics.
        </p>
      )}
    </section>
  );
}
