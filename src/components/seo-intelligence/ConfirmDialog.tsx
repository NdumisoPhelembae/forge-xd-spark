// One confirmation dialog for actions that remove or disconnect something.
// Cancel on the left and focused first, the red action on the right, Escape
// and a click outside cancel. Replaces the browser's own confirm box.
import { useEffect, useState, type ReactNode } from "react";

type Ask = { title: string; body?: ReactNode; confirm: string };

export function useConfirm(): [(ask: Ask) => Promise<boolean>, ReactNode] {
  const [open, setOpen] = useState<(Ask & { resolve: (ok: boolean) => void }) | null>(null);
  const close = (ok: boolean) => {
    open?.resolve(ok);
    setOpen(null);
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const ask = (a: Ask) => new Promise<boolean>((resolve) => setOpen({ ...a, resolve }));
  const dialog = open ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-brand-ink/50 p-4 print:hidden"
      onClick={() => close(false)}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        className="w-full max-w-md border border-foreground/15 bg-card p-6 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-title" className="font-display text-xl font-medium">
          {open.title}
        </h2>
        {open.body && (
          <div className="mt-2 text-base leading-7 text-muted-foreground">{open.body}</div>
        )}
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => close(false)}
            className="border border-foreground/25 px-4 py-2 text-sm font-semibold hover:border-foreground/60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => close(true)}
            className="bg-brand-ember px-4 py-2 text-sm font-semibold text-white hover:bg-brand-ember/90"
          >
            {open.confirm}
          </button>
        </div>
      </div>
    </div>
  ) : null;
  return [ask, dialog];
}
