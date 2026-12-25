import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, Loader2, Search, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import logoAsset from "../assets/forgexd-logo-cropped.png";
import { getAdminOverview, getAdminUser, getAdminUsers, removeAdminUser } from "../lib/admin-api";
import type { LastCheck, SiteChecks } from "../lib/last-check";
import type {
  AdminOverview,
  AdminSort,
  AdminUserDetail,
  AdminUserRow,
} from "../lib/server/admin.server";
import { SpendCard } from "../components/seo-intelligence/SpendCard";
import { AppAnalyticsTab } from "../components/admin/AppAnalyticsTab";
import { UsageTab } from "../components/admin/UsageTab";
import { FeedbackTab } from "../components/admin/FeedbackTab";
import { ACTION_NAME, DEVICE_NAME, TAB_NAME } from "../lib/activity";
import { fmtDate } from "../lib/format";

// The owner's admin (Ndumiso, 7 December 2026): how many people use the
// platform, what each account costs, and removing an account, without code.
// Only admin emails see anything here. Never indexed.
export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Admin | ForgeXD SEO Intelligence" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  loader: () => getAdminOverview(),
  component: AdminPage,
});

const card = "border border-foreground/15 bg-card p-6 md:p-8";
const label = "text-xs font-bold uppercase text-brand-orange";
const usd = (n: number) => `$${n < 100 ? n.toFixed(2) : Math.round(n).toLocaleString("en-US")}`;
const PLAN_NAME: Record<string, string> = {
  free: "Free",
  starter: "Starter",
  pro: "Pro",
  agency: "Agency",
  enterprise: "Enterprise",
};

function ago(iso: string | null): string {
  if (!iso) return "Never";
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 31) return `${days} days ago`;
  return fmtDate(iso);
}

function AdminPage() {
  const overview = Route.useLoaderData();
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-foreground/10 bg-brand-ink text-primary-foreground">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-6 px-5 py-4 md:px-10">
          <Link to="/admin" className="flex items-center gap-4">
            <img src={logoAsset} alt="ForgeXD" width={120} height={50} className="h-8 w-auto" />
            <span className="border-l border-primary-foreground/25 pl-4 font-display text-lg">
              Admin
            </span>
          </Link>
          <a
            href="/app"
            className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold hover:text-brand-orange"
          >
            <ArrowLeft size={16} /> Back to the app
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-5 py-10 md:px-10">
        {overview ? <AdminTabs overview={overview} /> : <NotAllowed />}
      </main>
    </div>
  );
}

const TABS = [
  { id: "accounts", name: "SEO Intelligence" },
  { id: "app", name: "SEO Audit app" },
  { id: "feedback", name: "Feedback" },
] as const;

// SEO Intelligence is the platform's accounts (tab renamed from Accounts on
// 14 December 2026); SEO Audit app is the phone app's usage. A link to
// /admin#app opens the app tab. Since 17 December 2026 SEO Intelligence has two
// views, Accounts and Usage (/admin#usage), so the platform's usage never mixes
// with the app's. Feedback (/admin#feedback, 18 December 2026) lists what people
// send from the feedback buttons in SEO Intelligence and the free audit.
const VIEWS = [
  { id: "accounts", name: "Accounts" },
  { id: "usage", name: "Usage" },
] as const;

