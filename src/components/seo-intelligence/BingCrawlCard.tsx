// What Bing's crawler found (9 December 2026), in Site health: Bing's index
// count and the addresses its crawler had trouble with, grouped by what to do.
// Shown only when Bing is connected and has been read.
import { useEffect, useState } from "react";
import { getBingCrawl } from "../../lib/bing-api";
import type { BingCrawl } from "../../lib/server/bing.server";
import type { CrawlKind } from "../../lib/engines";
import { fmtDate, fmtNum, plural } from "../../lib/format";
import { Callout, StatTiles } from "./Patterns";

const KIND: Record<CrawlKind, { title: string; fix: string }> = {
  malware: {
    title: "Bing flagged these pages for malware",
    fix: "Clean the pages first, then ask Bing to review them in Bing Webmaster Tools. Until then Bing warns searchers away from them.",
  },
  server_error: {
    title: "Server errors when Bing asked for these pages",
    fix: "Your server failed on these addresses. Check your hosting logs for those pages; repeated errors make Bing crawl the whole site less often.",
  },
  not_found: {
    title: "Pages Bing found that no longer exist",
    fix: "Redirect each to the closest live page with a 301, starting with the ones other pages link to most.",
  },
  unreachable: {
    title: "Pages Bing could not reach",
    fix: "Bing timed out or could not find your server. Check that your hosting or security settings are not slowing or blocking Bing's crawler.",
  },
  blocked: {
    title: "Important pages your robots.txt blocks",
    fix: "Bing considers these pages important, but robots.txt stops it reading them. Allow them unless you blocked them on purpose.",
  },
};

const pathOf = (url: string) => {
  try {
    const u = new URL(url);
    return decodeURIComponent(u.pathname + u.search) || "/";
  } catch {
    return url;
  }
};

export function BingCrawlCard() {
  const [data, setData] = useState<BingCrawl | null>(null);
  useEffect(() => {
    let live = true;
    getBingCrawl()
      .then((d) => live && setData(d))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!data) return null;
  const groups = (Object.keys(KIND) as CrawlKind[])
    .map((kind) => ({ kind, items: data.issues.filter((i) => i.kind === kind) }))
    .filter((g) => g.items.length);
  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10 print:hidden">
      <p className="text-xs font-bold uppercase text-brand-orange">Bing</p>
      <h3 className="mt-4 font-display text-2xl font-medium">What Bing&rsquo;s crawler found</h3>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        Bing crawls your site on its own schedule and reports the pages it could not read. These
        come straight from Bing, checked on {fmtDate(data.checkedAt)}.
      </p>
      {data.stats && (
        <StatTiles
          items={[
            {
              label: "Pages in Bing's index",
              value: fmtNum(data.stats.inIndex),
              sub: `On ${fmtDate(data.stats.day)}`,
            },
            {
              label: "Pages Bing crawled that day",
              value: fmtNum(data.stats.crawled),
              sub:
                data.stats.errors > 0
                  ? plural(data.stats.errors, "crawl error")
                  : "No crawl errors",
            },
          ]}
        />
      )}
      {groups.length === 0 ? (
        <Callout kind="note" className="mt-6">
          Bing&rsquo;s crawler reports no problems on your site.
        </Callout>
      ) : (
        groups.map((g) => (
          <Callout
            key={g.kind}
            kind={g.kind === "malware" || g.kind === "server_error" ? "fix" : "caution"}
            className="mt-6"
            title={`${KIND[g.kind].title}: ${fmtNum(g.items.length)}`}
            details={
              <ul className="space-y-1">
                {g.items.slice(0, 15).map((i) => (
                  <li key={i.url} className="flex flex-wrap justify-between gap-4">
                    <a
                      href={i.url}
                      target="_blank"
                      rel="noreferrer"
                      className="break-all hover:text-brand-orange"
                    >
                      {pathOf(i.url)}
                    </a>
                    <span className="shrink-0 text-muted-foreground">
                      {i.httpCode ? `${i.httpCode}, ` : ""}
                      {i.inLinks ? `linked from ${plural(i.inLinks, "page")}` : "no links to it"}
                    </span>
                  </li>
                ))}
                {g.items.length > 15 && (
                  <li className="text-muted-foreground">
                    And {fmtNum(g.items.length - 15)} more in Bing Webmaster Tools.
                  </li>
                )}
              </ul>
            }
            detailsLabel="Show the pages"
          >
            {KIND[g.kind].fix}
          </Callout>
        ))
      )}
    </section>
  );
}
