// Keyword ideas from competitors' rankings: searches a competitor ranks for in
// the top 20, with your own position if you have one. Pulled once a month.
import { fmtDate, fmtNum } from "../../lib/format";
import { Lightbulb, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { getIdeas, refreshIdeasFn } from "../../lib/matrix-api";
import type { IdeasState } from "../../lib/server/matrix.server";

const PAGE = 100;

export function MatrixIdeas({
  competitors,
  room,
  onTrack,
}: {
  competitors: string[];
  room: number;
  onTrack: (keywords: string[]) => Promise<boolean>;
}) {
  const [state, setState] = useState<IdeasState | null>(null);
  const [busy, setBusy] = useState<"load" | "pull" | "track" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missingOnly, setMissingOnly] = useState(true);
  const [sharedOnly, setSharedOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [picked, setPicked] = useState<string[]>([]);

  const load = async (pull: boolean) => {
    setBusy(pull ? "pull" : "load");
    setError(null);
    try {
      const r = pull ? await refreshIdeasFn() : await getIdeas();
      if (!r.ok) setError(r.error);
      else setState(r.state as IdeasState);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const list = useMemo(() => {
    if (!state) return [];
    const q = query.trim().toLowerCase();
    return state.ideas.filter(
      (i) =>
        !i.tracked &&
        (!missingOnly || i.you === null) &&
        (!sharedOnly || i.competitors.length >= 2) &&
        (!q || i.keyword.includes(q)),
    );
  }, [state, missingOnly, sharedOnly, query]);

  const date = (iso: string) => fmtDate(iso);

  return (
    <section className="mt-10 border border-foreground/15 bg-background p-5 md:p-6">
      <p className="flex items-center gap-2 font-display text-xl font-medium">
        <Lightbulb size={20} className="text-brand-orange" /> Keyword ideas from your competitors
      </p>
      <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">
        The searches your competitors rank for in the top 20, with your own position when you have
        one. Searches where they rank and you do not are the gaps to look at first. Pulled once a
        month.
      </p>
      {!state && (
        <button
          type="button"
          disabled={busy !== null || !competitors.length}
          onClick={() => void load(false)}
          className="mt-4 inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {busy === "load" && <Loader2 size={16} className="animate-spin" />}
          {competitors.length ? "Show keyword ideas" : "Add a competitor first"}
        </button>
      )}
      {state && !state.fetchedAt && (
        <div className="mt-4">
          <p className="text-base">No ideas pulled for this site yet.</p>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void load(true)}
            className="mt-3 inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60"
          >
            {busy === "pull" && <Loader2 size={16} className="animate-spin" />}
            {busy === "pull" ? "Reading your competitors' rankings" : "Find keyword ideas"}
          </button>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-brand-orange">{error}</p>}
      {state?.fetchedAt && (
        <div className="mt-5">
          <p className="text-sm text-muted-foreground">
            Pulled {date(state.fetchedAt)} · {state.ideas.length} searches · next pull from{" "}
            {date(state.nextAt!)}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={missingOnly}
                onChange={(e) => setMissingOnly(e.target.checked)}
              />
              Only where you are not in the top 20
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={sharedOnly}
                onChange={(e) => setSharedOnly(e.target.checked)}
              />
              Ranked by 2 or more competitors
            </label>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by word"
              aria-label="Filter ideas by word"
              className="border border-foreground/20 bg-card px-3 py-1.5"
            />
            <span className="text-muted-foreground">{list.length} shown</span>
          </div>
          <div className="mt-4 overflow-x-auto border border-foreground/15 bg-card">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-background text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-3" aria-label="Pick" />
                  <th className="px-3 py-3">Search</th>
                  <th className="px-3 py-3 text-right">Volume</th>
                  <th className="px-3 py-3 text-right">CPC</th>
                  <th className="px-3 py-3">Intent</th>
                  {competitors.map((c, i) => (
                    <th key={c} className="px-3 py-3" title={c}>
                      {String.fromCharCode(65 + i)}
                    </th>
                  ))}
                  <th className="px-3 py-3">You</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/10">
                {list.slice(0, shown).map((i) => (
                  <tr key={i.keyword}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`Track ${i.keyword}`}
                        checked={picked.includes(i.keyword)}
                        onChange={(e) =>
                          setPicked(
                            e.target.checked
                              ? [...picked, i.keyword]
                              : picked.filter((p) => p !== i.keyword),
                          )
                        }
                      />
                    </td>
                    <td className="px-3 py-2 font-semibold">{i.keyword}</td>
                    <td className="px-3 py-2 text-right">
                      {i.volume !== null && i.volume !== undefined ? fmtNum(i.volume) : ""}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {i.cpc !== null ? `$${i.cpc.toFixed(2)}` : ""}
                    </td>
                    <td className="px-3 py-2">{i.intent}</td>
                    {competitors.map((c) => {
                      const hit = i.competitors.find((x) => x.domain === c);
                      return (
                        <td key={c} className="px-3 py-2">
                          {hit ? (
                            <a
                              href={hit.url}
                              target="_blank"
                              rel="noreferrer"
                              className="underline underline-offset-2 hover:text-brand-orange"
                            >
                              {hit.rank}
                            </a>
                          ) : (
                            ""
                          )}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2">
                      {i.you ?? <span className="text-muted-foreground">Not in top 20</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {list.length > shown && (
            <button
              type="button"
              onClick={() => setShown(shown + PAGE)}
              className="mt-3 text-sm font-semibold text-brand-orange"
            >
              Show {Math.min(PAGE, list.length - shown)} more
            </button>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!picked.length || busy !== null || picked.length > room}
              onClick={async () => {
                setBusy("track");
                if (await onTrack(picked)) {
                  setPicked([]);
                  await load(false);
                }
                setBusy(null);
              }}
              className="inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60"
            >
              {busy === "track" && <Loader2 size={16} className="animate-spin" />}
              Track {picked.length || ""} selected
            </button>
            <span className="text-sm text-muted-foreground">
              {room} more keyword{room === 1 ? "" : "s"} fit on your plan for this site.
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
