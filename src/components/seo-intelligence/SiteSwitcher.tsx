// Site switcher shown above the tool tabs. Pro and Agency can keep several
// sites; every tool shows the active one.
import { useState, type FormEvent } from "react";
import { useRouter } from "@tanstack/react-router";
import { createSite, deleteSite, switchSite, type SitesState } from "../../lib/sites";

function host(url: string): string {
  return url
    .replace(/^sc-domain:/, "")
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
}

export function SiteSwitcher({ state, onUpgrade }: { state: SitesState; onUpgrade: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const { sites, activeId, limit } = state;
  const active = sites.find((s) => s.id === activeId) ?? null;
  const multi = limit > 1;
  const full = sites.length >= limit;

  async function act(task: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setBusy(true);
    setError(null);
    const result = await task();
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    await router.invalidate();
    return true;
  }

  async function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = String(new FormData(event.currentTarget).get("url") ?? "");
    if (await act(() => createSite({ data: { url } }))) setAdding(false);
  }

  if (!sites.length && !multi) return null;

  return (
    <section
      aria-label="Your sites"
      className="mt-8 border border-foreground/15 bg-card p-5 print:hidden"
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          <span className="text-xs font-bold uppercase text-brand-orange">Site</span>
          {multi && sites.length > 1 ? (
            <label className="min-w-0">
              <span className="sr-only">Choose a site</span>
              <select
                value={activeId ?? ""}
                disabled={busy}
                onChange={(e) => {
                  setConfirmRemove(false);
                  void act(() => switchSite({ data: { siteId: Number(e.target.value) } }));
                }}
                className="max-w-full border border-foreground/25 bg-background px-3 py-2 text-base font-semibold"
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {host(s.url)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="truncate text-base font-semibold">
              {active ? host(active.url) : "No site yet"}
            </span>
          )}
          {multi && (
            <span className="text-sm text-muted-foreground">
              {sites.length} of {limit} sites used
            </span>
          )}
        </div>
        {multi ? (
          <div className="flex flex-wrap gap-3">
            {!full && !adding && (
              <button
                type="button"
                onClick={() => {
                  setAdding(true);
                  setConfirmRemove(false);
                }}
                className="bg-brand-orange px-4 py-2 text-sm font-bold text-primary-foreground transition-opacity hover:opacity-90"
              >
                Add a site
              </button>
            )}
            {active && sites.length > 0 && !confirmRemove && (
              <button
                type="button"
                onClick={() => {
                  setConfirmRemove(true);
                  setAdding(false);
                }}
                className="px-2 py-2 text-sm font-semibold text-muted-foreground underline-offset-4 transition-colors hover:text-red-700 hover:underline"
              >
                Remove this site
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={onUpgrade}
            className="text-sm font-semibold text-brand-orange underline underline-offset-4"
          >
            Need more sites? Pro includes 3
          </button>
        )}
      </div>

      {adding && (
        <form onSubmit={onAdd} className="mt-5 flex flex-wrap items-end gap-3">
          <label className="min-w-[260px] flex-1">
            <span className="text-sm font-semibold">Website address</span>
            <input
              name="url"
              required
              autoFocus
              placeholder="example.com"
              className="mt-2 w-full border border-foreground/25 bg-background px-3 py-2 text-base"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="bg-brand-orange px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50"
          >
            {busy ? "Adding…" : "Add site"}
          </button>
          <button
            type="button"
            onClick={() => setAdding(false)}
            className="px-2 py-2 text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
          <p className="w-full text-sm text-muted-foreground">
            After adding it, upload its Search Console export or link its Search Console property.
          </p>
        </form>
      )}

      {confirmRemove && active && (
        <div role="alert" className="mt-5 border border-destructive/40 bg-destructive/5 p-4">
          <p className="text-base font-semibold">Remove {host(active.url)}?</p>
          <p className="mt-1 text-sm text-muted-foreground">
            This deletes its reports, history, CTR tests and cannibalisation results. It cannot be
            undone.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (await act(() => deleteSite({ data: { siteId: active.id } })))
                  setConfirmRemove(false);
              }}
              className="bg-destructive px-4 py-2 text-sm font-bold text-destructive-foreground disabled:opacity-50"
            >
              {busy ? "Removing…" : "Yes, remove it"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmRemove(false)}
              className="border border-foreground/25 px-4 py-2 text-sm font-semibold"
            >
              Keep it
            </button>
          </div>
        </div>
      )}

      {full && multi && !adding && (
        <p className="mt-3 text-sm text-muted-foreground">
          You are using all {limit} sites on your plan.{" "}
          {limit < 15 && (
            <button
              type="button"
              onClick={onUpgrade}
              className="font-semibold text-brand-orange underline underline-offset-4"
            >
              Agency includes 15
            </button>
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
