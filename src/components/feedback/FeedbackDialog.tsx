// The feedback and suggestions form (18 December 2026). One short dialog,
// opened from a quiet button: the SEO Intelligence header and the line after a
// free audit's results. Nothing pops up by itself and nothing repeats in the
// results, so it never reads like another advert.
import { useServerFn } from "@tanstack/react-start";
import { CircleCheck, Loader2 } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import {
  FEEDBACK_KINDS,
  FEEDBACK_KIND_NAME,
  FEEDBACK_KIND_PROMPT,
  FEEDBACK_TOOL_NAME,
  MAX_FEEDBACK_MESSAGE,
  type FeedbackKind,
  type FeedbackTool,
} from "../../lib/feedback";
import { sendFeedback } from "../../lib/feedback-api";

const fieldClass =
  "w-full border border-foreground/25 bg-background px-4 py-3 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-brand-orange";

export function FeedbackDialog({
  tool,
  area,
  signedInEmail,
  children,
}: {
  tool: FeedbackTool;
  /** Where in the tool, such as the SEO Intelligence tab that is open. */
  area?: string | null;
  /** Set in SEO Intelligence: replies go there, so no email field is shown. */
  signedInEmail?: string | null;
  /** The button that opens the form. */
  children: ReactNode;
}) {
  const send = useServerFn(sendFeedback);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FeedbackKind>("suggestion");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [state, setState] = useState<"" | "sending" | "sent">("");
  const [error, setError] = useState("");

  function change(next: boolean) {
    setOpen(next);
    // Start fresh next time once a message went through.
    if (!next && state === "sent") {
      setState("");
      setMessage("");
      setKind("suggestion");
    }
    if (!next) setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (state === "sending") return;
    setError("");
    setState("sending");
    try {
      const response = await send({
        data: {
          kind,
          tool,
          area: area ?? "",
          page: window.location.pathname,
          message,
          email: signedInEmail ? "" : email,
          website,
        },
      });
      if (response.ok) {
        setState("sent");
        return;
      }
      setError(response.error);
    } catch {
      setError("We could not send this right now. Please try again in a few minutes.");
    }
    setState("");
  }

  const toolName = FEEDBACK_TOOL_NAME[tool];
  const tooLong = message.length > MAX_FEEDBACK_MESSAGE;

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto rounded-none border-foreground/15 bg-card p-6 sm:rounded-none md:p-8 print:hidden">
        {state === "sent" ? (
          <div role="status" className="flex flex-col items-start gap-4 pr-6">
            <CircleCheck size={28} className="text-brand-olive" aria-hidden />
            <DialogTitle className="t-page">Thanks, we have it</DialogTitle>
            <DialogDescription className="text-base leading-7 text-muted-foreground">
              We read every message and use them to decide what to fix and build next in{" "}
              {toolName}.
              {signedInEmail || email.trim()
                ? " If we need more detail, we will email you."
                : ""}
            </DialogDescription>
            <button
              type="button"
              onClick={() => change(false)}
              className="btn btn-primary mt-2"
            >
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="relative">
            <p className="eyebrow text-brand-orange">{toolName}</p>
            <DialogTitle className="t-page mt-2 pr-6">Share feedback or an idea</DialogTitle>
            <DialogDescription className="mt-2 text-base leading-7 text-muted-foreground">
              Tell us what works, what is missing or what broke. We read every message.
            </DialogDescription>

            <fieldset className="mt-6">
              <legend className="text-sm font-semibold">What is it about?</legend>
              <div role="radiogroup" className="mt-3 flex flex-wrap gap-2">
                {FEEDBACK_KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={kind === k}
                    onClick={() => setKind(k)}
                    className={`min-h-11 border px-4 text-sm font-semibold transition-colors ${
                      kind === k
                        ? "border-foreground bg-foreground text-background"
                        : "border-foreground/20 text-muted-foreground hover:border-foreground/50 hover:text-foreground"
                    }`}
                  >
                    {FEEDBACK_KIND_NAME[k]}
                  </button>
                ))}
              </div>
            </fieldset>

            <label htmlFor={`${id}-message`} className="mt-6 block text-sm font-semibold">
              {FEEDBACK_KIND_PROMPT[kind]}
            </label>
            <textarea
              id={`${id}-message`}
              required
              rows={5}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              aria-invalid={error || tooLong ? true : undefined}
              aria-describedby={`${id}-count${error ? ` ${id}-error` : ""}`}
              className={`${fieldClass} mt-2 resize-y`}
            />
            <p
              id={`${id}-count`}
              className={`mt-1 text-right text-xs ${tooLong ? "text-red-700" : "text-muted-foreground"}`}
            >
              {message.length.toLocaleString("en-US")} of{" "}
              {MAX_FEEDBACK_MESSAGE.toLocaleString("en-US")}
            </p>

            {signedInEmail ? (
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                If we need more detail, we will reply to {signedInEmail}.
              </p>
            ) : (
              <>
                <label htmlFor={`${id}-email`} className="mt-3 block text-sm font-semibold">
                  Your email{" "}
                  <span className="font-normal text-muted-foreground">
                    (optional, only if you want a reply)
                  </span>
                </label>
                <input
                  id={`${id}-email`}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  className={`${fieldClass} mt-2`}
                />
              </>
            )}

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

            {error && (
              <p id={`${id}-error`} role="alert" className="mt-4 text-sm text-red-700">
                {error}
              </p>
            )}

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-5 text-muted-foreground">
                Used only to improve ForgeXD. See our{" "}
                <a
                  href="/privacy-policy#what-we-collect"
                  className="underline underline-offset-4 hover:text-brand-orange"
                >
                  privacy policy
                </a>
                .
              </p>
              <button
                type="submit"
                disabled={state === "sending" || message.trim().length < 5 || tooLong}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-45"
              >
                {state === "sending" ? (
                  <>
                    <Loader2 size={16} className="animate-spin" aria-hidden /> Sending
                  </>
                ) : (
                  "Send"
                )}
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
