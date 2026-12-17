import { useConfirm } from "./ConfirmDialog";
import { fmtDate } from "../../lib/format";
import { CheckCircle2, Loader2, RefreshCw, Upload } from "lucide-react";
import { useEffect, useId, useState } from "react";
import {
  chooseGscProperty,
  deleteGscData,
  disconnectGsc,
  listGscProperties,
  refreshGscNow,
  resumeGscLinks,
  setSupportAccess,
  type GscState,
} from "../../lib/gsc";
import type { Property } from "../../lib/server/search-console.server";
import { Callout, ErrorMessage } from "./Patterns";

const date = (iso: string) => fmtDate(iso);

const primary =
  "inline-flex items-center justify-center gap-3 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-60";
const secondary =
  "inline-flex items-center justify-center gap-2 border border-foreground/25 px-5 py-3 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange disabled:opacity-50";
const quiet =
  "text-sm font-semibold text-muted-foreground hover:text-foreground disabled:opacity-50";

function reloadTo(params = "") {
  window.location.replace(`/app${params}`);
}

export function PropertyPicker({
  current,
  onCancel,
}: {
  current: string | null;
  onCancel?: () => void;
}) {
  const id = useId();
  const [properties, setProperties] = useState<Property[] | null>(null);
  const [choice, setChoice] = useState(current ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listGscProperties()
      .then((result) => {
        if (!result.ok) return setError(result.error);
        setProperties(result.properties);
        if (!current && result.properties[0]) setChoice(result.properties[0].siteUrl);
      })
      .catch(() => setError("Your Search Console properties could not be loaded."));
  }, [current]);

  async function save() {
    setBusy(true);
    setError(null);
    const result = await chooseGscProperty({ data: { property: choice } }).catch(() => ({
      ok: false as const,
      error: "Something went wrong. Please try again.",
    }));
    if (result.ok) reloadTo();
    else {
      setBusy(false);
      setError(result.error);
    }
  }

  return (
    <div className="mt-6">
      {!properties && !error && (
        <p className="flex items-center gap-3 text-base text-muted-foreground">
          <Loader2 size={18} className="animate-spin" /> Loading your Search Console properties
        </p>
      )}
      {properties && properties.length === 0 && (
        <p className="text-base leading-7 text-muted-foreground">
          This Google account has no verified Search Console properties. Add and verify your site in
          Search Console, or reconnect with the Google account that owns it.
        </p>
      )}
      {properties && properties.length > 0 && (
        <>
          <label htmlFor={`${id}-property`} className="text-sm font-semibold">
            Which property is your site?
          </label>
          <select
            id={`${id}-property`}
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
            className="mt-2 w-full border border-foreground/20 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange"
          >
            {properties.map((p) => (
              <option key={p.siteUrl} value={p.siteUrl}>
                {p.label}
              </option>
            ))}
          </select>
          <p className="mt-2 text-sm text-muted-foreground">
            A domain property covers every version of your site, so pick it when you have one.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <button type="button" onClick={save} disabled={busy || !choice} className={primary}>
              {busy && <Loader2 size={17} className="animate-spin" />}
              {busy ? "Pulling the last 90 days" : "Use this property"}
            </button>
            {onCancel && (
              <button type="button" onClick={onCancel} disabled={busy} className={quiet}>
                Cancel
              </button>
            )}
          </div>
        </>
      )}
      {error && <ErrorMessage className="mt-4">{error}</ErrorMessage>}
    </div>
  );
}

