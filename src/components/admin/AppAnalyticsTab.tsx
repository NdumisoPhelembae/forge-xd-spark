// The admin's "SEO Audit app" tab (14 December 2026): what people do in the
// ForgeXD SEO Audit phone app. Laid out like the GhostTraders tools analytics
// tab: period, findings worth a look, people per day, what they audit, where
// they go on the website, devices, countries and when they come. Since
// 16 December 2026 also how fast pages load, why audits fail, and crash and
// error reports. Since 21 December 2026 also the activation funnel, audits per
// person, Day 7 and Day 30 return rates, crash free visits, crashes by phone
// system, median and P95 speed, and emailed report opens. The upload and paste
// leftovers are gone: the app checks live URLs only.
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { getAdminAppAnalytics } from "../../lib/admin-api";
import { CRASH_KIND_NAME, SCREEN_NAME } from "../../lib/app-crashes";
import { BAND_NAME, CONTENT_TYPE_NAME, ORIGIN_NAME, REASON_NAME } from "../../lib/app-events";
import type { AppAnalytics, AppPeriod, CrashGroup } from "../../lib/server/app-analytics.server";
import { fmtDate } from "../../lib/format";

const card = "border border-foreground/15 bg-card p-6 md:p-8";
const label = "text-xs font-bold uppercase text-brand-orange";
const PERIODS: AppPeriod[] = [7, 30, 90, 365];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const share = (part: number, whole: number) =>
  whole > 0 ? `${Math.round((part / whole) * 100)}%` : "0%";

export function AppAnalyticsTab() {
  const [days, setDays] = useState<AppPeriod>(30);
  const [data, setData] = useState<AppAnalytics | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(false);
    getAdminAppAnalytics({ data: { days } })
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
          <p className={label}>SEO Audit app</p>
          <h1 className="t-page mt-2">How people use the app</h1>
          <p className="mt-3 max-w-2xl text-lg leading-8 text-muted-foreground">
            Anonymous counts and crash reports from the Android app: no sign in, no names, no IP
            addresses and nothing people type. Days and hours are South African time.
          </p>
        </div>
        <label className="flex items-center gap-3 text-sm font-semibold">
          Period
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value) as AppPeriod)}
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
          The app counts could not be loaded. Refresh the page to try again.
        </p>
      ) : data === undefined ? (
        <p className="mt-10 flex items-center gap-3 text-muted-foreground">
          <Loader2 className="animate-spin" size={18} /> Loading the app counts
        </p>
      ) : data === null ? null : !data.hasData ? (
        <section className={`mt-8 ${card}`}>
          <p className={label}>Nothing yet</p>
          <p className="t-body mt-3 max-w-2xl">
            The app has not sent any counts yet. They start with the next app build once people open
            it, and show here within a minute.
          </p>
        </section>
      ) : (
        <Report a={data} />
      )}
    </>
  );
}

