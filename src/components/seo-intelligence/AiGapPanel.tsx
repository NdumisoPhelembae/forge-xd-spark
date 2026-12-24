// AI visibility gap (24 December 2026), under AI search next to GEO: where the
// site ranks in Google but is not used by Google's AI answers. Keywords on
// page 1 with an AI Overview that does not cite the site, who it cites instead,
// and page level gaps from Search Console's AI data. No formulas or internal
// thresholds are shown; each part says what it is based on.
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { getAiGap } from "../../lib/ai-gap-api";
import type { AiGap, AiPage } from "../../lib/server/ai-gap.server";
import { fmtDate, fmtNum } from "../../lib/format";
import { PageLink } from "./PageProfile";

const card = "mt-8 border border-foreground/15 bg-card p-6 md:p-10";
const pct = (part: number, whole: number) =>
  whole > 0 ? `${((part / whole) * 100).toFixed(part / whole < 0.1 ? 1 : 0)}%` : "0%";

function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search || "/";
  } catch {
    return url;
  }
}

export function AiGapPanel({ onUpgrade }: { onUpgrade: () => void }) {
  const [data, setData] = useState<AiGap | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    getAiGap()
      .then((d) => live && setData(d))
      .catch(() => live && setData(null));
    return () => {
      live = false;
    };
  }, []);

  if (data === undefined)
    return (
      <p className="mt-10 flex items-center gap-3 text-muted-foreground">
        <Loader2 className="animate-spin" size={18} /> Loading your AI visibility gap
      </p>
    );
  if (data === null)
    return (
      <section className={card}>
        <p className="t-label text-brand-orange">AI visibility gap</p>
        <h2 className="t-page mt-4">See where Google ranks you but its AI answers skip you</h2>
        <p className="t-body mt-3 max-w-2xl text-muted-foreground">
          The AI visibility gap is part of the paid plans, or there is no site to show yet.
        </p>
        <button
          type="button"
          onClick={onUpgrade}
          className="mt-5 text-sm font-semibold text-brand-orange hover:text-brand-ember"
        >
          See plans
        </button>
      </section>
    );

  return (
    <>
      <section className={card}>
        <p className="t-label text-brand-orange">AI visibility gap</p>
        <h2 className="t-page mt-4">Where Google ranks you, but its AI answers skip you</h2>
        <p className="t-body mt-3 max-w-3xl text-muted-foreground">
          This covers Google's AI Overviews and AI Mode only, not other AI assistants. Those are on
          the AI answers tab. {data.siteUrl}
        </p>
        <dl className="mt-6 grid grid-cols-2 border border-foreground/15 md:grid-cols-4">
          <Fact name="Keywords checked on Google" value={fmtNum(data.checked)} />
          <Fact name="With an AI Overview" value={fmtNum(data.withOverview)} />
          <Fact name="Cited you" value={fmtNum(data.citedCount)} />
          <Fact
            name="Page 1, not cited"
            value={fmtNum(data.notCited.length)}
            strong={data.notCited.length > 0}
          />
        </dl>
        {data.checked === 0 && (
          <p className="mt-4 text-sm text-muted-foreground">
            Your top Visibility Gap keywords are checked on Google every week. The keyword parts
            fill in after the first check.
          </p>
        )}
      </section>

      <section className={card}>
        <p className="t-label text-brand-orange">Ranked on page 1, not cited</p>
        <h3 className="mt-3 text-xl font-semibold">
          Google trusts these pages enough for page 1, but its AI Overview cites other sites
        </h3>
        {data.notCited.length === 0 ? (
          <p className="t-body mt-4 text-muted-foreground">
            {data.withOverview === 0
              ? "None of your checked keywords showed an AI Overview at the last check."
              : "Every checked keyword with an AI Overview cites you. Keep those pages up to date."}
          </p>
        ) : (
          <>
            <p className="mt-2 text-base leading-7 text-muted-foreground">
              Look at the pages it cites: they usually answer the question in the first lines, show
              original numbers or examples, and use clear headings. AI Overviews change from week to
              week, so each keyword shows how often it appeared.
            </p>
            <div className="mt-6 overflow-x-auto border border-foreground/15">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="t-label bg-background text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Keyword</th>
                    <th className="px-4 py-3 text-right">Your blue link</th>
                    <th className="px-4 py-3">Cited instead</th>
                    <th className="px-4 py-3">Last 5 weeks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-foreground/10">
                  {data.notCited.map((k) => (
                    <tr key={k.keyword} className="align-top">
                      <td className="px-4 py-3 font-semibold">{k.keyword}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{k.rank ?? "Not seen"}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {k.cited.length ? k.cited.join(", ") : "No sources listed"}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        AI Overview in {k.withOverview} of {k.checks} check
                        {k.checks === 1 ? "" : "s"}
                        {k.citedYou > 0 ? `, cited you in ${k.citedYou}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {data.competitors.length > 0 && (
        <section className={card}>
          <p className="t-label text-brand-orange">Who the AI Overviews cite instead</p>
          <h3 className="mt-3 text-xl font-semibold">
            The sites Google's AI Overviews use most when they leave you out
          </h3>
          <ul className="mt-5 divide-y divide-foreground/10 border-y border-foreground/10">
            {data.competitors.map((c) => (
              <li key={c.domain} className="flex justify-between gap-4 py-3 text-base">
                <span className="font-semibold">{c.domain}</span>
                <span className="tabular-nums text-muted-foreground">
                  cited on {c.keywords} of your keyword{c.keywords === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={card}>
        <p className="t-label text-brand-orange">Your pages in Google's AI answers</p>
        <h3 className="mt-3 text-xl font-semibold">How Google's AI answers use your pages</h3>
        {data.pages.error ? (
          <p className="t-body mt-4 text-muted-foreground">{data.pages.error}</p>
        ) : (
          <>
            <p className="mt-2 text-base leading-7 text-muted-foreground">
              From Search Console, {data.pages.window ? fmtDate(data.pages.window.start) : ""} to{" "}
              {data.pages.window ? fmtDate(data.pages.window.end) : ""}. Google reports AI Overviews
              and AI Mode together, by page only, with no search terms or positions, and has this
              data from 18 May 2026.
            </p>
            {data.pages.totals && (
              <dl className="mt-6 grid grid-cols-2 border border-foreground/15 md:grid-cols-4">
                <Fact
                  name="AI impressions"
                  value={fmtNum(data.pages.totals.aiImpressions)}
                  sub={`${pct(data.pages.totals.aiImpressions, data.pages.totals.impressions)} of all impressions`}
                />
                <Fact
                  name="AI clicks"
                  value={fmtNum(data.pages.totals.aiClicks)}
                  sub={`${pct(data.pages.totals.aiClicks, data.pages.totals.clicks)} of all clicks`}
                />
                <Fact name="Strong pages AI skips" value={fmtNum(data.pages.missing.length)} />
                <Fact
                  name="Shown by AI, rarely clicked"
                  value={fmtNum(data.pages.unclicked.length)}
                />
              </dl>
            )}
            <PageList
              title="Strong in search, almost absent from AI answers"
              detail="These pages get plenty of search impressions but very few from Google's AI answers. Clear question headings, a short direct answer near the top, and well structured facts make a page easier for AI answers to use. The GEO tab checks a page for these."
              pages={data.pages.missing}
              empty="No strong pages are missing from AI answers right now."
              show="search"
            />
            <PageList
              title="Shown a lot by AI answers, rarely clicked"
              detail="Google's AI answers show these pages often, but few people click through. AI answers repeat what a page says, so check these pages first for out of date prices, numbers or claims."
              pages={data.pages.unclicked}
              empty="No pages stand out here right now."
              show="ai"
            />
          </>
        )}
      </section>
    </>
  );
}

function Fact({
  name,
  value,
  sub,
  strong,
}: {
  name: string;
  value: string;
  sub?: string;
  strong?: boolean;
}) {
  return (
    <div className="border-foreground/10 p-5 [&:not(:last-child)]:border-r">
      <dt className="t-label text-muted-foreground">{name}</dt>
      <dd className={`t-number mt-2 ${strong ? "text-brand-orange" : ""}`}>{value}</dd>
      {sub && <dd className="mt-1 text-sm text-muted-foreground">{sub}</dd>}
    </div>
  );
}

function PageList({
  title,
  detail,
  pages,
  empty,
  show,
}: {
  title: string;
  detail: string;
  pages: AiPage[];
  empty: string;
  show: "search" | "ai";
}) {
  return (
    <div className="mt-8">
      <h4 className="text-lg font-semibold">{title}</h4>
      <p className="mt-1 max-w-3xl text-base leading-7 text-muted-foreground">{detail}</p>
      {pages.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="mt-4 overflow-x-auto border border-foreground/15">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="t-label bg-background text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Page</th>
                <th className="px-4 py-3 text-right">Search impressions</th>
                <th className="px-4 py-3 text-right">AI impressions</th>
                <th className="px-4 py-3 text-right">AI clicks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/10">
              {pages.map((p) => (
                <tr key={p.page}>
                  <td className="px-4 py-3">
                    <PageLink url={p.page} className="break-all font-semibold">
                      {pathOf(p.page)}
                    </PageLink>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{fmtNum(p.impressions)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {fmtNum(p.aiImpressions)}
                    {show === "search" && p.impressions > 0 && (
                      <span className="block text-muted-foreground">
                        {pct(p.aiImpressions, p.impressions)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {fmtNum(p.aiClicks)}
                    {show === "ai" && p.aiImpressions > 0 && (
                      <span className="block text-muted-foreground">
                        {pct(p.aiClicks, p.aiImpressions)} of AI impressions
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
