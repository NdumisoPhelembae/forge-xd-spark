// Content briefs on the Opportunities tab: a "Brief" button on quick wins and
// rising searches, the list of briefs, and each brief laid out with what to
// cover, questions to answer, length, links and the writing rules. Copy as
// Markdown, or ask Claude to write it through the ForgeXD MCP Connector.
import { useRouter } from "@tanstack/react-router";
import { Check, Copy, FileText, Loader2, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import {
  deleteContentBrief,
  planBrief,
  requestContentBrief,
  type BriefsState,
} from "../../lib/brief-api";
import { briefMarkdown, type ContentBrief } from "../../lib/content-brief";
import { AskAssistant } from "./AskAssistant";
import { BriefWriteupBox } from "./AiReads";

export function BriefButton({
  keyword,
  state,
  onError,
}: {
  keyword: string;
  state: BriefsState | null;
  onError: (message: string) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  // The error shows right under the button that was clicked, not elsewhere on the page.
  const [error, setError] = useState<string | null>(null);
  if (!state?.available) return null;
  const existing = state.briefs.find((b) => b.keyword === keyword.toLowerCase());
  if (existing?.status === "ready")
    return (
      <a
        href={`#brief-${existing.id}`}
        className="whitespace-nowrap text-sm font-semibold underline underline-offset-4"
      >
        View brief
      </a>
    );
  if (existing?.status === "waiting")
    return (
      <span className="whitespace-nowrap text-xs text-muted-foreground">Brief on its way</span>
    );
  return (
    <span className="inline-block">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const r = await requestContentBrief({ data: { keyword } });
            if (!r.ok) {
              setError(r.error);
              onError(r.error);
            }
            await router.invalidate();
          } catch {
            setError("Something went wrong. Please try again.");
          } finally {
            setBusy(false);
          }
        }}
        className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-brand-orange underline underline-offset-4 disabled:opacity-60"
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}{" "}
        {busy ? "Requesting" : "Get a brief"}
      </button>
      {error && (
        <span role="alert" className="mt-1 block max-w-56 text-xs leading-5 text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-5">
      <p className="text-sm font-bold uppercase text-muted-foreground">{title}</p>
      <div className="mt-2 text-base leading-7">{children}</div>
    </div>
  );
}

const List = ({ items }: { items: string[] }) => (
  <ul className="list-disc space-y-1 pl-5">
    {items.map((x) => (
      <li key={x}>{x}</li>
    ))}
  </ul>
);

function BriefView({
  brief,
  site,
  briefId,
}: {
  brief: ContentBrief;
  site: string;
  briefId?: number;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="border-t border-foreground/10 px-5 py-5">
      <p className="text-sm text-muted-foreground">
        {brief.intent} search in {brief.country}, built {brief.createdOn} from the pages ranking
        now.
      </p>
      <p className="mt-3 border-l-2 border-brand-orange bg-background px-4 py-3 text-base">
        {brief.yourPage ? (
          <>
            Your page already ranks{brief.yourPage.position ? ` at ${brief.yourPage.position}` : ""}
            :{" "}
            <a href={brief.yourPage.url} target="_blank" rel="noreferrer" className="underline">
              {brief.yourPage.url}
            </a>
            . Update it rather than writing a new page, so two pages do not compete.
          </>
        ) : (
          "No page of yours ranks for this yet: write a new page for it."
        )}
      </p>
      <Block title="Length">
        About {brief.wordTarget.typical.toLocaleString("en-GB")} words, at least{" "}
        {brief.wordTarget.min.toLocaleString("en-GB")}.
      </Block>
      {brief.mustCover.length > 0 && (
        <Block title="Cover what the ranking pages all cover">
          <List items={brief.mustCover} />
        </Block>
      )}
      {brief.unanswered.length > 0 && (
        <Block title="Answer what they leave out">
          <List items={brief.unanswered} />
        </Block>
      )}
      {brief.fewCover.length > 0 && (
        <Block title="Angles only one page covers">
          <List items={brief.fewCover} />
        </Block>
      )}
      {brief.questions.length > 0 && (
        <Block title="Questions people also ask">
          <List items={brief.questions} />
        </Block>
      )}
      {brief.aiOverview.shown && (
        <Block title="AI Overview">
          Google shows an AI Overview for this search
          {brief.aiOverview.cited.length
            ? `, citing ${brief.aiOverview.cited.slice(0, 5).join(", ")}`
            : ""}
          . Answer the question plainly in the first 150 words, with specific figures, so it can be
          cited.
        </Block>
      )}
      {brief.links.length > 0 && (
        <Block title="Internal links to add to this page">
          <List items={brief.links.map((l) => `From ${l.title || l.from}`)} />
        </Block>
      )}
      <Block title="Write to these rules">
        <List items={brief.rules} />
      </Block>
      <Block title="Pages ranking now">
        <ol className="space-y-1">
          {brief.pages.map((p) => (
            <li key={p.url} className="text-sm leading-6">
              {p.rank}.{" "}
              <a
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="font-medium hover:text-brand-orange"
              >
                {p.title || p.domain}
              </a>{" "}
              <span className="text-muted-foreground">
                {p.domain} · {p.wordCount.toLocaleString("en-GB")} words
              </span>
            </li>
          ))}
        </ol>
      </Block>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(briefMarkdown(brief));
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              setCopied(false);
            }
          }}
          className="inline-flex items-center gap-2 border border-foreground/30 px-4 py-2 text-sm font-semibold hover:border-brand-orange"
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}{" "}
          {copied ? "Copied" : "Copy brief as Markdown"}
        </button>
      </div>
      {briefId !== undefined && <BriefWriteupBox briefId={briefId} />}
      <div className="mt-4">
        <AskAssistant
          label="Write it with your assistant"
          question={`Using ForgeXD, get the content brief for "${brief.keyword}" on ${site} and write the ${
            brief.yourPage ? "updated page" : "article"
          } to its rules.`}
        />
      </div>
    </div>
  );
}

