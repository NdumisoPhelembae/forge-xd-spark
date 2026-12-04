// The site at a glance: Site Health, Visibility, clicks, keywords and AI
// visits, each with its change, above the tool tabs. Each card opens the tab
// it comes from.
import { fmtNum } from "../../lib/format";
import type { ReactNode } from "react";
import { useIsFree } from "./plan-context";
import type { Metric, SiteSummary } from "../../lib/server/site-summary.server";

type Target = "audit" | "matrix" | "opportunities" | "aivisits";

function Change({ metric }: { metric: NonNullable<Metric> }) {
  if (metric.before === null) return null;
  const diff = metric.value - metric.before;
  if (metric.unit === "%") {
    const d = Math.round(diff * 10) / 10;
    if (d === 0) return <span className="text-muted-foreground">no change</span>;
    return (
      <span className={d > 0 ? "text-brand-olive" : "text-brand-orange"}>
        {d > 0 ? "+" : ""}
        {d} points
      </span>
    );
  }
  if (metric.before <= 0) return null;
  const pct = Math.round((diff / metric.before) * 100);
  if (pct === 0) return <span className="text-muted-foreground">no change</span>;
  return (
    <span className={pct > 0 ? "text-brand-olive" : "text-brand-orange"}>
      {pct > 0 ? "+" : ""}
      {pct}%
    </span>
  );
}

function Card({
  label,
  metric,
  empty,
  onOpen,
  hint,
}: {
  label: string;
  metric: Metric;
  empty: ReactNode;
  onOpen: (() => void) | null;
  /** Shown under the number when there is no earlier figure to compare with. */
  hint?: string;
}) {
  const change = metric ? Change({ metric }) : null;
  const body = (
    <>
      <p className="text-xs font-bold uppercase text-muted-foreground">{label}</p>
      {metric ? (
        <>
          <p className="mt-2 font-display text-3xl font-medium tabular-nums">
            {fmtNum(metric.value, metric.value % 1 ? 1 : 0)}
            {metric.unit}
          </p>
          <p className="mt-1 text-sm">
            {change ?? <span className="text-muted-foreground">{hint ?? ""}</span>}
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{empty}</p>
      )}
    </>
  );
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${label}: ${metric ? `${fmtNum(metric.value, metric.value % 1 ? 1 : 0)}${metric.unit}` : "not set up"}. Open the tab.`}
      className="bg-card p-5 text-left transition-colors hover:bg-background"
    >
      {body}
    </button>
  ) : (
    <div className="bg-card p-5">{body}</div>
  );
}

export function SiteSummaryRow({
  summary,
  onOpen,
}: {
  summary: SiteSummary;
  onOpen: (tab: Target) => void;
}) {
  const free = useIsFree();
  if (!summary.siteUrl) return null;
  const a = summary.available;
  return (
    <div
      className={`mt-8 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-2 ${free ? "lg:grid-cols-4" : "lg:grid-cols-5"} print:hidden`}
    >
      <Card
        label="Site Health"
        metric={summary.health}
        empty={a.audit ? "Run a site audit to get a score." : "Site audit is not on your plan."}
        onOpen={a.audit ? () => onOpen("audit") : null}
      />
      <Card
        label="Visibility"
        metric={summary.visibility}
        hint="Your share of clicks on the keywords you track against competitors"
        empty={
          a.matrix
            ? "Track keywords in Competitors to measure it."
            : "Competitor tracking is on Pro and above."
        }
        onOpen={a.matrix ? () => onOpen("matrix") : null}
      />
      <Card
        label="Organic clicks, 28 days"
        metric={summary.clicks}
        empty={
          a.trends ? "Connect Search Console to see it." : "Weekly clicks are on Starter and above."
        }
        onOpen={a.trends ? () => onOpen("opportunities") : null}
      />
      <Card
        label="Searches you appear for"
        metric={summary.keywords}
        empty={
          a.trends
            ? "Connect Search Console to see it."
            : "Weekly keywords are on Starter and above."
        }
        onOpen={a.trends ? () => onOpen("opportunities") : null}
      />
      {/* AI search on Free is the GEO page check only. */}
      {!free && (
        <Card
          label="AI assistant visits, 28 days"
          metric={summary.aiVisits}
          empty={a.analytics ? "Connect Google Analytics to see it." : "Coming soon."}
          onOpen={a.analytics ? () => onOpen("aivisits") : null}
        />
      )}
    </div>
  );
}