export function LiveSearchConsole({
  state,
  siteUrl,
  notice,
  onUpload,
}: {
  state: GscState;
  siteUrl: string | null;
  notice: string | null;
  onUpload: () => void;
}) {
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState<"refresh" | "disconnect" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reconnect, setReconnect] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  async function refresh() {
    setBusy("refresh");
    setError(null);
    const result = await refreshGscNow().catch(() => ({
      ok: false as const,
      error: "Search Console could not be reached. Please try again later.",
    }));
    if (result.ok) return reloadTo();
    setBusy(null);
    setError(result.error);
    if ("reconnect" in result && result.reconnect) setReconnect(true);
  }

  async function disconnect() {
    if (
      !(await confirm({
        title: "Disconnect Search Console?",
        body: "Weekly updates stop and ForgeXD's access is removed from your Google account. Your saved history, reports and AI reads are kept, and links you shared pause until you reconnect. You can delete the saved data afterwards.",
        confirm: "Disconnect",
      }))
    ) {
      return;
    }
    setBusy("disconnect");
    const result = await disconnectGsc().catch(() => ({ ok: false as const, error: "" }));
    if (result.ok) return reloadTo();
    setBusy(null);
    setError("Search Console could not be disconnected. Please try again.");
  }

  const connectButton = (label: string) => (
    <a href="/app/auth/google?connect=search-console" className={primary}>
      {label}
    </a>
  );

  return (
    <>
      {confirmDialog}
      {notice && (
        <p role="status" className="mt-4 flex items-start gap-2 text-base leading-7">
          <CheckCircle2 size={18} className="mt-1 shrink-0 text-brand-olive" /> {notice}
        </p>
      )}

      {!state.connected || reconnect ? (
        <>
          {state.stored?.deletesOn && (
            <Callout
              kind="fix"
              className="mt-4"
              title={`Your saved Search Console history will be deleted on ${date(state.stored.deletesOn)}`}
            >
              Google stopped accepting ForgeXD&apos;s access, so Search Console stopped updating.
              Reconnect before then and nothing is deleted.
            </Callout>
          )}
          <h2 className="t-page mt-4">
            {reconnect ? "Reconnect Search Console" : "Connect Search Console"}
          </h2>
          <p className="mt-4 text-lg leading-8 text-muted-foreground">
            Your Visibility Gap report runs straight from Google, with the last 90 days of data, and
            updates every week. No exports to download. ForgeXD only reads your search data; it can
            never change anything in your account.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-5">
            {connectButton(reconnect ? "Reconnect Search Console" : "Connect Search Console")}
            <button type="button" onClick={onUpload} className={quiet}>
              Upload an export instead
            </button>
          </div>
          <p className="t-body mt-4 text-muted-foreground">
            Pick the Google account that has your Search Console, even if it is not the one you
            signed in with. On Google&apos;s screen, tick the box that allows viewing Search Console
            data.
          </p>
          {state.stored?.hasData && <SavedData stored={state.stored} />}
        </>
      ) : !state.property || changing ? (
        <>
          <h2 className="t-page mt-4">
            {changing ? "Change property" : "Search Console connected"}
          </h2>
          <PropertyPicker
            current={state.property}
            {...(changing ? { onCancel: () => setChanging(false) } : {})}
          />
        </>
      ) : (
        <>
          <h2 className="t-page mt-4">{siteUrl ?? state.property}</h2>
          <p className="mt-3 flex items-center gap-2 text-base font-semibold">
            <span className="h-2 w-2 rounded-full bg-brand-olive" aria-hidden /> Live from Search
            Console
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Property:{" "}
            {state.property?.startsWith("sc-domain:")
              ? `${state.property.slice(10)} (domain property)`
              : state.property}
            {state.historyFrom && ` · data saved from ${date(state.historyFrom)}`}
          </p>
          {state.googleEmail && (
            <p className="mt-1 text-sm text-muted-foreground">
              Connected with the Google account {state.googleEmail}
            </p>
          )}
          <p className="mt-2 text-base leading-7 text-muted-foreground">
            {state.lastRefresh ? `Last updated ${date(state.lastRefresh)}. ` : ""}
            {state.pullsLeft !== null
              ? state.nextRefresh
                ? `Updates automatically every month. Next update ${date(state.nextRefresh)}.`
                : "Updates automatically every month."
              : state.nextRefresh
                ? `Updates automatically every week, or update by hand once a day. Next automatic update ${date(state.nextRefresh)}.`
                : "Updates automatically every week, or update by hand once a day."}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            {/* Free updates on its own once a month, so it only shows before the first report. */}
            {(state.pullsLeft === null || state.canRefreshNow) && (
              <button
                type="button"
                onClick={refresh}
                disabled={busy !== null || !state.canRefreshNow}
                title={
                  state.canRefreshNow
                    ? undefined
                    : state.pullsLeft !== null
                      ? "Available again on the 1st"
                      : "Available again tomorrow"
                }
                className={secondary}
              >
                {busy === "refresh" ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <RefreshCw size={16} />
                )}
                {busy === "refresh" ? "Updating" : "Update now"}
              </button>
            )}
            <button type="button" onClick={onUpload} className={secondary}>
              <Upload size={16} /> Upload an export
            </button>
          </div>
          <div className="mt-6 flex flex-wrap gap-6">
            <button type="button" onClick={() => setChanging(true)} className={quiet}>
              Change property
            </button>
            <button type="button" onClick={disconnect} disabled={busy !== null} className={quiet}>
              {busy === "disconnect" ? "Disconnecting" : "Disconnect"}
            </button>
          </div>
          {state.supportAccess !== null && state.supportAccess !== undefined && (
            <SupportAccess on={state.supportAccess} />
          )}
        </>
      )}

      {error && <ErrorMessage className="mt-4">{error}</ErrorMessage>}
    </>
  );
}

