// AI assistants: connect Claude or another assistant to SEO Intelligence
// through the MCP connector, and see or remove connected assistants.
import { useConfirm } from "./ConfirmDialog";
import { fmtDate } from "../../lib/format";
import { useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { Bot, Check, Copy, Loader2, ShieldCheck, Unplug } from "lucide-react";
import { disconnectAssistant, type ConnectorState } from "../../lib/connector-api";

const PRIMARY =
  "inline-flex items-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";

const date = (iso: string) => fmtDate(iso);

const QUESTIONS = [
  "What should I fix this week on my site?",
  "Which keywords are losing the most clicks, and what titles would fix them?",
  "Did the title changes I made last month work?",
  "Rewrite the titles for my 3 biggest Visibility Gap keywords.",
  "Which pages get visits from ChatGPT and Perplexity?",
  "Where are my competitors beating me in the UK?",
];

export function AssistantsPanel({
  state,
  onUpgrade,
}: {
  state: ConnectorState;
  onUpgrade: () => void;
}) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(state.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="mt-6 border border-foreground/15 bg-card p-6 md:p-10">
      {confirmDialog}
      <p className="text-xs font-bold uppercase text-brand-orange">ForgeXD MCP Connector</p>
      <h2 className="mt-3 max-w-3xl font-display text-3xl font-medium leading-tight">
        Ask your AI assistant about your SEO
      </h2>
      <p className="mt-4 max-w-3xl text-base leading-7 text-muted-foreground">
        Connect SEO Intelligence to Claude, or any assistant that supports MCP connectors, with the
        ForgeXD MCP Connector. Then ask in your own words. The assistant reads your Visibility Gap,
        CTR tests, page changes, site audit, cannibalisation, competitors and Google Analytics, and
        answers with ForgeXD's methods. It can also write title and meta description rewrites to the
        CTR Optimization rules and save them as drafts in your CTR Optimization tab. You review each
        draft, publish it on your site and start the test yourself: the assistant never publishes or
        changes anything else.
      </p>

      {state.isClient ? (
        <p className="mt-8 border-l-2 border-brand-orange bg-background px-5 py-4 text-base">
          Client access is view only. Ask the account owner for team access to connect an AI
          assistant.
        </p>
      ) : !state.allowed ? (
        <div className="mt-8 border-l-2 border-brand-orange bg-background px-5 py-4">
          <p className="text-base">The ForgeXD MCP Connector comes with every paid plan.</p>
          <button
            type="button"
            onClick={onUpgrade}
            className="mt-3 text-sm font-semibold text-brand-orange hover:text-brand-ember"
          >
            See plans
          </button>
        </div>
      ) : (
        <>
          <div className="mt-8 border border-foreground/15 bg-background p-5">
            <p className="text-sm font-semibold">Connector address</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <code className="min-w-0 flex-1 break-all border border-foreground/15 bg-card px-3 py-2.5 text-base">
                {state.url}
              </code>
              <button type="button" onClick={copy} className={PRIMARY}>
                {copied ? <Check size={16} /> : <Copy size={16} />}
                {copied ? "Copied" : "Copy address"}
              </button>
            </div>
          </div>

          <div className="mt-8 grid gap-8 lg:grid-cols-2">
            <div>
              <h3 className="font-display text-xl font-medium">Connect Claude</h3>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-base leading-7">
                <li>
                  In Claude, open <strong>Settings</strong>, then <strong>Connectors</strong>.
                </li>
                <li>
                  Click <strong>Add custom connector</strong>. Name it{" "}
                  <strong>ForgeXD MCP Connector</strong> and paste the address above.
                </li>
                <li>
                  Click <strong>Connect</strong>. Sign in with the Google account you use here and
                  click <strong>Allow</strong>.
                </li>
                <li>
                  In a new chat, turn the ForgeXD MCP Connector on from the tools menu and ask away.
                </li>
              </ol>
              <h3 className="mt-6 font-display text-xl font-medium">Other assistants</h3>
              <p className="mt-2 text-base leading-7 text-muted-foreground">
                Any assistant or app that supports remote MCP servers with sign in works the same
                way: add a remote server, paste the address, and approve it here.
              </p>
            </div>
            <div>
              <h3 className="font-display text-xl font-medium">Try asking</h3>
              <ul className="mt-3 space-y-2">
                {QUESTIONS.map((q) => (
                  <li key={q} className="flex gap-2 text-base leading-7">
                    <Bot size={18} className="mt-1 shrink-0 text-brand-orange" /> {q}
                  </li>
                ))}
              </ul>
              <p className="mt-4 flex gap-2 text-sm leading-6 text-muted-foreground">
                <ShieldCheck size={18} className="shrink-0 text-brand-olive" />
                Your assistant sees the same sites and data you see here, for the account you are
                working in when you approve it. Your assistant's own privacy terms apply to what you
                ask it.
              </p>
            </div>
          </div>
        </>
      )}

      <h3 className="mt-10 font-display text-xl font-medium">Connected assistants</h3>
      {state.assistants.length === 0 ? (
        <p className="mt-3 text-base text-muted-foreground">None yet.</p>
      ) : (
        <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15">
          {state.assistants.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div>
                <p className="font-semibold">{a.name}</p>
                <p className="text-sm text-muted-foreground">
                  Connected {date(a.connectedOn)}
                  {a.lastUsed ? `, last used ${date(a.lastUsed)}` : ", not used yet"}
                </p>
              </div>
              <button
                type="button"
                disabled={busy === a.id}
                onClick={async () => {
                  if (
                    !(await confirm({
                      title: `Disconnect ${a.name}?`,
                      body: "It will no longer read your SEO Intelligence data. You can connect it again at any time.",
                      confirm: "Disconnect",
                    }))
                  )
                    return;
                  setBusy(a.id);
                  await disconnectAssistant({ data: { id: a.id } }).catch(() => null);
                  await router.invalidate();
                  setBusy(null);
                }}
                className="inline-flex items-center gap-2 border border-red-700/60 px-4 py-2.5 text-sm font-semibold text-red-700 transition-colors hover:border-red-700 hover:bg-red-700 hover:text-white disabled:opacity-60 dark:text-red-400"
              >
                {busy === a.id ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Unplug size={16} />
                )}
                Disconnect
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
