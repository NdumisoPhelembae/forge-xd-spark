// "Top spot held by" for keyword tables: the site at position 1 in the latest
// stored Google search check, with "Track it" to add the keyword to the
// Competitor matrix (which queues its weekly check). One fetch per table.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { addMatrixKeywords, getTopSpots } from "../../lib/matrix-api";
import type { TopSpots } from "../../lib/server/top-spots.server";

type Ctx = {
  data: TopSpots | null;
  track: (keyword: string) => Promise<void>;
  pending: string | null;
  error: string | null;
};

const TopSpotCtx = createContext<Ctx | null>(null);

export function TopSpotsProvider({
  keywords,
  children,
}: {
  keywords: string[];
  children: ReactNode;
}) {
  const key = useMemo(() => keywords.map((k) => k.toLowerCase()).join("\n"), [keywords]);
  const [data, setData] = useState<TopSpots | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const list = key ? key.split("\n") : [];
    if (!list.length) return;
    getTopSpots({ data: { keywords: list } })
      .then((d) => {
        if (live) setData(d);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key]);
  async function track(keyword: string) {
    setPending(keyword);
    setError(null);
    const r = await addMatrixKeywords({ data: { keywords: [keyword] } }).catch(() => null);
    setPending(null);
    if (!r?.ok) {
      setError(r?.error ?? "Something went wrong. Please try again.");
      return;
    }
    if (r.added === 0) {
      setError("Your Competitor matrix has no keyword slots left on this plan.");
      return;
    }
    setData((d) => (d ? { ...d, tracked: [...d.tracked, keyword.toLowerCase()] } : d));
  }
  return (
    <TopSpotCtx.Provider value={{ data, track, pending, error }}>{children}</TopSpotCtx.Provider>
  );
}

/** Whether there is anything to show, so tables leave the column out otherwise. */
function useReady(): boolean {
  const c = useContext(TopSpotCtx);
  return Boolean(c?.data && (Object.keys(c.data.spots).length > 0 || c.data.canTrack));
}

export function TopSpotHeader({ className }: { className: string }) {
  if (!useReady()) return null;
  return (
    <th scope="col" className={className}>
      Top spot held by
    </th>
  );
}

export function TopSpotError() {
  const c = useContext(TopSpotCtx);
  if (!c?.error) return null;
  return (
    <p role="alert" className="mt-3 text-sm font-semibold text-destructive">
      {c.error}
    </p>
  );
}

export function TopSpotCell({ keyword, className }: { keyword: string; className: string }) {
  const c = useContext(TopSpotCtx);
  const ready = useReady();
  if (!ready || !c?.data) return null;
  const k = keyword.toLowerCase();
  const spot = c.data.spots[k];
  const tracked = c.data.tracked.includes(k);
  return (
    <td className={`${className} whitespace-nowrap`}>
      {spot ? (
        spot.you ? (
          <span className="font-semibold text-brand-olive">You</span>
        ) : (
          <a
            href={spot.url}
            target="_blank"
            rel="noreferrer"
            title={`Position 1 when last checked, ${spot.checkedOn}`}
            className="font-semibold hover:text-brand-orange"
          >
            {spot.domain}
          </a>
        )
      ) : (
        <span
          className="text-muted-foreground"
          title="This search has not been checked on Google yet. Track it to check it weekly."
        >
          Not checked yet
        </span>
      )}
      <span className="block text-sm print:hidden">
        {tracked ? (
          <a href="#matrix" className="text-muted-foreground hover:text-brand-orange">
            In your matrix
          </a>
        ) : c.data.canTrack ? (
          <button
            type="button"
            disabled={c.pending === k}
            onClick={() => void c.track(k)}
            className="font-semibold text-brand-orange disabled:opacity-60"
          >
            {c.pending === k ? "Adding" : "Track it"}
          </button>
        ) : null}
      </span>
    </td>
  );
}