/** What stays saved while Search Console is disconnected, with the owner's choices. */
function SavedData({ stored }: { stored: NonNullable<GscState["stored"]> }) {
  const [busy, setBusy] = useState<"resume" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  async function resume() {
    setBusy("resume");
    setError(null);
    const result = await resumeGscLinks().catch(() => ({ ok: false as const, error: "" }));
    if (result.ok) return reloadTo();
    setBusy(null);
    setError(result.error || "The links could not be turned back on. Please try again.");
  }

  async function remove() {
    if (
      !(await confirm({
        title: "Delete your Search Console data?",
        body: "This deletes your saved Search Console history, the reports built from it, the links you shared and your AI reads. Uploaded exports stay. This cannot be undone.",
        confirm: "Delete",
      }))
    )
      return;
    setBusy("delete");
    setError(null);
    const result = await deleteGscData().catch(() => ({ ok: false as const, error: "" }));
    if (result.ok) return reloadTo();
    setBusy(null);
    setError(result.error || "The data could not be deleted. Please try again.");
  }

  return (
    <section className="mt-10 border-t border-foreground/10 pt-8">
      {confirmDialog}
      <h3 className="text-lg font-semibold">Your saved Search Console data</h3>
      <p className="mt-2 text-base leading-7 text-muted-foreground">
        {stored.deletesOn
          ? "Your saved history, reports and AI reads are still here until the date above."
          : "Your saved history, reports and AI reads are kept while Search Console is disconnected. Reconnect and your history carries on where it stopped."}
      </p>
      {stored.pausedLinks > 0 && (
        <p className="mt-3 text-base leading-7 text-muted-foreground">
          {stored.pausedLinks === 1
            ? "1 link you shared to a report is paused. People who open it see that it is paused."
            : `${stored.pausedLinks} links you shared to reports are paused. People who open them see that they are paused.`}{" "}
          They turn back on when you reconnect.
        </p>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-6">
        {stored.pausedLinks > 0 && (
          <button type="button" onClick={resume} disabled={busy !== null} className={secondary}>
            {busy === "resume" && <Loader2 size={16} className="animate-spin" />}
            {busy === "resume" ? "Turning links on" : "Turn links back on now"}
          </button>
        )}
        <button
          type="button"
          onClick={remove}
          disabled={busy !== null}
          className="text-sm font-semibold text-destructive hover:underline disabled:opacity-50"
        >
          {busy === "delete" ? "Deleting" : "Delete my Search Console data"}
        </button>
      </div>
      {error && <ErrorMessage className="mt-4">{error}</ErrorMessage>}
    </section>
  );
}

/**
 * The owner's choice to let ForgeXD see their Search Console numbers, so support
 * can help with real figures. Off unless they switch it on.
 */
function SupportAccess({ on }: { on: boolean }) {
  const [value, setValue] = useState(on);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setSaving(true);
    setError(null);
    const result = await setSupportAccess({ data: { on: next } }).catch(() => ({
      ok: false as const,
      error: "",
    }));
    setSaving(false);
    if (result.ok) setValue(next);
    else setError(result.error || "Your choice could not be saved. Please try again.");
  }

  return (
    <div className="mt-8 border-t border-foreground/10 pt-6">
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={value}
          disabled={saving}
          onChange={(e) => toggle(e.target.checked)}
          className="mt-1 size-5 accent-brand-orange"
        />
        <span>
          <span className="block text-base font-semibold">
            Let ForgeXD see my Search Console numbers
          </span>
          <span className="mt-1 block text-base leading-7 text-muted-foreground">
            So we can help with your real clicks and impressions when you ask for support. Off
            unless you switch it on, and you can switch it off at any time.
          </span>
        </span>
      </label>
      {error && <ErrorMessage className="mt-3">{error}</ErrorMessage>}
    </div>
  );
}
