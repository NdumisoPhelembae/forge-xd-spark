// Cluster architecture audit (Topical Authority Playbook). One cluster per
// offer: six decision-driving posts linked to each other and to one
// destination page, which converts and does not link back.
import { fmtDate } from "../../lib/format";
import { useRouter } from "@tanstack/react-router";
import { ArrowRight, Check, Loader2, Minus, Pencil, Plus, Trash2, X } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import {
  POST_TYPES,
  TYPE_HELP,
  brandjackingShare,
  type CheckStatus,
  type PostType,
} from "../../lib/clusters";
import {
  addClusterPosts,
  checkClusterFn,
  deleteClusterFn,
  removeClusterPost,
  saveCluster,
  setClusterPostType,
  type ClustersState,
} from "../../lib/clusters-api";
import type { ClusterView } from "../../lib/server/clusters.server";
import { ClusterSuggestions } from "./ClusterSuggestions";

const INPUT =
  "w-full border border-foreground/20 bg-background px-3 py-2.5 text-base outline-none focus:border-brand-orange";
const PRIMARY =
  "inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";
const SECONDARY =
  "inline-flex items-center gap-2 border border-foreground/25 px-4 py-2.5 text-sm font-semibold transition-colors hover:border-foreground disabled:opacity-60";

const STATUS: Record<CheckStatus, { label: string; style: string }> = {
  pass: { label: "Pass", style: "border-brand-olive bg-brand-olive text-primary-foreground" },
  warn: { label: "Check", style: "border-foreground/40 text-foreground" },
  fail: { label: "Fix", style: "border-brand-orange text-brand-orange" },
};

type Act = <T extends { ok: boolean; error?: string }>(
  key: string,
  task: () => Promise<T>,
) => Promise<T | null>;

function Yes({ on }: { on: boolean }) {
  return on ? (
    <Check size={16} className="inline text-brand-olive" aria-label="Yes" />
  ) : (
    <X size={16} className="inline text-brand-orange" aria-label="No" />
  );
}

