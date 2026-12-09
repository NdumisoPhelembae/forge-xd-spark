// The page profile: a side panel with everything the tool knows about one
// page. PageProfileProvider wraps the dashboard; PageLink opens it from any
// tool. Data: src/lib/server/page-profile.server.ts.
import { UpdateKey, UpdateMarks, timeAxis, useUpdateDates } from "./UpdateMarks";
import { ExternalLink, Loader2, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { getPageProfile } from "../../lib/page-profile-api";
import type { PageProfile } from "../../lib/server/page-profile.server";
import { fileKind, fmtDate, fmtMonth, fmtNum } from "../../lib/format";
import { ErrorMessage } from "./Patterns";

const Ctx = createContext<((url: string) => void) | null>(null);

/** Opens the page profile, or null outside the dashboard. */
export function usePageProfile() {
  return useContext(Ctx);
}

/** A page address that opens its profile. */
export function PageLink({
  url,
  children,
  className = "",
}: {
  url: string;
  children?: ReactNode;
  className?: string;
}) {
  const open = useContext(Ctx);
  const label = children ?? (url.replace(/^https?:\/\/[^/]+/, "").replace(/#.*$/, "") || "/");
  const file = fileKind(url);
  // Files (PDFs and the like) earn clicks too, but readers should not mistake them for articles.
  const tag = file ? (
    <span className="t-label ml-1.5 inline-block border border-foreground/25 px-1.5 text-muted-foreground no-underline">
      {file}
    </span>
  ) : null;
  if (!open)
    return (
      <span className={className}>
        {label}
        {tag}
      </span>
    );
  return (
    <span className={className}>
      <button
        type="button"
        onClick={() => open(url)}
        title="See everything about this page"
        className="text-left underline decoration-foreground/25 underline-offset-4 hover:text-brand-orange hover:decoration-brand-orange"
      >
        {label}
      </button>
      {tag}
    </span>
  );
}

const STATUS: Record<string, string> = {
  testing: "Testing",
  on_track: "Worked",
  rewrite: "Needs a second rewrite",
  visibility_up: "Visibility up",
};
const FIELD: Record<string, string> = {
  title: "Title",
  meta: "Meta description",
  h1: "Main heading",
  canonical: "Canonical",
  noindex: "Indexing setting",
  status: "Status code",
  redirect: "Redirect",
  words: "Content length",
  links_out: "Internal links",
};

function Spark({ weekly }: { weekly: PageProfile["weekly"] }) {
  const updates = useUpdateDates();
  const data = weekly.slice(-26);
  if (data.length < 2) return null;
  const W = 520;
  const H = 90;
  const max = Math.max(...data.map((w) => w.clicks), 1);
  const x = (i: number) => (i * W) / (data.length - 1);
  const y = (v: number) => H - 6 - (v / max) * (H - 12);
  return (
    <figure className="mt-4">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label="Weekly clicks for 6 months"
      >
        <UpdateMarks
          updates={updates}
          xFor={timeAxis(data[0]!.week, data[data.length - 1]!.week, 0, W)}
          top={0}
          bottom={H}
        />
        <path
          d={data.map((w, i) => `${i ? "L" : "M"}${x(i)},${y(w.clicks)}`).join(" ")}
          fill="none"
          strokeWidth={2}
          className="stroke-brand-orange"
        />
      </svg>
      <figcaption className="mt-1 flex justify-between text-sm text-muted-foreground">
        <span>{fmtMonth(data[0]!.week)}</span>
        <span className="flex flex-wrap items-center gap-3">
          Clicks a week, last {data.length} weeks
          {updates.length > 0 && <UpdateKey />}
        </span>
        <span>{fmtMonth(data[data.length - 1]!.week)}</span>
      </figcaption>
    </figure>
  );
}

function Block({
  title,
  children,
  empty,
}: {
  title: string;
  children: ReactNode;
  empty?: string | false;
}) {
  return (
    <section className="border-t border-foreground/10 py-4">
      <h3 className="t-label text-muted-foreground">{title}</h3>
      {empty ? (
        <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="t-body mt-2">{children}</div>
      )}
    </section>
  );
}

function Panel({ url, onClose }: { url: string; onClose: () => void }) {
  const [state, setState] = useState<{ profile?: PageProfile; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    setState(null);
    getPageProfile({ data: { url } })
      .then((r) => live && setState(r.ok ? { profile: r.profile } : { error: r.error }))
      .catch(() => live && setState({ error: "Something went wrong. Please try again." }));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      live = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [url, onClose]);
  const p = state?.profile;
  const a = p?.analytics;
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-brand-ink/40 print:hidden"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Page profile"
        className="h-full w-full max-w-2xl overflow-y-auto bg-card p-6 shadow-xl md:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="t-label text-brand-orange">Page profile</p>
            <h2 className="t-page mt-2 break-all">{url.replace(/^https?:\/\/[^/]+/, "") || "/"}</h2>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-brand-orange"
            >
              Open the page <ExternalLink size={13} />
            </a>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the page profile"
            className="p-1 hover:text-brand-orange"
          >
            <X size={22} />
          </button>
        </div>
        {!state ? (
          <p className="mt-8 flex items-center gap-2 text-base">
            <Loader2 size={16} className="animate-spin" /> Gathering everything about this page
          </p>
        ) : state.error || !p ? (
          <ErrorMessage className="mt-8">{state.error}</ErrorMessage>
        ) : (
          <>
            <dl
              className={`mt-6 grid ${p.linkedFrom !== null ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"} gap-px border border-foreground/15 bg-foreground/15`}
            >
              {[
                [
                  "Clicks a month",
                  p.clicksMonthly === null ? "None saved" : fmtNum(p.clicksMonthly),
                ],
                [
                  "Indexed",
                  p.indexing ? (p.indexing.verdict === "PASS" ? "Yes" : "No") : "Not checked",
                ],
                ["GEO score", p.geo ? `${p.geo.score} / 100` : "Not checked"],
                ...(p.linkedFrom !== null
                  ? [["Sites linking", fmtNum(p.linkedFrom)] as [string, string]]
                  : []),
              ].map(([k, v]) => (
                <div key={k} className="bg-background p-3">
                  <dt className="t-label text-muted-foreground">{k}</dt>
                  <dd className="t-sub mt-1">{v}</dd>
                </div>
              ))}
            </dl>
            <Spark weekly={p.weekly} />

            <Block
              title="Searches it ranks for, last 28 days"
              empty={
                !p.searches?.length &&
                (p.searches === null
                  ? "Connect Search Console to see them."
                  : "No searches with impressions.")
              }
            >
              <table className="w-full text-left">
                <thead className="text-sm text-muted-foreground">
                  <tr>
                    <th className="py-1 font-semibold">Search</th>
                    <th className="py-1 text-right font-semibold">Clicks</th>
                    <th className="py-1 text-right font-semibold">Impressions</th>
                    <th className="py-1 text-right font-semibold">Position</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-foreground/10">
                  {(p.searches ?? []).slice(0, 10).map((s) => (
                    <tr key={s.query}>
                      <td className="py-1.5 pr-2">{s.query}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtNum(s.clicks)}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtNum(s.impressions)}</td>
                      <td className="py-1.5 text-right tabular-nums">{s.position.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Block>

            <Block
              title="Visitors (Google Analytics, 28 days)"
              empty={!a && "Not in your Analytics data, or Analytics is not connected."}
            >
              {a && (
                <ul className="space-y-1">
                  <li>
                    {fmtNum(a.visits)} visits from Google search (was {fmtNum(a.prevVisits)}),{" "}
                    {fmtNum(a.engaged)} engaged, {fmtNum(a.keyEvents)} key events.
                  </li>
                  <li>
                    {fmtNum(a.aiVisits)} visits from AI assistants (was {fmtNum(a.aiPrevVisits)})
                    {a.aiFrom.length ? `: ${a.aiFrom.join(", ")}` : ""}.
                  </li>
                </ul>
              )}
            </Block>

            <Block
              title="Google updates"
              empty={!p.updates.length && "It did not move much in any measured update."}
            >
              <ul className="space-y-1">
                {p.updates.map((u) => (
                  <li
                    key={u.title}
                    className={u.result === "gained" ? "text-brand-olive" : "text-brand-orange"}
                  >
                    {u.result === "gained" ? "Gained" : "Lost"} in the {u.title}
                    {u.before || u.after ? `: clicks ${fmtNum(u.before)} → ${fmtNum(u.after)}` : ""}
                    .
                  </li>
                ))}
              </ul>
            </Block>

            <Block
              title={`Site audit${p.auditOn ? `, ${fmtDate(p.auditOn)}` : ""}`}
              empty={
                !p.audit.length &&
                (p.auditOn ? "No problems found on this page." : "No site audit yet.")
              }
            >
              <ul className="space-y-1.5">
                {p.audit.map((i, k) => (
                  <li key={k}>
                    <span className="font-semibold">{i.title}</span>{" "}
                    <span className="t-label text-muted-foreground">{i.severity}</span>
                    <span className="block text-muted-foreground">{i.detail}</span>
                  </li>
                ))}
              </ul>
              {p.indexing && p.indexing.verdict !== "PASS" && (
                <p className="mt-2 text-brand-orange">
                  Google: {p.indexing.coverage} (checked {fmtDate(p.indexing.checkedOn)}).
                </p>
              )}
            </Block>

            <Block
              title="What you changed"
              empty={
                !p.changes.length &&
                !p.ctrTests.length &&
                !p.actions.length &&
                "Nothing logged for this page yet."
              }
            >
              <ul className="space-y-1.5">
                {p.ctrTests.map((t) => (
                  <li key={`t${t.keyword}${t.startedOn}`}>
                    {fmtDate(t.startedOn)}: CTR rewrite for "{t.keyword}",{" "}
                    <span className="font-semibold">{STATUS[t.status] ?? t.status}</span>
                  </li>
                ))}
                {p.changes.map((c, k) => (
                  <li key={`c${k}`}>
                    {fmtDate(c.on)}: {FIELD[c.field] ?? c.field} changed
                    {c.value && (
                      <span className="block truncate text-muted-foreground">{c.value}</span>
                    )}
                  </li>
                ))}
                {p.actions.map((x, k) => (
                  <li key={`a${k}`}>
                    {fmtDate(x.doneOn)}: {x.title}
                    <span className="block text-muted-foreground">{x.result}</span>
                  </li>
                ))}
              </ul>
            </Block>

            <Block title="Clusters" empty={!p.clusters.length && "Not part of a cluster."}>
              <ul>
                {p.clusters.map((c) => (
                  <li key={c.name}>
                    {c.name}: {c.role === "destination" ? "the destination page" : "a post in it"}
                  </li>
                ))}
              </ul>
            </Block>
          </>
        )}
      </aside>
    </div>
  );
}

export function PageProfileProvider({ children }: { children: ReactNode }) {
  const [url, setUrl] = useState<string | null>(null);
  const close = useCallback(() => setUrl(null), []);
  return (
    <Ctx.Provider value={setUrl}>
      {children}
      {url && <Panel url={url} onClose={close} />}
    </Ctx.Provider>
  );
}
