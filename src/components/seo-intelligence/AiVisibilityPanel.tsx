// AI visibility: one story for the GEO tab. Seen (Google's AI Overviews and AI
// Mode impressions, from the Search Console export), Mentioned (AI answers
// that name the site), Visited (AI assistant visits, from Google Analytics)
// and Fix (the site scan). The page table joins all of them page by page and
// hands any page to the GEO page check below.
import { useRouter } from "@tanstack/react-router";
import {
  ArrowRight,
  Bot,
  Eye,
  Loader2,
  MessageSquareQuote,
  MousePointerClick,
  Plus,
  ScanSearch,
  Upload,
  X,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import {
  checkAiMentions,
  saveGeoScan,
  startGeoScan,
  uploadAiImpressions,
  type AiVisitsSummary,
  type GeoOverview,
} from "../../lib/geo-overview-api";
import {
  ExportReadError,
  impressionsTrend,
  readGenAiExport,
  scanPage,
  type ScanPage,
} from "../../lib/ai-visibility";
import { analyseGeo, type GeoCheckItem } from "../../lib/geo-check";
import { isZip, readZip } from "../../lib/zip-read";
import { RatingTag } from "./GeoCheckPanel";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PAGES = 5;

const fmt = (n: number) => n.toLocaleString("en-GB");

function day(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function Change({ now, before }: { now: number; before: number | null | undefined }) {
  if (before === null || before === undefined || before <= 0) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return (
    <span className={pct >= 0 ? "text-brand-olive" : "text-brand-orange"}>
      {" "}
      ({pct >= 0 ? "+" : ""}
      {pct}%)
    </span>
  );
}

function Card({
  icon,
  step,
  title,
  children,
}: {
  icon: ReactNode;
  step: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col border border-foreground/15 bg-background p-5">
      <p className="text-xs font-bold uppercase text-brand-orange">{step}</p>
      <p className="mt-2 flex items-center gap-2 text-base font-semibold">
        {icon} {title}
      </p>
      <div className="mt-3 flex flex-1 flex-col">{children}</div>
    </div>
  );
}

const Big = ({ children }: { children: ReactNode }) => (
  <p className="font-display text-3xl font-medium tabular-nums">{children}</p>
);
const Note = ({ children }: { children: ReactNode }) => (
  <p className="mt-2 text-sm leading-6 text-muted-foreground">{children}</p>
);

async function readExportFile(file: File) {
  if (file.size > MAX_FILE_BYTES)
    throw new ExportReadError("That file is too large. The limit is 10 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isZip(bytes))
    return readGenAiExport([{ name: file.name, text: new TextDecoder().decode(bytes) }]);
  if (typeof DecompressionStream === "undefined")
    throw new ExportReadError("Your browser cannot open zip files. Unzip it and upload Pages.csv.");
  const entries = readZip(bytes).filter(
    (e) => !e.name.startsWith("__MACOSX/") && !/(^|\/)\._/.test(e.name) && /\.csv$/i.test(e.name),
  );
  const files = await Promise.all(
    entries.map(async (e) => ({ name: e.name, text: await e.read() })),
  );
  return readGenAiExport(files);
}

function SeenCard({ state }: { state: GeoOverview }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState(!state.impressions);
  const stored = state.impressions;

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const data = await readExportFile(file);
      const saved = await uploadAiImpressions({ data });
      if (!saved.ok) setError(saved.error);
      else {
        setSteps(false);
        await router.invalidate();
      }
    } catch (e) {
      setError(
        e instanceof ExportReadError ? e.message : "That file could not be read. Please try again.",
      );
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const trend = stored ? impressionsTrend(stored.current) : null;
  const before = stored?.previous ? impressionsTrend(stored.previous).now : trend?.before;
  return (
    <Card
      icon={<Eye size={16} className="text-brand-orange" />}
      step="Seen"
      title="Shown in Google's AI answers"
    >
      {stored && trend ? (
        <>
          <Big>
            {fmt(trend.now)}{" "}
            <span className="text-base font-normal text-muted-foreground">
              impressions
              <Change now={trend.now} before={before} />
            </span>
          </Big>
          <Note>
            In AI Overviews and AI Mode,{" "}
            {stored.current.days.length >= 28
              ? "last 28 days of the export"
              : stored.current.start
                ? `${stored.current.start} to ${stored.current.end}`
                : "from the export"}
            . From Search Console, uploaded {day(stored.uploadedAt)}.
          </Note>
        </>
      ) : (
        <Note>
          How often Google shows your pages inside AI Overviews and AI Mode. Google keeps this
          report out of its API, so upload the export (two minutes, once a month).
        </Note>
      )}
      {steps && (
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm leading-6">
          <li>Open Search Console and pick this site.</li>
          <li>Under Performance, click Generative AI.</li>
          <li>Set the date range to the last 3 months.</li>
          <li>Click Export at the top right, then Download CSV.</li>
          <li>Upload the zip here. No need to unzip it.</li>
        </ol>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-3 pt-4">
        <input
          ref={input}
          type="file"
          accept=".zip,.csv"
          className="hidden"
          onChange={(e) => void upload(e.target.files?.[0])}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className="inline-flex items-center gap-2 border border-foreground/30 px-4 py-2 text-sm font-semibold transition-colors hover:border-brand-orange disabled:opacity-60"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
          {stored ? "Upload a newer export" : "Upload the export"}
        </button>
        {stored && !steps && (
          <button type="button" onClick={() => setSteps(true)} className="text-sm underline">
            How
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 border-l-2 border-brand-orange px-3 py-2 text-sm">
          {error}
        </p>
      )}
    </Card>
  );
}

function MentionedCard({ state, onUpgrade }: { state: GeoOverview; onUpgrade: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const m = state.mentions;
  const s = m.stored;

  async function check() {
    setBusy(true);
    setError(null);
    try {
      const r = await checkAiMentions();
      if (!r.ok) setError(r.error);
      else await router.invalidate();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const cur = s?.current;
  const prev = s?.previous;
  return (
    <Card
      icon={<MessageSquareQuote size={16} className="text-brand-orange" />}
      step="Mentioned"
      title="Named in AI answers"
    >
      {!m.available ? (
        <>
          <Note>
            How many AI answers cite your site or name your brand, whether anyone clicks or not. On
            Pro and above.
          </Note>
          <button
            type="button"
            onClick={onUpgrade}
            className="mt-auto inline-flex w-fit items-center gap-2 pt-4 text-sm font-semibold text-brand-orange"
          >
            See Pro <ArrowRight size={14} />
          </button>
        </>
      ) : !m.configured ? (
        <Note>Mentions are not switched on yet. They will appear here once they are.</Note>
      ) : cur ? (
        <>
          <Big>
            {fmt(cur.googleSite?.mentions ?? 0)}{" "}
            <span className="text-base font-normal text-muted-foreground">
              Google AI answers cite you
              <Change now={cur.googleSite?.mentions ?? 0} before={prev?.googleSite?.mentions} />
            </span>
          </Big>
          <ul className="mt-2 space-y-1 text-sm leading-6 text-muted-foreground">
            {cur.chatgptSite && (
              <li>
                ChatGPT answers citing you:{" "}
                <strong className="text-foreground">{fmt(cur.chatgptSite.mentions)}</strong> (United
                States)
              </li>
            )}
            {cur.googleBrand && (
              <li>
                Answers naming “{cur.brand}”:{" "}
                <strong className="text-foreground">{fmt(cur.googleBrand.mentions)}</strong>
              </li>
            )}
            {cur.googleSite?.aiSearchVolume ? (
              <li>
                Those questions are asked about {fmt(cur.googleSite.aiSearchVolume)} times a month.
              </li>
            ) : null}
          </ul>
          {cur.googleBrand && cur.googleBrand.sources.length > 0 && (
            <Note>
              Sites cited most when your brand comes up:{" "}
              {cur.googleBrand.sources
                .slice(0, 5)
                .map((x) => x.domain)
                .join(", ")}
              . These are the places worth earning a mention on.
            </Note>
          )}
          <Note>
            {cur.country}, checked {day(s.fetchedAt)}. Refreshes monthly.
          </Note>
          {m.canCheck && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void check()}
              className="mt-auto inline-flex w-fit items-center gap-2 pt-4 text-sm font-semibold underline disabled:opacity-60"
            >
              {busy && <Loader2 size={14} className="animate-spin" />} Check again
            </button>
          )}
        </>
      ) : (
        <>
          <Note>
            How many AI answers cite your site or name your brand, whether anyone clicks or not.
            Analytics only sees the clicks; this sees the answers.
          </Note>
          <button
            type="button"
            disabled={busy}
            onClick={() => void check()}
            className="mt-auto inline-flex w-fit items-center gap-2 bg-brand-orange px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60"
          >
            {busy && <Loader2 size={14} className="animate-spin" />} Check mentions
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="mt-3 border-l-2 border-brand-orange px-3 py-2 text-sm">
          {error}
        </p>
      )}
    </Card>
  );
}

function VisitedCard({ visits }: { visits: AiVisitsSummary }) {
  return (
    <Card
      icon={<MousePointerClick size={16} className="text-brand-orange" />}
      step="Visited"
      title="Visits from AI assistants"
    >
      {visits.status === "ready" ? (
        <>
          <Big>
            {fmt(visits.now)}{" "}
            <span className="text-base font-normal text-muted-foreground">
              visits in 28 days
              <Change now={visits.now} before={visits.before} />
            </span>
          </Big>
          {visits.byAssistant.some((a) => a.sessions > 0) && (
            <Note>
              {visits.byAssistant
                .filter((a) => a.sessions > 0)
                .map((a) => `${a.assistant} ${a.sessions}`)
                .join(" · ")}
            </Note>
          )}
          <Note>From Google Analytics. A floor: some assistant visits arrive as Direct.</Note>
        </>
      ) : visits.status === "connect" ? (
        <Note>
          Connect Google Analytics in the Analytics tab to see the visits ChatGPT, Perplexity,
          Claude and Gemini send you.
        </Note>
      ) : (
        <Note>
          Coming soon: the visits ChatGPT, Perplexity, Claude and Gemini send you, from Google
          Analytics.
        </Note>
      )}
    </Card>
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
          <ul className="mt-3 space-y-2">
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

const OFF_SITE = [
  {
    title: "Say the same thing about yourself everywhere",
    body: "Use one short description of who you are and what you do on your site, your Google Business Profile, LinkedIn and every directory listing. Assistants trust a brand they can describe the same way from several places.",
  },
  {
    title: "Get named on the sites assistants already cite",
    body: "When your brand or topic comes up, AI answers lean on a handful of sites: industry publications, review sites, comparison articles. Pitch them data, a guest piece or a quote. The Mentioned card lists the sites cited most for your brand.",
  },
  {
    title: "Earn reviews and case studies with names and numbers",
    body: "Reviews on independent platforms and client stories with real figures give assistants proof to repeat. Ask every happy client for one.",
  },
  {
    title: "Show up where people ask questions",
    body: "Answer questions in the forums, communities and Q&A threads your customers use, as yourself, with useful detail. These threads are a common source in AI answers.",
  },
  {
    title: "Keep your profiles alive",
    body: "Link your social profiles from your site and post on them regularly. An active profile confirms the brand is real and current.",
  },
];

export function AiVisibilityPanel({
  state,
  onUpgrade,
  onCheckPage,
}: {
  state: GeoOverview;
  onUpgrade: () => void;
  /** Opens the GEO page check below on one page. */
  onCheckPage: ((url: string) => void) | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState(!state.autoPick);
  const [urls, setUrls] = useState<string[]>([""]);
  const scan = state.scan?.scan ?? null;

  async function runScan() {
    setBusy(true);
    setError(null);
    try {
      const started = await startGeoScan({
        data: { pages: manual ? urls.filter((u) => u.trim()) : [] },
      });
      if (!started.ok) {
        setError(started.error);
        return;
      }
      const parser = new DOMParser();
      const homeHtml = started.pages.find((p) => p.kind === "home" && p.ok);
      const homeDescription =
        homeHtml && homeHtml.ok
          ? (parser
              .parseFromString(homeHtml.html, "text/html")
              .querySelector('meta[name="description"]')
              ?.getAttribute("content") ?? null)
          : null;
      const pages: ScanPage[] = [];
      for (const p of started.pages) {
        if (!p.ok) continue;
        const doc = parser.parseFromString(p.html, "text/html");
        const result = analyseGeo(doc, p.url, p.kind === "home" ? null : homeDescription, null);
        pages.push(scanPage(result, p.kind));
      }
      const saved = await saveGeoScan({ data: { id: started.id, pages } });
      if (!saved.ok) {
        setError(saved.error);
        return;
      }
      await router.invalidate();
    } catch {
      setError("Something went wrong scanning the site. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!state.siteUrl)
    return (
      <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-8">
        <p className="text-xs font-bold uppercase text-brand-orange">AI visibility</p>
        <p className="mt-4 text-lg leading-8">Add a site above to see how AI search treats it.</p>
      </section>
    );

  const hasData = state.pages.some((p) => p.aiImpressions !== null || p.aiVisits !== null);
  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-8">
      <p className="text-xs font-bold uppercase text-brand-orange">AI visibility</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        Is AI search seeing, naming and sending people to{" "}
        {state.siteUrl.replace(/^https?:\/\//, "")}?
      </h2>
      <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
        Seen, mentioned, visited, then what to fix. Each step feeds the next: pages that are seen
        but not visited, or not seen at all, are where the fixes pay off.
      </p>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <SeenCard state={state} />
        <MentionedCard state={state} onUpgrade={onUpgrade} />
        <VisitedCard visits={state.visits} />
      </div>

      <div className="mt-10">
        <p className="text-xs font-bold uppercase text-brand-orange">Fix</p>
        <h3 className="mt-2 flex items-center gap-2 font-display text-xl font-medium">
          <ScanSearch size={18} /> Site scan
        </h3>
        <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">
          The GEO page check on your homepage and top {MAX_PAGES} pages, plus the two site wide
          checks that decide whether assistants can read you at all.
          {state.scan && ` Last scan ${day(state.scan.createdAt)}.`}
        </p>

        {!state.scanAvailable ? (
          <button
            type="button"
            onClick={onUpgrade}
            className="mt-4 inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-brand-ember"
          >
            See plans <ArrowRight size={16} />
          </button>
        ) : (
          <div className="mt-4">
            {manual && (
              <div className="max-w-2xl space-y-2">
                <p className="text-sm text-muted-foreground">
                  {state.autoPick
                    ? "Pages to scan, besides the homepage:"
                    : "Connect Search Console so we can pick your top pages, or list them here:"}
                </p>
                {urls.map((u, i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      value={u}
                      onChange={(e) =>
                        setUrls((l) => l.map((x, j) => (j === i ? e.target.value : x)))
                      }
                      placeholder="https://example.com/a-page"
                      className="flex-1 border border-foreground/20 bg-background px-3 py-2 text-base"
                    />
                    {urls.length > 1 && (
                      <button
                        type="button"
                        aria-label="Remove"
                        onClick={() => setUrls((l) => l.filter((_, j) => j !== i))}
                        className="px-2"
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                ))}
                {urls.length < MAX_PAGES && (
                  <button
                    type="button"
                    onClick={() => setUrls((l) => [...l, ""])}
                    className="inline-flex items-center gap-1 text-sm underline"
                  >
                    <Plus size={14} /> Add a page
                  </button>
                )}
              </div>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <button
                type="button"
                disabled={busy}
                onClick={() => void runScan()}
                className="inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60"
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : <ScanSearch size={16} />}
                {busy ? "Scanning your pages" : state.scan ? "Scan again" : "Scan my site"}
              </button>
              {state.autoPick && (
                <button
                  type="button"
                  onClick={() => setManual((v) => !v)}
                  className="text-sm underline"
                >
                  {manual ? "Pick my top pages for me" : "Choose the pages myself"}
                </button>
              )}
              {state.scansLeft && (
                <span className="text-sm text-muted-foreground">
                  {state.scansLeft.left} of {state.scansLeft.limit} scans left this month
                </span>
              )}
            </div>
          </div>
        )}
        {error && (
          <p
            role="alert"
            className="mt-4 border-l-2 border-brand-orange bg-background px-4 py-3 text-base"
          >
            {error}
          </p>
        )}

        {scan && (
          <>
            <p className="mt-8 text-sm font-semibold uppercase text-muted-foreground">
              Checked first, for the whole site
            </p>
            <ul className="mt-2 divide-y divide-foreground/10 border border-foreground/15 bg-background">
              {scan.gates.crawlers && <Gate item={scan.gates.crawlers} />}
              <Gate item={scan.gates.javascript} />
            </ul>
          </>
        )}
      </div>

      {(scan || hasData) && state.pages.length > 0 && (
        <div className="mt-10">
          <h3 className="font-display text-xl font-medium">Your pages in AI search</h3>
          <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">
            Each page with its AI impressions, AI visits and GEO score side by side.
            {scan && ` Average GEO score ${scan.score}.`} Click a page to see exactly what to fix.
          </p>
          <div className="mt-4 overflow-x-auto border border-foreground/15 bg-background">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-foreground/15 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-semibold">Page</th>
                  <th className="px-4 py-3 text-right font-semibold">Seen</th>
                  <th className="px-4 py-3 text-right font-semibold">Visited</th>
                  <th className="px-4 py-3 text-right font-semibold">GEO score</th>
                  <th className="px-4 py-3 font-semibold">Weakest check</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/10">
                {state.pages.map((p) => (
                  <tr key={p.path}>
                    <td
                      className="max-w-[260px] truncate px-4 py-3 font-medium"
                      title={p.url ?? p.path}
                    >
                      {p.path}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {p.aiImpressions === null ? "–" : fmt(p.aiImpressions)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {p.aiVisits === null ? "–" : fmt(p.aiVisits)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {p.score === null ? (
                        <span className="text-muted-foreground">not scanned</span>
                      ) : (
                        <span
                          className={
                            p.score >= 75
                              ? "text-brand-olive"
                              : p.score >= 50
                                ? ""
                                : "text-brand-orange"
                          }
                        >
                          {p.score}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{p.weakest ?? ""}</td>
                    <td className="px-4 py-3 text-right">
                      {onCheckPage && p.url && (
                        <button
                          type="button"
                          onClick={() => onCheckPage(p.url!)}
                          className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-brand-orange"
                        >
                          {p.score === null ? "Check page" : "See what to fix"}{" "}
                          <ArrowRight size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Seen: Search Console AI impressions. Visited: Google Analytics AI visits, last 28 days.
          </p>
        </div>
      )}

      <details className="mt-10 border border-foreground/15 bg-background p-5">
        <summary className="flex cursor-pointer items-center gap-2 font-semibold">
          <Bot size={16} className="text-brand-orange" /> Off your site: what moves mentions
        </summary>
        <p className="mt-3 max-w-3xl text-base leading-7 text-muted-foreground">
          Assistants decide who to name partly from what other sites say about you. None of this can
          be scored from your pages, so it is a guide, not a check. Track the result in the
          Mentioned card.
        </p>
        <ol className="mt-4 space-y-4">
          {OFF_SITE.map((o, i) => (
            <li key={o.title} className="grid gap-1 md:grid-cols-[32px_1fr]">
              <span className="font-display text-lg text-brand-orange">{i + 1}</span>
              <div>
                <p className="font-semibold">{o.title}</p>
                <p className="mt-1 text-base leading-7 text-muted-foreground">{o.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
