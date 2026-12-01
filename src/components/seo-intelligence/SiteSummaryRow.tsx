// The site at a glance: Site Health, Visibility, clicks, keywords and AI
// visits, each with its change, above the tool tabs. Each card opens the tab
// it comes from.
import type { ReactNode } from "react";
import type { Metric, SiteSummary } from "../../lib/server/site-summary.server";

type Target = "audit" | "matrix" | "opportunities" | "analytics";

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
}: {
  label: string;
  metric: Metric;
  empty: ReactNode;
  onOpen: (() => void) | null;
}) {
  const body = (
    <>
      <p className="text-xs font-bold uppercase text-muted-foreground">{label}</p>
      {metric ? (
        <>
          <p className="mt-2 font-display text-3xl font-medium tabular-nums">
            {metric.value.toLocaleString("en-GB")}
            {metric.unit}
          </p>
          <p className="mt-1 text-sm">
            <Change metric={metric} />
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
  if (!summary.siteUrl) return null;
  const a = summary.available;
  return (
    <div className="mt-8 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-2 lg:grid-cols-5 print:hidden">
      <Card
        label="Site Health"
        metric={summary.health}
        empty={a.audit ? "Run a site audit to get a score." : "Site audit is not on your plan."}
        onOpen={a.audit ? () => onOpen("audit") : null}
      />
      <Card
        label="Visibility"
        metric={summary.visibility}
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
        label="Keywords with impressions"
        metric={summary.keywords}
        empty={
          a.trends
            ? "Connect Search Console to see it."
            : "Weekly keywords are on Starter and above."
        }
        onOpen={a.trends ? () => onOpen("opportunities") : null}
      />
      <Card
        label="AI assistant visits, 28 days"
        metric={summary.aiVisits}
        empty={a.analytics ? "Connect Google Analytics to see it." : "Coming soon."}
        onOpen={a.analytics ? () => onOpen("analytics") : null}
      />
    </div>
  );
}
