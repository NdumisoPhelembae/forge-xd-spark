// All sites (8 December 2026): every site on the account side by side, with
// clicks, clicks a month missed, Site Health and the first thing to do, so an
// agency sees which client needs attention before opening each one.
import { useEffect, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { ArrowRight, Loader2 } from "lucide-react";
import { getAllSites } from "../../lib/all-sites-api";
import { switchSite } from "../../lib/sites";
import type { AllSitesState, SiteRow } from "../../lib/server/all-sites.server";
import { fmtNum } from "../../lib/format";
import { Callout, ErrorMessage, StatTiles } from "./Patterns";

const card = "border border-foreground/15 bg-card p-6 md:p-10";
const label = "text-xs font-bold uppercase text-brand-orange";
const secondary =
  "inline-flex min-h-11 items-center gap-2 border border-foreground/25 px-4 py-2 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange disabled:opacity-60";

const host = (url: string) =>
  url
    .replace(/^sc-domain:/, "")
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");

function Pct({ now, before }: { now: number; before: number | null }) {
  if (before === null) return null;
  if (!before) return now ? <span className="text-brand-olive">new</span> : null;
  const d = Math.round(((now - before) / before) * 100);
  if (!d) return <span className="text-muted-foreground">no change</span>;
  return (
    <span className={d > 0 ? "text-brand-olive" : "text-brand-orange"}>
      {d > 0 ? "+" : ""}
      {d}%
    </span>
  );
}

function needsAttention(s: SiteRow): boolean {
  const c = s.clicks;
  return Boolean(
    (c && c.before && (c.now - c.before) / c.before <= -0.15) || (s.health && s.health.value < 60),
  );
}

export function AllSitesPanel({ onOpen }: { onOpen: (tab: string) => void }) {
  const router = useRouter();
  const [state, setState] = useState<AllSitesState | null | undefined>(undefined);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    getAllSites()
      .then((s) => live && setState(s))
      .catch(() => live && setState(null));
    return () => {
      live = false;
    };
  }, []);

  if (state === undefined)
    return (
      <section className={`mt-10 ${card}`}>
        <p className="flex items-center gap-2 text-base text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Loading your sites
        </p>
      </section>
    );
  if (!state) return null;

  const open = async (s: SiteRow, tab: string) => {
    setBusy(s.id);
    setError(null);
    const res = await switchSite({ data: { siteId: s.id } }).catch(() => ({
      ok: false as const,
      error: "That site could not be opened. Try again.",
    }));
    if (!res.ok) {
      setBusy(null);
      setError(res.error);
      return;
    }
    await router.invalidate();
    setBusy(null);
    onOpen(tab);
  };

  const sorted = [...state.sites].sort(
    (a, b) =>
      Number(needsAttention(b)) - Number(needsAttention(a)) ||
      (b.missedPerMonth ?? 0) - (a.missedPerMonth ?? 0),
  );
  const t = state.totals;
  const withBing = state.sites.some((s) => s.bing);

  return (
    <section className={`mt-10 ${card}`}>
      <p className={label}>All sites</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">Every site at a glance</h2>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        Clicks over the latest 28 days against the 28 before, clicks a month missed in the
        Visibility Gap, Site Health, and the first thing to do on each site. Sites that need
        attention come first.
      </p>
      {state.sites.length < 2 ? (
        <Callout kind="note" className="mt-6">
          Add a second site with the site switcher above to compare your sites here.
        </Callout>
      ) : (
        <>
          <StatTiles
            items={[
              { label: "Sites", value: fmtNum(state.sites.length) },
              {
                label: "Google clicks, 28 days",
                value: fmtNum(t.clicks),
                sub: <Pct now={t.clicks} before={t.before} />,
              },
              {
                label: "Clicks a month missed",
                value: fmtNum(t.missedPerMonth),
                sub: "Across every site's Visibility Gap",
              },
            ]}
          />
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <div className="mt-6 overflow-x-auto border border-foreground/15">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-background text-xs font-bold uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Site</th>
                  <th className="px-4 py-3 text-right">Google clicks, 28 days</th>
                  {withBing && <th className="px-4 py-3 text-right">Bing clicks</th>}
                  <th className="px-4 py-3 text-right">Missed a month</th>
                  <th className="px-4 py-3 text-right">Site Health</th>
                  <th className="px-4 py-3">Do first</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((s) => (
                  <tr key={s.id} className="border-t border-foreground/10 align-top">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => void open(s, "progress")}
                        disabled={busy !== null}
                        className="flex min-h-11 items-center gap-2 text-left font-semibold hover:text-brand-orange"
                      >
                        {busy === s.id && <Loader2 size={14} className="animate-spin" />}
                        {host(s.url)}
                      </button>
                      {needsAttention(s) && (
                        <span className="text-xs font-semibold text-brand-orange">
                          Needs attention
                        </span>
                      )}
                      {!s.connected && (
                        <span className="block text-xs text-muted-foreground">
                          Search Console not connected
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {s.clicks ? (
                        <>
                          {fmtNum(s.clicks.now)}{" "}
                          <span className="text-xs">
                            <Pct now={s.clicks.now} before={s.clicks.before} />
                          </span>
                        </>
                      ) : (
                        "No data yet"
                      )}
                    </td>
                    {withBing && (
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                        {s.bing ? (
                          <>
                            {fmtNum(s.bing.now)}{" "}
                            <span className="text-xs">
                              <Pct now={s.bing.now} before={s.bing.before} />
                            </span>
                          </>
                        ) : (
                          "Not connected"
                        )}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right tabular-nums">
                      {s.missedPerMonth === null ? "No report yet" : fmtNum(s.missedPerMonth)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {s.health ? (
                        <>
                          {s.health.value}%
                          {s.health.before !== null && s.health.before !== s.health.value && (
                            <span
                              className={`ml-1 text-xs ${
                                s.health.value > s.health.before
                                  ? "text-brand-olive"
                                  : "text-brand-orange"
                              }`}
                            >
                              {s.health.value > s.health.before ? "+" : ""}
                              {s.health.value - s.health.before}
                            </span>
                          )}
                        </>
                      ) : (
                        "No audit yet"
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {s.first ? (
                        <button
                          type="button"
                          onClick={() => void open(s, s.first!.tab)}
                          disabled={busy !== null}
                          className="group flex min-h-11 items-start gap-2 text-left hover:text-brand-orange"
                        >
                          <span>
                            {s.first.title}
                            <span className="block text-xs text-muted-foreground">
                              {s.first.valueLabel}
                            </span>
                          </span>
                          <ArrowRight size={15} aria-hidden className="mt-1 shrink-0" />
                        </button>
                      ) : (
                        <span className="text-muted-foreground">Nothing urgent</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            A site needs attention when its clicks fell by 15% or more, or its Site Health is below
            60%. Open a site to switch to it.
          </p>
        </>
      )}
    </section>
  );
}
