// Opportunities: three lists from Search Console, the last 28 settled days
// against the 28 before. Quick ranking wins (positions 4 to 20 with plenty of
// impressions), pages losing clicks, and rising searches. Each list ends with
// a ready-made question for the user's AI assistant.
import { fmtDate } from "../../lib/format";
import { useRouter } from "@tanstack/react-router";
import { ArrowRight, Loader2, RefreshCw } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { refreshOpportunities, type OpportunitiesState } from "../../lib/insights-api";
import { QUICK_WIN_MIN_IMPRESSIONS } from "../../lib/seo-insights";
import { AskAssistant } from "./AskAssistant";
import { PageLink } from "./PageProfile";
import { Leads } from "./Leads";
import { TopSpotCell, TopSpotError, TopSpotHeader, TopSpotsProvider } from "./TopSpot";
import { BriefButton, BriefsSection } from "./BriefsSection";
import { useIsFree } from "./plan-context";
import type { BriefsState } from "../../lib/brief-api";

const num = (n: number) => n.toLocaleString("en-GB");
const shortDate = (iso: string) => fmtDate(iso, false);

function pathOf(url: string) {
  try {
    const u = new URL(url);
    return u.pathname + u.search || "/";
  } catch {
    return url;
  }
}

function Section({
  eyebrow,
  title,
  intro,
  children,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-10">
      <p className="text-xs font-bold uppercase text-brand-orange">{eyebrow}</p>
      <h3 className="mt-2 font-display text-2xl font-medium">{title}</h3>
      <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">{intro}</p>
      {children}
    </section>
  );
}

const TH = "px-4 py-3 font-semibold";
const TD = "px-4 py-3 tabular-nums";

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 border border-foreground/15 bg-background px-4 py-3 text-base">{children}</p>
  );
}

