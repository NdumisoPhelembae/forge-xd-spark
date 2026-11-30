// Suggested clusters from the latest site audit crawl. The user checks each
// suggestion, keeps or drops posts, fixes types, then creates the cluster.
import { ArrowRight, Loader2 } from "lucide-react";
import { useState } from "react";
import { POST_TYPES, type PostType } from "../../lib/clusters";
import type { SuggestedCluster } from "../../lib/cluster-suggest";
import {
  acceptClusterSuggestion,
  getClusterSuggestions,
  markNotOffer,
} from "../../lib/clusters-api";
import type { SuggestState } from "../../lib/server/clusters.server";

export type Act = <T extends { ok: boolean; error?: string }>(
  key: string,
  task: () => Promise<T>,
) => Promise<T | null>;

const INPUT =
  "w-full border border-foreground/20 bg-background px-3 py-2.5 text-base outline-none focus:border-brand-orange";
const PRIMARY =
  "inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";
const SECONDARY =
  "inline-flex items-center gap-2 border border-foreground/25 px-4 py-2.5 text-sm font-semibold transition-colors hover:border-foreground disabled:opacity-60";

type Kept = { url: string; title: string; type: PostType };

function SuggestionCard({
  s,
  busy,
  onCreate,
  onNotOffer,
}: {
  s: SuggestedCluster;
  busy: boolean;
  onCreate: (v: { name: string; posts: Kept[] }) => void;
  onNotOffer: () => void;
}) {
  const [name, setName] = useState(s.name);
  const [posts, setPosts] = useState(s.posts.map((p) => ({ ...p, keep: !p.inCluster })));
  const kept = posts.filter((p) => p.keep);
  return (
    <article className="border border-foreground/15 bg-card p-5">
      <label className="block max-w-xl">
        <span className="text-sm font-semibold">Offer</span>
        <input value={name} onChange={(e) => setName(e.target.value)} className={`mt-2 ${INPUT}`} />
      </label>
      <p className="mt-2 break-all text-sm text-muted-foreground">
        Destination:{" "}
        <a
          href={s.destination}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-4 hover:text-brand-orange"
        >
          {s.destination}
        </a>
      </p>
      <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15 bg-background">
        {posts.map((p, i) => (
          <li
            key={p.url}
            className="grid gap-3 p-3 text-sm md:grid-cols-[auto_1fr_auto] md:items-center"
          >
            <input
              type="checkbox"
              aria-label={`Include ${p.title}`}
              checked={p.keep}
              onChange={(e) =>
                setPosts(posts.map((x, j) => (j === i ? { ...x, keep: e.target.checked } : x)))
              }
              className="accent-brand-orange"
            />
            <div className="min-w-0">
              <a
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="font-semibold underline underline-offset-4 hover:text-brand-orange"
              >
                {p.title}
              </a>
              <a
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="block break-all text-xs text-muted-foreground hover:text-brand-orange"
              >
                {p.url}
              </a>
              {!p.titleFound && (
                <p className="text-brand-orange">
                  The crawl could not read a title here. Open the page to check it.
                </p>
              )}
              <p className="text-muted-foreground">
                {p.linksToDestination
                  ? "Already links to the destination"
                  : "Does not link to the destination yet"}
                {p.inCluster && ` · already in "${p.inCluster}"`}
              </p>
            </div>
            <select
              aria-label={`Type of ${p.title}`}
              value={p.type}
              onChange={(e) =>
                setPosts(
                  posts.map((x, j) => (j === i ? { ...x, type: e.target.value as PostType } : x)),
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
          </li>
        ))}
      </ul>
      {s.missing.length > 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          Missing post types: {s.missing.join(", ")}.
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-4">
        {!s.existing && (
          <button
            type="button"
            disabled={busy}
            onClick={onNotOffer}
            className="order-2 text-sm font-semibold text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            This is a blog post, not an offer
          </button>
        )}
        {s.existing ? (
          <p className="text-sm font-semibold">Already a cluster: "{s.existing}"</p>
        ) : (
          <button
            type="button"
            disabled={busy || !kept.length || !name.trim()}
            onClick={() =>
              onCreate({ name, posts: kept.map(({ url, title, type }) => ({ url, title, type })) })
            }
            className={PRIMARY}
          >
            {busy && <Loader2 size={16} className="animate-spin" />}
            Create this cluster ({kept.length} post{kept.length === 1 ? "" : "s"})
          </button>
        )}
      </div>
    </article>
  );
}

export function ClusterSuggestions({
  act,
  busyKey,
  onOpenAudit,
}: {
  act: Act;
  busyKey: string | null;
  onOpenAudit: () => void;
}) {
  const [state, setState] = useState<SuggestState | null>(null);
  const [created, setCreated] = useState<string[]>([]);
  const load = async () => {
    const r = await act("suggest", () => getClusterSuggestions());
    if (r && "state" in r) setState(r.state as SuggestState);
  };
  return (
    <div className="mt-8 border border-brand-orange/40 bg-background p-5 md:p-6">
      <p className="font-display text-xl font-medium">Not sure what clusters you have?</p>
      <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">
        We read your latest site audit, find the pages that sell an offer, and group your articles
        around them by topic and by the links already between them. Check each suggestion before you
        create it: rules get most groupings right, not all of them.
      </p>
      {!state && (
        <button
          type="button"
          disabled={busyKey === "suggest"}
          onClick={load}
          className={`mt-4 ${PRIMARY}`}
        >
          {busyKey === "suggest" && <Loader2 size={16} className="animate-spin" />}
          Suggest clusters from my site
        </button>
      )}
      {state && !state.ready && (
        <div className="mt-4">
          <p className="text-base">{state.reason}</p>
          <button type="button" onClick={onOpenAudit} className={`mt-3 ${SECONDARY}`}>
            Go to the Site audit <ArrowRight size={16} />
          </button>
        </div>
      )}
      {state?.ready && (
        <div className="mt-5 space-y-6">
          <p className="text-sm text-muted-foreground">
            From the crawl on{" "}
            {new Date(state.crawledAt).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            : {state.suggestions.articleCount} articles, {state.suggestions.clusters.length}{" "}
            suggested cluster{state.suggestions.clusters.length === 1 ? "" : "s"}.{" "}
            <button
              type="button"
              onClick={load}
              className="font-semibold text-brand-orange underline underline-offset-4"
            >
              Refresh
            </button>
          </p>
          {state.suggestions.clusters
            .filter((s) => !created.includes(s.destination))
            .map((s) => (
              <SuggestionCard
                key={s.destination}
                s={s}
                busy={busyKey === `accept-${s.destination}`}
                onCreate={async (v) => {
                  const r = await act(`accept-${s.destination}`, () =>
                    acceptClusterSuggestion({
                      data: { name: v.name, destination: s.destination, posts: v.posts },
                    }),
                  );
                  if (r) setCreated([...created, s.destination]);
                }}
                onNotOffer={async () => {
                  const r = await act(`accept-${s.destination}`, () =>
                    markNotOffer({ data: { url: s.destination } }),
                  );
                  // Its articles may belong to another offer now, so rebuild the suggestions.
                  if (r) await load();
                }}
              />
            ))}
          {state.suggestions.clusters.length === 0 && (
            <p className="text-base">
              We could not match articles to an offer page. Offer pages are found by their address
              (such as /services/ or /courses/) or a title naming a service, course or programme.
              You can still add a cluster by hand below.
            </p>
          )}
          {state.suggestions.offersWithoutPosts.length > 0 && (
            <div>
              <p className="text-sm font-semibold">Offers with no articles pointing at them yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Each one is a cluster waiting to be written.
              </p>
              <ul className="mt-2 space-y-1 text-sm">
                {state.suggestions.offersWithoutPosts.map((o) => (
                  <li
                    key={o.url}
                    className="break-all border-l-2 border-foreground/20 bg-card px-3 py-1.5"
                  >
                    {o.title} · <span className="text-muted-foreground">{o.url}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {state.suggestions.topicsWithoutDestination.length > 0 && (
            <div>
              <p className="text-sm font-semibold">Topics with articles but no offer page</p>
              <p className="mt-1 text-sm text-muted-foreground">
                These articles share a topic but have nowhere to send readers. Build an offer page
                for the topic, or link the articles to an offer you already have.
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {state.suggestions.topicsWithoutDestination.map((g) => (
                  <div key={g.topic} className="border border-foreground/15 bg-card p-4">
                    <p className="font-semibold">
                      "{g.topic}" · {g.posts.length} article{g.posts.length === 1 ? "" : "s"}
                    </p>
                    <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                      {g.posts.slice(0, 6).map((p) => (
                        <li key={p.url}>{p.title}</li>
                      ))}
                      {g.posts.length > 6 && <li>and {g.posts.length - 6} more</li>}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
