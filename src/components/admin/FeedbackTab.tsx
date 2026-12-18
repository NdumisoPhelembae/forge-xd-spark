// The admin's "Feedback" tab (18 December 2026): what people sent from the
// feedback buttons in SEO Intelligence and after a free on page audit. Newest
// first, filtered by status, type and tool. Each entry can be marked read or
// done, opened as the account that sent it, or deleted.
import { Loader2, Mail, Trash2, UserRound } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { deleteAdminFeedback, getAdminFeedback, setAdminFeedbackStatus } from "../../lib/admin-api";
import {
  FEEDBACK_KINDS,
  FEEDBACK_KIND_NAME,
  FEEDBACK_STATUS_NAME,
  FEEDBACK_TOOLS,
  FEEDBACK_TOOL_NAME,
  type FeedbackKind,
  type FeedbackStatus,
  type FeedbackTool,
} from "../../lib/feedback";
import type { FeedbackList, FeedbackRow } from "../../lib/server/feedback.server";
import { useConfirm } from "../seo-intelligence/ConfirmDialog";

const card = "border border-foreground/15 bg-card p-6 md:p-8";
const label = "text-xs font-bold uppercase text-brand-orange";
const chip = (on: boolean) =>
  `min-h-11 border px-4 text-sm font-semibold transition-colors ${
    on
      ? "border-foreground bg-foreground text-background"
      : "border-foreground/20 text-muted-foreground hover:text-foreground"
  }`;

const KIND_TONE: Record<FeedbackKind, string> = {
  feedback: "border-foreground/25 text-foreground",
  suggestion: "border-brand-orange text-brand-orange",
  bug: "border-red-700 text-red-700",
};

type StatusFilter = "open" | "done" | "all";
const STATUS_FILTERS: Array<{ id: StatusFilter; name: string }> = [
  { id: "open", name: "Open" },
  { id: "done", name: "Done" },
  { id: "all", name: "All" },
];

