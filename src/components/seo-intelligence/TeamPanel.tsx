// Team and client seats (Agency). Team members get the tools; clients get a
// view only window onto the sites the owner shares with them.
import { useRouter } from "@tanstack/react-router";
import { Loader2, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { inviteMember, removeMemberFn, setClientSites } from "../../lib/team-api";
import type { Member, TeamState } from "../../lib/server/team.server";

const INPUT =
  "w-full border border-foreground/20 bg-background px-3 py-2.5 text-base outline-none focus:border-brand-orange";
const PRIMARY =
  "inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";

function host(url: string) {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

function SitePicker({
  sites,
  value,
  onChange,
}: {
  sites: TeamState["sites"];
  value: number[];
  onChange: (v: number[]) => void;
}) {
  if (!sites.length) return <p className="text-sm text-muted-foreground">Add a site first.</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {sites.map((s) => (
        <label
          key={s.id}
          className={`flex cursor-pointer items-center gap-2 border px-3 py-2 text-sm ${
            value.includes(s.id) ? "border-brand-orange" : "border-foreground/15"
          }`}
        >
          <input
            type="checkbox"
            checked={value.includes(s.id)}
            onChange={(e) =>
              onChange(e.target.checked ? [...value, s.id] : value.filter((v) => v !== s.id))
            }
          />
          {host(s.url)}
        </label>
      ))}
    </div>
  );
}

function MemberRow({
  m,
  sites,
  busy,
  act,
}: {
  m: Member;
  sites: TeamState["sites"];
  busy: boolean;
  act: (task: () => Promise<{ ok: boolean; error?: string }>) => Promise<boolean>;
}) {
  const [confirm, setConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState(m.siteIds);
  return (
    <li className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{m.name || m.email}</p>
          <p className="text-sm text-muted-foreground">
            {m.name && `${m.email} · `}
            {m.accepted ? "Joined" : "Waiting for them to sign in"}
          </p>
          {m.role === "client" && !editing && (
            <p className="mt-1 text-sm">
              Can see:{" "}
              {sites
                .filter((s) => m.siteIds.includes(s.id))
                .map((s) => host(s.url))
                .join(", ") || "no sites"}{" "}
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="font-semibold text-brand-orange underline underline-offset-4"
              >
                Change
              </button>
            </p>
          )}
        </div>
        {confirm ? (
          <span className="flex items-center gap-3 text-sm">
            Remove their access?
            <button
              type="button"
              disabled={busy}
              onClick={() => act(() => removeMemberFn({ data: { id: m.id } }))}
              className="font-semibold text-destructive"
            >
              Remove
            </button>
            <button
              type="button"
              onClick={() => setConfirm(false)}
              className="text-muted-foreground"
            >
              Keep
            </button>
          </span>
        ) : (
          <button type="button" aria-label={`Remove ${m.email}`} onClick={() => setConfirm(true)}>
            <Trash2 size={16} />
          </button>
        )}
      </div>
      {editing && (
        <div className="mt-3">
          <SitePicker sites={sites} value={picked} onChange={setPicked} />
          <div className="mt-3 flex gap-3">
            <button
              type="button"
              disabled={busy || !picked.length}
              onClick={async () => {
                if (await act(() => setClientSites({ data: { id: m.id, siteIds: picked } })))
                  setEditing(false);
              }}
              className={PRIMARY}
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="text-sm font-semibold text-muted-foreground"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

export function TeamPanel({ state }: { state: TeamState }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"team" | "client">("team");
  const [sites, setSites] = useState<number[]>([]);

  const act = async (task: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await task();
      if (!r.ok) {
        setError(r.error ?? "Something went wrong.");
        return false;
      }
      await router.invalidate();
      return true;
    } catch {
      setError("Something went wrong. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!state.available) {
    return (
      <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
        <p className="text-xs font-bold uppercase text-brand-orange">Team and clients</p>
        <p className="mt-4 text-lg">Team and client seats are on Agency.</p>
      </section>
    );
  }

  const team = state.members.filter((m) => m.role === "team");
  const clients = state.members.filter((m) => m.role === "client");

  async function onInvite(e: FormEvent) {
    e.preventDefault();
    const sent = email.trim();
    if (await act(() => inviteMember({ data: { email: sent, role, siteIds: sites } }))) {
      setEmail("");
      setSites([]);
      setNotice(
        `Added ${sent}. Ask them to sign in at forgexd.co.za/app with that Google account; your account then appears under "Work in" in their profile menu.`,
      );
    }
  }

  return (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">
      <p className="text-xs font-bold uppercase text-brand-orange">Team and clients</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        Who can work in your account
      </h2>
      <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
        Team members use every tool on every site. Clients get view only access to the sites you
        share with them. Billing and the Search Console connection stay with you.
      </p>

      <form
        onSubmit={onInvite}
        className="mt-8 border border-foreground/15 bg-background p-5 md:p-6"
      >
        <p className="font-display text-xl font-medium">Add someone</p>
        <div className="mt-4 grid gap-4 md:grid-cols-[1.4fr_1fr]">
          <label className="block">
            <span className="text-sm font-semibold">Their Google email address</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              className={`mt-2 ${INPUT}`}
            />
          </label>
          <fieldset>
            <legend className="text-sm font-semibold">Access</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {(
                [
                  ["team", `Team member (${team.length} of ${state.teamSeats})`],
                  ["client", `Client, view only (${clients.length} of ${state.clientSeats})`],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className={`flex cursor-pointer items-center gap-2 border px-3 py-2.5 text-sm ${role === value ? "border-brand-orange" : "border-foreground/15"}`}
                >
                  <input
                    type="radio"
                    name="role"
                    checked={role === value}
                    onChange={() => setRole(value)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        {role === "client" && (
          <div className="mt-4">
            <p className="text-sm font-semibold">Sites the client can see</p>
            <div className="mt-2">
              <SitePicker sites={state.sites} value={sites} onChange={setSites} />
            </div>
          </div>
        )}
        <button type="submit" disabled={busy} className={`mt-5 ${PRIMARY}`}>
          {busy && <Loader2 size={16} className="animate-spin" />} Add
        </button>
      </form>

      {error && (
        <p
          role="alert"
          className="mt-6 border-l-2 border-brand-orange bg-background px-4 py-3 text-base"
        >
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-6 border-l-2 border-foreground/30 bg-background px-4 py-3 text-base">
          {notice}
        </p>
      )}

      {[
        ["Team members", team, `${team.length} of ${state.teamSeats} seats used, plus you.`],
        ["Clients", clients, `${clients.length} of ${state.clientSeats} seats used.`],
      ].map(([title, list, note]) => (
        <div key={title as string} className="mt-8">
          <p className="text-xs font-bold uppercase text-muted-foreground">{title as string}</p>
          <p className="mt-1 text-sm text-muted-foreground">{note as string}</p>
          {(list as Member[]).length > 0 && (
            <ul className="mt-3 divide-y divide-foreground/10 border border-foreground/15">
              {(list as Member[]).map((m) => (
                <MemberRow key={m.id} m={m} sites={state.sites} busy={busy} act={act} />
              ))}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}
