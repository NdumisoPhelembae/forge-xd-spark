// The AI layer inside the tabs (Ndumiso, 5 December 2026). Built in, no
// credits: the cannibalisation Watch read, listening themes and competitors'
// pain points, and the report summary. On demand, with credits: the brief
// write-up, why they're cited and you're not, and review reply drafts. Each
// part hides itself when AI is not on for the account.
import { useEffect, useState } from "react";
import { Check, Copy, Loader2, Sparkles } from "lucide-react";
import {
  getBriefWriteup,
  getListeningReads,
  writeBriefWriteup,
  writeReviewReply,
  writeWhyCited,
} from "../../lib/ai-layer-api";
import type { BriefWriteup, ReportSummary, WatchRead, WhyCited } from "../../lib/ai-layer";
import type { ListeningReads } from "../../lib/server/ai-layer.server";
import { FEATURE_ESTIMATE } from "../../lib/ai-credits";
import { fmtDate } from "../../lib/format";
import { useAiOn } from "./useAiOn";
import { ErrorMessage } from "./Patterns";

const aiLabel = "inline-flex items-center gap-2 text-xs font-bold uppercase text-brand-orange";
const aiButton =
  "inline-flex items-center gap-2 border border-brand-orange/50 px-4 py-2 text-sm font-semibold text-brand-orange transition-colors hover:bg-brand-orange hover:text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50";

function ErrorLine({ text }: { text: string | null }) {
  if (!text) return null;
  return <ErrorMessage className="mt-3">{text}</ErrorMessage>;
}

function Used({ credits }: { credits: number | null }) {
  if (credits === null) return null;
  return (
    <p className="mt-2 text-xs text-muted-foreground">
      {credits === 0
        ? "Saved earlier, no credits used."
        : `${credits} credit${credits === 1 ? "" : "s"} used.`}
    </p>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          setDone(false);
        }
      }}
      className="inline-flex items-center gap-2 border border-foreground/30 px-3 py-1.5 text-sm font-semibold hover:border-brand-orange"
    >
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? "Copied" : label}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Cannibalisation: the read of two pages on Watch.

const SAME: Record<WatchRead["same"], string> = {
  same: "AI read: these pages answer the same question",
  different: "AI read: these pages answer different questions",
  unclear: "AI read: not enough on the pages to tell",
};

