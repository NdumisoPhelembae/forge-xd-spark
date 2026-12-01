// Small tags for what Google shows on a search besides the results: an AI
// Overview (and whether it cites you), a featured snippet, ads, People also
// ask. Each tag explains itself on hover.
import { featureTags, type SerpFeatures } from "../../lib/serp-features";

const TONE = {
  good: "border-brand-olive text-brand-olive",
  bad: "border-brand-orange text-brand-orange",
  neutral: "border-foreground/20 text-muted-foreground",
} as const;

export function FeatureTags({
  features,
  site,
  competitors = [],
}: {
  features: SerpFeatures | null | undefined;
  site: string;
  competitors?: string[];
}) {
  if (!features) return null;
  const tags = featureTags(features, site, competitors);
  if (!tags.length) return null;
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      {tags.map((t) => (
        <span
          key={t.label}
          title={t.detail}
          className={`whitespace-nowrap border px-1.5 py-0.5 text-[11px] font-semibold leading-4 ${TONE[t.tone]}`}
        >
          {t.label}
        </span>
      ))}
    </span>
  );
}
