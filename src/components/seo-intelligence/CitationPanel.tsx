// Citation Readiness Assessment (ForgeXD GEO Framework, section 6). Step 1
// reads the homepage and up to five articles; step 2 asks what a crawler
// cannot see; then all nine components are scored.
import { useRouter } from "@tanstack/react-router";
import { ArrowRight, Loader2, Plus, X } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import {
  DESCRIPTORS,
  PLATFORMS,
  emptyAnswers,
  scanHome,
  scanPage,
  scoreCitation,
  type CitationAnswers,
  type CitationResult,
  type ComponentId,
  type HomeScan,
  type PageScan,
  type PlatformLevel,
} from "../../lib/citation";
import { saveCitationRun, startCitationRun, type CitationState } from "../../lib/citation-api";
import type { Rating } from "../../lib/geo-check";
import { RatingTag } from "./GeoCheckPanel";

const MAX_ARTICLES = 5;

type Scanned = {
  id: number;
  pages: PageScan[];
  home: HomeScan;
  failed: Array<{ url: string; error: string }>;
};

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
}: {
  result: CitationResult;
  checkedAt: string;
  history: CitationState["history"];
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

      <p className="mt-8 border-l-2 border-brand-orange bg-background px-4 py-3 text-lg leading-8">
        {result.diagnosis}
      </p>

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
                <p className="font-semibold">{c.label}</p>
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
          <h4 className="text-xs font-bold uppercase text-muted-foreground">Pages checked</h4>
          <ul className="mt-3 space-y-2 text-sm">
            {result.pages.map((p) => (
              <li key={p.url} className="break-all">
                <span className="font-semibold">{p.kind === "home" ? "Homepage" : "Article"}:</span>{" "}
                <a
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-4 hover:text-brand-orange"
                >
                  {p.title || p.url}
                </a>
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
}: {
  state: CitationState;
  onUpgrade: () => void;
}) {
  const router = useRouter();
  const { latest } = state;
  const [editing, setEditing] = useState(!latest);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanned, setScanned] = useState<Scanned | null>(null);
  const [fresh, setFresh] = useState<{ result: CitationResult; createdAt: string } | null>(null);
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
        data: { articles: articles.filter((a) => a.trim()) },
      });
      if (!started.ok) {
        setError(started.error);
        return;
      }
      const parser = new DOMParser();
      const pages: PageScan[] = [];
      let home: HomeScan = { h1: "", opening: "", descriptions: [] };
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
      setScanned({ id: started.id, pages, home, failed });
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
    const missing = (["parsability", "proof", "corroboration", "community"] as const).filter(
      (k) => !final[k],
    );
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
      setFresh({
        result: scoreCitation(scanned.pages, scanned.home, final),
        createdAt: new Date().toISOString(),
      });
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
        The ForgeXD GEO Framework assessment: nine components across three levels, each rated Weak,
        Developing or Strong. Run it now to set your baseline, then again every month or two to see
        progress.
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
          <ResultView result={shown.result} checkedAt={shown.createdAt} history={state.history} />
        </>
      )}

      {editing && !scanned && (
        <form onSubmit={readPages} className="mt-8" noValidate>
          <p className="text-xs font-bold uppercase text-muted-foreground">
            Step 1 of 2 · Your pages
          </p>
          <p className="mt-2 max-w-3xl text-base leading-7">
            We read your homepage ({state.siteUrl}) and up to {MAX_ARTICLES} articles from this
            site. Pick articles that represent your best content; 3 gives a fair picture.
          </p>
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
          {articles.length < MAX_ARTICLES && (
            <button
              type="button"
              onClick={() => setArticles((list) => [...list, ""])}
              className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-orange"
            >
              <Plus size={16} /> Add another article
            </button>
          )}
          <div className="mt-8 flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-3 bg-brand-orange px-6 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60"
            >
              {busy && <Loader2 size={17} className="animate-spin" />}
              {busy ? "Reading your pages" : "Read my pages"}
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
              Read {scanned.pages.length} page{scanned.pages.length === 1 ? "" : "s"}. Seven
              questions cover the parts of the framework that depend on your judgement and on what
              happens off your site. Answer honestly: the score is only useful if it is accurate.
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
            title="Does your homepage say plainly who you are, what you do and who it is for?"
            hint="This is what AI tools read first on your homepage. Judge it as a stranger would."
          >
            <Evidence
              label="Your homepage says"
              items={[
                scanned.home.h1 && `Main heading: ${scanned.home.h1}`,
                scanned.home.opening && `Opening text: ${scanned.home.opening}`,
                ...scanned.home.descriptions.map((d) => `${d.source}: ${d.text}`),
              ].filter((x): x is string => Boolean(x))}
            />
            <RatingChoice
              id="parsability"
              value={answers.parsability}
              onChange={(r) => set("parsability", r)}
            />
          </Question>

          <Question
            number={2}
            title="How do you describe the brand on other platforms?"
            hint="Paste the short description from your LinkedIn page, Google Business Profile, directory listings or social bios. We compare each one with your homepage."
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
            number={3}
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
            number={4}
            title="How much of your content includes proof only you can give?"
            hint="A named method, your own data, or real client or student outcomes."
          >
            <RatingChoice id="proof" value={answers.proof} onChange={(r) => set("proof", r)} />
          </Question>

          <Question
            number={5}
            title="Where is the brand present off your site?"
            hint="A profile with no posts is not presence. Active means you contribute something useful regularly."
          >
            <div className="divide-y divide-foreground/10 border border-foreground/15">
              {PLATFORMS.map((p) => (
                <div key={p.id} className="grid gap-3 p-4 md:grid-cols-[260px_1fr] md:items-center">
                  <p className="font-semibold">{p.label}</p>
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
            number={6}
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
            number={7}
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
