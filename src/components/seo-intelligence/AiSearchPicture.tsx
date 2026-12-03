// The AI search picture on the GEO tab: per page, whether Google's AI Overviews
// cite you on the searches it ranks for, its GEO score and AI visits, with
// one next step. A page's "Check this page" fills in the GEO page check below.
import { useEffect, useState } from "react";
import { getAiPicture } from "../../lib/ai-picture-api";
import type { AiPicture } from "../../lib/server/ai-picture.server";
import { fmtDate, fmtNum } from "../../lib/format";
import { PageLink } from "./PageProfile";

const SHOW = 8;

export function AiSearchPicture({ onCheck }: { onCheck: (url: string) => void }) {
  const [data, setData] = useState<AiPicture | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    getAiPicture()
      .then((d) => {
        if (live) setData(d);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!data || !data.rows.length) return null;
  const rows = all ? data.rows : data.rows.slice(0, SHOW);
  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
      <p className="text-xs font-bold uppercase text-brand-orange">AI search picture</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        Where AI answers show up for your pages, and whether they cite you
      </h2>
      <p className="mt-3 max-w-3xl text-base leading-7 text-muted-foreground">
        An AI Overview is the AI answer Google shows above its results. Being cited in it is the new
        top spot.{" "}
        {data.searchesChecked > 0
          ? `Of ${fmtNum(data.searchesChecked)} searches checked in the last 45 days, Google showed an AI Overview on ${fmtNum(data.withOverview)} and cited your site on ${fmtNum(data.cited)}.`
          : "No recent Google search checks yet. AI Overview citations appear here once your top searches have been checked."}{" "}
        Pages that get an AI Overview but no citation come first.
      </p>
      <div className="mt-6 overflow-x-auto border border-foreground/15">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="bg-background text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Page</th>
              <th className="px-4 py-3">AI Overviews</th>
              <th className="px-4 py-3 text-right">GEO score</th>
              <th className="px-4 py-3 text-right">AI visits</th>
              <th className="px-4 py-3">Next step</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-foreground/10">
            {rows.map((r) => {
              const shown = r.searches.filter((s) => s.overview);
              const cited = shown.filter((s) => s.cited);
              return (
                <tr key={r.path} className="align-top">
                  <td className="max-w-[260px] px-4 py-3">
                    <PageLink url={r.url} className="break-all font-semibold">
                      {r.path}
                    </PageLink>
                  </td>
                  <td className="px-4 py-3">
                    {shown.length ? (
                      <>
                        <p className="font-semibold">
                          Cited on {cited.length} of {shown.length}
                        </p>
                        <ul className="mt-1 space-y-0.5 text-muted-foreground">
                          {shown.slice(0, 3).map((s) => (
                            <li key={s.keyword}>
                              {s.cited ? "Cited: " : "Not cited: "}
                              {s.keyword}
                            </li>
                          ))}
                          {shown.length > 3 && <li>and {shown.length - 3} more</li>}
                        </ul>
                      </>
                    ) : r.searches.length ? (
                      <span className="text-muted-foreground">None on the searches checked</span>
                    ) : (
                      <span className="text-muted-foreground">No searches checked</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {r.geo ? (
                      <>
                        <p className="font-semibold">{r.geo.score}</p>
                        <p className="text-xs text-muted-foreground">{fmtDate(r.geo.checkedOn)}</p>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Not checked</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {r.aiVisits === null ? (
                      <span className="text-muted-foreground">
                        {data.analytics ? "None" : "Connect Analytics"}
                      </span>
                    ) : (
                      <>
                        <p className="font-semibold">{fmtNum(r.aiVisits)}</p>
                        {r.aiFrom.length > 0 && (
                          <p className="text-xs text-muted-foreground">{r.aiFrom.join(", ")}</p>
                        )}
                      </>
                    )}
                  </td>
                  <td className="max-w-[300px] px-4 py-3">
                    {r.nudge ? (
                      <>
                        <p>{r.nudge}</p>
                        <button
                          type="button"
                          onClick={() => onCheck(r.url)}
                          className="mt-1 text-sm font-semibold text-brand-orange"
                        >
                          {r.geo ? "Check it again" : "Check this page"}
                        </button>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Nothing urgent</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {data.rows.length > SHOW && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="mt-3 text-sm font-semibold text-brand-orange"
        >
          {all ? "Show fewer" : `Show all ${data.rows.length} pages`}
        </button>
      )}
    </section>
  );
}
