import { useRouter } from "@tanstack/react-router";
import { Loader2, Search } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { saveGeo, startGeo } from "../../lib/geo";
import { analyseGeo, type GeoResult, type Rating } from "../../lib/geo-check";
import type { GeoUsage, StoredGeoCheck } from "../../lib/server/geo.server";

const RATING_LABEL: Record<Rating, string> = {
  weak: "Weak",
  developing: "Developing",
  strong: "Strong",
};

const RATING_STYLE: Record<Rating, string> = {
  weak: "border-brand-orange text-brand-orange",
  developing: "border-foreground/40 text-foreground",
  strong: "border-brand-olive bg-brand-olive text-primary-foreground",
};

export function RatingTag({ rating }: { rating: Rating }) {
  return (
    <span
      className={`inline-block shrink-0 border px-2.5 py-1 text-xs font-bold uppercase ${RATING_STYLE[rating]}`}
    >
      {RATING_LABEL[rating]}
    </span>
  );
}

function GeoResultView({ result, checkedAt }: { result: GeoResult; checkedAt: string }) {
  return (
    <div className="mt-10 border-t border-foreground/10 pt-8">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase text-muted-foreground">Latest check</p>
          <h3 className="mt-2 font-display text-2xl font-medium">{result.title || result.url}</h3>
          <a
            href={result.url}
            target="_blank"
            rel="noreferrer"
            className="mt-1 block break-all text-base text-muted-foreground underline underline-offset-4 hover:text-brand-orange"
          >
            {result.url}
          </a>
          <p className="mt-1 text-sm text-muted-foreground">
            Checked{" "}
            {new Date(checkedAt).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </p>
        </div>
        <div className="text-right">
          <p className="font-display text-5xl font-medium">{result.score}</p>
          <p className="mt-1 text-sm text-muted-foreground">out of 100</p>
          <div className="mt-2">
            <RatingTag rating={result.rating} />
          </div>
        </div>
      </div>

      {result.groups.map((group) => (
        <section key={group.id} className="mt-10">
          <h4 className="text-xs font-bold uppercase text-brand-orange">
            {group.id === "access" ? "First" : group.id === "level1" ? "Level 1" : "Level 2"} ·{" "}
            {group.label}
          </h4>
          <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15">
            {group.checks.map((check) => (
              <li key={check.id} className="grid gap-3 p-5 md:grid-cols-[220px_1fr_auto] md:gap-6">
                <p className="font-semibold">{check.label}</p>
                <div className="text-base leading-7">
                  <p className="text-muted-foreground">{check.found}</p>
                  {check.fix && <p className="mt-2">{check.fix}</p>}
                  {check.examples && (
                    <div className="mt-4">
                      <p className="text-xs font-bold uppercase text-muted-foreground">
                        {check.examples.label}
                      </p>
                      <ul className="mt-2 space-y-2">
                        {check.examples.items.map((item) => (
                          <li
                            key={item}
                            className="border-l-2 border-foreground/20 bg-background px-3 py-2 text-sm leading-6"
                          >
                            {item}
                          </li>
                        ))}
                      </ul>
                      {check.examples.more > 0 && (
                        <p className="mt-2 text-sm text-muted-foreground">
                          and {check.examples.more} more
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <div className="md:text-right">
                  <RatingTag rating={check.rating} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <p className="mt-8 border-l-2 border-brand-orange bg-background px-4 py-3 text-base leading-7">
        Level 3, Earned Presence, covers what others say about the brand off the site. A page cannot
        show it, so it is not part of this score. The Citation Readiness tab on Pro and Agency
        scores all nine components, including a guided Level 3 assessment.
      </p>
    </div>
  );
}

export function GeoCheckPanel({
  latest,
  usage,
  onUpgrade,
  pageToCheck = null,
}: {
  latest: StoredGeoCheck | null;
  usage: GeoUsage;
  onUpgrade: () => void;
  /** A page picked from Citation Readiness, filled in ready to check. */
  pageToCheck?: string | null;
}) {
  const router = useRouter();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limitReached, setLimitReached] = useState(
    usage.limit !== null && usage.used >= usage.limit,
  );
  const [current, setCurrent] = useState(usage);
  // Shown straight away, before the page data reloads.
  const [fresh, setFresh] = useState<StoredGeoCheck | null>(null);
  const shown = fresh ?? latest;
  const left = current.limit === null ? null : Math.max(0, current.limit - current.used);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = String(new FormData(event.currentTarget).get("url") ?? "");
    setBusy(true);
    setError(null);
    try {
      const started = await startGeo({ data: { url } });
      setCurrent(started.usage);
      if (!started.ok) {
        setError(started.error);
        if (started.limitReached) setLimitReached(true);
        return;
      }
      const doc = new DOMParser().parseFromString(started.html, "text/html");
      const result = analyseGeo(doc, started.url, started.homeDescription, started.access);
      setFresh({ id: started.id, createdAt: new Date().toISOString(), result });
      await saveGeo({ data: { id: started.id, result } });
      if (started.usage.limit !== null && started.usage.used >= started.usage.limit) {
        setLimitReached(true);
      }
      await router.invalidate();
    } catch {
      setError("Something went wrong running the check. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      id="geo-page-check"
      className="mt-10 scroll-mt-6 border border-foreground/15 bg-card p-6 md:p-10"
    >
      <p className="text-xs font-bold uppercase text-brand-orange">GEO page check</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        Is this page ready to be cited by AI search?
      </h2>
      <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
        Checks one page against the ForgeXD GEO Framework: a direct answer up top, a summary list,
        question headings, specific claims, schema, Open Graph and a unique description.
      </p>

      {limitReached ? (
        <div className="mt-8 border border-brand-orange/40 bg-background p-6">
          <p className="font-display text-xl font-medium">
            You have used your {current.limit} free GEO checks this month
          </p>
          <p className="mt-2 text-base leading-7 text-muted-foreground">
            Your checks reset on the 1st of next month. Starter includes 20 GEO checks a month, plus
            live Search Console data and the CTR Optimization log.
          </p>
          <button
            type="button"
            onClick={onUpgrade}
            className="mt-5 inline-flex items-center bg-brand-orange px-6 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember"
          >
            See Starter
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-8" noValidate>
          <label htmlFor={`${id}-url`} className="text-sm font-semibold">
            Page address
          </label>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row">
            <input
              id={`${id}-url`}
              name="url"
              type="url"
              inputMode="url"
              required
              placeholder="https://yourwebsite.com/your-page"
              defaultValue={pageToCheck ?? undefined}
              key={pageToCheck ?? "empty"}
              className="w-full border border-foreground/20 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex shrink-0 items-center justify-center gap-3 bg-brand-orange px-6 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60"
            >
              {busy ? <Loader2 size={17} className="animate-spin" /> : <Search size={17} />}
              {busy ? "Checking the page" : "Run GEO check"}
            </button>
          </div>
          {left !== null && (
            <p className="mt-3 text-sm text-muted-foreground">
              {left} of {current.limit} checks left this month. A page that cannot be loaded does
              not use a check.
            </p>
          )}
        </form>
      )}

      {error && !limitReached && (
        <p
          role="alert"
          className="mt-4 border-l-2 border-brand-orange bg-background px-4 py-3 text-base"
        >
          {error}
        </p>
      )}

      {shown && <GeoResultView result={shown.result} checkedAt={shown.createdAt} />}
    </section>
  );
}