function ClusterForm({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: { name: string; destination: string };
  busy: boolean;
  onSave: (v: { name: string; destination: string }) => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState(initial);
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSave(v);
      }}
      className="grid gap-4 border border-foreground/15 bg-background p-5 md:grid-cols-[1fr_1.4fr_auto] md:items-end"
    >
      <label className="block">
        <span className="text-sm font-semibold">Offer</span>
        <input
          required
          value={v.name}
          onChange={(e) => setV({ ...v, name: e.target.value })}
          placeholder="SEO services"
          className={`mt-2 ${INPUT}`}
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold">Destination page</span>
        <input
          required
          value={v.destination}
          onChange={(e) => setV({ ...v, destination: e.target.value })}
          placeholder="https://yoursite.com/seo-services/"
          className={`mt-2 ${INPUT}`}
        />
      </label>
      <div className="flex gap-3">
        <button type="submit" disabled={busy} className={PRIMARY}>
          {busy && <Loader2 size={16} className="animate-spin" />} Save
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-2 text-sm font-semibold text-muted-foreground hover:text-foreground"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function ClusterCard({
  cluster,
  busyKey,
  act,
}: {
  cluster: ClusterView;
  busyKey: string | null;
  act: Act;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [urls, setUrls] = useState("");
  const [skipped, setSkipped] = useState<string[]>([]);
  const r = cluster.result;
  const busy = (k: string) => busyKey === `${k}-${cluster.id}`;
  const coreCount = new Set(
    cluster.posts.filter((p) => p.type !== "Brandjacking").map((p) => p.type),
  ).size;

  return (
    <article className="border border-foreground/15 p-5 md:p-6">
      {editing ? (
        <ClusterForm
          initial={{ name: cluster.name, destination: cluster.destination }}
          busy={busy("save")}
          onCancel={() => setEditing(false)}
          onSave={async (v) => {
            if (
              await act(`save-${cluster.id}`, () => saveCluster({ data: { id: cluster.id, ...v } }))
            )
              setEditing(false);
          }}
        />
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="font-display text-2xl font-medium">{cluster.name}</h3>
            <p className="mt-1 break-all text-sm text-muted-foreground">
              Destination:{" "}
              <a
                href={cluster.destination}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-4 hover:text-brand-orange"
              >
                {cluster.destination}
              </a>
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {coreCount} of 6 post types · {cluster.posts.length} post
              {cluster.posts.length === 1 ? "" : "s"}
              {r && ` · ${r.passed} of ${r.total} checks pass`}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {confirmDelete ? (
              <>
                <span className="text-sm">Delete this cluster and its post list?</span>
                <button
                  type="button"
                  onClick={() =>
                    act(`del-${cluster.id}`, () => deleteClusterFn({ data: { id: cluster.id } }))
                  }
                  className="text-sm font-semibold text-destructive"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="text-sm text-muted-foreground"
                >
                  Keep
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  aria-label={`Edit ${cluster.name}`}
                  onClick={() => setEditing(true)}
                >
                  <Pencil size={16} />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${cluster.name}`}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={16} />
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {cluster.posts.length > 0 && (
        <div className="mt-5 overflow-x-auto border border-foreground/15">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-background text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Post</th>
                <th className="px-4 py-3">Type</th>
                {r && <th className="px-4 py-3 text-center">Links to destination</th>}
                {r && <th className="px-4 py-3 text-center">Links to posts</th>}
                {r && <th className="px-4 py-3 text-center">Linked from posts</th>}
                <th className="px-4 py-3" aria-label="Remove" />
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/10">
              {cluster.posts.map((p) => {
                const m = r?.matrix.find((x) => x.postId === p.id);
                return (
                  <tr key={p.id} className="align-top">
                    <td className="px-4 py-3">
                      <a
                        href={p.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold underline underline-offset-4 hover:text-brand-orange"
                      >
                        {p.title || p.url}
                      </a>
                      {m && !m.ok && <p className="mt-1 text-brand-orange">Could not be loaded</p>}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Type of ${p.title || p.url}`}
                        value={p.type}
                        onChange={(e) =>
                          act(`type-${cluster.id}`, () =>
                            setClusterPostType({
                              data: { id: cluster.id, postId: p.id, type: e.target.value },
                            }),
                          )
                        }
                        className="border border-foreground/20 bg-background px-2 py-1.5 text-sm"
                      >
                        {POST_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </td>
                    {r && (
                      <td className="px-4 py-3 text-center">
                        {m ? <Yes on={m.toDestination} /> : <Minus size={16} className="inline" />}
                      </td>
                    )}
                    {r && (
                      <td
                        className={`px-4 py-3 text-center ${m && m.toPosts < 2 ? "font-semibold text-brand-orange" : ""}`}
                      >
                        {m?.toPosts ?? ""}
                      </td>
                    )}
                    {r && <td className="px-4 py-3 text-center">{m?.fromPosts ?? ""}</td>}
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        aria-label={`Remove ${p.title || p.url} from the cluster`}
                        onClick={() =>
                          act(`rm-${cluster.id}`, () =>
                            removeClusterPost({ data: { id: cluster.id, postId: p.id } }),
                          )
                        }
                      >
                        <X size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {cluster.planned && cluster.planned.length > 0 && (
        <div className="mt-5 border-l-2 border-brand-orange/50 pl-4">
          <p className="text-sm font-semibold">
            Planned on the calendar: {cluster.planned.length} piece
            {cluster.planned.length === 1 ? "" : "s"}
          </p>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {cluster.planned.map((p) => (
              <li key={p.id}>
                <a
                  href="#calendar"
                  className="font-semibold text-foreground hover:text-brand-orange"
                >
                  {p.headline}
                </a>{" "}
                · {p.status}
                {p.publishOn && ` · ${fmtDate(p.publishOn)}`}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">
            Add the address here once a piece is live, so its links are checked with the rest.
          </p>
        </div>
      )}

      <form
        className="mt-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const list = urls.split(/\s+/).filter(Boolean);
          if (!list.length) return;
          const res = await act(`add-${cluster.id}`, () =>
            addClusterPosts({ data: { id: cluster.id, urls: list } }),
          );
          if (res && "skipped" in res) {
            setUrls("");
            setSkipped(res.skipped as string[]);
          }
        }}
      >
        <label className="block">
          <span className="text-sm font-semibold">Add posts</span>
          <span className="mt-0.5 block text-sm text-muted-foreground">
            One address per line. The type is guessed from each title; change it if it is wrong.
          </span>
          <textarea
            value={urls}
            onChange={(e) => setUrls(e.target.value)}
            rows={3}
            placeholder={"https://yoursite.com/how-much-does-it-cost-to-hire-an-seo-agency/"}
            className={`mt-2 ${INPUT}`}
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="submit" disabled={busy("add") || !urls.trim()} className={SECONDARY}>
            {busy("add") ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Add
            posts
          </button>
          <button
            type="button"
            disabled={busy("check") || !cluster.posts.length}
            onClick={() =>
              act(`check-${cluster.id}`, () => checkClusterFn({ data: { id: cluster.id } }))
            }
            className={PRIMARY}
          >
            {busy("check") && <Loader2 size={16} className="animate-spin" />}
            {busy("check") ? "Reading the pages" : r ? "Check again" : "Check this cluster"}
          </button>
        </div>
        {skipped.length > 0 && (
          <p className="mt-3 text-sm text-brand-orange">
            Added, but could not be read yet: {skipped.join("; ")}
          </p>
        )}
      </form>

      {r && (
        <div className="mt-8">
          <p className="text-xs font-bold uppercase text-brand-orange">
            Checked {fmtDate(r.checkedAt)}
          </p>
          <ul className="mt-3 divide-y divide-foreground/10 border border-foreground/15">
            {r.checks.map((c) => (
              <li key={c.id} className="grid gap-3 p-4 md:grid-cols-[1fr_auto]">
                <div className="text-base leading-7">
                  <p className="font-semibold">{c.label}</p>
                  <p className="text-muted-foreground">{c.detail}</p>
                  {c.fix && <p className="mt-1">{c.fix}</p>}
                  {c.items && c.items.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {c.items.map((i) => (
                        <li
                          key={i}
                          className="break-all border-l-2 border-foreground/20 bg-background px-3 py-1.5 text-sm"
                        >
                          {i}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <span
                  className={`h-fit border px-2.5 py-1 text-xs font-bold uppercase ${STATUS[c.status].style}`}
                >
                  {STATUS[c.status].label}
                </span>
              </li>
            ))}
          </ul>
          {r.nextToPublish.length > 0 && (
            <div className="mt-6">
              <p className="text-sm font-semibold">Write next, in the playbook's order</p>
              <ol className="mt-2 space-y-2">
                {r.nextToPublish.map((t: PostType) => (
                  <li
                    key={t}
                    className="border border-foreground/15 bg-background p-4 text-base leading-7"
                  >
                    <span className="font-semibold">{t} post.</span> Answers:{" "}
                    {TYPE_HELP[t].question}{" "}
                    <span className="text-muted-foreground">
                      Title formula: {TYPE_HELP[t].formula}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function ClustersPanel({
  state,
  onUpgrade,
  onOpenAudit,
}: {
  state: ClustersState;
  onUpgrade: () => void;
  onOpenAudit: () => void;
}) {
  const router = useRouter();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const act: Act = async (key, task) => {
    setBusyKey(key);
    setError(null);
    try {
      const r = await task();
      if (!r.ok) {
        setError(r.error ?? "Something went wrong.");
        return null;
      }
      await router.invalidate();
      return r;
    } catch {
      setError("Something went wrong. Please try again.");
      return null;
    } finally {
      setBusyKey(null);
    }
  };

  const shell = (children: ReactNode) => (
    <section className="mt-10 border border-foreground/15 bg-card p-6 md:p-10">{children}</section>
  );

  if (!state.available)
    return shell(
      <>
        <p className="text-xs font-bold uppercase text-brand-orange">Cluster architecture audit</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          Is every post pulling buyers toward your offer?
        </h2>
        <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
          Checks each content cluster against the ForgeXD Topical Authority Playbook: the six
          decision driving post types, links between the posts, a link from every post to the
          destination page, and a destination page that converts instead of sending buyers back.
        </p>
        <button type="button" onClick={onUpgrade} className={`mt-6 ${PRIMARY} py-4`}>
          See Pro <ArrowRight size={16} />
        </button>
      </>,
    );
  if (!state.siteUrl)
    return shell(<p className="text-lg">Add a site above to audit its clusters.</p>);

  const allTypes = state.clusters.flatMap((c) => c.posts.map((p) => p.type));
  const brand = brandjackingShare(allTypes);

  return shell(
    <>
      <p className="text-xs font-bold uppercase text-brand-orange">Clusters</p>
      <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
        Clusters on {state.siteUrl}
      </h2>
      <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
        A cluster is a group of articles on one topic that all link to the page that sells your
        offer. Build one per offer, with posts on cost, comparisons, questions, examples and lists.
        The articles bring visitors in; the offer page turns them into customers, so it does not
        need to link back.
      </p>
      {allTypes.length > 0 && (
        <p
          className={`mt-4 text-sm ${brand.overLimit ? "font-semibold text-brand-orange" : "text-muted-foreground"}`}
        >
          Brandjacking is {Math.round(brand.share * 100)}% of the posts in your clusters
          {brand.overLimit
            ? ", above the 20% limit. Too much builds other people's authority instead of yours."
            : " (keep it at 20% or less)."}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-6 border-l-2 border-brand-orange bg-background px-4 py-3 text-base"
        >
          {error}
        </p>
      )}
      <ClusterSuggestions act={act} busyKey={busyKey} onOpenAudit={onOpenAudit} />
      <div className="mt-8 space-y-6">
        {state.clusters.map((c) => (
          <ClusterCard key={c.id} cluster={c} busyKey={busyKey} act={act} />
        ))}
      </div>
      <div className="mt-6">
        {adding ? (
          <ClusterForm
            initial={{ name: "", destination: "" }}
            busy={busyKey === "new"}
            onCancel={() => setAdding(false)}
            onSave={async (v) => {
              if (await act("new", () => saveCluster({ data: { id: 0, ...v } }))) setAdding(false);
            }}
          />
        ) : (
          <button type="button" onClick={() => setAdding(true)} className={SECONDARY}>
            <Plus size={16} />{" "}
            {state.clusters.length ? "Add another cluster" : "Add your first cluster"}
          </button>
        )}
      </div>
    </>,
  );
}
