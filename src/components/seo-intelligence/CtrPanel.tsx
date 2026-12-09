import { useConfirm } from "./ConfirmDialog";
import { fmtDate } from "../../lib/format";
import {
  AlertTriangle,
  BadgeDollarSign,
  Check,
  ChevronDown,
  Download,
  Eye,
  Loader2,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { qualitySentence } from "../../lib/visitor-quality";
import { MIN_TEST_LEADS, usd, type LeadChange, type LeadValue } from "../../lib/lead-worth";
import { formatLeads } from "../../lib/missed-leads";
import { Experimental } from "./Experimental";
import { useEffect, useId, useMemo, useState } from "react";
import {
  deleteCtrDraft,
  deleteCtrTest,
  prepareCtrRewrite,
  startCtrTest,
  writeCtrOptions,
  type CtrState,
} from "../../lib/ctr";
import { FEATURE_ESTIMATE } from "../../lib/ai-credits";
import { useIsFree } from "./plan-context";
import { downloadCsv } from "../../lib/csv";
import {
  allPass,
  checkRewrite,
  META_MAX,
  META_MIN,
  TEST_DAYS,
  TITLE_MAX,
  TITLE_MIN,
} from "../../lib/ctr-rules";
import { CONFIDENCE_LABEL } from "../../lib/ctr-verdict";
import type { CtrTest, RewriteStart } from "../../lib/server/ctr.server";
import { Callout, ErrorMessage, InfoHint, StatTiles, Steps } from "./Patterns";

export type Candidate = {
  query: string;
  position: number;
  ctr: number;
  expectedCtr: number;
  impressions: number;
  missedPerMonth: number;
  /** A question search at the top: likely under an AI answer, so a rewrite may win less. */
  likelyAi?: boolean;
};

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const date = (iso: string) => fmtDate(`${iso}T00:00:00Z`);

const field =
  "mt-2 w-full border border-foreground/20 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange";
const primary =
  "inline-flex items-center justify-center gap-3 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-50";

const STATUS: Record<CtrTest["status"], { label: string; style: string }> = {
  testing: { label: "Testing", style: "border-foreground/40 text-foreground" },
  on_track: {
    label: "On track",
    style: "border-brand-olive bg-brand-olive text-primary-foreground",
  },
  rewrite: { label: "Needs a second rewrite", style: "border-brand-orange text-brand-orange" },
  visibility_up: { label: "Visibility up, keep it", style: "border-brand-olive text-brand-olive" },
  replaced: {
    label: "Replaced by a new rewrite",
    style: "border-foreground/20 text-muted-foreground",
  },
};

function Editor({
  start,
  draft,
  onPage,
  onCancel,
  onSaved,
}: {
  start: RewriteStart;
  /** A rewrite drafted by the user's AI assistant, filled in for review. */
  draft: { newTitle: string; newMeta: string } | null;
  onPage: (url: string) => void;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const id = useId();
  const [oldTitle, setOldTitle] = useState(start.oldTitle);
  const [oldMeta, setOldMeta] = useState(start.oldMeta);
  const [newTitle, setNewTitle] = useState(draft?.newTitle ?? "");
  const [newMeta, setNewMeta] = useState(draft?.newMeta ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checks = checkRewrite({ keyword: start.keyword, oldTitle, oldMeta, newTitle, newMeta });
  const ready = allPass(checks);
  const free = useIsFree();
  const [ai, setAi] = useState<{
    busy: boolean;
    options: Array<{ title: string; meta: string; angle: string }> | null;
    error: string | null;
    credits: number;
  }>({ busy: false, options: null, error: null, credits: 0 });

  async function writeWithAi() {
    setAi({ busy: true, options: null, error: null, credits: 0 });
    const r = await writeCtrOptions({
      data: {
        keyword: start.keyword,
        pageUrl: start.pageUrl,
        oldTitle,
        oldMeta,
        position: start.position,
        ctr: start.ctr,
        expectedCtr: start.expectedCtr,
        impressions: start.impressions,
      },
    }).catch(() => ({ ok: false as const, error: "That did not work. No credits were used." }));
    if (!r.ok) setAi({ busy: false, options: null, error: r.error, credits: 0 });
    else
      setAi({
        busy: false,
        options: r.options,
        error: r.options.length
          ? null
          : "No option passed every check this time. Try again, or write your own.",
        credits: r.credits,
      });
  }

  async function save() {
    setBusy(true);
    setError(null);
    const result = await startCtrTest({
      data: {
        keyword: start.keyword,
        pageUrl: start.pageUrl,
        oldTitle,
        oldMeta,
        newTitle,
        newMeta,
      },
    }).catch(() => ({ ok: false as const, error: "Something went wrong. Please try again." }));
    if (result.ok) onSaved();
    else {
      setBusy(false);
      setError(result.error);
    }
  }

  const counter = (length: number, min: number, max: number) => (
    <span className={length >= min && length <= max ? "text-brand-olive" : "text-muted-foreground"}>
      {length} / {min} to {max}
    </span>
  );

  return (
    <div className="mt-8 border-t border-foreground/10 pt-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase text-muted-foreground">
            Rewrite {start.attempt > 1 ? `attempt ${start.attempt}` : ""}
          </p>
          <h3 className="mt-2 font-display text-2xl font-medium">{start.keyword}</h3>
          <p className="mt-2 text-base text-muted-foreground">
            Position {start.position.toFixed(1)} · CTR {pct(start.ctr)}
            {start.expectedCtr !== null && ` · benchmark ${pct(start.expectedCtr)}`} ·{" "}
            {start.impressions.toLocaleString("en-US")} impressions in 90 days
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-sm font-semibold text-muted-foreground hover:text-foreground"
        >
          Cancel
        </button>
      </div>

      {start.activeTest && (
        <Callout
          kind="caution"
          className="mt-6"
          title="This keyword is already being tested on this page"
        >
          Wait for its result before rewriting again.
        </Callout>
      )}

      <div className="mt-6">
        <label htmlFor={`${id}-page`} className="text-sm font-semibold">
          Page ranking for this keyword
        </label>
        {start.pages.length > 1 ? (
          <select
            id={`${id}-page`}
            value={start.pageUrl}
            onChange={(e) => onPage(e.target.value)}
            className={field}
          >
            {start.pages.map((p) => (
              <option key={p.url} value={p.url}>
                {p.url} ({p.clicks.toLocaleString("en-US")} clicks)
              </option>
            ))}
          </select>
        ) : (
          <p id={`${id}-page`} className="mt-2 break-all text-base">
            {start.pageUrl}
          </p>
        )}
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <div>
          <p className="text-xs font-bold uppercase text-muted-foreground">Now on the page</p>
          {!start.pageRead && (
            <p className="mt-2 text-sm text-muted-foreground">
              The page could not be read, so paste its current title and meta description.
            </p>
          )}
          <label htmlFor={`${id}-ot`} className="mt-4 block text-sm font-semibold">
            Current title
          </label>
          <textarea
            id={`${id}-ot`}
            rows={2}
            value={oldTitle}
            onChange={(e) => setOldTitle(e.target.value)}
            className={field}
          />
          <label htmlFor={`${id}-om`} className="mt-4 block text-sm font-semibold">
            Current meta description
          </label>
          <textarea
            id={`${id}-om`}
            rows={4}
            value={oldMeta}
            onChange={(e) => setOldMeta(e.target.value)}
            className={field}
          />
        </div>
        <div>
          <p className="text-xs font-bold uppercase text-brand-orange">Your rewrite</p>
          {!free && (
            <div className="mt-3 border border-foreground/15 bg-background p-3">
              <button
                type="button"
                disabled={ai.busy}
                onClick={() => void writeWithAi()}
                className="inline-flex items-center gap-2 text-sm font-semibold text-brand-orange underline underline-offset-4 disabled:opacity-50"
              >
                {ai.busy && <Loader2 size={14} className="animate-spin" />}
                Write 3 options with AI (about {FEATURE_ESTIMATE.rewrite} credits)
              </button>
              {ai.error && <p className="mt-2 text-sm text-muted-foreground">{ai.error}</p>}
              {ai.options && ai.options.length > 0 && (
                <ul className="mt-3 space-y-3">
                  {ai.options.map((o) => (
                    <li key={o.title} className="border-t border-foreground/10 pt-3 text-sm">
                      {o.angle && (
                        <p className="text-xs font-bold uppercase text-muted-foreground">
                          {o.angle}
                        </p>
                      )}
                      <p className="mt-1 font-semibold">{o.title}</p>
                      <p className="mt-1 text-muted-foreground">{o.meta}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setNewTitle(o.title);
                          setNewMeta(o.meta);
                        }}
                        className="mt-2 text-sm font-semibold text-brand-orange underline underline-offset-4"
                      >
                        Use this
                      </button>
                    </li>
                  ))}
                  <li className="text-xs text-muted-foreground">
                    Every option passed the checks below. {ai.credits} credit
                    {ai.credits === 1 ? "" : "s"} used. You can edit before saving.
                  </li>
                </ul>
              )}
            </div>
          )}
          <label htmlFor={`${id}-nt`} className="mt-4 flex justify-between text-sm font-semibold">
            New title {counter(newTitle.trim().length, TITLE_MIN, TITLE_MAX)}
          </label>
          <textarea
            id={`${id}-nt`}
            rows={2}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className={field}
          />
          <label htmlFor={`${id}-nm`} className="mt-4 flex justify-between text-sm font-semibold">
            New meta description {counter(newMeta.trim().length, META_MIN, META_MAX)}
          </label>
          <textarea
            id={`${id}-nm`}
            rows={4}
            value={newMeta}
            onChange={(e) => setNewMeta(e.target.value)}
            className={field}
          />
        </div>
      </div>

      <ul className="mt-8 grid gap-x-8 gap-y-3 md:grid-cols-2">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start gap-3 text-base">
            {c.pass ? (
              <Check size={18} className="mt-1 shrink-0 text-brand-olive" />
            ) : (
              <X size={18} className="mt-1 shrink-0 text-brand-orange" />
            )}
            <span>
              {c.label}
              <span className="block text-sm text-muted-foreground">{c.detail}</span>
            </span>
          </li>
        ))}
      </ul>

      <Callout kind="note" className="mt-8" title="Before you start the test">
        <Steps
          items={[
            "Publish the new title and meta on your site.",
            "Leave the page address, the H1 and the body text alone while the test runs, so the result shows what the rewrite did.",
            <>
              Your result arrives after{" "}
              <strong className="text-foreground">{TEST_DAYS} days</strong>, never earlier.
            </>,
          ]}
        />
      </Callout>

      {error && <ErrorMessage className="mt-4">{error}</ErrorMessage>}

      <button
        type="button"
        onClick={save}
        disabled={!ready || busy || start.activeTest}
        className={`${primary} mt-6`}
      >
        {busy && <Loader2 size={17} className="animate-spin" />}I have published it, start the{" "}
        {TEST_DAYS} day test
      </button>
    </div>
  );
}

