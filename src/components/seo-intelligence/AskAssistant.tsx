// "Ask your assistant": a ready-made question for the user's own AI assistant,
// which answers it from their ForgeXD data through the connector. Opens Claude
// with the question filled in, or copies it for any other assistant.
import { Check, Copy, MessageSquare } from "lucide-react";
import { useState } from "react";
import { useIsFree } from "./plan-context";

export function AskAssistant({ question, label }: { question: string; label: string }) {
  const [copied, setCopied] = useState(false);
  // The assistant connector is not on Free, so its questions are not shown there.
  if (useIsFree()) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 border border-foreground/15 bg-background px-4 py-3">
      <MessageSquare size={16} className="shrink-0 text-brand-orange" />
      <p className="min-w-0 flex-1 text-sm leading-6">
        <span className="font-semibold">{label}</span>
        <span className="block text-muted-foreground">“{question}”</span>
      </p>
      <a
        href={`https://claude.ai/new?q=${encodeURIComponent(question)}`}
        target="_blank"
        rel="noreferrer"
        className="text-sm font-semibold text-brand-orange underline underline-offset-4"
      >
        Ask Claude
      </a>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(question);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            setCopied(false);
          }
        }}
        className="inline-flex items-center gap-1 text-sm underline underline-offset-4"
      >
        {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