function Report({ a }: { a: AppAnalytics }) {
  const t = a.totals;
  const urlFailed = a.failedBySource.find((s) => s.key === "url")?.value ?? 0;
  const urlChecks = (a.sources.find((s) => s.key === "url")?.value ?? 0) + urlFailed;
  return (
    <>
      <div className="mt-8 grid grid-cols-2 border border-foreground/15 bg-card md:grid-cols-4">
        <Stat name="People" value={t.users} before={a.previous.users} />
        <Stat name="New people" value={t.newUsers} before={a.previous.newUsers} />
        <Stat name="Audits run" value={t.audits} before={a.previous.audits} />
        <Stat name="Website opens" value={t.siteClicks} before={a.previous.siteClicks} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className={card}>
          <p className={label}>Worth a look</p>
          {a.insights.length ? (
            <ul className="mt-4 space-y-3 text-base leading-7">
              {a.insights.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="t-body mt-4 text-muted-foreground">
              Nothing stands out yet. Findings show once more people use the app.
            </p>
          )}
        </section>
        <section className={`${card} lg:col-span-2`}>
          <p className={label}>People a day</p>
          <Daily days={a.daily} />
          <p className="mt-3 text-sm text-muted-foreground">
            <span className="mr-1 inline-block size-3 bg-brand-orange align-middle" /> New
            <span className="ml-4 mr-1 inline-block size-3 bg-foreground/40 align-middle" />
            Returning. Active today {a.active.today}, this week {a.active.week}, last 30 days{" "}
            {a.active.month}.
          </p>
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <FunnelCard f={a.funnel} />
        <PerPersonCard p={a.auditsPerPerson} />
        <RetentionCard r={a.retention} days={a.days} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Breakdown
          title="Scores"
          rows={a.bands}
          names={BAND_NAME}
          note={t.avgScore === null ? undefined : `Average score ${t.avgScore} out of 100.`}
        />
        <Breakdown title="Content types" rows={a.contentTypes} names={CONTENT_TYPE_NAME} />
        <section className={card}>
          <p className={label}>Emailed reports</p>
          {a.emailedReports.sent === 0 ? (
            <p className="t-body mt-4 text-muted-foreground">
              None in this period. Counted from 21 December 2026, when reports started saying
              whether they came from the app.
            </p>
          ) : (
            <>
              <ul className="mt-4 space-y-2 text-base">
                <Fact name="Emailed from the app" value={a.emailedReports.sent} />
                <Fact name="Opened at least once" value={a.emailedReports.opened} />
                <Fact name="Opens in total" value={a.emailedReports.views} />
              </ul>
              <p className="mt-3 text-sm text-muted-foreground">
                {share(a.emailedReports.opened, a.emailedReports.sent)} of emailed reports were
                opened. Opens count every time the link is opened, by anyone.
              </p>
            </>
          )}
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className={card}>
          <p className={label}>Speed</p>
          {a.speed.audits === 0 ? (
            <p className="t-body mt-4 text-muted-foreground">
              None in this period. Speed shows from the app version that sends it.
            </p>
          ) : (
            <>
              <table className="mt-4 w-full text-base">
                <thead>
                  <tr className="text-left text-sm text-muted-foreground">
                    <th className="pb-2 font-normal" />
                    <th className="pb-2 text-right font-normal">Median</th>
                    <th className="pb-2 text-right font-normal">Slowest 5%</th>
                    <th className="pb-2 text-right font-normal">Average</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  <SpeedRow
                    name="Page load"
                    p50={a.speed.p50FetchMs}
                    p95={a.speed.p95FetchMs}
                    avg={a.speed.avgFetchMs}
                  />
                  <SpeedRow
                    name="Check on the phone"
                    p50={a.speed.p50AuditMs}
                    p95={a.speed.p95AuditMs}
                    avg={a.speed.avgAuditMs}
                  />
                </tbody>
              </table>
              <ul className="mt-4 space-y-2 text-base">
                <Fact name="Pages slower than 5 seconds" value={a.speed.slow} />
                <Fact name="Audits timed" value={a.speed.audits} />
              </ul>
              <p className="mt-3 text-sm text-muted-foreground">
                In milliseconds. The median is the typical audit; the slowest 5% shows what people
                on slow sites or networks wait.
              </p>
            </>
          )}
        </section>
        <Breakdown
          title="Why URL audits failed"
          rows={a.failReasons}
          names={REASON_NAME}
          note={`${urlFailed} of ${urlChecks} URL checks could not load the page. Reasons come from the app version that sends them.`}
        />
        <section className={card}>
          <p className={label}>Crashes and errors</p>
          <ul className="mt-4 space-y-2 text-base">
            <Fact name="App closed unexpectedly" value={a.crashes.crashes} />
            <Fact name="Caught, error screen shown" value={a.crashes.errors} />
            <Fact name="People affected" value={a.crashes.people} />
          </ul>
          {a.crashes.crashFreeSessions !== null && (
            <p className="mt-4 text-base">
              <span className="font-semibold tabular-nums">{a.crashes.crashFreeSessions}%</span> of{" "}
              {a.crashes.sessions.toLocaleString("en-US")} visits were crash free.
            </p>
          )}
          <p className="mt-3 text-sm text-muted-foreground">
            Reports are kept 90 days. Crashes in Android itself show in Play Console instead.
          </p>
        </section>
      </div>

      {a.crashes.groups.length > 0 && (
        <section className={`mt-6 ${card}`}>
          <p className={label}>Most common crashes and errors</p>
          <ul className="mt-4 divide-y divide-foreground/10">
            {a.crashes.groups.map((g) => (
              <CrashRow key={g.fingerprint} g={g} />
            ))}
          </ul>
        </section>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className={card}>
          <p className={label}>After a result</p>
          <ul className="mt-4 space-y-2 text-base">
            <Fact name="Reports emailed" value={t.emailed} />
            <Fact name="Fix lists shared" value={t.shared} />
            <Fact name="Saved as PDF" value={t.pdfs} />
            <Fact name="Ran the audit again" value={t.runAgain} />
            <Fact name="SEO Intelligence screen views" value={t.showcase} />
            <Fact name="Visits (sessions)" value={t.sessions} />
          </ul>
        </section>
        <Breakdown title="Website pages opened" rows={a.sitePages} />
        <Breakdown title="Where they tapped through" rows={a.siteFrom} names={ORIGIN_NAME} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Breakdown
          title="Crash reports by phone system"
          rows={a.crashes.bySystem}
          note="Crashes and caught errors together, by phone system and version."
        />
        <Breakdown title="Countries" rows={a.countries} note="From the phone's time zone." />
        <Breakdown title="Languages" rows={a.languages} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className={`${card} lg:col-span-2`}>
          <p className={label}>When people come</p>
          <Columns values={a.weekdays} labels={WEEKDAYS} />
          <Columns
            values={a.hours}
            labels={a.hours.map((_, h) => (h % 3 === 0 ? String(h).padStart(2, "0") : ""))}
          />
        </section>
        <Breakdown
          title="How often they come back"
          rows={a.loyalty}
          note="People by the number of days they used the app in this period."
          keepOrder
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Breakdown title="App versions" rows={a.versions} />
        <Breakdown
          title="Phones"
          rows={a.platforms}
          names={{ android: "Android", ios: "iPhone" }}
        />
        <Breakdown
          title="SEO Intelligence screen opened from"
          rows={a.showcaseFrom}
          names={ORIGIN_NAME}
        />
      </div>
    </>
  );
}

function FunnelCard({ f }: { f: AppAnalytics["funnel"] }) {
  const steps = [
    { name: "Opened the app", value: f.opened },
    { name: "Ran an audit", value: f.audited },
    { name: "Ran 2 or more, or kept the report", value: f.engaged },
    { name: "Tapped through to SEO Intelligence or the website", value: f.tappedThrough },
  ];
  return (
    <section className={card}>
      <p className={label}>From opening to acting</p>
      <ul className="mt-4 space-y-3">
        {steps.map((s) => (
          <li key={s.name}>
            <div className="flex items-center justify-between gap-4 text-base">
              <span className="min-w-0">{s.name}</span>
              <span className="font-semibold tabular-nums">
                {s.value.toLocaleString("en-US")}
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  {share(s.value, f.opened)}
                </span>
              </span>
            </div>
            <div className="mt-1 h-1.5 bg-foreground/10">
              <div
                className="h-full bg-brand-orange"
                style={{ width: f.opened ? `${(s.value / f.opened) * 100}%` : "0%" }}
              />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted-foreground">
        People in this period. Keeping the report means emailing it, sharing the fix list or saving
        a PDF.
      </p>
    </section>
  );
}

function PerPersonCard({ p }: { p: AppAnalytics["auditsPerPerson"] }) {
  return (
    <Breakdown
      title="Audits per person"
      rows={p.buckets.map((b) => ({ ...b, key: b.key === "1" ? "1 audit" : `${b.key} audits` }))}
      note={
        p.average === null
          ? undefined
          : `Average ${p.average}, median ${p.median ?? 0} audits per person who used the app.`
      }
      keepOrder
    />
  );
}

function RetentionCard({ r, days }: { r: AppAnalytics["retention"]; days: number }) {
  const line = (name: string, x: AppAnalytics["retention"]["day7"]) => (
    <li className="flex items-center justify-between gap-4">
      <span>{name}</span>
      <span className="font-semibold tabular-nums">
        {x.rate === null ? "Not yet" : `${x.rate}%`}
        <span className="ml-2 text-sm font-normal text-muted-foreground">
          {x.returned.toLocaleString("en-US")} of {x.people.toLocaleString("en-US")}
        </span>
      </span>
    </li>
  );
  return (
    <section className={card}>
      <p className={label}>Coming back</p>
      <ul className="mt-4 space-y-2 text-base">
        {line("Back after 7 days", r.day7)}
        {line("Back after 30 days", r.day30)}
      </ul>
      <p className="mt-3 text-sm text-muted-foreground">
        People who first opened the app in a {days} day stretch ending 7 or 30 days ago, and used it
        again that many days or more after their first day.
      </p>
    </section>
  );
}

function SpeedRow({
  name,
  p50,
  p95,
  avg,
}: {
  name: string;
  p50: number | null;
  p95: number | null;
  avg: number | null;
}) {
  const cell = (v: number | null) => (v === null ? "None" : v.toLocaleString("en-US"));
  return (
    <tr>
      <td className="py-1">{name}</td>
      <td className="py-1 text-right font-semibold">{cell(p50)}</td>
      <td className="py-1 text-right font-semibold">{cell(p95)}</td>
      <td className="py-1 text-right">{cell(avg)}</td>
    </tr>
  );
}

export function Stat({ name, value, before }: { name: string; value: number; before: number }) {
  const diff = before > 0 ? Math.round(((value - before) / before) * 100) : null;
  return (
    <div className="border-foreground/15 p-5 odd:border-r md:border-r md:last:border-r-0 [&:nth-child(-n+2)]:border-b md:[&:nth-child(-n+2)]:border-b-0">
      <p className="t-label text-muted-foreground">{name}</p>
      <p className="t-number mt-2">{value.toLocaleString("en-US")}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        {diff === null
          ? `${before} the period before`
          : `${diff > 0 ? "+" : ""}${diff}% on the period before`}
      </p>
    </div>
  );
}

function Fact({ name, value, unit }: { name: string; value: number; unit?: string }) {
  return (
    <li className="flex items-center justify-between gap-4">
      <span>{name}</span>
      <span className="font-semibold tabular-nums">
        {value.toLocaleString("en-US")}
        {unit ? (
          <span className="ml-1 text-sm font-normal text-muted-foreground">{unit}</span>
        ) : null}
      </span>
    </li>
  );
}

function CrashRow({ g }: { g: CrashGroup }) {
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 font-semibold">
          {g.name}
          {g.message ? <span className="font-normal">: {g.message}</span> : null}
        </p>
        <p className="text-sm tabular-nums text-muted-foreground">
          {g.count.toLocaleString("en-US")} times, {g.people.toLocaleString("en-US")}{" "}
          {g.people === 1 ? "person" : "people"}
        </p>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {CRASH_KIND_NAME[g.kind] ?? g.kind}
        {g.screen ? `, on ${SCREEN_NAME[g.screen] ?? g.screen}` : ""}
        {g.versions.length ? `, app ${g.versions.join(", ")}` : ""}
        {g.lastSeen ? `, last ${g.lastSeen} UTC` : ""}
      </p>
      {g.stack ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold">Where in the code</summary>
          <pre className="mt-2 overflow-x-auto whitespace-pre bg-foreground/5 p-3 text-xs leading-5">
            {g.stack}
          </pre>
        </details>
      ) : null}
    </li>
  );
}

export function Breakdown({
  title,
  rows,
  names,
  note,
  keepOrder,
}: {
  title: string;
  rows: Array<{ key: string; value: number }>;
  names?: Record<string, string> | undefined;
  note?: string | undefined;
  keepOrder?: boolean | undefined;
}) {
  const list = (keepOrder ? rows : rows.slice(0, 8)).filter((r) => keepOrder || r.value > 0);
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  const max = Math.max(1, ...list.map((r) => r.value));
  return (
    <section className={card}>
      <p className={label}>{title}</p>
      {total === 0 ? (
        <p className="t-body mt-4 text-muted-foreground">None in this period.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {list.map((r) => (
            <li key={r.key}>
              <div className="flex items-center justify-between gap-4 text-base">
                <span className="min-w-0 truncate">{names?.[r.key] ?? r.key}</span>
                <span className="font-semibold tabular-nums">
                  {r.value.toLocaleString("en-US")}
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    {Math.round((r.value / total) * 100)}%
                  </span>
                </span>
              </div>
              <div className="mt-1 h-1.5 bg-foreground/10">
                <div
                  className="h-full bg-brand-orange"
                  style={{ width: `${(r.value / max) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {note && total > 0 && <p className="mt-4 text-sm text-muted-foreground">{note}</p>}
    </section>
  );
}

function Daily({ days }: { days: AppAnalytics["daily"] }) {
  const max = Math.max(1, ...days.map((d) => d.users));
  return (
    <>
      <div className="mt-5 flex h-36 items-end gap-px" role="img" aria-label="People a day">
        {days.map((d) => {
          const back = Math.max(0, d.users - d.newUsers);
          return (
            <div
              key={d.day}
              title={`${fmtDate(d.day)}: ${d.users} people, ${d.newUsers} new, ${d.audits} audits`}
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

export function Columns({ values, labels }: { values: number[]; labels: string[] }) {
  const max = Math.max(1, ...values);
  return (
    <div className="mt-5">
      <div className="flex h-24 items-end gap-1">
        {values.map((v, i) => (
          <div
            key={i}
            title={`${v} visit${v === 1 ? "" : "s"}`}
            className={v ? "flex-1 bg-brand-orange" : "flex-1 bg-foreground/10"}
            style={{ height: `${Math.max(3, (v / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="mt-1 flex gap-1 text-xs text-muted-foreground">
        {labels.map((l, i) => (
          <span key={i} className="flex-1 text-center">
            {l}
          </span>
        ))}
      </div>
    </div>
  );
}
