// The admin's SEO Intelligence "Usage" view (17 December 2026): who uses the
// platform, what they open, on which devices, where from and when. Laid out
// like the SEO Audit app tab. No Search Console numbers: Google's rules keep
// those for the user. Tapping a person opens their account.
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { getAdminUsage, getMethodCheck } from "../../lib/admin-api";
import type { LensCheck, MethodCheck } from "../../lib/server/method-check.server";
import { ACTION_NAME, DEVICE_NAME, FUNNEL, TAB_NAME } from "../../lib/activity";
import type { PlatformUsage, UsagePeriod } from "../../lib/server/platform-usage.server";
import { fmtDate } from "../../lib/format";
import { Breakdown, Columns, Stat } from "./AppAnalyticsTab";

const card = "border border-foreground/15 bg-card p-6 md:p-8";
const label = "text-xs font-bold uppercase text-brand-orange";
const PERIODS: UsagePeriod[] = [7, 30, 90, 365];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LOYALTY_NAME: Record<string, string> = {
  once: "1 day",
  two_three: "2 to 3 days",
  four_seven: "4 to 7 days",
  eight_plus: "8 days or more",
};

export function UsageTab({ onOpenUser }: { onOpenUser: (id: number) => void }) {
  const [days, setDays] = useState<UsagePeriod>(30);
  const [data, setData] = useState<PlatformUsage | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(false);
    getAdminUsage({ data: { days } })
      .then((r) => live && setData(r))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [days]);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className={label}>SEO Intelligence</p>
          <h1 className="t-page mt-2">How accounts use the platform</h1>
          <p className="mt-3 max-w-2xl text-lg leading-8 text-muted-foreground">
            Visits, tools opened and actions, linked to each account. No Search Console numbers, no
            IP addresses. Days and hours are South African time.
          </p>
        </div>
        <label className="flex items-center gap-3 text-sm font-semibold">
          Period
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value) as UsagePeriod)}
            className="min-h-11 border border-foreground/20 bg-background px-3"
          >
            {PERIODS.map((p) => (
              <option key={p} value={p}>
                Last {p === 365 ? "12 months" : `${p} days`}
              </option>
            ))}
          </select>
        </label>
      </div>

      {failed ? (
        <p className={`mt-8 ${card} text-destructive`}>
          The usage could not be loaded. Refresh the page to try again.
        </p>
      ) : data === undefined ? (
        <p className="mt-10 flex items-center gap-3 text-muted-foreground">
          <Loader2 className="animate-spin" size={18} /> Loading the usage
        </p>
      ) : data === null ? null : !data.hasData ? (
        <section className={`mt-8 ${card}`}>
          <p className={label}>Nothing yet</p>
          <p className="t-body mt-3 max-w-2xl">
            Recording started with this release. Visits and tools show here as soon as people open
            the app.
          </p>
        </section>
      ) : (
        <Report u={data} onOpenUser={onOpenUser} />
      )}
      <MethodCheckCard />
    </>
  );
}

/**
 * How close each Visibility Gap lens came to what CTR test rewrites gained,
 * across all accounts. Totals only: single tests are users' own data.
 */
