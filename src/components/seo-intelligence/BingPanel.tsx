// Bing Webmaster Tools (8 December 2026): connect once, read only. Shows which
// Bing site matched the active site, Bing clicks over 28 days against the 28
// before, and the top searches on Bing. Bing numbers are kept apart from
// Google's everywhere in the tool, and shown beside them where it helps.
import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { disconnectBingFn, getBing, rematchBing } from "../../lib/bing-api";
import type { BingState } from "../../lib/server/bing.server";
import { BingCompare } from "./BingCompare";
import { fmtDate, fmtNum } from "../../lib/format";
import { useConfirm } from "./ConfirmDialog";
import { Callout, ErrorMessage, StatTiles } from "./Patterns";

const card = "border border-foreground/15 bg-card p-6 md:p-10";
const label = "text-xs font-bold uppercase text-brand-orange";
const primary =
  "inline-flex min-h-11 items-center justify-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember";
const secondary =
  "inline-flex min-h-11 items-center gap-2 border border-foreground/25 px-4 py-2 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange disabled:opacity-60";

const NOTICES: Record<string, { kind: "note" | "caution"; text: string }> = {
  connected: { kind: "note", text: "Bing is connected. The first read takes a minute or two." },
  bing_no_site: {
    kind: "caution",
    text: "Bing is connected, but none of your sites is verified in your Bing Webmaster Tools account. Add and verify the site there (Bing can import it from Search Console in one step), then click Find my sites again.",
  },
  bing_cancelled: {
    kind: "caution",
    text: "Bing was not connected, because the sign in was cancelled.",
  },
  bing_state: {
    kind: "caution",
    text: "That Bing sign in link expired. Click Connect Bing again.",
  },
  bing_failed: {
    kind: "caution",
    text: "Bing could not complete the connection. Please try again.",
  },
  bing_unavailable: { kind: "caution", text: "Connecting Bing is not available yet." },
};

function Pct({ now, before }: { now: number; before: number | null }) {
  if (before === null) return <>No earlier 28 days yet</>;
  if (!before) return now ? <span className="text-brand-olive">new</span> : <>No change</>;
  const d = Math.round(((now - before) / before) * 100);
  if (!d) return <>No change on the 28 days before</>;
  return (
    <span className={d > 0 ? "text-brand-olive" : "text-brand-orange"}>
      {d > 0 ? "+" : ""}
      {d}% on the 28 days before
    </span>
  );
}

export function BingPanel() {
  const [state, setState] = useState<Awaited<ReturnType<typeof getBing>> | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const load = () =>
    getBing()
      .then((s) => setState(s))
      .catch(() => setState(null));
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const key = q.get("connected") === "bing" ? "connected" : q.get("error");
    if (key && NOTICES[key]) {
      setNotice(key);
      window.history.replaceState(null, "", "/app#bing");
    }
    void load();
  }, []);

  if (state === undefined)
    return (
      <section className={`mt-10 ${card}`}>
        <p className="flex items-center gap-2 text-base text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Loading Bing
        </p>
      </section>
    );
  if (!state) return null;
  const s = state as BingState & { owner: boolean };
  const n = notice ? NOTICES[notice] : null;

  const findSites = async () => {
    setBusy(true);
    setError(null);
    const r = await rematchBing().catch(() => ({ ok: false, matched: 0 }));
    setBusy(false);
    if (!r.ok) setError("Bing could not be reached. Try again in a minute.");
    else setNotice(r.matched ? "connected" : "bing_no_site");
    void load();
  };
  const disconnect = async () => {
    const ok = await confirm({
      title: "Disconnect Bing?",
      body: "ForgeXD stops reading Bing and deletes the Bing numbers it stored. You can connect again at any time.",
      confirm: "Disconnect",
    });
    if (!ok) return;
    await disconnectBingFn().catch(() => undefined);
    setNotice(null);
    void load();
  };

  return (
    <section className={`mt-10 ${card}`}>
      {confirmDialog}
      <p className={label}>Bing Webmaster Tools</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        Your clicks from Bing, beside Google
      </h2>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        Bing sends real visitors, and several AI assistants find pages through Bing's index. Connect
        it once and ForgeXD reads your Bing clicks and searches every day, read only. Bing's numbers
        are kept separate from Google's and shown next to them, never added into Google's own
        measures.
      </p>
      {n && (
        <Callout kind={n.kind} className="mt-6">
          {n.text}
        </Callout>
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {s.error && (
        <Callout kind="caution" className="mt-6">
          {s.error}
        </Callout>
      )}

      {!s.configured ? (
        <Callout kind="note" className="mt-6">
          Connecting Bing is being switched on. Check back shortly.
        </Callout>
      ) : !s.connected ? (
        s.owner ? (
          <a href="/app/auth/bing" className={`mt-6 ${primary}`}>
            Connect Bing
          </a>
        ) : (
          <Callout kind="note" className="mt-6">
            The account owner can connect Bing from this page.
          </Callout>
        )
      ) : (
        <>
          {s.site && !s.site.bingSite && (
            <Callout
              kind="caution"
              className="mt-6"
              title="This site is not in your Bing Webmaster Tools account"
              action={
                s.owner ? (
                  <button
                    type="button"
                    onClick={() => void findSites()}
                    disabled={busy}
                    className={secondary}
                  >
                    {busy ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <RefreshCw size={15} />
                    )}
                    Find my sites again
                  </button>
                ) : null
              }
            >
              Add and verify it in Bing Webmaster Tools. Bing can import it from Search Console in
              one step. Then find your sites again here.
            </Callout>
          )}
          {s.site?.bingSite && (
            <>
              {s.site.clicks ? (
                <StatTiles
                  items={[
                    {
                      label: "Bing clicks, 28 days",
                      value: fmtNum(s.site.clicks.now),
                      sub: <Pct now={s.site.clicks.now} before={s.site.clicks.before} />,
                    },
                    {
                      label: "Last read",
                      value: s.site.syncedAt ? fmtDate(s.site.syncedAt) : "Waiting",
                      sub: "Bing updates once a day",
                    },
                  ]}
                />
              ) : (
                <p className="mt-6 flex items-center gap-2 border border-foreground/15 bg-background px-4 py-3 text-base">
                  <Loader2 size={16} className="animate-spin" /> Reading your Bing data. Refresh the
                  page in a minute.
                </p>
              )}
              {s.site.top.length > 0 && (
                <div className="mt-6 overflow-x-auto border border-foreground/15">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="bg-background text-xs font-bold uppercase text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3">Top searches on Bing, last 4 weeks</th>
                        <th className="px-4 py-3 text-right">Clicks</th>
                        <th className="px-4 py-3 text-right">Impressions</th>
                        <th className="px-4 py-3 text-right">Position</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.site.top.map((t) => (
                        <tr key={t.query} className="border-t border-foreground/10">
                          <td className="px-4 py-2">{t.query}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{fmtNum(t.clicks)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">
                            {fmtNum(t.impressions)}
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums">
                            {t.position ? t.position.toFixed(1) : "None"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-3 text-sm text-muted-foreground">
                Matched Bing site: {s.site.bingSite}
              </p>
              {s.compare && (
                <BingCompare
                  compare={s.compare}
                  owner={s.owner}
                  canSubmit={s.canSubmit}
                  onSubmitted={() => void load()}
                />
              )}
            </>
          )}
          {s.owner && (
            <button type="button" onClick={() => void disconnect()} className={`mt-6 ${secondary}`}>
              Disconnect Bing
            </button>
          )}
        </>
      )}
    </section>
  );
}
