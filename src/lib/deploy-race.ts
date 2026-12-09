// A deploy rebuilds the app in place: for a few seconds the build folder is
// emptied and refilled while the old process is still running, so a module it
// loads lazily in that window is briefly missing (9 December 2026: a scheduler
// tick at 09:19 UTC failed this way 37 seconds into a deploy, and the same
// file was back moments later). That is not a fault to report; the next tick
// runs on the new build. Pure.

/** True when an error is a lazily loaded app file missing during a deploy. */
export function isDeployRace(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; message?: unknown };
  const message = typeof e.message === "string" ? e.message : "";
  return (
    (e.code === "ERR_MODULE_NOT_FOUND" || /Cannot find module/.test(message)) &&
    /\/\.output(-live)?\//.test(message)
  );
}
