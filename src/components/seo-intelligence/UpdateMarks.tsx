// Google ranking updates marked on a clicks chart (9 December 2026): a dashed
// orange line where each update started, with its name on hover, so a drop can
// be read against Google's changes without leaving the chart. Progress draws
// its own; this is for the other charts.
import { useEffect, useState } from "react";
import { getUpdateDates } from "../../lib/updates-api";
import { fmtDate } from "../../lib/format";

type Mark = { title: string; begin: string };
let cache: Promise<Mark[]> | null = null;

/** Update start dates, fetched once per page. */
export function useUpdateDates(): Mark[] {
  const [list, setList] = useState<Mark[]>([]);
  useEffect(() => {
    let live = true;
    const pending = (cache ??= getUpdateDates().catch(() => []));
    void pending.then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, []);
  return list;
}

/** Dashed lines for updates that fall inside the chart. `xFor` returns null outside it. */
export function UpdateMarks({
  updates,
  xFor,
  top,
  bottom,
}: {
  updates: Mark[];
  xFor: (date: string) => number | null;
  top: number;
  bottom: number;
}) {
  return (
    <>
      {updates.map((u) => {
        const x = xFor(u.begin);
        if (x === null) return null;
        return (
          <g key={u.begin + u.title}>
            <title>{`${u.title}, started ${fmtDate(u.begin, false)}`}</title>
            <line
              x1={x}
              x2={x}
              y1={top}
              y2={bottom}
              strokeDasharray="3 3"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
              className="stroke-brand-orange/70"
            />
          </g>
        );
      })}
    </>
  );
}

/** "Google update" key, to sit under a chart that has marks. */
export function UpdateKey() {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <span className="h-3 border-l border-dashed border-brand-orange" aria-hidden />
      Google update
    </span>
  );
}

/** Maps a date to x on a time axis from `start` to `end` (YYYY-MM-DD or ISO), or null outside it. */
export function timeAxis(start: string, end: string, x0: number, x1: number) {
  const a = Date.parse(start.slice(0, 10));
  const b = Date.parse(end.slice(0, 10));
  return (date: string): number | null => {
    const t = Date.parse(date.slice(0, 10));
    if (!(b > a) || t < a || t > b) return null;
    return x0 + ((t - a) / (b - a)) * (x1 - x0);
  };
}
