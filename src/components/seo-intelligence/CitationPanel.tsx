// Citation Readiness Assessment (ForgeXD GEO Framework, section 6). Step 1
// reads the homepage and the site's top pages (picked automatically, or chosen
// by the user) through the GEO page check; step 2 asks only what a crawler
// cannot see; then the access checks and all nine components are scored.
import { useRouter } from "@tanstack/react-router";
import { ArrowRight, Bot, Loader2, Plus, X } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import {
  DESCRIPTORS,
  PLATFORMS,
  emptyAnswers,
  scanHome,
  scanPage,
  type CitationAnswers,
  type CitationResult,
  type ComponentId,
  type HomeScan,
  type PageScan,
  type PlatformLevel,
} from "../../lib/citation";
import {
  saveCitationRun,
  startCitationRun,
  type AiVisits,
  type CitationState,
} from "../../lib/citation-api";
import type { GeoCheckItem, Rating } from "../../lib/geo-check";
import { RatingTag } from "./GeoCheckPanel";

const MAX_ARTICLES = 5;

type Scanned = {
  id: number;
  pages: PageScan[];
  home: HomeScan;
  failed: Array<{ url: string; error: string }>;
  pick: "search_console" | "site_audit" | "chosen";
};

const SOURCE_LABEL = {
  measured: "Measured from your site",
  both: "Measured, with your answers",
  answers: "Your answers",
} as const;

function SourceTag({ source }: { source: keyof typeof SOURCE_LABEL | undefined }) {
  if (!source) return null;
  return (
    <span
      className={`mt-2 inline-block border px-2 py-0.5 text-xs font-semibold ${
        source === "answers"
          ? "border-foreground/20 text-muted-foreground"
          : "border-brand-olive/50 text-brand-olive"
      }`}
    >
      {SOURCE_LABEL[source]}
    </span>
  );
}