function AdminTabs({ overview }: { overview: AdminOverview }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("accounts");
  const [view, setView] = useState<(typeof VIEWS)[number]["id"]>("accounts");
  const [openUser, setOpenUser] = useState<number | null>(null);
  useEffect(() => {
    if (window.location.hash === "#app") setTab("app");
    if (window.location.hash === "#feedback") setTab("feedback");
    if (window.location.hash === "#usage") setView("usage");
  }, []);
  return (
    <>
      <div
        role="tablist"
        aria-label="Admin sections"
        className="mb-8 flex gap-2 border-b border-foreground/15"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              history.replaceState(
                null,
                "",
                t.id === "accounts" ? window.location.pathname : `#${t.id}`,
              );
            }}
            className={`-mb-px min-h-11 border-b-2 px-4 text-sm font-semibold ${
              tab === t.id
                ? "border-brand-orange text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.name}
          </button>
        ))}
      </div>
      {tab === "app" ? (
        <AppAnalyticsTab />
      ) : tab === "feedback" ? (
        <FeedbackTab onOpenUser={setOpenUser} />
      ) : (
        <>
          <div role="tablist" aria-label="SEO Intelligence views" className="mb-8 flex gap-2">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={view === v.id}
                onClick={() => {
                  setView(v.id);
                  history.replaceState(
                    null,
                    "",
                    v.id === "usage" ? "#usage" : window.location.pathname,
                  );
                }}
                className={`min-h-11 border px-4 text-sm font-semibold ${
                  view === v.id
                    ? "border-foreground bg-foreground text-background"
                    : "border-foreground/20 text-muted-foreground hover:text-foreground"
                }`}
              >
                {v.name}
              </button>
            ))}
          </div>
          {view === "usage" ? <UsageTab onOpenUser={setOpenUser} /> : <Admin overview={overview} />}
        </>
      )}
      {openUser !== null && (
        <UserDetail
          id={openUser}
          onClose={() => setOpenUser(null)}
          onRemoved={() => setOpenUser(null)}
        />
      )}
    </>
  );
}

function NotAllowed() {
  return (
    <div className="mx-auto max-w-xl py-16">
      <p className={label}>Admin</p>
      <h1 className="t-page mt-3">This page is for the site owner</h1>
      <p className="mt-4 text-lg leading-8 text-muted-foreground">
        Sign in with an admin account to see it. If you are the owner and see this, sign in to SEO
        Intelligence first, then come back.
      </p>
      <a
        href="/app"
        className="mt-6 inline-flex min-h-11 items-center bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-foreground"
      >
        Go to SEO Intelligence
      </a>
    </div>
  );
}

function Admin({ overview: o }: { overview: AdminOverview }) {
  return (
    <>
      <p className={label}>Admin</p>
      <h1 className="t-page mt-2">
        {o.users.total.toLocaleString("en-US")} account{o.users.total === 1 ? "" : "s"}
      </h1>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        {o.users.new7} new this week, {o.users.new30} in the last 30 days. {o.users.active7} used
        the app this week.
      </p>

      <div className="mt-8 grid grid-cols-2 border border-foreground/15 bg-card md:grid-cols-4">
        <Stat name="Paying subscribers" value={String(o.paying.subscribers)} />
        <Stat
          name="Monthly revenue"
          value={usd(o.paying.mrrUsd)}
          note="Estimated from plan prices"
        />
        <Stat name="Active, last 30 days" value={String(o.users.active30)} />
        <Stat
          name="Costs this month"
          value={usd(o.cost.dataMonthUsd + o.cost.aiMonthUsd)}
          note={`Data ${usd(o.cost.dataMonthUsd)} · AI ${usd(o.cost.aiMonthUsd)}`}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <section className={`${card} lg:col-span-2`}>
          <p className={label}>Sign ups, last 30 days</p>
          <Signups days={o.signups} />
        </section>
        <section className={card}>
          <p className={label}>Accounts by plan</p>
          <ul className="mt-4 space-y-2">
            {o.plans.map((p) => (
              <li key={p.plan} className="flex items-center justify-between gap-4 text-base">
                <span>{PLAN_NAME[p.plan] ?? p.plan}</span>
                <span className="font-semibold tabular-nums">{p.users}</span>
              </li>
            ))}
          </ul>
          <p className="t-body mt-4 border-t border-foreground/10 pt-4 text-muted-foreground">
            {o.connected.searchConsole} connected Search Console, {o.connected.analytics} Google
            Analytics, {o.connected.sites} sites in total.
            {o.paying.cancelling > 0 && ` ${o.paying.cancelling} subscription(s) set to cancel.`}
            {o.paying.test > 0 && ` ${o.paying.test} test subscription(s) not counted.`}
          </p>
        </section>
      </div>

      <SystemStatus o={o} />
      <GoogleChecks sites={o.googleChecks} />
      <Users />
      <SpendCard />
    </>
  );
}

function SystemStatus({ o }: { o: AdminOverview }) {
  const paused = o.dataHealth.pausedUntil;
  const money = /payment|balance|fund|limit|402|40200|40210|insufficient/i.test(
    o.dataHealth.lastError ?? "",
  );
  return (
    <section className={`mt-6 ${card}`}>
      <p className={label}>System</p>
      <ul className="mt-4 space-y-3 text-base leading-7">
        <li className={paused || o.dataHealth.balanceLevel === "empty" ? "text-destructive" : ""}>
          <span className="font-semibold">Competitor data: </span>
          {o.dataHealth.balanceLevel === "empty"
            ? "stopped, the data account is out of money."
            : paused
              ? `paused until ${new Date(paused).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })} after repeated failures.`
              : o.dataHealth.failures > 0
                ? `working, ${o.dataHealth.failures} recent failure${o.dataHealth.failures === 1 ? "" : "s"}.`
                : "working."}
          {o.dataHealth.balance !== null && (
            <span className="block text-sm text-muted-foreground">
              Balance: ${Math.max(0, o.dataHealth.balance).toFixed(2)}
              {o.dataHealth.balanceAt ? `, read ${ago(o.dataHealth.balanceAt)}` : ""}.
            </span>
          )}
          {o.dataHealth.lastError && (paused || o.dataHealth.failures > 0) && (
            <span className="block text-sm text-muted-foreground">
              Last error from the provider: {o.dataHealth.lastError}
              {money &&
                ". This looks like the data account's balance or spending limit: top it up or raise the limit in its dashboard."}
            </span>
          )}
        </li>
        {o.skips.length > 0 && (
          <li>
            <span className="font-semibold">Pages users mark as not for search: </span>
            {o.skips
              .map((k) => `${k.pattern} (${k.sites} site${k.sites === 1 ? "" : "s"})`)
              .join(", ")}
            <span className="block text-sm text-muted-foreground">
              A pattern marked on many sites is a candidate for the built-in rules.
            </span>
          </li>
        )}
        <li className={o.backup.offsite ? "" : "text-destructive"}>
          <span className="font-semibold">Backups: </span>
          {o.backup.lastAt ? `last one ${ago(o.backup.lastAt)}` : "none yet"}
          {o.backup.offsite
            ? ", copied offsite."
            : ", kept on this server only. Set up offsite storage so a server failure cannot lose them."}
        </li>
      </ul>
    </section>
  );
}

/** When Google was last checked for each site: red when the weekly checks are behind. */
function GoogleChecks({ sites }: { sites: SiteChecks[] }) {
  const cell = (c: LastCheck | null) =>
    c ? (
      <span className={c.recent < c.of ? "text-destructive" : ""}>
        <span className="font-semibold">{c.at ? fmtDate(c.at) : "Never checked"}</span>
        <span className="block text-sm">
          {c.recent} of {c.of} keywords in the last 8 days{c.recent < c.of ? ", behind" : ""}
        </span>
      </span>
    ) : (
      <span className="text-muted-foreground">No keywords yet</span>
    );
  return (
    <section className={`mt-6 ${card}`}>
      <p className={label}>Last Google check</p>
      <p className="mt-2 text-sm text-muted-foreground">
        Google is checked weekly for each paid site. Red means some keywords are behind.
      </p>
      {sites.length === 0 ? (
        <p className="mt-4 text-base">No sites with keywords to check yet.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-base">
            <thead>
              <tr className="border-b border-foreground/15 text-sm text-muted-foreground">
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Site
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Visibility Gap
                </th>
                <th scope="col" className="py-2 font-semibold">
                  Competitors
                </th>
              </tr>
            </thead>
            <tbody>
              {sites.map((s) => (
                <tr key={s.siteId} className="border-b border-foreground/10 align-top">
                  <th scope="row" className="py-3 pr-4 font-semibold">
                    {s.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                  </th>
                  <td className="py-3 pr-4">{cell(s.gap)}</td>
                  <td className="py-3">{cell(s.competitors)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Stat({ name, value, note }: { name: string; value: string; note?: string }) {
  return (
    <div className="border-foreground/15 p-5 odd:border-r md:border-r md:last:border-r-0 [&:nth-child(-n+2)]:border-b md:[&:nth-child(-n+2)]:border-b-0">
      <p className="t-label text-muted-foreground">{name}</p>
      <p className="t-number mt-2">{value}</p>
      {note && <p className="mt-1 text-sm text-muted-foreground">{note}</p>}
    </div>
  );
}

function Signups({ days }: { days: AdminOverview["signups"] }) {
  const map = new Map(days.map((d) => [d.day, d.users]));
  const list = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10);
    return { day: d, users: map.get(d) ?? 0 };
  });
  const max = Math.max(1, ...list.map((d) => d.users));
  return (
    <>
      <div className="mt-5 flex h-36 items-end gap-1" role="img" aria-label="Sign ups a day">
        {list.map((d) => (
          <div
            key={d.day}
            title={`${fmtDate(d.day)}: ${d.users}`}
            className={d.users ? "flex-1 bg-brand-orange" : "flex-1 bg-foreground/10"}
            style={{ height: `${Math.max(3, (d.users / max) * 100)}%` }}
          />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-sm text-muted-foreground">
        <span>{fmtDate(list[0]!.day)}</span>
        <span>Today</span>
      </div>
    </>
  );
}

function Users() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [plan, setPlan] = useState("");
  const [gsc, setGsc] = useState<"" | "yes" | "no">("");
  const [sort, setSort] = useState<AdminSort>("newest");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{
    users: AdminUserRow[];
    total: number;
    pageSize: number;
  } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    getAdminUsers({ data: { search: query, plan, sort, page, gsc } })
      .then((r) => live && setData(r))
      .catch(() => live && setData(null));
    return () => {
      live = false;
    };
  }, [query, plan, sort, page, gsc, version]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <section className={`mt-6 ${card}`}>
      <p className={label}>Users</p>
      <form
        className="mt-4 flex flex-col gap-3 md:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(0);
          setQuery(search);
        }}
      >
        <label htmlFor="admin-search" className="sr-only">
          Search by email, name or site
        </label>
        <div className="flex flex-1 items-center border border-foreground/20 bg-background">
          <Search size={16} className="ml-3 text-muted-foreground" />
          <input
            id="admin-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by email, name or site"
            className="min-h-11 w-full bg-transparent px-3 text-base outline-none"
          />
        </div>
        <select
          aria-label="Plan"
          value={plan}
          onChange={(e) => {
            setPage(0);
            setPlan(e.target.value);
          }}
          className="min-h-11 border border-foreground/20 bg-background px-3 text-base"
        >
          <option value="">All plans</option>
          {Object.entries(PLAN_NAME).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Search Console"
          value={gsc}
          onChange={(e) => {
            setPage(0);
            setGsc(e.target.value as "" | "yes" | "no");
          }}
          className="min-h-11 border border-foreground/20 bg-background px-3 text-base"
        >
          <option value="">Any Search Console</option>
          <option value="yes">Search Console connected</option>
          <option value="no">Not connected</option>
        </select>
        <select
          aria-label="Sort"
          value={sort}
          onChange={(e) => {
            setPage(0);
            setSort(e.target.value as AdminSort);
          }}
          className="min-h-11 border border-foreground/20 bg-background px-3 text-base"
        >
          <option value="newest">Newest first</option>
          <option value="active">Recently active</option>
          <option value="cost">Highest data cost</option>
        </select>
      </form>

      {!data ? (
        <p className="mt-6 flex items-center gap-2 text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Loading users
        </p>
      ) : data.users.length === 0 ? (
        <p className="mt-6 text-muted-foreground">No accounts match.</p>
      ) : (
        <>
          <p className="mt-4 text-sm text-muted-foreground">
            {data.total.toLocaleString("en-US")} account{data.total === 1 ? "" : "s"}. Tap one for
            details.
          </p>
          <ul className="mt-3 divide-y divide-foreground/10 border-y border-foreground/10">
            {data.users.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  onClick={() => setOpen(u.id)}
                  className="grid w-full gap-1 py-3 text-left hover:bg-background md:grid-cols-[2fr_0.7fr_1fr_1fr_0.8fr] md:items-center md:gap-4"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{u.email}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {u.name ?? "No name"} · {u.sites} site{u.sites === 1 ? "" : "s"}
                      {u.searchConsole ? " · Search Console" : ""}
                    </span>
                  </span>
                  <span className="text-sm">
                    {PLAN_NAME[u.plan] ?? u.plan}
                    {u.subscription && u.subscription !== "active" && (
                      <span className="text-muted-foreground"> ({u.subscription})</span>
                    )}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    Joined {fmtDate(u.createdAt)}
                  </span>
                  <span className="text-sm text-muted-foreground">Seen {ago(u.lastSeenAt)}</span>
                  <span className="text-sm tabular-nums md:text-right">
                    {usd(u.dataMonthUsd)} data
                    {u.aiCreditsMonth > 0 && ` · ${u.aiCreditsMonth} credits`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <div className="mt-4 flex items-center gap-4">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
                className="min-h-11 border border-foreground/25 px-4 text-sm font-semibold disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-sm text-muted-foreground">
                Page {page + 1} of {pages}
              </span>
              <button
                type="button"
                disabled={page + 1 >= pages}
                onClick={() => setPage((p) => p + 1)}
                className="min-h-11 border border-foreground/25 px-4 text-sm font-semibold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
      {open !== null && (
        <UserDetail
          id={open}
          onClose={() => setOpen(null)}
          onRemoved={() => {
            setOpen(null);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </section>
  );
}

const FEATURE: Record<string, string> = {
  serp: "Google results",
  volume: "Search volumes",
  competitors: "Competitor discovery",
  ranked: "Keyword ideas",
  intents: "Search intent",
  backlinks: "Backlinks",
  content: "Mentions and tone",
  reviews: "Reviews",
  ai_answers: "AI answers",
  ai_known: "What AI knows",
  ai_mentions: "AI mentions",
  ask: "Ask about this",
  rewrite: "CTR rewrites",
  brief: "Brief write-ups",
  why_cited: "Why cited",
  review_reply: "Review replies",
};

function UserDetail({
  id,
  onClose,
  onRemoved,
}: {
  id: number;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [d, setD] = useState<AdminUserDetail | null | undefined>(undefined);
  const [confirm, setConfirm] = useState("");
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    getAdminUser({ data: { id } })
      .then(setD)
      .catch(() => setD(null));
  }, [id]);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-brand-ink/50"
      role="dialog"
      aria-modal="true"
      aria-label="Account details"
      onClick={onClose}
    >
      <div
        className="h-full w-full max-w-xl overflow-y-auto bg-background p-6 md:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <p className={label}>Account</p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-m-2 p-2 text-muted-foreground hover:text-foreground"
          >
            <X size={20} />
          </button>
        </div>
        {d === undefined && (
          <p className="mt-6 flex items-center gap-2 text-muted-foreground">
            <Loader2 size={16} className="animate-spin" /> Loading
          </p>
        )}
        {d === null && <p className="mt-6">This account no longer exists.</p>}
        {d && (
          <>
            <h2 className="t-page mt-2 break-all">{d.user.email}</h2>
            <p className="mt-1 text-muted-foreground">
              {d.user.name ?? "No name"} · account {d.user.id}
            </p>
            <dl className="mt-6 grid grid-cols-2 gap-4 text-sm">
              <Fact name="Plan" value={PLAN_NAME[d.user.plan] ?? d.user.plan} />
              <Fact name="Joined" value={fmtDate(d.user.createdAt)} />
              <Fact name="Last seen" value={ago(d.user.lastSeenAt)} />
              <Fact
                name="Subscription"
                value={
                  d.subscription
                    ? `${d.subscription.status}, ${d.subscription.interval}ly${d.subscription.cancelling ? ", cancelling" : ""}${d.subscription.test ? " (test)" : ""}`
                    : "None"
                }
              />
              {d.subscription?.periodEnd && (
                <Fact name="Renews or ends" value={fmtDate(d.subscription.periodEnd)} />
              )}
              <Fact name="Top-up credits left" value={d.topupCredits.toLocaleString("en-US")} />
            </dl>

            <h3 className="mt-8 text-sm font-semibold">Google</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {d.google.searchConsoleSince
                ? `Search Console connected since ${fmtDate(d.google.searchConsoleSince)}.`
                : "Search Console not connected."}{" "}
              {d.google.analyticsSince
                ? `Google Analytics connected ${fmtDate(d.google.analyticsSince)}.`
                : ""}
            </p>

            <h3 className="mt-8 text-sm font-semibold">Sites</h3>
            {d.sites.length ? (
              <ul className="mt-2 space-y-3 text-sm">
                {d.sites.map((s) => (
                  <li key={s.url} className="border-l-2 border-foreground/15 pl-3">
                    <span className="block break-all font-semibold">{s.url}</span>
                    <span className="block text-muted-foreground">
                      {s.property ? `Search Console: ${s.property}` : "No Search Console property"}{" "}
                      · added {fmtDate(s.createdAt)}
                    </span>
                    {s.property && (
                      <span
                        className={`block ${s.empty || !s.firstSyncAt ? "text-destructive" : "text-muted-foreground"}`}
                      >
                        {s.empty
                          ? "Search Console has no data for this property yet."
                          : s.firstSyncAt
                            ? `${s.historyDays.toLocaleString("en-US")} days of history saved · data since ${fmtDate(s.firstSyncAt)} · last update ${ago(s.lastSyncAt)}`
                            : "Waiting for the first data."}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No sites yet.</p>
            )}

            <h3 className="mt-8 text-sm font-semibold">Search Console numbers</h3>
            {d.traffic ? (
              <>
                <p className="mt-1 text-sm text-muted-foreground">
                  The owner let ForgeXD see these on {fmtDate(d.traffic.since)}. Last 28 days, with
                  the 28 days before.
                </p>
                <ul className="mt-2 space-y-2 text-sm">
                  {d.traffic.sites.map((s) => (
                    <li key={s.url} className="border-l-2 border-foreground/15 pl-3">
                      <span className="block break-all font-semibold">{s.url}</span>
                      <span className="block tabular-nums text-muted-foreground">
                        {s.clicks.toLocaleString("en-US")} clicks (before{" "}
                        {s.prevClicks.toLocaleString("en-US")}) ·{" "}
                        {s.impressions.toLocaleString("en-US")} impressions (before{" "}
                        {s.prevImpressions.toLocaleString("en-US")})
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                Hidden. The owner has not let ForgeXD see their Search Console numbers, and
                Google&apos;s rules need their agreement first. They can switch it on in the Search
                Console panel.
              </p>
            )}

            <h3 className="mt-8 text-sm font-semibold">Sign ins</h3>
            {d.signIns.length ? (
              <ol className="mt-2 space-y-2 text-sm">
                {d.signIns.map((s, i) => (
                  <li key={i} className="border-t border-foreground/10 pt-2">
                    <span className="flex justify-between gap-4">
                      <span className="font-semibold">
                        {new Date(s.at).toLocaleString("en-ZA", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {s.ip ?? "IP not known"}
                      </span>
                    </span>
                    <span className="block text-muted-foreground">
                      {[DEVICE_NAME[s.device ?? ""], [s.browser, s.os].filter(Boolean).join(" on ")]
                        .filter(Boolean)
                        .join(", ") || "Device not known"}
                    </span>
                    {s.userAgent && (
                      <span className="block break-all text-xs text-muted-foreground">
                        {s.userAgent}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                No sign ins recorded yet. Recording started on 18 December 2026.
              </p>
            )}

            <h3 className="mt-8 text-sm font-semibold">Usage</h3>
            <dl className="mt-2 grid grid-cols-2 gap-4 text-sm">
              <Fact name="Visits, last 30 days" value={String(d.usage.visits30)} />
              <Fact name="Visits in total" value={String(d.usage.visitsAll)} />
              <Fact name="Last active" value={ago(d.usage.lastActiveAt)} />
              <Fact name="Where" value={d.usage.places.join(", ") || "Not known yet"} />
            </dl>
            {d.usage.devices.length > 0 && (
              <ul className="mt-4 space-y-1 text-sm">
                {d.usage.devices.map((v, i) => (
                  <li key={i} className="flex justify-between gap-4">
                    <span>
                      {DEVICE_NAME[v.device] ?? v.device}
                      {v.browser || v.os
                        ? `, ${[v.browser, v.os].filter(Boolean).join(" on ")}`
                        : ""}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {v.visits} visit{v.visits === 1 ? "" : "s"}, last {ago(v.lastAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {d.usage.tabs.length > 0 && (
              <>
                <h4 className="mt-6 text-sm font-semibold">Tools opened, last 90 days</h4>
                <p className="mt-1 text-sm text-muted-foreground">
                  {d.usage.tabs.map((t) => `${TAB_NAME[t.key] ?? t.key} (${t.value})`).join(", ")}
                </p>
              </>
            )}
            <h4 className="mt-6 text-sm font-semibold">Recent activity</h4>
            {d.usage.timeline.length ? (
              <ol className="mt-2 space-y-1 text-sm">
                {d.usage.timeline.map((t, i) => (
                  <li
                    key={i}
                    className="flex justify-between gap-4 border-t border-foreground/10 pt-1"
                  >
                    <span>
                      {t.kind === "visit"
                        ? `Visit on a ${(DEVICE_NAME[t.device ?? ""] ?? "device").toLowerCase()}`
                        : t.kind === "tab"
                          ? `Opened ${TAB_NAME[t.name] ?? t.name}`
                          : (ACTION_NAME[t.name as keyof typeof ACTION_NAME] ?? t.name)}
                      {t.detail && t.kind === "action" && (
                        <span className="text-muted-foreground"> · {t.detail}</span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {new Date(t.at).toLocaleString("en-ZA", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                Nothing recorded yet. Recording started on 17 December 2026.
              </p>
            )}

            <h3 className="mt-8 text-sm font-semibold">This month&apos;s consumption</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Paid data {usd(d.user.dataMonthUsd)}, AI credits {d.user.aiCreditsMonth}.
            </p>
            {(d.dataByFeature.length > 0 || d.aiByFeature.length > 0) && (
              <table className="mt-3 w-full text-sm">
                <tbody>
                  {d.dataByFeature.map((r) => (
                    <tr key={`d${r.feature}`} className="border-t border-foreground/10">
                      <td className="py-1.5">{FEATURE[r.feature] ?? r.feature}</td>
                      <td className="py-1.5 text-right tabular-nums">{usd(r.cost)}</td>
                    </tr>
                  ))}
                  {d.aiByFeature.map((r) => (
                    <tr key={`a${r.feature}`} className="border-t border-foreground/10">
                      <td className="py-1.5">{FEATURE[r.feature] ?? r.feature}</td>
                      <td className="py-1.5 text-right tabular-nums">{r.credits} credits</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div className="mt-10 border-t border-foreground/15 pt-6">
              <h3 className="text-sm font-semibold">Remove this account</h3>
              <p className="t-body mt-1 text-muted-foreground">
                Deletes the account and everything saved for it: sites, reports, Google connections
                and history. A paid subscription is cancelled in Stripe at once. This cannot be
                undone.
              </p>
              {!asking ? (
                <button
                  type="button"
                  onClick={() => setAsking(true)}
                  className="mt-4 inline-flex min-h-11 items-center gap-2 border border-destructive px-4 text-sm font-semibold text-destructive hover:bg-destructive hover:text-primary-foreground"
                >
                  <Trash2 size={16} /> Remove account
                </button>
              ) : (
                <form
                  className="mt-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setRemoving(true);
                    setError(null);
                    const r = await removeAdminUser({
                      data: { id: d.user.id, confirmEmail: confirm },
                    }).catch(() => ({
                      ok: false as const,
                      error: "The account could not be removed. Nothing was changed.",
                    }));
                    setRemoving(false);
                    if (r.ok) onRemoved();
                    else setError(r.error);
                  }}
                >
                  <label htmlFor="admin-confirm" className="text-sm font-semibold">
                    Type {d.user.email} to confirm
                  </label>
                  <input
                    id="admin-confirm"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    autoComplete="off"
                    className="mt-2 min-h-11 w-full border border-foreground/25 bg-background px-3 text-base"
                  />
                  <div className="mt-4 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setAsking(false);
                        setConfirm("");
                      }}
                      className="min-h-11 border border-foreground/25 px-4 text-sm font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={
                        removing ||
                        confirm.trim().toLowerCase() !== d.user.email.trim().toLowerCase()
                      }
                      className="inline-flex min-h-11 items-center gap-2 bg-destructive px-4 text-sm font-semibold text-primary-foreground disabled:opacity-40"
                    >
                      {removing && <Loader2 size={16} className="animate-spin" />} Delete
                      permanently
                    </button>
                  </div>
                  {error && (
                    <p role="alert" className="mt-3 border-l-2 border-destructive pl-3 text-sm">
                      {error}
                    </p>
                  )}
                </form>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Fact({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt className="t-label text-muted-foreground">{name}</dt>
      <dd className="mt-1">{value}</dd>
    </div>
  );
}
