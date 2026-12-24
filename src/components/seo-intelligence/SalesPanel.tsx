// Sales by channel (9 December 2026): where the business's leads and revenue
// come from over the last 12 months, search against ads in money, and AI's
// share told honestly. The answer to "should we invest in SEO or keep paying
// for ads?" in the owner's own numbers.
import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { getSales, saveSalesValues } from "../../lib/sales-api";
import { updateAnalytics } from "../../lib/analytics-api";
import type { SalesState } from "../../lib/server/sales.server";
import {
  CHANNELS,
  SEARCH_KEYS,
  shares,
  type ChannelKey,
  type ChannelReport,
} from "../../lib/channels";
import { fmtDate, fmtMonth, fmtNum } from "../../lib/format";
import {
  Callout,
  ErrorMessage,
  InfoHint,
  MethodNotes,
  StatTiles,
  Steps,
  calloutAction,
} from "./Patterns";
import type { Tracking } from "../../lib/lead-worth";
import { Experimental } from "./Experimental";
import { useIsOwner } from "./plan-context";

const card = "border border-foreground/15 bg-card p-6 md:p-10";
const label = "t-label text-brand-orange";
const primary =
  "inline-flex min-h-11 items-center justify-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";

// Colour follows the channel, never its rank (validated categorical set).
const COLOR: Record<ChannelKey, string> = {
  google: "#f47230",
  bing: "#008a17",
  ai: "#257de0",
  paid: "#6a4ce2",
  direct: "#f2a600",
  referral: "#00b894",
  social: "#ee7fac",
  email: "#ec4647",
  other_search: "#9c9c9c",
  other: "#9c9c9c",
};
const NAME = Object.fromEntries(CHANNELS.map((c) => [c.key, c.label])) as Record<
  ChannelKey,
  string