/** Date and time in South African time, as the rest of the admin shows it. */
function when(iso: string): string {
  return new Date(iso).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function FeedbackTab({ onOpenUser }: { onOpenUser: (id: number) => void }) {
  const [status, setStatus] = useState<StatusFilter>("open");
  const [kind, setKind] = useState<FeedbackKind | "">("");
  const [tool, setTool] = useState<FeedbackTool | "">("");
  const [data, setData] = useState<FeedbackList | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  const load = useCallback(() => {
    let live = true;
    setFailed(false);
    getAdminFeedback({ data: { status, kind, tool } })
      .then((r) => live && setData(r))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [status, kind, tool]);
  useEffect(() => load(), [load]);

  async function mark(row: FeedbackRow, next: FeedbackStatus) {
    setBusy(row.id);
    try {
      await setAdminFeedbackStatus({ data: { id: row.id, status: next } });
      load();
    } finally {
      setBusy(null);
    }
  }

  async function remove(row: FeedbackRow) {
    const ok = await confirm({
      title: "Delete this entry?",
      body: "It is removed for good. Use this for spam, or when someone asks for their message to be deleted.",
      confirm: "Delete",
    });
    if (!ok) return;
    setBusy(row.id);
    try {
      await deleteAdminFeedback({ data: { id: row.id } });
      load();
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {confirmDialog}
      <div>
        <p className={label}>Feedback</p>
        <h1 className="t-page mt-2">What people tell us</h1>
        <p className="mt-3 max-w-2xl text-lg leading-8 text-muted-foreground">
          Feedback, suggestions and problems sent from SEO Intelligence and the free on page SEO
          audit. Entries are kept two years. Times are South African time.
        </p>
      </div>

      {data && (
        <div className="mt-8 grid gap-px border border-foreground/15 bg-foreground/15 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { name: "New", value: data.counts.new },
            { name: "Open suggestions", value: data.byKind.suggestion },
            { name: "Open problems", value: data.byKind.bug },
            { name: "Done", value: data.counts.done },
          ].map((c) => (
            <div key={c.name} className="bg-card p-6">
              <p className="t-label text-muted-foreground">{c.name}</p>
              <p className="t-number mt-3">{c.value.toLocaleString("en-US")}</p>
            </div>
          ))}
        </div>
      )}

      <div className="mt-8 flex flex-wrap gap-x-8 gap-y-4">
        <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
          {STATUS_FILTERS.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={status === s.id}
              onClick={() => setStatus(s.id)}
              className={chip(status === s.id)}
            >
              {s.name}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Type" className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={kind === ""}
            onClick={() => setKind("")}
            className={chip(kind === "")}
          >
            Every type
          </button>
          {FEEDBACK_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={chip(kind === k)}
            >
              {FEEDBACK_KIND_NAME[k]}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Tool" className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={tool === ""}
            onClick={() => setTool("")}
            className={chip(tool === "")}
          >
            Every tool
          </button>
          {FEEDBACK_TOOLS.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tool === t}
              onClick={() => setTool(t)}
              className={chip(tool === t)}
            >
              {FEEDBACK_TOOL_NAME[t]}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6">
        {failed ? (
          <p className={`${card} text-muted-foreground`}>
            Feedback could not be loaded. Reload the page to try again.
          </p>
        ) : data === undefined ? (
          <p className={`${card} flex items-center gap-2 text-muted-foreground`}>
            <Loader2 size={16} className="animate-spin" /> Loading feedback
          </p>
        ) : data === null ? (
          <p className={`${card} text-muted-foreground`}>Only an admin can see feedback.</p>
        ) : data.rows.length === 0 ? (
          <div className={card}>
            <p className="font-semibold">Nothing here yet</p>
            <p className="mt-2 text-muted-foreground">
              {status === "open" && !kind && !tool
                ? "New feedback shows here as soon as someone sends it."
                : "No entries match these filters."}
            </p>
          </div>
        ) : (
          <ul className="grid gap-4">
            {data.rows.map((row) => (
              <li
                key={row.id}
                className={`${card} ${row.status === "new" ? "border-l-4 border-l-brand-orange" : ""} ${
                  row.status === "done" ? "opacity-70" : ""
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                  <span
                    className={`border px-2 py-0.5 text-xs font-bold uppercase ${KIND_TONE[row.kind]}`}
                  >
                    {FEEDBACK_KIND_NAME[row.kind]}
                  </span>
                  <span className="font-semibold">{FEEDBACK_TOOL_NAME[row.tool]}</span>
                  {row.area && <span className="text-muted-foreground">{row.area}</span>}
                  <span className="text-muted-foreground">{when(row.createdAt)}</span>
                  {row.status !== "new" && (
                    <span className="text-muted-foreground">
                      {FEEDBACK_STATUS_NAME[row.status]}
                    </span>
                  )}
                </div>
                <p className="mt-4 whitespace-pre-wrap break-words text-base leading-7">
                  {row.message}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
                  {row.replyTo ? (
                    <a
                      href={`mailto:${row.replyTo}?subject=${encodeURIComponent("Your ForgeXD feedback")}`}
                      className="inline-flex min-h-11 items-center gap-2 font-semibold text-foreground hover:text-brand-orange"
                    >
                      <Mail size={15} aria-hidden /> {row.replyTo}
                    </a>
                  ) : (
                    <span>No email left</span>
                  )}
                  {row.userId !== null && (
                    <button
                      type="button"
                      onClick={() => onOpenUser(row.userId!)}
                      className="inline-flex min-h-11 items-center gap-2 font-semibold text-foreground hover:text-brand-orange"
                    >
                      <UserRound size={15} aria-hidden /> {row.userName ?? "Open account"}
                      {row.plan ? ` (${row.plan})` : ""}
                    </button>
                  )}
                  {row.page && <span>Sent from {row.page}</span>}
                </div>
                <div className="mt-4 flex flex-wrap gap-2 border-t border-foreground/10 pt-4">
                  {row.status === "new" && (
                    <button
                      type="button"
                      disabled={busy === row.id}
                      onClick={() => mark(row, "read")}
                      className={chip(false)}
                    >
                      Mark read
                    </button>
                  )}
                  {row.status !== "done" ? (
                    <button
                      type="button"
                      disabled={busy === row.id}
                      onClick={() => mark(row, "done")}
                      className={chip(false)}
                    >
                      Mark done
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy === row.id}
                      onClick={() => mark(row, "read")}
                      className={chip(false)}
                    >
                      Reopen
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy === row.id}
                    onClick={() => remove(row)}
                    className="ml-auto inline-flex min-h-11 items-center gap-2 px-3 text-sm font-semibold text-red-700 hover:text-red-800"
                  >
                    <Trash2 size={15} aria-hidden /> Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {data && data.rows.length >= data.limit && (
          <p className="mt-4 text-sm text-muted-foreground">
            Showing the newest {data.limit}. Mark entries done or filter to see older ones.
          </p>
        )}
      </div>
    </>
  );
}
