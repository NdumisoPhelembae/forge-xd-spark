// Small tags for what Google shows on a search besides the results: an AI
// Overview (and whether it cites you), a featured snippet, ads, People also
// ask. Each tag explains itself on hover; People also ask opens its questions.
import { useState } from "react";
import { ChevronDown } from "lucide-react";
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
  const [open, setOpen] = useState(false);
  if (!features) return null;
  const tags = featureTags(features, site, competitors);
  if (!tags.length) return null;
  const questions = tags.find((t) => t.questions?.length)?.questions ?? [];
  const style = "whitespace-nowrap border px-1.5 py-0.5 text-[11px] font-semibold leading-4";
  return (
    <>
      <span className="mt-1.5 flex flex-wrap gap-1.5">
        {tags.map((t) =>
          t.questions?.length ? (
            <button
              key={t.label}
              type="button"
              title={t.detail}
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              className={`${style} inline-flex items-center gap-1 ${TONE[t.tone]} hover:border-foreground/50 hover:text-foreground`}
            >
              {t.label}
              <ChevronDown size={11} className={open ? "rotate-180" : ""} />
            </button>
          ) : (
            <span key={t.label} title={t.detail} className={`${style} ${TONE[t.tone]}`}>
              {t.label}
            </span>
          ),
        )}
      </span>
      {open && questions.length > 0 && (
        <span className="mt-2 block border-l-2 border-brand-olive bg-muted/40 py-2 pl-3 pr-2 text-sm leading-6">
          <span className="block text-xs font-bold uppercase text-muted-foreground">
            Google also shows these questions
          </span>
          <span className="mt-1 block">
            {questions.map((q) => (
              <span key={q} className="block">
                {q}
              </span>
            ))}
          </span>
          <span className="mt-1 block text-xs text-muted-foreground">
            Answer them on the ranking page, each under its own heading, to earn a place in the box.
          </span>
        </span>
      )}
    </>
  );
}
