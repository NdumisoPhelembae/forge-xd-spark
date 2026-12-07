import { useConfirm } from "./ConfirmDialog";
import { fmtDate } from "../../lib/format";
import { CheckCircle2, Loader2, RefreshCw, Upload } from "lucide-react";
import { useEffect, useId, useState } from "react";
import {
  chooseGscProperty,
  disconnectGsc,
  listGscProperties,
  refreshGscNow,
  type GscState,
} from "../../lib/gsc";
import type { Property } from "../../lib/server/search-console.server";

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
      {error && (
        <p
          role="alert"
          className="mt-4 border-l-2 border-brand-orange bg-background px-4 py-3 text-base"
        >
          {error}
        </p>
      )}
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
        body: "Weekly updates stop and ForgeXD's access is removed from your Google account. Your reports are kept.",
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
          <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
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
          <p className="mt-4 text-sm leading-6 text-muted-foreground">
            Pick the Google account that has your Search Console, even if it is not the one you
            signed in with. On Google&apos;s screen, tick the box that allows viewing Search Console
            data.
          </p>
        </>
      ) : !state.property || changing ? (
        <>
          <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
            {changing ? "Change property" : "Search Console connected"}
          </h2>
          <PropertyPicker
            current={state.property}
            {...(changing ? { onCancel: () => setChanging(false) } : {})}
          />
        </>
      ) : (
        <>
          <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
            {siteUrl ?? state.property}
          </h2>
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
        </>
      )}

      {error && (
        <p
          role="alert"
          className="mt-4 border-l-2 border-brand-orange bg-background px-4 py-3 text-base"
        >
          {error}
        </p>
      )}
    </>
  );
}