/** Experimental: whether the test changed the leads its page brings, against the rest of the site. */
function LeadChangeLine({ change, value }: { change: LeadChange; value: LeadValue | null }) {
  let text: string;
  if (change.verdict === "few_leads")
    text = `Leads from Google search ${change.pageBefore} → ${change.pageAfter}. Too few to judge yet (${MIN_TEST_LEADS} needed across both 28 days).`;
  else if (change.verdict === "no_clear_change")
    text = `Leads from Google search ${change.pageBefore} → ${change.pageAfter}, about what the rest of your site suggests (${formatLeads(change.expected)}). No clear change in leads.`;
  else {
    const n = Math.abs(change.change);
    const worth = value ? `, worth about ${usd(n * value.value)}` : "";
    text = `Leads from Google search ${change.pageBefore} → ${change.pageAfter}. With the rest of your site taken into account, it would have had about ${formatLeads(change.expected)}, so about ${formatLeads(n)} ${change.verdict === "up" ? "more" : "fewer"} lead${n === 1 ? "" : "s"} in 28 days${worth}.`;
  }
  return (
    <p className="mt-2 flex items-start gap-2 text-sm leading-6">
      <BadgeDollarSign
        size={16}
        className={`mt-1 shrink-0 ${
          change.verdict === "up"
            ? "text-brand-olive"
            : change.verdict === "down"
              ? "text-brand-orange"
              : "text-muted-foreground"
        }`}
      />
      <span>
        <span className="font-semibold">Leads: </span>
        {text}{" "}
        {value && change.verdict !== "few_leads" && change.verdict !== "no_clear_change" && (
          <span className="text-muted-foreground">
            {value.basis === "revenue"
              ? `At your revenue per lead from search (${usd(value.value)}).`
              : `At your lead value of ${usd(value.value)}.`}{" "}
          </span>
        )}
        <Experimental />
      </span>
    </p>
  );
}