>;
const usd = (n: number) => `$${fmtNum(Math.round(n))}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const month = (m: string) => fmtMonth(`${m}-01T00:00:00Z`);
/** December 2025: in sentences, where "Dec 25" reads like a date. */
const longMonth = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** Sample numbers for plans without the feature, so the tab shows what it does. */
function sample(): ChannelReport {
  const months = Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(2026, i, 1)).toISOString().slice(0, 7),
  );
  const series = (base: number, growth: number) =>
    months.map((_, i) => {
      const leads = Math.round(base * (1 + growth * i));
      return { sessions: leads * 30, leads, revenue: 0 };
    });
  const mk = (key: ChannelKey, base: number, growth: number) => {
    const list = series(base, growth);
    return {
      key,
      months: list,
      total: list.reduce(
        (t, m) => ({ sessions: t.sessions + m.sessions, leads: t.leads + m.leads, revenue: 0 }),
        { sessions: 0, leads: 0, revenue: 0 },
      ),
    };
  };
  return {
    months,
    byChannel: [
      mk("google", 40, 0.06),
      mk("bing", 4, 0.05),
      mk("ai", 2, 0.15),
      mk("paid", 18, 0),
      mk("direct", 14, 0.02),
    ],
    adCost: null,
  };
}

function Donut({ list, by }: { list: ReturnType<typeof shares>; by: "leads" | "revenue" }) {
  const r = 70;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <svg
      viewBox="0 0 200 200"
      className="h-56 w-56 shrink-0"
      role="img"
      aria-label={`Share of ${by} by channel`}
    >
      <circle
        cx="100"
        cy="100"
        r={r}
        fill="none"
        stroke="var(--color-border, #e5e5e5)"
        strokeWidth="28"
      />
      {list.map((s) => {
        const len = Math.max(0, s.share * c - (list.length > 1 ? 2 : 0));
        const el = (
          <circle
            key={s.key}
            cx="100"
            cy="100"
            r={r}
            fill="none"
            stroke={COLOR[s.key]}
            strokeWidth="28"
            strokeDasharray={`${len} ${c - len}`}
            strokeDashoffset={-offset}
            transform="rotate(-90 100 100)"
          >
            <title>{`${NAME[s.key]}: ${by === "revenue" ? usd(s.value) : fmtNum(s.value)} (${pct(s.share)})`}</title>
          </circle>
        );
        offset += s.share * c;
        return el;
      })}
    </svg>
  );
}

function Trend({ report }: { report: ChannelReport }) {
  // The largest channels by leads, the rest folded into Other, colour by channel.
  const ranked = [...report.byChannel].sort((a, b) => b.total.leads - a.total.leads);
  const shown = ranked.slice(0, 6).filter((c) => c.total.leads > 0);
  const rest = ranked.slice(6);
  const series = [
    ...shown.map((c) => ({
      key: c.key,
      label: NAME[c.key],
      color: COLOR[c.key],
      values: c.months.map((m) => m.leads),
    })),
    ...(rest.some((c) => c.total.leads > 0)
      ? [
          {
            key: "rest" as const,
            label: "Everything else",
            color: "#9c9c9c",
            values: report.months.map((_, i) => rest.reduce((n, c) => n + c.months[i]!.leads, 0)),
          },
        ]
      : []),
  ];
  const totals = report.months.map((_, i) => series.reduce((n, s) => n + s.values[i]!, 0));
  const max = Math.max(1, ...totals);
  const w = 720;
  const h = 220;
  const bw = w / report.months.length;
  return (
    <div>
      <svg
        viewBox={`0 0 ${w} ${h + 24}`}
        className="w-full"
        role="img"
        aria-label="Leads by channel each month"
      >
        <line x1="0" x2={w} y1={h} y2={h} stroke="#cfcfcf" />
        {report.months.map((m, i) => {
          let y = h;
          return (
            <g key={m}>
              {series.map((s) => {
                const v = s.values[i]!;
                if (!v) return null;
                const hh = (v / max) * (h - 8);
                y -= hh;
                return (
                  <rect
                    key={s.key}
                    x={i * bw + bw * 0.18}
                    width={bw * 0.64}
                    y={y + 1}
                    height={Math.max(0, hh - 2)}
                    fill={s.color}
                    rx={2}
                  >
                    <title>{`${month(m)}, ${s.label}: ${fmtNum(v)} leads`}</title>
                  </rect>
                );
              })}
              <text
                x={i * bw + bw / 2}
                y={h + 16}
                textAnchor="middle"
                fontSize="12"
                fill="currentColor"
                opacity="0.7"
              >
                {month(m)}
              </text>
            </g>
          );
        })}
      </svg>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span
              aria-hidden
              className="inline-block h-3 w-3 rounded-sm"
              style={{ backgroundColor: s.color }}
            />
            {s.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Values({ state, onSaved }: { state: SalesState; onSaved: () => void }) {
  const [spend, setSpend] = useState(state.values.seoSpend?.toString() ?? "");
  const [lead, setLead] = useState(state.values.leadValue?.toString() ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await saveSalesValues({ data: { seoSpend: spend, leadValue: lead } }).catch(() => ({
      ok: false as const,
      error: "These could not be saved. Try again.",
    }));
    setBusy(false);
    if (r.ok) onSaved();
    else setError(r.error);
  };
  const input =
    "mt-2 w-full border border-foreground/25 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange";
  return (
    <form
      onSubmit={submit}
      className="mt-6 grid max-w-3xl gap-4 border border-foreground/15 bg-background p-5 md:grid-cols-2"
    >
      <div>
        <label htmlFor="seo-spend" className="block text-sm font-semibold">
          What you spend on SEO a month (USD)
        </label>
        <input
          id="seo-spend"
          inputMode="decimal"
          value={spend}
          onChange={(e) => setSpend(e.target.value)}
          placeholder="1000"
          className={input}
        />
      </div>
      <div>
        <label htmlFor="lead-value" className="block text-sm font-semibold">
          What one lead is worth to you (USD)
        </label>
        <input
          id="lead-value"
          inputMode="decimal"
          value={lead}
          onChange={(e) => setLead(e.target.value)}
          placeholder="50"
          className={input}
        />
      </div>
      <p className="text-sm text-muted-foreground md:col-span-2">
        Both are optional and stay private to your account. With them, leads turn into dollars and
        cost per lead. Leave a box empty to remove it.
      </p>
      {error && (
        <div className="md:col-span-2">
          <ErrorMessage>{error}</ErrorMessage>
        </div>
      )}
      <div className="md:col-span-2">
        <button type="submit" disabled={busy} className={primary}>
          {busy && <Loader2 size={15} className="animate-spin" />} Save
        </button>
      </div>
    </form>
  );
}

function Report({
  state,
  report,
  preview,
  onSaved,
}: {
  state: SalesState;
  report: ChannelReport;
  preview: boolean;
  onSaved: () => void;
}) {
  const owner = useIsOwner();
  const hasRevenue = report.byChannel.some((c) => c.total.revenue > 0);
  // Search revenue over the last 3 months: the same window the money tiles use.
  const searchRevenue = report.byChannel
    .filter((c) => (SEARCH_KEYS as string[]).includes(c.key))
    .reduce((n, c) => n + c.months.slice(-3).reduce((t, x) => t + x.revenue, 0), 0);
  // Lead figures are only shown in money when tracking records real leads.
  const leadsTrusted =
    !state.tracking || state.tracking.status === "ok" || state.tracking.status === "few_visits";
  const [by, setBy] = useState<"leads" | "revenue">(hasRevenue ? "revenue" : "leads");
  const list = shares(report, by);
  const total = list.reduce((n, s) => n + s.value, 0);
  const search = list.filter((s) => SEARCH_KEYS.includes(s.key)).reduce((n, s) => n + s.share, 0);
  const ai = list.find((s) => s.key === "ai")?.share ?? 0;
  const m = state.money;
  const first = report.months[0]!;
  const last = report.months.at(-1)!;
  if (!total)
    return (
      <Callout
        kind="note"
        className="mt-6"
        title="No leads or sales recorded in Google Analytics yet"
      >
        Mark the actions that matter as key events in Google Analytics (a form sent, a call booked,
        a purchase). Each visit with a key event counts as a lead here.
      </Callout>
    );
  return (
    <>
      <div className="mt-8 flex flex-col gap-8 lg:flex-row lg:items-center">
        <Donut list={list} by={by} />
        <div className="min-w-0 flex-1">
          <p className="t-number">
            Search brought {pct(search)} of your {by === "revenue" ? "revenue" : "leads"} from{" "}
            {longMonth(first)} to {longMonth(last)}
            {ai > 0 ? `; AI assistants ${pct(ai)}.` : "."}
          </p>
          {hasRevenue && (
            <div className="mt-4 flex gap-2" role="group" aria-label="Show share of">
              {(["revenue", "leads"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  aria-pressed={by === o}
                  onClick={() => setBy(o)}
                  className={`min-h-11 border px-3 py-1.5 text-sm ${by === o ? "border-brand-orange bg-brand-orange/10 font-semibold" : "border-foreground/15"}`}
                >
                  {o === "revenue" ? "Revenue" : "Leads"}
                </button>
              ))}
            </div>
          )}
          <ul className="mt-4 space-y-1 text-base">
            {list.map((s) => (
              <li
                key={s.key}
                className="flex items-center justify-between gap-4 border-b border-foreground/10 py-1.5"
              >
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className="inline-block h-3 w-3 rounded-sm"
                    style={{ backgroundColor: COLOR[s.key] }}
                  />
                  {NAME[s.key]}
                </span>
                <span className="tabular-nums">
                  {by === "revenue" ? usd(s.value) : fmtNum(s.value)}{" "}
                  <span className="text-muted-foreground">({pct(s.share)})</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-10 overflow-x-auto border border-foreground/15">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="t-label bg-background text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Channel, last 12 months</th>
              <th className="px-4 py-3 text-right">Visits</th>
              <th className="px-4 py-3 text-right">Leads</th>
              <th className="px-4 py-3 text-right">Conversion rate</th>
              {hasRevenue && <th className="px-4 py-3 text-right">Revenue</th>}
            </tr>
          </thead>
          <tbody>
            {[...report.byChannel]
              .sort((a, b) => b.total.leads - a.total.leads || b.total.sessions - a.total.sessions)
              .map((c) => (
                <tr key={c.key} className="border-t border-foreground/10">
                  <td className="px-4 py-2">{NAME[c.key]}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{fmtNum(c.total.sessions)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{fmtNum(c.total.leads)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {c.total.sessions
                      ? `${((c.total.leads / c.total.sessions) * 100).toFixed(1)}%`
                      : "None"}
                  </td>
                  {hasRevenue && (
                    <td className="px-4 py-2 text-right tabular-nums">{usd(c.total.revenue)}</td>
                  )}
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      <h3 className="t-section mt-10">Leads by channel, month by month</h3>
      <p className="mt-2 text-base text-muted-foreground">
        Search leads keep coming and build on each other; paid leads stop the month the spend stops.
      </p>
      <div className="mt-4">
        <Trend report={report} />
      </div>

      {m && !preview && (
        <>
          <h3 className="t-section mt-10 flex flex-wrap items-center gap-3">
            Search against ads, in money <Experimental />
          </h3>
          {!leadsTrusted && (
            <p className="mt-2 text-sm text-muted-foreground">
              Lead figures wait until tracking is fixed, so they cannot overstate what search earns.
            </p>
          )}
          <StatTiles
            className="mt-4"
            items={[
              {
                label: "Your search clicks, bought as ads",
                value:
                  m.adEquivalent !== null ? `${usd(m.adEquivalent)} a month` : "Not priced yet",
                sub:
                  m.adEquivalent !== null && state.adBasis
                    ? `${fmtNum(state.adBasis.clicks)} non brand clicks a month at Google Ads prices`
                    : "Choose a country in the Visibility Gap to price it",
              },
              {
                label: "Leads a month, last 3 months",
                value: leadsTrusted
                  ? `${fmtNum(Math.round(m.searchLeads))} from search`
                  : "Fix tracking first",
                sub: leadsTrusted
                  ? `${fmtNum(Math.round(m.paidLeads))} from paid ads`
                  : "See the fix at the top",
              },
              {
                label: "Cost of one lead",
                value: !leadsTrusted
                  ? "Fix tracking first"
                  : m.searchCostPerLead !== null
                    ? `${usd(m.searchCostPerLead)} from search`
                    : "Add your SEO spend",
                sub:
                  m.paidCostPerLead !== null
                    ? `${usd(m.paidCostPerLead)} from paid ads`
                    : "Paid cost shows when Google Ads is linked to Analytics",
              },
              {
                label: "Search leads are worth",
                value:
                  searchRevenue > 0
                    ? `${usd(m.searchValue ?? 0)} a month`
                    : !leadsTrusted
                      ? "Fix tracking first"
                      : m.searchValue !== null
                        ? `${usd(m.searchValue)} a month`
                        : "Add a lead value",
                sub:
                  searchRevenue > 0
                    ? "From revenue in Google Analytics, last 3 months"
                    : "Leads times your lead value",
              },
            ]}
          />
          {owner && <Values state={state} onSaved={onSaved} />}
        </>
      )}

      <Callout kind="note" className="mt-10" title="AI's share is larger than any report can show">
        Many visits from AI assistants arrive with no record of where they came from, so Google
        Analytics files them under Direct. People also hear about a business in an AI answer and
        then search its name. Both count elsewhere here, so read the AI share as the least it is.
      </Callout>
      {state.brand && (
        <div className="mt-6">
          <h3 className="t-section flex items-center gap-1">
            Searches for your name, month by month
            <InfoHint label="searches for your name">
              Google clicks on searches that include your brand. A steady rise often means more
              people heard about you elsewhere, in AI answers among other places.
            </InfoHint>
          </h3>
          <svg
            viewBox="0 0 720 120"
            className="mt-3 w-full"
            role="img"
            aria-label="Brand search clicks by month"
          >
            {state.brand.clicks.map((v, i, all) => {
              const max = Math.max(1, ...all);
              const bw = 720 / all.length;
              const hh = (v / max) * 96;
              return (
                <g key={state.brand!.months[i]}>
                  <rect
                    x={i * bw + bw * 0.2}
                    width={bw * 0.6}
                    y={100 - hh}
                    height={hh}
                    fill="#257de0"
                    rx={2}
                  >
                    <title>{`${month(state.brand!.months[i]!)}: ${fmtNum(v)} clicks`}</title>
                  </rect>
                  <text
                    x={i * bw + bw / 2}
                    y={116}
                    textAnchor="middle"
                    fontSize="12"
                    fill="currentColor"
                    opacity="0.7"
                  >
                    {month(state.brand!.months[i]!)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </>
  );
}

export function SalesPanel({
  onUpgrade,
  onConnect,
}: {
  onUpgrade: () => void;
  onConnect: () => void;
}) {
  const [state, setState] = useState<SalesState | null | undefined>(undefined);
  const [updating, setUpdating] = useState(false);
  const load = () =>
    getSales()
      .then((s) => setState(s))
      .catch(() => setState(null));
  useEffect(() => {
    void load();
  }, []);
  if (state === undefined)
    return (
      <section className={`mt-10 ${card}`}>
        <p className="flex items-center gap-2 text-base text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Loading sales by channel
        </p>
      </section>
    );
  if (!state) return null;
  const update = async () => {
    setUpdating(true);
    await updateAnalytics().catch(() => undefined);
    setUpdating(false);
    void load();
  };

  return (
    <section className={`mt-10 ${card}`}>
      <p className={label}>Sales by channel</p>
      <h2 className="t-page mt-4">Where your leads and sales come from</h2>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        Visibility only matters if it turns into business. This is every channel&rsquo;s share of
        your leads and sales over the last 12 months, from Google Analytics, so you can see what
        search earns next to ads, AI assistants and everything else.
      </p>

      {!state.available ? (
        <>
          <Callout
            kind="insight"
            className="mt-6"
            title="Sample numbers: see your own on Pro"
            action={
              <button type="button" onClick={onUpgrade} className={calloutAction}>
                See plans
              </button>
            }
          >
            Pro shows your real leads and revenue by channel, what your search clicks would cost as
            ads, and the cost of one lead from search against paid ads.
          </Callout>
          <div className="pointer-events-none select-none opacity-60" aria-hidden>
            <Report state={state} report={sample()} preview onSaved={() => undefined} />
          </div>
        </>
      ) : state.analytics === "none" ? (
        <Callout
          kind="note"
          className="mt-6"
          title="Connect Google Analytics to see where sales come from"
          action={
            <button type="button" onClick={onConnect} className={calloutAction}>
              Connect Google Analytics
            </button>
          }
        >
          Search Console shows clicks; Google Analytics shows what those visits did. Connecting it
          takes a minute and is read only.
        </Callout>
      ) : state.analytics === "no_channels" || !state.channels ? (
        <Callout
          kind="note"
          className="mt-6"
          title="One more Analytics update and this fills in"
          action={
            <button
              type="button"
              onClick={() => void update()}
              disabled={updating}
              className={calloutAction}
            >
              {updating ? "Updating" : "Update Analytics now"}
            </button>
          }
        >
          Your last Analytics read came before sales by channel existed. Update it now, or it
          updates on its own within a week.
        </Callout>
      ) : (
        <>
          {state.tracking && <TrackingCheck tracking={state.tracking} />}
          <Report
            state={state}
            report={state.channels}
            preview={false}
            onSaved={() => void load()}
          />
        </>
      )}

      <MethodNotes
        items={[
          "A lead is a visit with at least one key event in Google Analytics, counted once a visit.",
          "Channels come from Google Analytics. AI assistants are recognised by where the visit came from, and search is split by engine.",
          "Search clicks bought as ads uses Google Ads prices for your top 100 non brand searches, and your typical price for any without one.",
          "Months are full calendar months; the current month shows once it ends.",
        ]}
      />
    </section>
  );
}

/** Key events as a short readable list. */
function eventNames(names: string[]): string {
  const shown = names.slice(0, 4).join(", ");
  return names.length > 4 ? `${shown} and ${names.length - 4} more` : shown;
}

const OPEN_EVENTS = [
  "Open Google Analytics for this site.",
  <>
    Go to <strong>Admin</strong>, then <strong>Data display</strong>, then <strong>Events</strong>,
    and open the <strong>Key events</strong> tab. A filled star means it counts as a lead; click the
    star to switch it off or on.
  </>,
];

/**
 * Is Analytics recording leads and sales at all? Without it every lead number
 * here reads zero and search looks worthless, so a problem shows first, with the fix.
 */
function TrackingCheck({ tracking }: { tracking: Tracking }) {
  if (tracking.status === "ok")
    return (
      <p className="t-body mt-6 text-muted-foreground">
        <strong className="text-foreground">Tracking is set up.</strong> Leads are visits that
        trigger {tracking.names.length ? eventNames(tracking.names) : "one of your key events"}
        {tracking.revenue ? ", and purchases record revenue" : ""}.
      </p>
    );
  if (tracking.status === "revenue_only")
    return (
      <p className="t-body mt-6 text-muted-foreground">
        <strong className="text-foreground">Sales are recorded, leads are not.</strong> Revenue
        shows below. To count enquiries and sign ups as leads too, mark those events as key events
        in Google Analytics (Admin, then Data display, then Events: click the star next to each).
      </p>
    );
  if (tracking.status === "no_key_events")
    return (
      <Callout
        kind="fix"
        className="mt-6"
        title="Analytics is not recording leads or sales"
        details={
          <Steps
            items={[
              ...OPEN_EVENTS,
              "Mark the events that mean a lead or a sale as key events: a form sent, an enquiry, a sign up or a purchase.",
              <>
                No event for your contact form yet? Go to <strong>Admin</strong>, then{" "}
                <strong>Data collection and modification</strong>, then{" "}
                <strong>Data streams</strong>, choose your site, open{" "}
                <strong>Enhanced measurement</strong> and switch on{" "}
                <strong>Form interactions</strong>. Then mark <strong>form_submit</strong> as a key
                event.
              </>,
              "Come back tomorrow and click Update Analytics now. New key events count from the day you mark them.",
            ]}
          />
        }
      >
        This property has no key events and no revenue, so every lead figure below reads zero. That
        does not mean search brings no business; it means Analytics is not counting it yet.
      </Callout>
    );
  if (tracking.status === "settling")
    return (
      <Callout kind="note" className="mt-6" title="Key events fixed, older figures still settling">
        In the last 7 days {Math.round(tracking.recentRate * 100)}% of visits from search triggered
        a key event, so your key events now count real leads. The 28 day figures still include the
        days before the change ({Math.round(tracking.rate * 100)}%) and should be right by about{" "}
        {fmtDate(tracking.clearsOn)}. The 12 month table below still counts ordinary visits for
        those earlier months; Analytics does not change past data.
      </Callout>
    );
  if (tracking.status === "suspect") {
    const named = tracking.ordinary.length > 0;
    const recent =
      tracking.recentRate === null
        ? ""
        : ` In the last 7 days alone it was ${Math.round(tracking.recentRate * 100)}%.`;
    return (
      <Callout
        kind="fix"
        className="mt-6"
        title={
          named
            ? "Your key events count ordinary visits as leads"
            : "One of your key events fires more often than real leads"
        }
        details={
          <Steps
            items={[
              ...OPEN_EVENTS,
              named ? (
                <>
                  Switch off the key events that fire on ordinary visits:{" "}
                  <strong>{eventNames(tracking.ordinary)}</strong>.
                  <span className="block text-muted-foreground">
                    All yours now:{" "}
                    <strong className="text-foreground">{eventNames(tracking.names)}</strong>
                  </span>
                </>
              ) : (
                <>
                  Check each key event against what it should mean. A custom event such as a form
                  event often fires when a form is shown or started, not only when it is sent. Keep
                  only the event that fires when an enquiry is actually sent (for example a thank
                  you page or form_submit) and switch the others off.
                  <span className="block text-muted-foreground">
                    Yours now:{" "}
                    <strong className="text-foreground">{eventNames(tracking.names)}</strong>
                  </span>
                </>
              ),
              "Come back tomorrow and click Update Analytics now. Analytics counts changes from that day on, so the figures settle over the next 28 days.",
            ]}
          />
        }
      >
        {Math.round(tracking.rate * 100)}% of visits from search trigger a key event over the last
        28 days.{recent}{" "}
        {named
          ? "At least one key event fires on ordinary visits (a page view or a scroll)."
          : "None of your key events is a page view or a scroll, so one of them fires on most visits."}{" "}
        Lead figures below are too high until that is fixed.
      </Callout>
    );
  }
  return (
    <Callout kind="note" className="mt-6" title="Tracking is set up, with few visits so far">
      Analytics shows {tracking.sessions} visits from search in the last 28 days. Lead figures below
      are real, but rates and estimates need more visits to be reliable.
    </Callout>
  );
}
