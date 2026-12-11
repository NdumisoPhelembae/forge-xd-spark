import { useServerFn } from "@tanstack/react-start";
import { useId, useState, type FormEvent } from "react";
import { CircleCheck, Loader2, Mail } from "lucide-react";
import { emailAuditReport } from "../../lib/free-audit-report-api";
import type { SharedAudit } from "../../lib/free-audit-share";

// "Email me this report" (11 December 2026): a private link to a saved copy of
// the audit, emailed to the visitor so they can come back, fix the page and run
// it again. Offered after the audit, never needed to see the results.

const fieldClass =
  "w-full border border-foreground/25 bg-background px-4 py-3 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-brand-orange";

export function EmailReport({ audit }: { audit: SharedAudit }) {
  const send = useServerFn(emailAuditReport);
  const id = useId();
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [state, setState] = useState<"" | "sending" | "sent">("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (state === "sending") return;
    setError("");
    setState("sending");
    try {
      const response = await send({ data: { email, website, audit } });
      if (response.ok) {
        setState("sent");
        return;
      }
      setError(response.error);
    } catch {
      setError("We could not send the email right now. Please try again in a few minutes.");
    }
    setState("");
  }

  if (state === "sent") {
    return (
      <div
        role="status"
        className="flex items-start gap-3 border border-foreground/15 bg-background p-5"
      >
        <CircleCheck size={18} className="mt-0.5 shrink-0 text-brand-olive" />
        <p className="text-sm leading-6">
          <strong className="font-semibold">Sent to {email.trim().toLowerCase()}.</strong>{" "}
          <span className="text-muted-foreground">
            Check your inbox for an email from ForgeXD with the link to this report. If it is not
            there in a few minutes, look in your spam folder.
          </span>
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="relative border border-foreground/15 bg-background p-5"
      aria-labelledby={`${id}-title`}
      noValidate
    >
      <p id={`${id}-title`} className="flex items-center gap-2 text-sm font-semibold">
        <Mail size={16} className="text-brand-orange" /> Email me this report
      </p>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        Get a private link to this report. Come back after you fix the page and run the audit again
        to see what changed. No account or password.
      </p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <label htmlFor={`${id}-email`} className="sr-only">
          Your email address
        </label>
        <input
          id={`${id}-email`}
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : `${id}-note`}
          className={fieldClass}
        />
        {/* Left empty by people; bots that fill every field are ignored. */}
        <div
          aria-hidden="true"
          className="absolute -left-[10000px] top-0 h-px w-px overflow-hidden"
        >
          <label>
            Website
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={state === "sending" || !email.trim()}
          className="inline-flex shrink-0 items-center justify-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-45"
        >
          {state === "sending" ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Sending…
            </>
          ) : (
            "Email me the link"
          )}
        </button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-3 text-sm leading-6 text-brand-ember">
          {error}
        </p>
      )}
      <p id={`${id}-note`} className="mt-3 text-xs leading-5 text-muted-foreground">
        We save the results, not your full draft, and use your address only to send you the link,
        never for marketing. Saved reports are deleted after 12 months. See our{" "}
        <a href="/privacy-policy" className="underline underline-offset-2 hover:text-brand-orange">
          privacy policy
        </a>
        .
      </p>
    </form>
  );
}