export function WatchReadBox({
  read,
  loading,
  onRead,
}: {
  read: WatchRead | null | undefined;
  loading: boolean;
  onRead: () => void;
}) {
  if (read === undefined)
    return (
      <div className="border-t border-foreground/10 px-5 py-3">
        <button type="button" onClick={onRead} disabled={loading} className={aiButton}>
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{" "}
          {loading ? "Reading both pages" : "Read both pages with AI"}
        </button>
      </div>
    );
  if (read === null)
    return (
      <p className="border-t border-foreground/10 px-5 py-3 text-sm text-muted-foreground">
        AI could not read both pages. One may be a file (such as a PDF), blocked to visitors, or too
        thin to judge. No credits were used.
      </p>
    );
  return (
    <div className="border-t border-brand-orange/30 bg-background px-5 py-4">
      <p className={aiLabel}>
        <Sparkles size={14} /> {SAME[read.same]}
      </p>
      <ul className="mt-3 space-y-2 text-sm leading-6">
        {read.pages.map((p) => (
          <li key={p.url}>
            <span className="font-semibold">{pathOf(p.url)}: </span>
            <span className="text-muted-foreground">{p.intent}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-base leading-7">{read.why}</p>
      <p className="mt-2 text-base leading-7">
        <span className="font-semibold">Suggested: </span>
        {read.action}
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        An AI read of both pages&apos; titles, headings and opening text. The verdict stays on Watch
        until Google&apos;s results confirm it.
      </p>
    </div>
  );
}

function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search || "/";
  } catch {
    return url;
  }
}

// ---------------------------------------------------------------------------
// Social listening.

export function QuestionThemes() {
  const reads = useListeningReads();
  if (!reads?.available || !reads.themes.length) return null;
  return (
    <div className="border border-brand-orange/30 bg-card p-6 md:p-10">
      <p className={aiLabel}>
        <Sparkles size={14} /> This month&apos;s question themes
      </p>
      <p className="mt-3 text-base leading-7 text-muted-foreground">
        The questions below, grouped by AI, with an angle for each theme. Counts are the questions
        found, not guesses.
      </p>
      <ul className="mt-5 space-y-4">
        {reads.themes.map((t) => (
          <li key={t.title} className="border border-foreground/15 bg-background p-4">
            <p className="font-semibold">
              {t.title}{" "}
              <span className="font-normal text-muted-foreground">
                · {t.items.length} question{t.items.length === 1 ? "" : "s"}
              </span>
            </p>
            {t.angle && (
              <p className="mt-2 text-base leading-7">
                <span className="font-semibold">Angle: </span>
                {t.angle}
              </p>
            )}
            <details className="mt-2">
              <summary className="cursor-pointer text-sm text-muted-foreground">
                The questions
              </summary>
              <ul className="mt-2 space-y-1 text-sm">
                {t.items.map((q) => (
                  <li key={q.id}>
                    <a
                      href={q.url}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-brand-orange"
                    >
                      {q.title}
                    </a>{" "}
                    <span className="text-muted-foreground">· {q.domain}</span>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
      {reads.writtenAt && (
        <p className="mt-3 text-xs text-muted-foreground">
          Grouped on {fmtDate(reads.writtenAt)}. Refreshed weekly when new questions come in.
        </p>
      )}
    </div>
  );
}

export function PainPointGroups() {
  const reads = useListeningReads();
  if (!reads?.available || !reads.pain.length) return null;
  return (
    <div className="border border-brand-orange/30 bg-card p-6 md:p-10">
      <p className={aiLabel}>
        <Sparkles size={14} /> What competitors&apos; customers complain about most
      </p>
      <p className="mt-3 text-base leading-7 text-muted-foreground">
        Their 1 and 2 star reviews, grouped by AI. Each group says how many reviews share it, and
        what you could show on your own site to win those customers.
      </p>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {reads.pain.map((c) => (
          <div key={c.competitor} className="border border-foreground/15 bg-background p-4">
            <p className="font-semibold">{c.competitor}</p>
            <ul className="mt-3 space-y-3">
              {c.groups.map((g) => (
                <li key={g.title} className="text-sm leading-6">
                  <span className="font-semibold">{g.title}</span>{" "}
                  <span className="text-muted-foreground">
                    · {g.items.length} review{g.items.length === 1 ? "" : "s"}
                  </span>
                  {g.angle && <span className="block">{g.angle}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

let listening: Promise<ListeningReads | null> | null = null;

function useListeningReads(): ListeningReads | null {
  const [reads, setReads] = useState<ListeningReads | null>(null);
  useEffect(() => {
    let live = true;
    const asked = (listening ??= getListeningReads().catch(() => null));
    void asked.then((r) => live && setReads(r));
    return () => {
      live = false;
    };
  }, []);
  return reads;
}

export function ReviewReplyButton({ reviewId }: { reviewId: number }) {
  const on = useAiOn();
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [credits, setCredits] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!on) return null;
  if (reply)
    return (
      <div className="mt-3 border border-brand-olive/40 bg-brand-olive/[0.08] px-4 py-3">
        <p className={aiLabel}>
          <Sparkles size={14} /> Reply draft
        </p>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-6">{reply}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <CopyButton text={reply} label="Copy reply" />
          <span className="text-xs text-muted-foreground">
            Replace [contact details], check it reads like you, then post it on the review site.
          </span>
        </div>
        <Used credits={credits} />
      </div>
    );
  return (
    <div className="mt-2">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await writeReviewReply({ data: { reviewId } }).catch(() => ({
            ok: false as const,
            error: "That did not work. No credits were used.",
          }));
          setBusy(false);
          if (!r.ok) setError(r.error);
          else {
            setReply(r.reply);
            setCredits(r.credits);
          }
        }}
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand-orange underline underline-offset-4 disabled:opacity-60"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Draft a
        reply (about {FEATURE_ESTIMATE.review_reply} credits)
      </button>
      <ErrorLine text={error} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Report summary.

export function ReportSummaryBox({ summary }: { summary: ReportSummary | null | undefined }) {
  if (summary === undefined)
    return (
      <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground print:hidden">
        <Loader2 size={14} className="animate-spin" /> Writing the summary
      </p>
    );
  if (!summary) return null;
  return (
    <div className="mt-6 border-l-4 border-brand-orange bg-background px-5 py-4 print:break-inside-avoid">
      <p className="text-xs font-bold uppercase text-brand-orange">Summary</p>
      <p className="mt-2 font-display text-xl font-medium leading-8">{summary.headline}</p>
      {summary.points.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-base leading-7">
          {summary.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Brief write-up.

export function BriefWriteupBox({ briefId }: { briefId: number }) {
  const on = useAiOn();
  const [saved, setSaved] = useState<{ writeup: BriefWriteup; markdown: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [credits, setCredits] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    getBriefWriteup({ data: { briefId } })
      .then((r) => live && setSaved(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [on, briefId]);
  if (!on) return null;
  if (!saved)
    return (
      <div className="mt-6 border border-brand-orange/30 bg-background p-4">
        <p className={aiLabel}>
          <Sparkles size={14} /> Write it up with AI
        </p>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Turns this brief into an H1, an opening paragraph, a full outline and the questions to
          answer, ready to hand to a writer. About {FEATURE_ESTIMATE.brief} credits, and saved here
          once written.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await writeBriefWriteup({ data: { briefId } }).catch(() => ({
              ok: false as const,
              error: "That did not work. No credits were used.",
            }));
            setBusy(false);
            if (!r.ok) setError(r.error);
            else {
              setSaved({ writeup: r.writeup, markdown: r.markdown });
              setCredits(r.credits);
            }
          }}
          className={`mt-3 ${aiButton}`}
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{" "}
          {busy ? "Writing, about 20 seconds" : "Write the plan"}
        </button>
        <ErrorLine text={error} />
      </div>
    );
  const w = saved.writeup;
  return (
    <div className="mt-6 border border-brand-orange/30 bg-background p-4 md:p-6">
      <p className={aiLabel}>
        <Sparkles size={14} /> Writer&apos;s plan
      </p>
      <p className="mt-3 font-display text-xl font-medium">{w.h1}</p>
      {w.angle && (
        <p className="mt-2 text-base leading-7">
          <span className="font-semibold">Angle: </span>
          {w.angle}
        </p>
      )}
      <p className="mt-3 text-base leading-7 text-muted-foreground">{w.intro}</p>
      <ol className="mt-4 space-y-2">
        {w.outline.map((o, i) => (
          <li key={`${o.heading}${i}`} className={o.level === 3 ? "pl-6" : ""}>
            <span className={`text-sm ${o.level === 2 ? "font-semibold" : ""}`}>
              {o.level === 2 ? "H2" : "H3"} · {o.heading}
            </span>
            <span className="block text-sm text-muted-foreground">{o.covers}</span>
          </li>
        ))}
      </ol>
      {w.faqs.length > 0 && (
        <>
          <p className="mt-4 text-sm font-semibold">Questions to answer</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
            {w.faqs.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-4">
        <CopyButton text={saved.markdown} label="Copy the plan as Markdown" />
      </div>
      <Used credits={credits} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Why they're cited and you're not.

export function WhyCitedBox({
  questionId,
  platform,
  site,
}: {
  questionId: number;
  platform: string;
  site: string | null;
}) {
  const on = useAiOn();
  const [myUrl, setMyUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<WhyCited | null>(null);
  const [credits, setCredits] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!on) return null;
  if (result)
    return (
      <div className="mt-6 border border-brand-orange/30 bg-card p-4 md:p-6">
        <p className={aiLabel}>
          <Sparkles size={14} /> Why they&apos;re cited and you&apos;re not
        </p>
        <p className="mt-3 text-sm font-semibold">What the cited pages do</p>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-6">
          {result.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <p className="mt-4 text-sm font-semibold">What to change</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm leading-6">
          {result.changes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ol>
        <Used credits={credits} />
      </div>
    );
  return (
    <form
      className="mt-6 border border-brand-orange/30 bg-card p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await writeWhyCited({
          data: { questionId, platform, myUrl: myUrl.trim() || null },
        }).catch(() => ({ ok: false as const, error: "That did not work. No credits were used." }));
        setBusy(false);
        if (!r.ok) setError(r.error);
        else {
          setResult(r.result);
          setCredits(r.credits);
        }
      }}
    >
      <p className={aiLabel}>
        <Sparkles size={14} /> Why they&apos;re cited and you&apos;re not
      </p>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        AI reads this answer and the pages it cited, then says what to change. Add the page of yours
        that should be cited for a side by side read. About {FEATURE_ESTIMATE.why_cited} credits.
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <label htmlFor={`why-${questionId}-${platform}`} className="sr-only">
          Your page that should be cited (optional)
        </label>
        <input
          id={`why-${questionId}-${platform}`}
          value={myUrl}
          onChange={(e) => setMyUrl(e.target.value)}
          maxLength={500}
          placeholder={
            site
              ? `Optional: https://${site.replace(/^https?:\/\//, "").split("/")[0]}/your-page`
              : "Optional: your page's address"
          }
          className="min-w-0 flex-1 border border-foreground/25 bg-background px-3 py-2 text-sm"
        />
        <button type="submit" disabled={busy} className={aiButton}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{" "}
          {busy ? "Reading the pages" : "Explain it"}
        </button>
      </div>
      <ErrorLine text={error} />
    </form>
  );
}
