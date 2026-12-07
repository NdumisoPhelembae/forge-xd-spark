// Backlinks: the sites that link to you, links that land on broken pages with
// the page to redirect them to, weekly new and lost, and on Pro the sites that
// link to your competitors but not to you, and which of your pages earn links.
import { useEffect, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { getBacklinks } from "../../lib/backlinks-api";
import type { BacklinksState } from "../../lib/server/backlinks.server";
import type { LinkingDomain } from "../../lib/backlinks";
import { downloadCsv, fileSafe } from "../../lib/csv";
import { fmtDate, fmtNum } from "../../lib/format";
import { Callout } from "./Patterns";

const card = "border border-foreground/15 bg-card p-6 md:p-10";
const label = "text-xs font-bold uppercase text-brand-orange";
const primary =
  "inline-flex items-center justify-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember";
const secondary =
  "inline-flex items-center gap-2 border border-foreground/25 px-4 py-2 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange";

function path(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search || "/";
  } catch {
    return url;
  }
}

function Stat({ name, value, note }: { name: string; value: string; note?: string }) {
  return (
    <div className="border border-foreground/15 bg-background p-4">
      <p className="text-xs font-bold uppercase text-muted-foreground">{name}</p>
      <p className="mt-2 font-display text-2xl font-medium tabular-nums">{value}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function Domains({
  title,
  list,
  empty,
  lost,
}: {
  title: string;
  list: LinkingDomain[];
  empty: string;
  lost?: boolean;
}) {
  return (
    <div>
      <h3 className="font-display text-lg font-medium">{title}</h3>
      {list.length === 0 ? (
        <p className="mt-2 text-base text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-3 divide-y divide-foreground/10 border border-foreground/15">
          {list.slice(0, 15).map((d) => (
            <li
              key={d.domain}
              className="flex items-center justify-between gap-3 px-4 py-2 text-sm"
            >
              <a
                href={`https://${d.domain}`}
                target="_blank"
                rel="noreferrer"
                className="truncate hover:text-brand-orange"
              >
                {d.domain}
              </a>
              <span className="shrink-0 text-xs text-muted-foreground">
                {d.rank !== null && `strength ${fmtNum(d.rank)}`}
                {lost
                  ? d.lostDate && ` · lost ${fmtDate(d.lostDate)}`
                  : d.firstSeen && ` · since ${fmtDate(d.firstSeen)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function BacklinksPanel({ onUpgrade }: { onUpgrade: () => void }) {
  const [state, setState] = useState<BacklinksState | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const load = () =>
      getBacklinks()
        .then((s) => live && setState(s))
        .catch(() => live && setState(null));
    void load();
    return () => {
      live = false;
    };
  }, []);

  if (state === undefined)
    return (
      <section className={`mt-10 ${card}`}>
        <p className="flex items-center gap-2 text-base text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Loading backlinks
        </p>
      </section>
    );
  if (!state || !state.available) return null;

  const s = state.summary;
  const weeks = state.weeks.slice(-26);
  const last4 = weeks.slice(-4);
  const gained = last4.reduce((n, w) => n + w.newDomains, 0);
  const lost = last4.reduce((n, w) => n + w.lostDomains, 0);
  const maxWeek = Math.max(1, ...weeks.map((w) => Math.max(w.newDomains, w.lostDomains)));
  const followed =
    s && s.referringDomains ? 1 - s.referringDomainsNofollow / s.referringDomains : null;

  return (
    <section className="mt-10 space-y-6">
      <div className={card}>
        <p className={label}>Backlinks</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          {s ? `${fmtNum(s.referringDomains)} sites link to you` : "The sites that link to you"}
        </h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Links from other sites tell Google and AI assistants that your pages are worth trusting.
          This tab shows who links to you, which links you are losing, and where links already point
          at your site but land on a broken page. Those are the quickest to win back.
        </p>
        {state.gathering && (
          <Callout kind="note" className="mt-4" title="Gathering your link data">
            <span className="inline-flex items-center gap-2">
              <Loader2 size={15} className="animate-spin" /> This takes a minute or two; reload the
              page to see it.
            </span>
          </Callout>
        )}
        {s && (
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat name="Sites linking" value={fmtNum(s.referringDomains)} />
            <Stat name="Links in total" value={fmtNum(s.backlinks)} />
            <Stat
              name="Followed"
              value={followed === null ? "None" : `${Math.round(followed * 100)}%`}
              note="Share of linking sites whose links pass value"
            />
            <Stat
              name="Last 4 weeks"
              value={`+${fmtNum(gained)} / -${fmtNum(lost)}`}
              note="Sites gained and lost"
            />
          </div>
        )}
        {state.siteUrl && (
          <p className="mt-4 text-sm text-muted-foreground">
            {state.siteUrl}
            {state.checked.summary && ` · checked ${fmtDate(state.checked.summary)}`} · new and lost
            update weekly, the rest monthly
          </p>
        )}
      </div>

      <div className={card}>
        <p className={label}>Links landing on broken pages</p>
        <h3 className="mt-4 font-display text-xl font-medium md:text-2xl">
          {state.broken.length
            ? `${fmtNum(state.broken.length)} broken page${state.broken.length === 1 ? " has" : "s have"} links from other sites`
            : "No broken pages with links found"}
        </h3>
        <p className="mt-3 text-base leading-7 text-muted-foreground">
          When a page another site links to is gone, the value of that link is lost. A 301 redirect
          to the page that now covers the topic gets it back. The suggestion matches the words in
          the address and favours pages that earn clicks; check it fits before you redirect.
        </p>
        {state.broken.length > 0 && (
          <div className="mt-6 overflow-x-auto border border-foreground/15">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-background text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Broken page</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Sites linking</th>
                  <th className="px-4 py-3">Redirect it to</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/10">
                {state.broken.map((b) => (
                  <tr key={b.page}>
                    <td className="max-w-[300px] break-all px-4 py-3 font-semibold">
                      {path(b.page)}
                    </td>
                    <td className="px-4 py-3">HTTP {b.status}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {fmtNum(b.referringDomains)}
                    </td>
                    <td className="max-w-[300px] break-all px-4 py-3">
                      {b.redirectTo ? (
                        <a
                          href={b.redirectTo}
                          target="_blank"
                          rel="noreferrer"
                          className="hover:text-brand-orange"
                        >
                          {path(b.redirectTo)}
                        </a>
                      ) : (
                        <span className="text-muted-foreground">
                          No close match: pick the nearest topic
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

      {weeks.length > 1 && (
        <div className={card}>
          <p className={label}>Sites gained and lost, week by week</p>
          <div
            className="mt-6 flex h-44 items-center gap-1"
            role="img"
            aria-label="Linking sites gained and lost each week"
          >
            {weeks.map((w) => (
              <div
                key={w.date}
                className="flex h-full flex-1 flex-col justify-center"
                title={`${fmtDate(w.date)}: +${w.newDomains} / -${w.lostDomains}`}
              >
                <div className="flex h-1/2 items-end">
                  <div
                    className="w-full bg-brand-olive"
                    style={{ height: `${(w.newDomains / maxWeek) * 100}%` }}
                  />
                </div>
                <div className="flex h-1/2 items-start border-t border-foreground/20">
                  <div
                    className="w-full bg-brand-orange"
                    style={{ height: `${(w.lostDomains / maxWeek) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Above the line: sites that started linking to you. Below: sites that stopped. Last 26
            weeks.
          </p>
        </div>
      )}

      <div className={card}>
        <p className={label}>The last 30 days</p>
        <div className="mt-6 grid gap-8 md:grid-cols-2">
          <Domains
            title="New sites linking to you"
            list={state.newDomains}
            empty="No new linking sites in the last 30 days."
          />
          <Domains
            title="Sites that stopped linking"
            list={state.lostDomains}
            empty="No linking sites lost in the last 30 days."
            lost
          />
        </div>
        {state.lostDomains.length > 0 && (
          <p className="mt-4 text-sm text-muted-foreground">
            Strong sites that dropped you are worth a short email: ask whether the page moved or the
            link can be restored.
          </p>
        )}
      </div>

      <div className={card}>
        <p className={label}>Competitor link gap</p>
        <h3 className="mt-4 font-display text-xl font-medium md:text-2xl">
          Sites that link to your competitors but not to you
        </h3>
        {!state.pro ? (
          <div className="mt-6 border border-brand-orange/40 bg-background p-5">
            <p className="text-base">
              The competitor link gap and the pages that earn your links come with Pro.
            </p>
            <button type="button" onClick={onUpgrade} className={`${primary} mt-4`}>
              See Pro
            </button>
          </div>
        ) : !state.gap ? (
          <p className="mt-3 text-base text-muted-foreground">Checked once your link data is in.</p>
        ) : !state.gap.competitors.length ? (
          <p className="mt-3 text-base text-muted-foreground">
            Add your competitors in the Competitors tab first. The gap is checked within the hour
            after you add them.
          </p>
        ) : (
          <>
            <p className="mt-3 text-base leading-7 text-muted-foreground">
              These sites link to{" "}
              {state.gap.competitors.join(", ").replace(/, ([^,]*)$/, " and $1")}
              {state.gap.competitors.length > 1 ? " (all of them)" : ""}, but not to you. A site
              that already links to similar businesses is the most likely to link to you. Likely
              spam is left out. Strongest first.
            </p>
            {state.gap.list.length === 0 ? (
              <p className="mt-4 text-base text-muted-foreground">No sites found this month.</p>
            ) : (
              <>
                <button
                  type="button"
                  className={`${secondary} mt-4`}
                  onClick={() =>
                    downloadCsv(
                      `link-gap-${fileSafe(state.siteUrl ?? "site")}.csv`,
                      ["Site", "Strength", "Spam score"],
                      state.gap!.list.map((d) => [d.domain, d.rank ?? "", d.spamScore ?? ""]),
                    )
                  }
                >
                  <Download size={14} /> Download the list
                </button>
                <ul className="mt-4 grid gap-x-6 divide-y divide-foreground/10 border border-foreground/15 sm:grid-cols-2 sm:divide-y-0">
                  {state.gap.list.slice(0, 30).map((d) => (
                    <li
                      key={d.domain}
                      className="flex items-center justify-between gap-3 border-foreground/10 px-4 py-2 text-sm sm:border-b"
                    >
                      <a
                        href={`https://${d.domain}`}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate hover:text-brand-orange"
                      >
                        {d.domain}
                      </a>
                      {d.rank !== null && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          strength {fmtNum(d.rank)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>

      {state.pro && state.topPages.length > 0 && (
        <div className={card}>
          <p className={label}>Your most linked pages</p>
          <p className="mt-3 text-base leading-7 text-muted-foreground">
            The pages other sites link to most. Link from these to the pages you want to rank, so
            some of their authority passes on.
          </p>
          <ol className="mt-6 divide-y divide-foreground/10 border border-foreground/15">
            {state.topPages.map((p) => (
              <li
                key={p.page}
                className="flex items-center justify-between gap-3 px-4 py-2 text-sm"
              >
                <a
                  href={p.page}
                  target="_blank"
                  rel="noreferrer"
                  className="break-all hover:text-brand-orange"
                >
                  {path(p.page)}
                </a>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {fmtNum(p.referringDomains)} site{p.referringDomains === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