function MethodCheckCard() {
  const [m, setM] = useState<MethodCheck | null | undefined>(undefined);
  useEffect(() => {
    getMethodCheck()
      .then(setM)
      .catch(() => setM(null));
  }, []);
  if (!m) return null;
  const row = (name: string, l: LensCheck | null) =>
    l ? (
      <tr key={name} className="border-t border-foreground/10">
        <td className="py-3 pr-4 font-semibold">{name}</td>
        <td className="py-3 pr-4 text-right tabular-nums">{l.tests}</td>
        <td className="py-3 pr-4 text-right tabular-nums">{l.predicted.toLocaleString("en-US")}</td>
        <td className="py-3 pr-4 text-right tabular-nums">{l.gained.toLocaleString("en-US")}</td>
        <td className="py-3 pr-4 text-right tabular-nums">
          {l.predicted > 0 ? `${Math.round((l.gained / l.predicted) * 100)}%` : "None"}
        </td>
        <td className="py-3 pr-4 text-right tabular-nums">
          {l.medianError.toLocaleString("en-US")}
        </td>
        <td className="py-3 text-right tabular-nums">
          {l.overstated} of {l.tests}
        </td>
      </tr>
    ) : (
      <tr key={name} className="border-t border-foreground/10">
        <td className="py-3 pr-4 font-semibold">{name}</td>
        <td colSpan={6} className="py-3 text-muted-foreground">
          Needs at least 5 measured tests
        </td>
      </tr>
    );
  return (
    <section className={`mt-6 ${card}`}>
      <p className={label}>Visibility Gap method check</p>
      <p className="t-body mt-3 max-w-3xl text-muted-foreground">
        For every measured CTR test on a keyword in positions 1 to 5: the clicks each lens said were
        missing, against the clicks the rewrite gained over the same impressions. {m.measured} test
        {m.measured === 1 ? "" : "s"} measured so far, across all accounts. The site lens is stored
        from 24 December 2026, so older tests count for the market lens only.
      </p>
      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="t-label text-muted-foreground">
            <tr>
              <th className="py-2 pr-4">Lens</th>
              <th className="py-2 pr-4 text-right">Tests</th>
              <th className="py-2 pr-4 text-right">Clicks it said were missing</th>
              <th className="py-2 pr-4 text-right">Clicks gained</th>
              <th className="py-2 pr-4 text-right">Share won back</th>
              <th className="py-2 pr-4 text-right">Typical miss, clicks</th>
              <th className="py-2 text-right">Expected more than gained</th>
            </tr>
          </thead>
          <tbody>
            {row("Against the market", m.market)}
            {row("Against the site itself", m.site)}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        The closer the share won back is to 100% and the smaller the typical miss, the more accurate
        the lens. A rewrite rarely wins everything, so some overstatement is expected.
      </p>
    </section>
  );
}

