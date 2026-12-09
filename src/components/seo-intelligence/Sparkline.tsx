// A small trend line under a headline number (9 December 2026): the shape of
// the last few weeks or audits, with the latest point marked in the direction
// it moved. Decorative for screen readers; the number and its change carry the meaning.
export function Sparkline({
  values,
  className = "",
  label,
  lowerIsBetter = false,
}: {
  values: number[];
  className?: string;
  /** For numbers where down is good (missed clicks, problems): the end dot turns olive when they fall. */
  lowerIsBetter?: boolean;
  /** What the line shows, for the hover title (for example "Clicks, last 12 weeks"). */
  label: string;
}) {
  if (values.length < 2) return null;
  const W = 120;
  const H = 32;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => (i / (values.length - 1)) * (W - 4) + 2;
  const y = (v: number) => H - 3 - ((v - min) / span) * (H - 6);
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const last = values[values.length - 1]!;
  const first = values[0]!;
  const better = lowerIsBetter ? last <= first : last >= first;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={`h-8 w-full max-w-[140px] ${className}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      <title>{label}</title>
      <polygon
        points={`${points.join(" ")} ${x(values.length - 1).toFixed(1)},${H} ${x(0).toFixed(1)},${H}`}
        className="fill-foreground/[0.06]"
      />
      <polyline
        points={points.join(" ")}
        fill="none"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        className="stroke-foreground/45"
      />
      <circle
        cx={x(values.length - 1)}
        cy={y(last)}
        r={2.5}
        className={better ? "fill-brand-olive" : "fill-brand-orange"}
      />
    </svg>
  );
}
