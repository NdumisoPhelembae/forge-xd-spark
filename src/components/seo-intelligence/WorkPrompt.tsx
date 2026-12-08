// A quiet line offering ForgeXD's help, shown only where the owner's own numbers
// show a real loss (9 December 2026). Never shown to team members or client view
// accounts; once dismissed it stays hidden for 90 days in that browser.
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Callout, calloutAction } from "./Patterns";
import { useIsOwner } from "./plan-context";

const DAYS_90 = 90 * 86_400_000;

export function WorkPrompt({
  id,
  title,
  children,
  className = "mt-6",
}: {
  /** Which prompt, so each is dismissed on its own. */
  id: "gap" | "audit" | "progress";
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const owner = useIsOwner();
  const [hidden, setHidden] = useState(true);
  const key = `fx_work_prompt_${id}`;
  useEffect(() => {
    try {
      const at = Number(window.localStorage.getItem(key) ?? 0);
      setHidden(Boolean(at && Date.now() - at < DAYS_90));
    } catch {
      setHidden(false);
    }
  }, [key]);
  if (!owner || hidden) return null;
  const dismiss = () => {
    try {
      window.localStorage.setItem(key, String(Date.now()));
    } catch {
      // Storage can be unavailable; hiding for this visit is enough.
    }
    setHidden(true);
  };
  return (
    <Callout
      kind="insight"
      className={`${className} print:hidden`}
      title={title}
      action={
        <span className="flex flex-wrap items-center gap-4">
          <a href="/app#work" className={calloutAction}>
            Work with ForgeXD <ArrowRight size={15} aria-hidden />
          </a>
          <button
            type="button"
            onClick={dismiss}
            className="min-h-11 text-sm text-muted-foreground hover:text-foreground"
          >
            Not now
          </button>
        </span>
      }
    >
      {children}
    </Callout>
  );
}