function Report({ u, onOpenUser }: { u: PlatformUsage; onOpenUser: (id: number) => void }) {
  const signedUp = u.funnel[0]?.value ?? 0;
  return (
    <>
      <div className="mt-8 grid grid-cols-2 border border-foreground/15 bg-card md:grid-cols-4">
        <Stat name="Active people" value={u.totals.people} before={u.previous.people} />
        <Stat name="New accounts" value={u.totals.newAccounts} before={u.previous.newAccounts} />
        <Stat name="Visits" value={u.totals.visits} before={u.previous.visits} />
        <Stat name="Actions" value={u.totals.actions} before={u.previous.actions} />
      </div>

      {u.traffic ? (
        <div className="mt-6 grid grid-cols-2 border border-foreground/15 bg-card md:grid-cols-3">
          <Stat
            name="Search clicks, all sites"
            value={u.traffic.clicks}
            before={u.traffic.prevClicks}
          />
          <Stat
            name="Impressions, all sites"
            value={u.traffic.impressions}
            before={u.traffic.prevImpressions}
          />
          <div className="p-5">
            <p className="t-label text-muted-foreground">Sites with data</p>
            <p className="t-number mt-2">{u.traffic.sites.toLocaleString("en-US")}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              All connected sites together. Search Console runs about two days behind.
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-6 text-sm text-muted-foreground">
          Search traffic across all sites shows once 3 or more sites have Search Console data, so no
          single account stands out.
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className={card}>
          <p className={label}>Worth a look</p>
          {u.insights.length ? (
            <ul className="mt-4 space-y-3 text-base leading-7">
              {u.insights.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="t-body mt-4 text-muted-foreground">
              Nothing stands out yet. Findings show once more people use the platform.
            </p>
          )}
        </section>
        <section className={`${card} lg:col-span-2`}>
          <p className={label}>People a day</p>
          <Daily days={u.daily} />
          <p className="mt-3 text-sm text-muted-foreground">
            <span className="mr-1 inline-block size-3 bg-brand-orange align-middle" /> Joined that
            day
            <span className="ml-4 mr-1 inline-block size-3 bg-foreground/40 align-middle" />
            Returning. Active today {u.active.today}, this week {u.active.week}, last 30 days{" "}
            {u.active.month}.
          </p>
        </section>
      </div>

      <section className={`mt-6 ${card}`}>
        <p className={label}>New accounts, step by step</p>
        {signedUp === 0 ? (
          <p className="t-body mt-4 text-muted-foreground">No new accounts in this period.</p>
        ) : (
          <ol className="mt-4 space-y-3">
            {u.funnel.map((f, i) => {
              const step = FUNNEL.find((s) => s.key === f.key);
              const share = Math.round((f.value / signedUp) * 100);
              return (
                <li key={f.key}>
                  <div className="flex items-center justify-between gap-4 text-base">
                    <span>
                      {i + 1}. {step?.name ?? f.key}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {f.value.toLocaleString("en-US")}
                      <span className="ml-2 text-sm font-normal text-muted-foreground">
                        {share}%
                      </span>
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 bg-foreground/10">
                    <div className="h-full bg-brand-orange" style={{ width: `${share}%` }} />
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Breakdown
          title="Tools opened, by people"
          rows={u.tabs}
          names={TAB_NAME}
          note="How many different people opened each tool."
        />
        <Breakdown title="What people did" rows={u.actions} names={ACTION_NAME} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Breakdown title="Devices" rows={u.devices} names={DEVICE_NAME} note="Visits." />
        <Breakdown title="Browsers" rows={u.browsers} note="Visits." />
        <Breakdown title="Systems" rows={u.systems} note="Visits." />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Breakdown
          title="Countries"
          rows={u.countries}
          note="People, from the time zone on their device."
        />
        <Breakdown title="Languages" rows={u.languages} note="People." />
        <Breakdown
          title="How often people come"
          rows={u.loyalty}
          names={LOYALTY_NAME}
          note="People, by the number of different days they came in this period."
          keepOrder
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <p className={label}>Visits by hour</p>
          <Columns
            values={u.hours}
            labels={u.hours.map((_, h) => (h % 6 === 0 ? String(h).padStart(2, "0") : ""))}
          />
        </section>
        <section className={card}>
          <p className={label}>Visits by weekday</p>
          <Columns values={u.weekdays} labels={WEEKDAYS} />
        </section>
      </div>

      <section className={`mt-6 ${card}`}>
        <p className={label}>Most active people</p>
        {u.top.length === 0 ? (
          <p className="t-body mt-4 text-muted-foreground">Nobody in this period.</p>
        ) : (
          <ul className="mt-4 divide-y divide-foreground/10 border-y border-foreground/10">
            {u.top.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onOpenUser(t.id)}
                  className="flex w-full items-center justify-between gap-4 py-3 text-left hover:bg-background"
                >
                  <span className="min-w-0 truncate font-semibold">{t.email}</span>
                  <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                    {t.visits} visit{t.visits === 1 ? "" : "s"}, last {fmtDate(t.lastAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Daily({ days }: { days: PlatformUsage["daily"] }) {
  const max = Math.max(1, ...days.map((d) => d.users));
  return (
    <>
      <div className="mt-5 flex h-36 items-end gap-px" role="img" aria-label="People a day">
        {days.map((d) => {
          const back = Math.max(0, d.users - d.newUsers);
          return (
            <div
              key={d.day}
              title={`${fmtDate(d.day)}: ${d.users} people, ${d.newUsers} joined, ${d.visits} visits`}
              className="flex h-full flex-1 flex-col justify-end"
            >
              {d.users === 0 ? (
                <div className="h-[3%] bg-foreground/10" />
              ) : (
                <>
                  <div className="bg-foreground/40" style={{ height: `${(back / max) * 100}%` }} />
                  <div
                    className="bg-brand-orange"
                    style={{ height: `${(d.newUsers / max) * 100}%` }}
                  />
                </>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-sm text-muted-foreground">
        <span>{fmtDate(days[0]!.day)}</span>
        <span>Today</span>
      </div>
    </>
  );
}
