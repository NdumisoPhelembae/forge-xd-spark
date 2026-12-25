// The date of the last Google check, for ForgeXD admins only. The server sends
// `check` to admins alone, so nobody else can see it, on screen or in the data.
import { fmtDate } from "../../lib/format";
import type { LastCheck } from "../../lib/last-check";

export function LastCheckNote({ check }: { check: LastCheck | undefined }) {
  if (!check) return null;
  const behind = check.recent < check.of;
  return (
    <p className="mt-3 text-sm text-muted-foreground print:hidden">
      <span className="font-semibold text-foreground">Admin only.</span> Last Google check:{" "}
      <span className={behind ? "font-semibold text-destructive" : "font-semibold text-foreground"}>
        {check.at ? fmtDate(check.at) : "never"}
      </span>
      . {check.recent} of {check.of} keywords checked in the last 8 days.
    </p>
  );
}