export function BriefsSection({ state, site }: { state: BriefsState | null; site: string }) {
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(null);
  const [planning, setPlanning] = useState<number | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const waiting = state?.briefs.some((b) => b.status === "waiting");
  // While a search check is on its way, look again every 30 seconds.
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void router.invalidate(), 30_000);
    return () => clearInterval(t);
  }, [waiting, router]);
  useEffect(() => {
    const id = Number(window.location.hash.match(/^#brief-(\d+)$/)?.[1]);
    if (id) setOpen(id);
  }, []);
  if (!state?.available || !state.briefs.length) return null;
  return (
    <section className="mt-10">
      <p className="text-xs font-bold uppercase text-brand-orange">Content briefs</p>
      <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">
        What to write or update for a search, from the pages ranking now. {state.left} of{" "}
        {state.limit} briefs left this month.
      </p>
      <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15 bg-background">
        {state.briefs.map((b) => (
          <li key={b.id} id={`brief-${b.id}`}>
            <div className="flex flex-wrap items-center gap-3 px-5 py-4">
              <button
                type="button"
                disabled={b.status !== "ready"}
                onClick={() => setOpen(open === b.id ? null : b.id)}
                className="min-w-0 flex-1 text-left font-semibold disabled:cursor-default"
              >
                {b.keyword}
              </button>
              <span className="text-sm text-muted-foreground">
                {b.status === "waiting"
                  ? "Checking the search, usually a few minutes"
                  : b.status === "failed"
                    ? b.error
                    : open === b.id
                      ? "Hide"
                      : "Open"}
              </span>
              {b.status === "waiting" && <Loader2 size={14} className="animate-spin" />}
              {b.status === "ready" &&
                (b.calendarId ? (
                  <a
                    href="#calendar"
                    className="text-sm font-semibold text-muted-foreground hover:text-brand-orange"
                  >
                    On the calendar
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={planning === b.id}
                    onClick={async () => {
                      setPlanning(b.id);
                      setPlanError(null);
                      const r = await planBrief({ data: { id: b.id } }).catch(() => null);
                      setPlanning(null);
                      if (!r?.ok)
                        setPlanError(r?.error ?? "Something went wrong. Please try again.");
                      await router.invalidate();
                    }}
                    className="text-sm font-semibold text-brand-orange disabled:opacity-60"
                  >
                    {planning === b.id ? "Adding" : "Add to calendar"}
                  </button>
                ))}
              <button
                type="button"
                aria-label={`Delete the brief for ${b.keyword}`}
                onClick={async () => {
                  await deleteContentBrief({ data: { id: b.id } }).catch(() => null);
                  await router.invalidate();
                }}
                className="p-1 text-muted-foreground hover:text-brand-orange"
              >
                <Trash2 size={14} />
              </button>
            </div>
            {open === b.id && b.brief && <BriefView brief={b.brief} site={site} briefId={b.id} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