function TestCard({
  test,
  onSecond,
  leadValue,
}: {
  test: CtrTest;
  onSecond: (keyword: string, page: string) => void;
  leadValue: LeadValue | null;
}) {
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const status = STATUS[test.status];

  async function remove() {
    if (
      !(await confirm({
        title: "Remove this test?",
        body: "Use this only for a test logged by mistake. Its 28 day result will not be measured.",
        confirm: "Remove test",
      }))
    )
      return;
    setRemoving(true);
    await deleteCtrTest({ data: { id: test.id } }).catch(() => null);
    window.location.reload();
  }

  return (
    <li className="border border-foreground/15 bg-card">
      {confirmDialog}
      <div className="grid gap-4 p-5 md:grid-cols-[1fr_auto] md:items-start">
        <div className="min-w-0">
          <p className="font-semibold">
            {test.keyword}
            {test.attempt > 1 && (
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                attempt {test.attempt}
              </span>
            )}
          </p>
          <p className="mt-1 break-all text-sm text-muted-foreground">{test.pageUrl}</p>
          <p className="mt-3 text-base">
            {test.status === "testing"
              ? `Started ${date(test.startedOn)}. Results after ${date(test.measureOn)}.`
              : test.before && test.after
                ? `CTR ${pct(test.before.ctr)} → ${pct(test.after.ctr)} · position ${test.before.position.toFixed(1)} → ${test.after.position.toFixed(1)} · clicks ${test.before.clicks} → ${test.after.clicks} (28 days each)`
                : `Measured after ${date(test.measureOn)}.`}
          </p>
          {test.status !== "testing" && test.confidence && (
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {test.controlKeywords && test.lift !== null
                ? `Compared with ${test.controlKeywords} similar keywords on your site over the same weeks: click rate ${test.lift >= 0 ? "+" : ""}${Math.round(test.lift * 100)}%. `
                : "Not enough similar keywords on your site to compare against, so this uses the expected click rate for the position. "}
              Impressions{" "}
              {test.impressionsChange !== null
                ? `${test.impressionsChange >= 0 ? "+" : ""}${Math.round(test.impressionsChange * 100)}%`
                : "unchanged"}
              . Confidence:{" "}
              <span className="font-semibold text-foreground">
                {CONFIDENCE_LABEL[test.confidence]}
              </span>
              .
            </p>
          )}
          {test.status !== "testing" && test.quality && (
            <p className="mt-2 flex items-start gap-2 text-sm leading-6">
              <Users
                size={16}
                className={`mt-1 shrink-0 ${
                  test.quality.verdict === "better"
                    ? "text-brand-olive"
                    : test.quality.verdict === "worse"
                      ? "text-brand-orange"
                      : "text-muted-foreground"
                }`}
              />
              <span>
                <span className="font-semibold">Visitor quality: </span>
                {qualitySentence(test.quality)}
              </span>
            </p>
          )}
          {test.status !== "testing" && test.quality?.leads && (
            <LeadChangeLine change={test.quality.leads} value={leadValue} />
          )}
          {test.status === "visibility_up" && (
            <p className="mt-3 flex items-start gap-2 text-sm leading-6">
              <Eye size={16} className="mt-1 shrink-0 text-brand-olive" />
              Impressions grew a lot while the click rate held. Google may be answering more of this
              search itself, for example in AI Overviews, so the page is seen more but clicked less.
              Keep this title: a rewrite will not win those clicks back.
            </p>
          )}
          {test.serpWarning && test.status !== "visibility_up" && (
            <p className="mt-3 flex items-start gap-2 text-sm leading-6">
              <AlertTriangle size={16} className="mt-1 shrink-0 text-brand-orange" />
              CTR fell while the position held. The results page itself may have changed (ads, a
              featured snippet, an AI answer or People Also Ask). Check the search results before
              rewriting again, because no title fixes that.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 md:justify-end">
          <span className={`border px-2.5 py-1 text-xs font-bold uppercase ${status.style}`}>
            {status.label}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-5 border-t border-foreground/10 px-5 py-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
        >
          Old and new copy <ChevronDown size={15} className={open ? "rotate-180" : ""} />
        </button>
        {test.status === "rewrite" && (
          <button
            type="button"
            onClick={() => onSecond(test.keyword, test.pageUrl)}
            className="text-sm font-semibold text-brand-orange hover:text-brand-ember"
          >
            Start the second rewrite
          </button>
        )}
        {test.status === "testing" && (
          <button
            type="button"
            onClick={remove}
            disabled={removing}
            className="text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            Remove
          </button>
        )}
      </div>
      {open && (
        <dl className="grid gap-4 border-t border-foreground/10 p-5 text-sm leading-6 md:grid-cols-2">
          {[
            ["Old title", test.oldTitle],
            ["New title", test.newTitle],
            ["Old meta description", test.oldMeta],
            ["New meta description", test.newMeta],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs font-bold uppercase text-muted-foreground">{label}</dt>
              <dd className="mt-1">{value || "None"}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}

export function CtrPanel({
  state,
  candidates,
  initialKeyword,
  onUpgrade,
  onConnect,
}: {
  state: CtrState;
  candidates: Candidate[];
  initialKeyword: string | null;
  onUpgrade: () => void;
  onConnect: () => void;
}) {
  const id = useId();
  const testing = useMemo(
    () => new Set(state.tests.filter((t) => t.status === "testing").map((t) => t.keyword)),
    [state.tests],
  );
  const options = candidates.filter((c) => !testing.has(c.query));
  const [keyword, setKeyword] = useState(initialKeyword ?? options[0]?.query ?? "");
  const [start, setStart] = useState<RewriteStart | null>(null);
  const [draft, setDraft] = useState<CtrState["drafts"][number] | null>(null);
  const [drafts, setDrafts] = useState(state.drafts);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(term: string, page: string | null = null) {
    setLoading(true);
    setError(null);
    const result = await prepareCtrRewrite({ data: { keyword: term, page } }).catch(() => ({
      ok: false as const,
      error: "Something went wrong. Please try again.",
    }));
    setLoading(false);
    if (result.ok) setStart(result.start);
    else setError(result.error);
  }

  useEffect(() => {
    if (initialKeyword && state.available && state.connected) void load(initialKeyword);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKeyword]);

  const counts = {
    testing: state.tests.filter((t) => t.status === "testing").length,
    onTrack: state.tests.filter((t) => t.status === "on_track").length,
    visibility: state.tests.filter((t) => t.status === "visibility_up").length,
    rewrite: state.tests.filter((t) => t.status === "rewrite").length,
  };

  return (
    <section className="mt-10 space-y-6">
      <div className="border border-foreground/15 bg-card p-6 md:p-10">
        <p className="text-xs font-bold uppercase text-brand-orange">CTR Optimization</p>
        <h2 className="mt-4 font-display text-2xl font-medium md:text-3xl">
          Rewrite the titles losing clicks, then measure what changed
        </h2>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Pick a keyword that is missing clicks, rewrite its title and description, and publish
          them. The {TEST_DAYS} days after the change are compared with the {TEST_DAYS} days before,
          so you see whether it worked.
          <InfoHint label="CTR">
            CTR (click through rate) is the share of people who see your page in Google and click
            it.
          </InfoHint>
        </p>

        {!state.available ? (
          <div className="mt-8 border border-brand-orange/40 bg-background p-6">
            <p className="font-display text-xl font-medium">
              The CTR Optimization log is on Starter
            </p>
            <p className="mt-2 text-base leading-7 text-muted-foreground">
              Starter adds live Search Console data, this log with its {TEST_DAYS} day check, and
              the cannibalisation finder.
            </p>
            <button type="button" onClick={onUpgrade} className={`${primary} mt-5`}>
              See Starter
            </button>
          </div>
        ) : !state.connected ? (
          <div className="mt-8 border border-foreground/15 bg-background p-6">
            <p className="font-display text-xl font-medium">Connect Search Console first</p>
            <p className="mt-2 text-base leading-7 text-muted-foreground">
              Each test is measured from your Search Console data, so it needs the live connection.
            </p>
            <button type="button" onClick={onConnect} className={`${primary} mt-5`}>
              Go to Search Console connection
            </button>
          </div>
        ) : start ? (
          <>
            {draft && draft.keyword === start.keyword && draft.pageUrl === start.pageUrl && (
              <Callout kind="insight" className="mt-8" title="Drafted by your AI assistant">
                It passes every CTR check. Edit anything you like, publish it on your site, then
                start the test.
              </Callout>
            )}
            <Editor
              key={`${start.keyword}|${start.pageUrl}|${draft?.id ?? 0}`}
              start={start}
              draft={
                draft && draft.keyword === start.keyword && draft.pageUrl === start.pageUrl
                  ? draft
                  : null
              }
              onPage={(url) => void load(start.keyword, url)}
              onCancel={() => {
                setStart(null);
                setDraft(null);
              }}
              onSaved={() => window.location.replace("/app#ctr")}
            />
          </>
        ) : (
          <div className="mt-8">
            {drafts.length > 0 && (
              <div className="mb-10">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <Sparkles size={16} className="text-brand-orange" /> Drafts from your AI assistant
                </p>
                <ul className="mt-3 space-y-3">
                  {drafts.map((d) => (
                    <li key={d.id} className="border border-foreground/15 bg-background p-5">
                      <p className="font-display text-lg font-medium">{d.keyword}</p>
                      <p className="mt-1 break-all text-sm text-muted-foreground">{d.pageUrl}</p>
                      <p className="mt-3 text-base font-semibold">{d.newTitle}</p>
                      <p className="mt-1 text-base text-muted-foreground">{d.newMeta}</p>
                      {d.note && (
                        <p className="mt-2 text-sm italic text-muted-foreground">{d.note}</p>
                      )}
                      <div className="mt-4 flex flex-wrap gap-3">
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => {
                            setDraft(d);
                            void load(d.keyword, d.pageUrl);
                          }}
                          className={primary}
                        >
                          Review and publish
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteCtrDraft({ data: { id: d.id } }).catch(() => null);
                            setDrafts(drafts.filter((x) => x.id !== d.id));
                          }}
                          className="text-sm font-semibold text-muted-foreground hover:text-foreground"
                        >
                          Discard
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {options.length === 0 ? (
              <p className="text-base text-muted-foreground">
                No underperforming keywords are waiting. Every keyword on your list is on track or
                already being tested.
              </p>
            ) : (
              <>
                <label htmlFor={`${id}-kw`} className="text-sm font-semibold">
                  Keyword to rewrite for
                </label>
                <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                  <select
                    id={`${id}-kw`}
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    className={`${field} mt-0`}
                  >
                    {/* Keywords missing no clicks have nothing to win from a rewrite. */}
                    {options
                      .filter((c) => c.missedPerMonth > 0 || c.query === keyword)
                      .slice(0, 200)
                      .map((c) => (
                        <option key={c.query} value={c.query}>
                          {c.query} · {c.missedPerMonth} missed{" "}
                          {c.missedPerMonth === 1 ? "click" : "clicks"} a month · position{" "}
                          {c.position.toFixed(1)}
                          {c.likelyAi ? " · likely AI answer" : ""}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void load(keyword)}
                    disabled={!keyword || loading}
                    className={`${primary} shrink-0`}
                  >
                    {loading && <Loader2 size={17} className="animate-spin" />}
                    {loading ? "Reading the page" : "Start rewrite"}
                  </button>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  Listed biggest gap first, from your latest Visibility Gap report. Keywords where
                  Google shows an AI answer are left out: a new title rarely wins those clicks back.
                </p>
              </>
            )}
          </div>
        )}

        {error && <ErrorMessage className="mt-4">{error}</ErrorMessage>}
      </div>

      {state.available && state.tests.length > 0 && (
        <div className="border border-foreground/15 bg-card p-6 md:p-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 className="font-display text-2xl font-medium">Your log</h2>
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `ctr-optimization-log-${new Date().toISOString().slice(0, 10)}.csv`,
                    [
                      "Keyword",
                      "Page",
                      "Attempt",
                      "Started",
                      "Results after",
                      "Status",
                      "Old title",
                      "New title",
                      "Old meta description",
                      "New meta description",
                      "CTR before",
                      "CTR after",
                      "Position before",
                      "Position after",
                      "Clicks before",
                      "Clicks after",
                      "Results page warning",
                    ],
                    state.tests.map((t) => [
                      t.keyword,
                      t.pageUrl,
                      t.attempt,
                      t.startedOn,
                      t.measureOn,
                      STATUS[t.status].label,
                      t.oldTitle,
                      t.newTitle,
                      t.oldMeta,
                      t.newMeta,
                      t.before ? pct(t.before.ctr) : "",
                      t.after ? pct(t.after.ctr) : "",
                      t.before ? t.before.position.toFixed(1) : "",
                      t.after ? t.after.position.toFixed(1) : "",
                      t.before?.clicks ?? "",
                      t.after?.clicks ?? "",
                      t.serpWarning ? "Yes" : "",
                    ]),
                  )
                }
                className="inline-flex items-center gap-2 border border-foreground/25 px-4 py-2.5 text-sm font-semibold transition-colors hover:border-brand-orange hover:text-brand-orange"
              >
                <Download size={16} /> Download CSV
              </button>
            </div>
          </div>
          <StatTiles
            items={[
              { label: "Testing", value: counts.testing },
              { label: "On track", value: counts.onTrack },
              ...(counts.visibility ? [{ label: "Visibility up", value: counts.visibility }] : []),
              { label: "To rewrite again", value: counts.rewrite },
            ]}
          />
          <ul className="mt-6 space-y-4">
            {state.tests.map((test) => (
              <TestCard
                key={test.id}
                test={test}
                leadValue={state.leadValue ?? null}
                onSecond={(kw, page) => {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                  void load(kw, page);
                }}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
