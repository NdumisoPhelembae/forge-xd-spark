// Shared ways to show information across the tool (Ndumiso, 8 December 2026).
// Every tab follows one order: what this is, the key numbers, what needs the
// user, the data, then how it is worked out. Notes are sorted by what they ask
// of the user, so a broken setting never looks like a definition:
//   fix      something the user must change (orange card, steps behind a button)
//   insight  an opportunity in their data (olive card, one action)
//   caution  the data may be off (small amber line)
//   note     context worth knowing (plain grey)
// Numbers from the user's data are bold; fixed wording stays lighter.
import { AlertTriangle, ChevronDown, Info, Lightbulb, Sparkles } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

export type CalloutKind = "fix" | "insight" | "caution" | "note";

const STYLE: Record<CalloutKind, { box: string; icon: ReactNode; label: string | null }> = {
  fix: {
    box: "border border-brand-orange/45 bg-brand-orange/[0.07]",
    icon: <AlertTriangle size={20} className="mt-0.5 shrink-0 text-brand-ember" aria-hidden />,
    label: "Fix needed",
  },
  insight: {
    box: "border border-brand-olive/40 bg-brand-olive/[0.08]",
    icon: <Sparkles size={20} className="mt-0.5 shrink-0 text-brand-olive" aria-hidden />,
    label: null,
  },
  caution: {
    box: "border border-amber-400/60 bg-amber-50",
    icon: <Lightbulb size={20} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />,
    label: "Check this",
  },
  note: {
    box: "border border-foreground/12 bg-background",
    icon: <Info size={20} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />,
    label: null,
  },
};

/**
 * One message: a bold title that says it in a line, at most a sentence or two
 * under it, an optional action on the right, and optional steps behind a toggle.
 */
export function Callout({
  kind,
  title,
  children,
  action,
  details,
  detailsLabel = "Show me how",
  className = "",
}: {
  kind: CalloutKind;
  /** Leave out for a one line note: the text then reads at full strength. */
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  details?: ReactNode;
  detailsLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const s = STYLE[kind];
  return (
    <div
      role={kind === "fix" ? "alert" : undefined}
      className={`${s.box} px-4 py-4 md:px-5 ${className}`}
    >
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-80 gap-3">
          {s.icon}
          <div className="min-w-0">
            {title && (
              <p className="t-body font-semibold">
                {s.label && (
                  <span className={kind === "fix" ? "text-brand-ember" : "text-amber-800"}>
                    {s.label}:{" "}
                  </span>
                )}
                {title}
              </p>
            )}
            {children && (
              <div className={`t-body t-measure ${title ? "mt-1" : ""}`}>{children}</div>
            )}
          </div>
        </div>
        {(action || details) && (
          <div className="flex shrink-0 flex-wrap items-center gap-3 pl-8 md:pl-0 print:hidden">
            {details && (
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                className="inline-flex min-h-11 items-center gap-1.5 border border-foreground/25 bg-card px-4 text-sm font-semibold hover:border-foreground/60"
              >
                {open ? "Hide steps" : detailsLabel}
                <ChevronDown
                  size={15}
                  className={`transition-transform ${open ? "rotate-180" : ""}`}
                  aria-hidden
                />
              </button>
            )}
            {action}
          </div>
        )}
      </div>
      {details && open && (
        <div className="t-body t-measure mt-4 border-t border-foreground/10 pl-8 pt-4">
          {details}
        </div>
      )}
    </div>
  );
}

/** The action on a callout: a link or a button, styled the same. */
export const calloutAction =
  "inline-flex min-h-11 items-center gap-1.5 border border-foreground/25 bg-card px-4 text-sm font-semibold hover:border-foreground/60";

/** Numbered steps, for a fix the user has to make somewhere else. */
export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-2">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center bg-foreground text-sm font-bold text-background">
            {i + 1}
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ol>
  );
}

/** The key numbers of a tab: label small, number big. */
/**
 * Columns for a row of tiles, so no row ends with an empty grey cell: one tile
 * fills the width, three sit in one row, and an odd last tile on two columns
 * takes both.
 */
export function tileColumns(n: number): string {
  if (n <= 1) return "grid-cols-1";
  if (n === 2) return "grid-cols-2";
  if (n === 3) return "grid-cols-1 sm:grid-cols-3";
  if (n === 4) return "grid-cols-2 lg:grid-cols-4";
  return "grid-cols-2 lg:grid-cols-5 [&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1";
}

export function StatTiles({
  items,
  className = "mt-6",
}: {
  items: { label: string; value: ReactNode; sub?: ReactNode }[];
  className?: string;
}) {
  return (
    <dl
      className={`grid gap-px border border-foreground/15 bg-foreground/15 ${tileColumns(items.length)} ${className}`}
    >
      {items.map((item) => (
        <div key={item.label} className="bg-card p-4 md:p-5">
          <dt className="t-label text-muted-foreground">{item.label}</dt>
          <dd className="t-number mt-2">{item.value}</dd>
          {item.sub && <dd className="mt-1 text-sm text-muted-foreground">{item.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** A definition behind a small info icon, next to the word it explains. */
export function InfoHint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`What ${label} means`}
        className="inline-flex h-6 w-6 items-center justify-center align-middle text-muted-foreground hover:text-foreground print:hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <Info size={14} aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        className="w-72 rounded-none border-foreground/15 text-left text-sm font-normal normal-case leading-6 text-foreground"
        align="start"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** How a tab's numbers are worked out: closed by default, at the bottom. */
export function MethodNotes({
  title = "How these numbers are worked out",
  items,
}: {
  title?: string;
  items: ReactNode[];
}) {
  const shown = items.filter(Boolean);
  if (!shown.length) return null;
  return (
    <details className="group mt-10 border-t border-foreground/10 pt-5 print:hidden">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-base font-semibold [&::-webkit-details-marker]:hidden">
        <ChevronDown
          size={18}
          className="-rotate-90 transition-transform group-open:rotate-0"
          aria-hidden
        />
        {title}
      </summary>
      <ul className="t-body t-measure mt-3 list-disc space-y-2 pl-11 text-muted-foreground">
        {shown.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </details>
  );
}

/** Something went wrong with what the user just did: red, next to the control. */
export function ErrorMessage({
  children,
  className = "mt-4",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      role="alert"
      className={`border border-destructive/40 bg-destructive/5 px-4 py-3 text-base text-destructive ${className}`}
    >
      {children}
    </p>
  );
}

/**
 * A mix shown as one thin bar (9 December 2026): each part's share of the whole
 * at a glance, with a key that gives the counts. Parts with nothing are left out.
 */
export function SplitBar({
  parts,
  label,
  className = "mt-4",
}: {
  parts: Array<{ label: string; value: number; color: string }>;
  /** What the bar shows, for screen readers. */
  label: string;
  className?: string;
}) {
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((n, p) => n + p.value, 0);
  if (!total) return null;
  return (
    <div className={className}>
      <div
        className="flex h-3 gap-0.5"
        role="img"
        aria-label={`${label}: ${shown.map((p) => `${p.label} ${p.value}`).join(", ")}`}
      >
        {shown.map((p) => (
          <span
            key={p.label}
            className={p.color}
            style={{ width: `${(p.value / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {shown.map((p) => (
          <li key={p.label} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 ${p.color}`} aria-hidden />
            {p.label} <span className="font-semibold tabular-nums">{p.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