export function OpportunitiesPanel({
  state,
  briefs,
  onUpgrade,
  onConnect,
  onAssistants,
}: {
  state: OpportunitiesState;
  briefs: BriefsState | null;
  onUpgrade: () => void;
  onConnect: () => void;
  onAssistants: (() => void) | null;
}) {
  const router = useRouter();
  const free = useIsFree();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState<Record<string, boolean>>({});
  const moreButton = (key: string, total: number) =>
    Math.min(25, total) > 10 ? (
      <button
        type="button"
        onClick={() => setMore((m) => ({ ...m, [key]: !m[key] }))}
        aria-expanded={Boolean(more[key])}
        className="mx-4 my-3 text-sm font-semibold text-brand-orange hover:text-brand-ember"
      >
        {more[key] ? "Show the top 10" : `Show ${Math.min(25, total) - 10} more`}
      </button>
    ) : null;
  const t = state.stored?.trends ?? null;
  const site = state.siteUrl?.replace(/^https?:\/\//, "").replace(/\/$/, "") ?? "my site";

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      const r = await refreshOpportunities();
      if (!r.ok) setError(r.error);
      else await router.invalidate();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
      <p className="text-xs font-bold uppercase text-brand-orange">Opportunities</p>
      <h2 className="mt-3 font-display text-3xl font-medium">
        Quick wins, pages losing clicks and rising searches
      </h2>
      <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
        Searches close to page one, pages losing clicks and searches getting more popular, comparing
        the last 28 days with the 28 before. The Visibility Gap fixes clicks on searches you already
        rank well for; this finds where to rank higher next.
      </p>

      {!state.available ? (
        <button
          type="button"
          onClick={onUpgrade}
          className="mt-6 inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-brand-ember"
        >
          Available on Starter and above <ArrowRight size={16} />
        </button>
      ) : !state.connected ? (
        <button
          type="button"
          onClick={onConnect}
          className="mt-6 inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-brand-ember"
        >
          Connect Search Console to see them <ArrowRight size={16} />
        </button>
      ) : !t ? (
        <Empty>Search Console could not be read just now. Try Update now in a minute.</Empty>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
            <span>
              {shortDate(t.window.start)} to {shortDate(t.window.end)} against{" "}
              {shortDate(t.window.previousStart)} to {shortDate(t.window.previousEnd)}. Updated{" "}
              {free ? "every month" : "weekly"}.
            </span>
            {state.canRefresh && !free && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void refresh()}
                className="inline-flex items-center gap-2 font-semibold text-foreground underline underline-offset-4 disabled:opacity-60"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{" "}
                Update now
              </button>
            )}
          </div>

          {/* Briefs use paid Google search checks, so Free does not get them. */}
          {!free && <BriefsSection state={briefs} site={site} />}

          <Section
            eyebrow="Quick ranking wins"
            title="Searches just below the top three"
            intro={`Searches where you sit at position 4 to 20 (with at least ${QUICK_WIN_MIN_IMPRESSIONS} impressions in 28 days, your brand left out). "Extra clicks" is what you would gain at position 3. These need a higher ranking, not a new title, and the fastest way there is links from your other pages: click "to add" to see which pages should link to it.`}
          >
            {t.quickWins.length === 0 ? (
              <Empty>No searches in positions 4 to 20 with enough impressions right now.</Empty>
            ) : (
              <TopSpotsProvider keywords={t.quickWins.slice(0, 25).map((q) => q.query)}>
                <div className="mt-4 overflow-x-auto border border-foreground/15 bg-background">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead className="border-b border-foreground/15 text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className={TH}>Search</th>
                        <th className={`${TH} text-right`}>Position</th>
                        <th className={`${TH} text-right`}>Impressions</th>
                        <th className={`${TH} text-right`}>Clicks</th>
                        <th className={`${TH} text-right`}>Extra clicks at 3</th>
                        <TopSpotHeader className={TH} />
                        <th className={TH}>Internal links</th>
                        {!free && <th className={TH}>Brief</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-foreground/10">
                      {t.quickWins.slice(0, more["wins"] ? 25 : 10).map((q) => (
                        <Fragment key={q.query}>
                          <tr className="align-top">
                            <td className="px-4 py-3">
                              <p className="font-medium">{q.query}</p>
                              {q.page && (
                                <PageLink
                                  url={q.page}
                                  className="mt-1 block max-w-[300px] truncate text-xs text-muted-foreground"
                                />
                              )}
                            </td>
                            <td className={`${TD} text-right`}>{Number(q.position).toFixed(1)}</td>
                            <td className={`${TD} text-right`}>{num(q.impressions)}</td>
                            <td className={`${TD} text-right`}>{num(q.clicks)}</td>
                            <td className={`${TD} text-right`}>
                              <span className="font-semibold">+{num(q.gain)}</span>
                              <Leads page={q.page ?? null} clicks={q.gain} change />
                            </td>
                            <TopSpotCell keyword={q.query} className="px-4 py-3" />
                            <td className="px-4 py-3">
                              {q.links === undefined ? (
                                <span className="text-xs text-muted-foreground">
                                  Run a site audit
                                </span>
                              ) : q.links.length === 0 ? (
                                <span
                                  className="text-xs text-muted-foreground"
                                  title="No other page on your site mentions this search, so there is nowhere natural to add a link from yet"
                                >
                                  No pages to link from
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setOpen(open === q.query ? null : q.query)}
                                  aria-expanded={open === q.query}
                                  className="whitespace-nowrap text-sm font-semibold text-brand-orange underline underline-offset-4"
                                >
                                  {q.links.length} to add
                                </button>
                              )}
                            </td>
                            {!free && (
                              <td className="px-4 py-3">
                                <BriefButton keyword={q.query} state={briefs} onError={setError} />
                              </td>
                            )}
                          </tr>
                          {open === q.query && q.links && q.links.length > 0 && (
                            <tr>
                              <td colSpan={free ? 7 : 8} className="bg-card px-4 py-4">
                                <p className="text-sm">
                                  Add a link to{" "}
                                  <strong>{q.page ? pathOf(q.page) : "this page"}</strong> with the
                                  anchor text <strong>“{q.query}”</strong> (or close to it) from
                                  these pages
                                  {q.inlinks !== undefined &&
                                    `. It has ${q.inlinks} internal link${q.inlinks === 1 ? "" : "s"} today`}
                                  :
                                </p>
                                <ul className="mt-3 space-y-2">
                                  {q.links.map((l) => (
                                    <li key={l.from} className="text-sm leading-6">
                                      <a
                                        href={l.from}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="font-medium hover:text-brand-orange"
                                      >
                                        {l.title || pathOf(l.from)}
                                      </a>{" "}
                                      <span className="text-muted-foreground">
                                        {pathOf(l.from)} · {l.reason}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                  {moreButton("wins", t.quickWins.length)}
                </div>
                <TopSpotError />
              </TopSpotsProvider>
            )}
          </Section>

          <Section
            eyebrow="Pages losing clicks"
            title="Pages that lost the most clicks"
            intro="Pages that lost at least 10 clicks and a fifth of their clicks. How to read it: if the position got worse, a competitor overtook you. If the position held but impressions fell, fewer people searched, or an AI answer now sits above you."
          >
            {t.losingPages.length === 0 ? (
              <Empty>No page lost a fifth of its clicks. Nothing slipping right now.</Empty>
            ) : (
              <div className="mt-4 overflow-x-auto border border-foreground/15 bg-background">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-foreground/15 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className={TH}>Page</th>
                      <th className={`${TH} text-right`}>Clicks</th>
                      <th className={`${TH} text-right`}>Change</th>
                      <th className={`${TH} text-right`}>Position</th>
                      <th className={`${TH} text-right`}>Impressions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-foreground/10">
                    {t.losingPages.slice(0, more["losing"] ? 25 : 10).map((p) => (
                      <tr key={p.page}>
                        <td className="max-w-[320px] truncate px-4 py-3 font-medium" title={p.page}>
                          <PageLink url={p.page} />
                        </td>
                        <td className={`${TD} text-right`}>
                          {num(p.clicksNow)}{" "}
                          <span className="text-muted-foreground">was {num(p.clicksBefore)}</span>
                        </td>
                        <td className={`${TD} text-right font-semibold text-brand-orange`}>
                          {Math.round(((p.clicksNow - p.clicksBefore) / p.clicksBefore) * 100)}%
                          <Leads page={p.page} clicks={p.clicksNow - p.clicksBefore} change />
                        </td>
                        <td className={`${TD} text-right`}>
                          {p.clicksNow === 0 && p.impressionsNow === 0 ? (
                            "Gone"
                          ) : (
                            <>
                              {Number(p.positionNow).toFixed(1)}{" "}
                              <span className="text-muted-foreground">
                                was {Number(p.positionBefore).toFixed(1)}
                              </span>
                            </>
                          )}
                        </td>
                        <td className={`${TD} text-right`}>
                          {num(p.impressionsNow)}{" "}
                          <span className="text-muted-foreground">
                            was {num(p.impressionsBefore)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {moreButton("losing", t.losingPages.length)}
              </div>
            )}
          </Section>

          <Section
            eyebrow="Rising searches"
            title="Searches growing fastest"
            intro="Searches with at least 100 impressions that grew by half or more, brand searches left out. Write about these or strengthen the page that ranks before demand peaks."
          >
            {t.rising.length === 0 ? (
              <Empty>No searches grew by half or more this period.</Empty>
            ) : (
              <div className="mt-4 overflow-x-auto border border-foreground/15 bg-background">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="border-b border-foreground/15 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className={TH}>Search</th>
                      <th className={`${TH} text-right`}>Impressions</th>
                      <th className={`${TH} text-right`}>Before</th>
                      <th className={`${TH} text-right`}>Position</th>
                      {!free && <th className={TH}>Brief</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-foreground/10">
                    {t.rising.slice(0, more["rising"] ? 25 : 10).map((r) => (
                      <tr key={r.query}>
                        <td className="px-4 py-3 font-medium">
                          {r.query}
                          {r.isNew && (
                            <span className="ml-2 border border-brand-olive px-1.5 text-xs font-bold uppercase text-brand-olive">
                              New
                            </span>
                          )}
                        </td>
                        <td className={`${TD} text-right font-semibold`}>
                          {num(r.impressionsNow)}
                        </td>
                        <td className={`${TD} text-right`}>{num(r.impressionsBefore)}</td>
                        <td className={`${TD} text-right`}>{Number(r.position).toFixed(1)}</td>
                        {!free && (
                          <td className="px-4 py-3">
                            <BriefButton keyword={r.query} state={briefs} onError={setError} />
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {moreButton("rising", t.rising.length)}
              </div>
            )}
          </Section>

          {!free && (
            <section className="mt-10">
              <p className="text-xs font-bold uppercase text-brand-orange">Ask your assistant</p>
              <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">
                With the ForgeXD MCP Connector added to your assistant, these questions are answered
                from your own data.
                {onAssistants && (
                  <>
                    {" "}
                    <button type="button" onClick={onAssistants} className="underline">
                      Set up the ForgeXD MCP Connector
                    </button>
                    .
                  </>
                )}
              </p>
              <div className="mt-4 space-y-3">
                <AskAssistant
                  label="Plan this week's fixes"
                  question={`Using ForgeXD, what should I fix this week on ${site}? Start with weekly priorities, then give me the steps in order.`}
                />
                <AskAssistant
                  label="Rewrite the biggest CTR gap"
                  question={`Using ForgeXD, take the keyword with the most missed clicks on ${site}, get its rewrite context and draft a new title and meta description that pass every check, then save it as a draft.`}
                />
                <AskAssistant
                  label="Push quick wins into the top three"
                  question={`Using ForgeXD, take the top quick ranking wins for ${site} and tell me, for each, which page ranks and what to add or link to move it into the top three.`}
                />
                <AskAssistant
                  label="Recover a page that lost clicks"
                  question={`Using ForgeXD, look at the opportunities, page changes and site audit for ${site}. Which pages lost clicks, what changed on them, and what should I do to recover the traffic?`}
                />
              </div>
            </section>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="mt-4 border-l-2 border-brand-orange px-4 py-3 text-base">
          {error}
        </p>
      )}
    </section>
  );
}