function Gate({ item }: { item: GeoCheckItem }) {
  return (
    <li className="grid gap-3 p-5 md:grid-cols-[220px_1fr_auto] md:gap-6">
      <p className="font-semibold">{item.label}</p>
      <div className="text-base leading-7">
        <p className="text-muted-foreground">{item.found}</p>
        {item.fix && <p className="mt-2">{item.fix}</p>}
        {item.examples && item.examples.items.length > 0 && (
          <ul className="mt-4 space-y-2">
            {item.examples.items.map((e) => (
              <li
                key={e}
                className="border-l-2 border-foreground/20 bg-background px-3 py-2 text-sm leading-6"
              >
                {e}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="md:text-right">
        <RatingTag rating={item.rating} />
      </div>
    </li>
  );
}

function AiVisitsCard({ visits }: { visits: AiVisits }) {
  const change =
    visits.status === "ready" && visits.before > 0
      ? Math.round(((visits.now - visits.before) / visits.before) * 100)
      : null;
  return (
    <div className="mt-6 border border-foreground/15 bg-background p-5">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Bot size={16} className="text-brand-orange" /> Are AI assistants sending you visitors?
      </p>
      {visits.status === "ready" ? (
        <>
          <p className="mt-3 font-display text-3xl font-medium tabular-nums">
            {visits.now.toLocaleString("en-GB")}{" "}
            <span className="text-base font-normal text-muted-foreground">
              visits in the last 28 days
              {change !== null && (
                <span className={change >= 0 ? " text-brand-olive" : " text-brand-orange"}>
                  {" "}
                  ({change >= 0 ? "+" : ""}
                  {change}% on the 28 days before)
                </span>
              )}
            </span>
          </p>
          {visits.byAssistant.length > 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              {visits.byAssistant
                .filter((a) => a.sessions > 0)
                .map((a) => `${a.assistant} ${a.sessions}`)
                .join(" · ")}
            </p>
          )}
          <p className="mt-2 text-sm text-muted-foreground">
            From Google Analytics. A floor, not the full picture: some assistant visits arrive as
            Direct. The score shows whether you are citable; this shows whether it is paying off.
          </p>
        </>
      ) : visits.status === "connect" ? (
        <p className="mt-2 text-base leading-7 text-muted-foreground">
          Connect Google Analytics in the Analytics tab to see the visits ChatGPT, Perplexity,
          Claude and Gemini send you, next to this score.
        </p>
      ) : (
        <p className="mt-2 text-base leading-7 text-muted-foreground">
          Coming soon: the visits ChatGPT, Perplexity, Claude and Gemini send you, from Google
          Analytics, shown next to this score so you can see whether the work is paying off.
        </p>
      )}
    </div>
  );
}

function date(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function Box({ children }: { children: ReactNode }) {
  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">{children}</section>
  );
}

function Question({
  number,
  title,
  hint,
  children,
}: {
  number: number;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="border-t border-foreground/10 pt-8">
      <legend className="sr-only">{title}</legend>
      <p className="text-xs font-bold uppercase text-brand-orange">Question {number}</p>
      <h4 className="mt-2 font-display text-xl font-medium">{title}</h4>
      {hint && <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">{hint}</p>}
      <div className="mt-5">{children}</div>
    </fieldset>
  );
}

function RatingChoice({
  id,
  value,
  onChange,
}: {
  id: ComponentId;
  value: Rating | null;
  onChange: (r: Rating) => void;
}) {
  const d = DESCRIPTORS[id];
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {(["weak", "developing", "strong"] as const).map((r) => (
        <label
          key={r}
          className={`flex cursor-pointer gap-3 border p-4 text-base leading-6 transition-colors ${
            value === r
              ? "border-brand-orange bg-background"
              : "border-foreground/15 hover:border-foreground/40"
          }`}
        >
          <input
            type="radio"
            name={id}
            checked={value === r}
            onChange={() => onChange(r)}
            className="mt-1 accent-brand-orange"
          />
          <span>{d[r]}</span>
        </label>
      ))}
    </div>
  );
}

function Evidence({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="mb-5">
      <p className="text-xs font-bold uppercase text-muted-foreground">{label}</p>
      <ul className="mt-2 space-y-2">
        {items.map((item) => (
          <li
            key={item}
            className="border-l-2 border-foreground/20 bg-background px-3 py-2 text-sm leading-6"
          >
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ResultView({
  result,
  checkedAt,
  history,
  aiVisits,
  onCheckPage,
}: {
  result: CitationResult;
  checkedAt: string;
  history: CitationState["history"];
  aiVisits: AiVisits;
  onCheckPage: ((url: string) => void) | null;
}) {
  const all = result.levels.flatMap((l) => l.components);
  const earlier = history.filter((h) => h.createdAt !== checkedAt).slice(0, 6);
  return (
    <div className="mt-10 border-t border-foreground/10 pt-8">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <p className="text-xs font-bold uppercase text-muted-foreground">Latest assessment</p>
          <p className="mt-2 text-base text-muted-foreground">Assessed {date(checkedAt)}</p>
        </div>
        <div className="text-right">
          <p className="font-display text-5xl font-medium">{result.score}</p>
          <p className="mt-1 text-sm text-muted-foreground">out of 100</p>
          <div className="mt-2">
            <RatingTag rating={result.rating} />
          </div>
        </div>
      </div>

      {result.measured !== undefined && (
        <p className="mt-3 text-sm text-muted-foreground">
          {result.measured} of 9 components measured from your site; the rest come from your
          answers.
        </p>
      )}

      <AiVisitsCard visits={aiVisits} />

      <p className="mt-8 border-l-2 border-brand-orange bg-background px-4 py-3 text-lg leading-8">
        {result.diagnosis}
      </p>

      {result.gates && (
        <section className="mt-10">
          <h4 className="text-xs font-bold uppercase text-brand-orange">
            First · Can AI assistants read your site
          </h4>
          <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15">
            {result.gates.crawlers && <Gate item={result.gates.crawlers} />}
            <Gate item={result.gates.javascript} />
          </ul>
        </section>
      )}

      <div className="mt-6 grid gap-px border border-foreground/15 bg-foreground/15 md:grid-cols-3">
        {result.levels.map((l) => (
          <div key={l.id} className="bg-card p-5">
            <p className="text-sm font-semibold">{l.label}</p>
            <div className="mt-3">
              <RatingTag rating={l.rating} />
            </div>
          </div>
        ))}
      </div>

      {result.priorities.length > 0 && (
        <section className="mt-10">
          <h4 className="text-xs font-bold uppercase text-brand-orange">Do these next</h4>
          <ol className="mt-4 space-y-3">
            {result.priorities.map((id, i) => {
              const c = all.find((x) => x.id === id);
              if (!c) return null;
              return (
                <li key={id} className="flex gap-4 border border-foreground/15 bg-background p-5">
                  <span className="font-display text-2xl font-medium text-brand-orange">
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-semibold">{c.label}</p>
                    <p className="mt-1 text-base leading-7">{c.action}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {result.levels.map((level) => (
        <section key={level.id} className="mt-10">
          <h4 className="text-xs font-bold uppercase text-brand-orange">{level.label}</h4>
          <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15">
            {level.components.map((c) => (
              <li key={c.id} className="grid gap-3 p-5 md:grid-cols-[220px_1fr_auto] md:gap-6">
                <div>
                  <p className="font-semibold">{c.label}</p>
                  <SourceTag source={c.source} />
                </div>
                <div className="text-base leading-7">
                  <p className="text-muted-foreground">{c.found}</p>
                  {c.action && <p className="mt-2">{c.action}</p>}
                  {c.evidence && c.evidence.length > 0 && (
                    <ul className="mt-4 space-y-2">
                      {c.evidence.slice(0, 6).map((e) => (
                        <li
                          key={e}
                          className="border-l-2 border-foreground/20 bg-background px-3 py-2 text-sm leading-6"
                        >
                          {e}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="md:text-right">
                  <RatingTag rating={c.rating} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section className="mt-10 grid gap-8 md:grid-cols-2">
        <div>
          <h4 className="text-xs font-bold uppercase text-muted-foreground">
            Pages checked with the GEO page check
          </h4>
          <ul className="mt-3 space-y-2 text-sm">
            {result.pages.map((p) => (
              <li key={p.url} className="break-all">
                <span className="font-semibold">{p.kind === "home" ? "Homepage" : "Page"}:</span>{" "}
                <a
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-4 hover:text-brand-orange"
                >
                  {p.title || p.url}
                </a>
                {typeof p.score === "number" && (
                  <span className="text-muted-foreground"> · GEO {p.score}/100</span>
                )}
                {onCheckPage && (
                  <button
                    type="button"
                    onClick={() => onCheckPage(p.url)}
                    className="ml-2 font-semibold text-brand-orange hover:text-brand-ember"
                  >
                    See what to fix
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
        {earlier.length > 0 && (
          <div>
            <h4 className="text-xs font-bold uppercase text-muted-foreground">
              Earlier assessments
            </h4>
            <ul className="mt-3 space-y-2 text-sm">
              {earlier.map((h) => (
                <li
                  key={h.id}
                  className="flex justify-between gap-4 border-b border-foreground/10 pb-2"
                >
                  <span>{date(h.createdAt)}</span>
                  <span className="font-semibold">{h.score} / 100</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}

const PLATFORM_LEVELS: Array<{ value: PlatformLevel; label: string }> = [
  { value: "none", label: "No presence" },
  { value: "listed", label: "A profile, little activity" },
  { value: "active", label: "Active, posting regularly" },
];

export function CitationPanel({
  state,
  onUpgrade,
  onCheckPage = null,
}: {
  state: CitationState;
  onUpgrade: () => void;
  /** Opens the GEO page check on one page. */
  onCheckPage?: ((url: string) => void) | null;
}) {
  const router = useRouter();
  const { latest } = state;
  const [editing, setEditing] = useState(!latest);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanned, setScanned] = useState<Scanned | null>(null);
  const [fresh, setFresh] = useState<{ result: CitationResult; createdAt: string } | null>(null);
  const [manual, setManual] = useState(!state.autoPick);
  const [articles, setArticles] = useState<string[]>(() => {
    const prior = latest?.result.pages.filter((p) => p.kind === "article").map((p) => p.url) ?? [];
    return prior.length ? prior : [""];
  });
  const [answers, setAnswers] = useState<CitationAnswers>(() => latest?.answers ?? emptyAnswers());
  const [pillarText, setPillarText] = useState(() => (latest?.answers.pillars ?? []).join("\n"));
  const set = <K extends keyof CitationAnswers>(key: K, value: CitationAnswers[K]) =>
    setAnswers((a) => ({ ...a, [key]: value }));

  if (!state.available) {
    return (
      <Box>
        <p className="text-xs font-bold uppercase text-brand-orange">Citation Readiness</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          Will AI search cite your brand?
        </h2>
        <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
          The full ForgeXD GEO Framework assessment: all nine components across AI Identity, Topical
          Authority and Earned Presence, scored from your homepage, your articles and a guided Level
          3 questionnaire, with the next three things to fix.
        </p>
        <button
          type="button"
          onClick={onUpgrade}
          className="mt-6 inline-flex items-center gap-2 bg-brand-orange px-6 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember"
        >
          See Pro <ArrowRight size={16} />
        </button>
      </Box>
    );
  }

  if (!state.siteUrl) {
    return (
      <Box>
        <p className="text-xs font-bold uppercase text-brand-orange">Citation Readiness</p>
        <p className="mt-4 text-lg leading-8">Add a site above to run the assessment.</p>
      </Box>
    );
  }

  async function readPages(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const started = await startCitationRun({
        data: { articles: manual ? articles.filter((a) => a.trim()) : [] },
      });
      if (!started.ok) {
        setError(started.error);
        return;
      }
      const parser = new DOMParser();
      const pages: PageScan[] = [];
      let home: HomeScan = { h1: "", opening: "", descriptions: [], profiles: [] };
      const failed: Scanned["failed"] = [];
      for (const p of started.pages) {
        if (!p.ok) {
          failed.push({ url: p.url, error: p.error });
          continue;
        }
        const doc = parser.parseFromString(p.html, "text/html");
        pages.push(scanPage(doc, p.url, p.kind));
        if (p.kind === "home") home = scanHome(doc);
      }
      // Profiles found on the site start as "a profile"; the user marks the active ones.
      setAnswers((a) => {
        const platforms = { ...a.platforms };
        for (const p of home.profiles)
          if (platforms[p.platform] === "none") platforms[p.platform] = "listed";
        return { ...a, platforms };
      });
      setScanned({ id: started.id, pages, home, failed, pick: started.pick });
    } catch {
      setError("Something went wrong reading the pages. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function finish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!scanned) return;
    const final: CitationAnswers = {
      ...answers,
      pillars: pillarText
        .split("\n")
        .map((p) => p.trim())
        .filter(Boolean)
        .slice(0, 6),
      descriptions: answers.descriptions.filter((d) => d.text.trim()),
    };
    const missing = (["proof", "corroboration", "community"] as const).filter((k) => !final[k]);
    if (missing.length || (final.pillars.length && !final.cadence)) {
      setError("Answer every question before seeing your score.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await saveCitationRun({
        data: { id: scanned.id, pages: scanned.pages, home: scanned.home, answers: final },
      });
      if (!saved.ok) {
        setError(saved.error);
        return;
      }
      setFresh({ result: saved.result, createdAt: new Date().toISOString() });
      setAnswers(final);
      setScanned(null);
      setEditing(false);
      await router.invalidate();
    } catch {
      setError("Something went wrong saving the assessment. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const shown = fresh ?? (latest ? { result: latest.result, createdAt: latest.createdAt } : null);
  const errorBox = error && (
    <p
      role="alert"
      className="mt-6 border-l-2 border-brand-orange bg-background px-4 py-3 text-base"
    >
      {error}
    </p>
  );

  return (
    <Box>
      <p className="text-xs font-bold uppercase text-brand-orange">Citation Readiness</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        Will AI search cite {state.siteUrl}?
      </h2>
      <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
        The ForgeXD GEO Framework assessment. We read your homepage and your top pages, check that
        AI assistants can reach them, measure what can be measured, and ask only about what happens
        off your site. Run it to set your baseline, then again every month or two to see progress.
      </p>
      {state.left && (
        <p className="mt-2 text-sm text-muted-foreground">
          {state.left.left} of {state.left.limit} assessment{state.left.limit === 1 ? "" : "s"} left
          this month.
        </p>
      )}

      {!editing && shown && (
        <>
          <button
            type="button"
            onClick={() => {
              setEditing(true);
              setFresh(null);
            }}
            className="mt-6 border border-foreground/25 px-5 py-3 text-sm font-semibold transition-colors hover:border-foreground"
          >
            Run a new assessment
          </button>
          <ResultView
            result={shown.result}
            checkedAt={shown.createdAt}
            history={state.history}
            aiVisits={state.aiVisits}
            onCheckPage={onCheckPage}
          />
        </>
      )}

      {editing && !scanned && (
        <form onSubmit={readPages} className="mt-8" noValidate>
          <p className="text-xs font-bold uppercase text-muted-foreground">
            Step 1 of 2 · Your pages
          </p>
          {!manual ? (
            <p className="mt-2 max-w-3xl text-base leading-7">
              We read your homepage ({state.siteUrl}) and your {MAX_ARTICLES} top pages by clicks,
              run each through the GEO page check, and check that AI assistants can reach them.{" "}
              <button
                type="button"
                onClick={() => setManual(true)}
                className="font-semibold text-brand-orange hover:text-brand-ember"
              >
                Choose the pages yourself
              </button>
            </p>
          ) : (
            <p className="mt-2 max-w-3xl text-base leading-7">
              We read your homepage ({state.siteUrl}) and up to {MAX_ARTICLES} pages from this site.
              {state.autoPick ? (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() => setManual(false)}
                    className="font-semibold text-brand-orange hover:text-brand-ember"
                  >
                    Pick my top pages for me
                  </button>
                </>
              ) : (
                " Connect Search Console or run a site audit and we pick your top pages for you."
              )}
            </p>
          )}
          {manual && (
            <div className="mt-5 space-y-3">
              {articles.map((a, i) => (
                <div key={i} className="flex gap-2">
                  <label className="sr-only" htmlFor={`article-${i}`}>
                    Article {i + 1} address
                  </label>
                  <input
                    id={`article-${i}`}
                    value={a}
                    onChange={(e) =>
                      setArticles((list) => list.map((x, j) => (j === i ? e.target.value : x)))
                    }
                    placeholder={`https://${state.siteUrl}/an-article`}
                    className="w-full border border-foreground/20 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange"
                  />
                  {articles.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove article ${i + 1}`}
                      onClick={() => setArticles((list) => list.filter((_, j) => j !== i))}
                      className="border border-foreground/20 px-3 text-muted-foreground hover:text-foreground"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {manual && articles.length < MAX_ARTICLES && (
            <button
              type="button"
              onClick={() => setArticles((list) => [...list, ""])}
              className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-orange"
            >
              <Plus size={16} /> Add another page
            </button>
          )}
          <div className="mt-8 flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-3 bg-brand-orange px-6 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60"
            >
              {busy && <Loader2 size={17} className="animate-spin" />}
              {busy ? "Reading your site" : "Read my site"}
            </button>
            {latest && (
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-4 text-sm font-semibold text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
            )}
          </div>
          {errorBox}
        </form>
      )}

      {editing && scanned && (
        <form onSubmit={finish} className="mt-8 space-y-10" noValidate>
          <div>
            <p className="text-xs font-bold uppercase text-muted-foreground">
              Step 2 of 2 · What a crawler cannot see
            </p>
            <p className="mt-2 max-w-3xl text-base leading-7">
              Read {scanned.pages.length} page{scanned.pages.length === 1 ? "" : "s"}
              {scanned.pick === "search_console"
                ? ", your top pages by clicks in Search Console"
                : scanned.pick === "site_audit"
                  ? ", your most linked pages from the last site audit"
                  : ""}
              . Brand parsability, description consistency, specific claims, citation structure and
              the profiles your site links to are measured from them. These questions cover only
              what happens off your site or depends on your plans. Answer honestly: the score is
              only useful if it is accurate.
            </p>
            {scanned.failed.length > 0 && (
              <Evidence
                label="Could not be read, left out of the score"
                items={scanned.failed.map((f) => `${f.url}: ${f.error}`)}
              />
            )}
          </div>

          <Question
            number={1}
            title="How do you describe the brand on other platforms? (optional)"
            hint="Paste the short description from your LinkedIn page, Google Business Profile, directory listings or social bios. We compare each one with your homepage. Without them, Description Consistency can reach Developing at most."
          >
            <div className="space-y-4">
              {(answers.descriptions.length
                ? answers.descriptions
                : [{ platform: "", text: "" }]
              ).map((d, i, list) => (
                <div key={i} className="grid gap-2 md:grid-cols-[220px_1fr_auto]">
                  <input
                    aria-label={`Platform ${i + 1}`}
                    value={d.platform}
                    placeholder="LinkedIn"
                    onChange={(e) =>
                      set(
                        "descriptions",
                        list.map((x, j) => (j === i ? { ...x, platform: e.target.value } : x)),
                      )
                    }
                    className="border border-foreground/20 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange"
                  />
                  <textarea
                    aria-label={`Description ${i + 1}`}
                    value={d.text}
                    rows={2}
                    placeholder="The description shown on that platform"
                    onChange={(e) =>
                      set(
                        "descriptions",
                        list.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)),
                      )
                    }
                    className="border border-foreground/20 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange"
                  />
                  {list.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove description ${i + 1}`}
                      onClick={() =>
                        set(
                          "descriptions",
                          list.filter((_, j) => j !== i),
                        )
                      }
                      className="border border-foreground/20 px-3 text-muted-foreground hover:text-foreground"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {answers.descriptions.length < 4 && (
              <button
                type="button"
                onClick={() =>
                  set("descriptions", [
                    ...(answers.descriptions.length
                      ? answers.descriptions
                      : [{ platform: "", text: "" }]),
                    { platform: "", text: "" },
                  ])
                }
                className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-orange"
              >
                <Plus size={16} /> Add another platform
              </button>
            )}
          </Question>

          <Question
            number={2}
            title="What are your content pillars?"
            hint="The 3 to 4 topics you want to be known for, one per line. Leave it empty if you have not defined any yet."
          >
            <textarea
              aria-label="Content pillars, one per line"
              value={pillarText}
              rows={4}
              onChange={(e) => setPillarText(e.target.value)}
              placeholder={"SEO strategy\nWeb design\nConversion optimisation"}
              className="w-full max-w-xl border border-foreground/20 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange"
            />
            {pillarText.trim() && (
              <div className="mt-5">
                <p className="text-sm font-semibold">
                  In the last 3 months, has each pillar had at least one new article?
                </p>
                <div className="mt-3 flex flex-wrap gap-3">
                  {(
                    [
                      ["all", "Yes, every pillar"],
                      ["some", "Some of them"],
                      ["none", "None of them"],
                    ] as const
                  ).map(([value, label]) => (
                    <label
                      key={value}
                      className={`flex cursor-pointer items-center gap-2 border px-4 py-3 text-base ${
                        answers.cadence === value
                          ? "border-brand-orange bg-background"
                          : "border-foreground/15"
                      }`}
                    >
                      <input
                        type="radio"
                        name="cadence"
                        checked={answers.cadence === value}
                        onChange={() => set("cadence", value)}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </Question>

          <Question
            number={3}
            title="How much of your content includes proof only you can give?"
            hint="A named method, your own data, or real client or student outcomes."
          >
            <RatingChoice id="proof" value={answers.proof} onChange={(r) => set("proof", r)} />
          </Question>

          <Question
            number={4}
            title="Which platforms do you post on regularly?"
            hint="We found the profiles your site links to. A profile with no posts is not presence: mark a platform active only if you contribute something useful at least monthly."
          >
            <div className="divide-y divide-foreground/10 border border-foreground/15">
              {PLATFORMS.map((p) => (
                <div key={p.id} className="grid gap-3 p-4 md:grid-cols-[260px_1fr] md:items-center">
                  <div>
                    <p className="font-semibold">{p.label}</p>
                    {scanned.home.profiles.some((x) => x.platform === p.id) && (
                      <p className="mt-1 text-xs font-semibold text-brand-olive">
                        Linked from your site
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PLATFORM_LEVELS.map((l) => (
                      <label
                        key={l.value}
                        className={`flex cursor-pointer items-center gap-2 border px-3 py-2 text-sm ${
                          answers.platforms[p.id] === l.value
                            ? "border-brand-orange bg-background"
                            : "border-foreground/15"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`platform-${p.id}`}
                          checked={answers.platforms[p.id] === l.value}
                          onChange={() =>
                            set("platforms", { ...answers.platforms, [p.id]: l.value })
                          }
                        />
                        {l.label}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Question>

          <Question
            number={5}
            title="Do other sites mention or quote the brand?"
            hint="Journalists quoting you, podcast appearances, guest articles on industry sites, or listings in relevant directories."
          >
            <RatingChoice
              id="corroboration"
              value={answers.corroboration}
              onChange={(r) => set("corroboration", r)}
            />
          </Question>

          <Question
            number={6}
            title="Do you take part in the communities your audience uses?"
            hint="Helpful answers on Reddit, forums, Facebook groups or Slack communities. Promotion does not count."
          >
            <RatingChoice
              id="community"
              value={answers.community}
              onChange={(r) => set("community", r)}
            />
          </Question>

          <div className="flex flex-wrap gap-3 border-t border-foreground/10 pt-8">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-3 bg-brand-orange px-6 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60"
            >
              {busy && <Loader2 size={17} className="animate-spin" />}
              {busy ? "Scoring" : "See my score"}
            </button>
            <button
              type="button"
              onClick={() => setScanned(null)}
              className="px-4 py-4 text-sm font-semibold text-muted-foreground hover:text-foreground"
            >
              Back to pages
            </button>
          </div>
          {errorBox}
        </form>
      )}
    </Box>
  );
}
