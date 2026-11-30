import { ArrowRight, Eye } from "lucide-react";
import { FIELD_LABEL, type ChangeField } from "../../lib/page-changes";
import type { ChangesState, PageChange } from "../../lib/server/page-watch.server";

const date = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

const path = (url: string) => {
  try {
    const u = new URL(url);
    return u.pathname + u.search || "/";
  } catch {
    return url;
  }
};

const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** How a change reads in the log: plain words for numbers and flags, quoted text otherwise. */
function describe(c: PageChange): { from: string; to: string } {
  const empty = (s: string) => (s ? `"${clip(s)}"` : "none");
  switch (c.field as ChangeField) {
    case "words":
      return { from: `${c.old} words`, to: `${c.new} words` };
    case "links_out":
    case "links_in":
      return { from: `${c.old} links`, to: `${c.new} links` };
    case "status":
      return { from: c.old, to: c.new };
    case "noindex":
      return {
        from: c.old === "yes" ? "noindex" : "indexable",
        to: c.new === "yes" ? "noindex" : "indexable",
      };
    case "redirect":
    case "canonical":
      return { from: c.old ? path(c.old) : "none", to: c.new ? path(c.new) : "none" };
    default:
      return { from: empty(c.old), to: empty(c.new) };
  }
}

function Clicks({ c }: { c: PageChange }) {
  if (!c.before || !c.after)
    return <span className="text-muted-foreground">Measured {date(c.measureOn)}</span>;
  const d = c.after.clicks - c.before.clicks;
  const pct = c.before.clicks > 0 ? Math.round((d / c.before.clicks) * 100) : null;
  return (
    <span className="tabular-nums">
      {c.before.clicks} → {c.after.clicks}{" "}
      <span
        className={
          d > 0 ? "text-brand-olive" : d < 0 ? "text-brand-orange" : "text-muted-foreground"
        }
      >
        ({d > 0 ? "+" : ""}
        {pct !== null ? `${pct}%` : d})
      </span>
    </span>
  );
}

export function ChangesPanel({ state, onUpgrade }: { state: ChangesState; onUpgrade: () => void }) {
  return (
    <section className="border border-foreground/15 bg-card p-6 md:p-10">
      <p className="text-xs font-bold uppercase text-brand-orange">Page changes</p>
      <h2 className="mt-3 max-w-3xl font-display text-3xl font-medium leading-tight">
        What changed on your top pages, and what it did to clicks
      </h2>
      <p className="mt-4 max-w-3xl text-base leading-7 text-muted-foreground">
        Every week we check your top {state.limit || 10} pages by clicks for changes to the title,
        meta description, H1, status code, redirect, canonical, noindex, content length and internal
        links out. Each site audit also compares the internal links pointing to every page. 14 days
        after a change, it is lined up with the page's clicks in the 14 days before and after.
        Search Console cannot see any of this.
      </p>

      {!state.available ? (
        <div className="mt-8 border-l-2 border-brand-orange bg-background px-5 py-4">
          <p className="text-base">Page change tracking comes with every paid plan.</p>
          <button
            type="button"
            onClick={onUpgrade}
            className="mt-3 text-sm font-semibold text-brand-orange hover:text-brand-ember"
          >
            See plans
          </button>
        </div>
      ) : !state.connected ? (
        <p className="mt-8 border-l-2 border-brand-orange bg-background px-5 py-4 text-base">
          Connect Search Console for this site first. The watcher picks your top pages from it.
        </p>
      ) : (
        <>
          <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
            <Eye size={16} className="text-brand-orange" />
            {state.lastCheck
              ? `Watching ${state.watched} page${state.watched === 1 ? "" : "s"}. Last checked ${date(state.lastCheck)}; checked again every week.`
              : "The first check runs within the hour. It records how your pages look today, so changes show from the second week."}
          </p>
          {state.changes.length === 0 ? (
            <div className="mt-8 border border-dashed border-foreground/20 px-6 py-10 text-center">
              <p className="font-display text-xl">No changes found yet</p>
              <p className="mx-auto mt-2 max-w-xl text-base text-muted-foreground">
                When a title, status code, redirect or internal links change on one of your top
                pages, it shows here with the date we noticed it.
              </p>
            </div>
          ) : (
            <div className="mt-8 overflow-x-auto border border-foreground/15">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-background text-xs font-bold uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Noticed</th>
                    <th className="px-4 py-3">Page</th>
                    <th className="px-4 py-3">What changed</th>
                    <th className="px-4 py-3 text-right">Clicks, 14 days before → after</th>
                  </tr>
                </thead>
                <tbody>
                  {state.changes.map((c) => {
                    const d = describe(c);
                    return (
                      <tr key={c.id} className="border-t border-foreground/10 align-top">
                        <td className="whitespace-nowrap px-4 py-3">{date(c.detectedOn)}</td>
                        <td className="max-w-[220px] break-all px-4 py-3">
                          <a
                            href={c.url}
                            target="_blank"
                            rel="noreferrer"
                            className="underline-offset-4 hover:text-brand-orange hover:underline"
                          >
                            {path(c.url)}
                          </a>
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-semibold">
                            {FIELD_LABEL[c.field as ChangeField] ?? c.field}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-muted-foreground">
                            {d.from} <ArrowRight size={13} className="shrink-0" /> {d.to}
                          </span>
                          {c.inCtrLog && (
                            <span className="mt-1 block text-xs text-brand-olive">
                              Your rewrite in the CTR log
                            </span>
                          )}
                          {c.source === "crawl" && (
                            <span className="mt-1 block text-xs text-muted-foreground">
                              Found by the site audit
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <Clicks c={c} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
