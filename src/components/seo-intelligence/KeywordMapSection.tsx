// The keyword map on the Opportunities tab: each page's main keyword from
// Search Console, with pages that share a main keyword, pages with no clear
// focus, crawled pages that rank for nothing, and searches no page serves.
// One keyphrase per page (Keyword Research and Mapping Playbook).
import { Download } from "lucide-react";
import { useState } from "react";
import { downloadCsv, fileSafe } from "../../lib/csv";
import { guessIntent } from "../../lib/matrix";
import type { KeywordMap, MapRow } from "../../lib/seo-insights";

type Filter = "all" | "split" | "scattered" | "none";

const NOTE: Record<NonNullable<MapRow["flag"]>, string> = {
  split: "Shares its main keyword with another page",
  scattered: "No clear keyword",
  none: "Ranks for nothing",
};

const pathOf = (url: string) => {
  try {
    const u = new URL(url);
    return u.pathname + u.search || "/";
  } catch {
    return url;
  }
};

export function KeywordMapSection({ map, site }: { map: KeywordMap; site: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [showAll, setShowAll] = useState(false);
  const count = (f: Filter) => map.rows.filter((r) => r.flag === f).length;
  const rows = filter === "all" ? map.rows : map.rows.filter((r) => r.flag === filter);
  const shown = showAll ? rows : rows.slice(0, 25);
  const chips: Array<{ id: Filter; label: string; n: number }> = [
    { id: "all", label: "All pages", n: map.rows.length },
    { id: "split", label: "Shared keyword", n: count("split") },
    { id: "scattered", label: "No clear keyword", n: count("scattered") },
    { id: "none", label: "Ranks for nothing", n: count("none") },
  ];
  return (
    <section className="mt-10">
      <p className="text-xs font-bold uppercase text-brand-orange">Keyword map</p>
      <h3 className="mt-2 font-display text-2xl font-medium">One main keyword per page</h3>
      <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">
        Each page's main keyword is the search it wins most clicks for in these 28 days. Two pages
        with the same main keyword compete with each other: merge them or give each its own focus. A
        page with no clear keyword spreads thin; one that ranks for nothing needs links, a clear
        focus or a check in the Indexing section of the Site audit tab.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {chips.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={filter === c.id}
            onClick={() => {
              setFilter(c.id);
              setShowAll(false);
            }}
            className={`border px-3 py-1.5 text-sm ${
              filter === c.id
                ? "border-brand-orange bg-brand-orange/10"
                : "border-foreground/15 hover:border-brand-orange"
            }`}
          >
            <span className="font-semibold">{c.label}</span> {c.n.toLocaleString("en-GB")}
          </button>
        ))}
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              `keyword-map-${fileSafe(site)}.csv`,
              [
                "Page",
                "Main keyword",
                "Intent",
                "Position",
                "Clicks",
                "Impressions",
                "Focus",
                "Other keywords",
                "Note",
                "Shared with",
              ],
              map.rows.map((r) => [
                r.page,
                r.keyword ?? "",
                r.keyword ? guessIntent(r.keyword) : "",
                r.position ?? "",
                r.clicks,
                r.impressions,
                r.keyword ? `${Math.round(r.focus * 100)}%` : "",
                r.others,
                r.flag ? NOTE[r.flag] : "",
                r.sharedWith ?? "",
              ]),
            )
          }
          className="ml-auto inline-flex items-center gap-2 border border-foreground/30 px-3 py-1.5 text-sm font-semibold hover:border-brand-orange"
        >
          <Download size={14} /> Keyword map CSV
        </button>
      </div>
      <div className="mt-4 overflow-x-auto border border-foreground/15 bg-background">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-foreground/15 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-semibold">Page</th>
              <th className="px-4 py-3 font-semibold">Main keyword</th>
              <th className="px-4 py-3 text-right font-semibold">Position</th>
              <th className="px-4 py-3 text-right font-semibold">Clicks</th>
              <th className="px-4 py-3 text-right font-semibold">Focus</th>
              <th className="px-4 py-3 font-semibold">Note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-foreground/10">
            {shown.map((r) => (
              <tr key={r.page} className="align-top">
                <td className="max-w-[280px] truncate px-4 py-3" title={r.page}>
                  <a
                    href={r.page}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-brand-orange"
                  >
                    {pathOf(r.page)}
                  </a>
                </td>
                <td className="px-4 py-3 font-medium">{r.keyword ?? "–"}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.position ?? "–"}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {r.clicks.toLocaleString("en-GB")}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {r.keyword ? `${Math.round(r.focus * 100)}%` : "–"}
                </td>
                <td className="px-4 py-3">
                  {r.flag && (
                    <span className="text-brand-orange">
                      {NOTE[r.flag]}
                      {r.sharedWith && (
                        <span className="block text-xs text-muted-foreground">
                          with {pathOf(r.sharedWith)}
                        </span>
                      )}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 25 && !showAll && (
        <button type="button" onClick={() => setShowAll(true)} className="mt-3 text-sm underline">
          Show all {rows.length.toLocaleString("en-GB")}
        </button>
      )}
      {map.unserved.length > 0 && (
        <div className="mt-6">
          <p className="font-semibold">Searches with demand but no page in the top 20</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Google shows your site for these, but nothing ranks well. Each is a candidate for its
            own page, or for a section on the closest page.
          </p>
          <p className="mt-3 flex flex-wrap gap-2">
            {map.unserved.map((u) => (
              <span key={u.query} className="border border-foreground/15 px-2 py-1 text-sm">
                {u.query}{" "}
                <span className="text-xs text-muted-foreground">
                  {u.impressions.toLocaleString("en-GB")} impressions, best {u.position}
                </span>
              </span>
            ))}
          </p>
        </div>
      )}
    </section>
  );
}
