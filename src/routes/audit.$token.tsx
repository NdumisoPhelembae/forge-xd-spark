import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { ArrowRight, ArrowUpRight, CircleAlert, Loader2, RotateCcw } from "lucide-react";
import { SiteHeader } from "../components/SiteHeader";
import { FooterLinks } from "../components/FooterLinks";
import { Results } from "../components/seo-audit/SeoAuditTool";
import { auditContent, auditFetchedPage } from "../components/seo-audit/run-audit";
import { getFreeAuditReport } from "../lib/free-audit-report-api";
import {
  compareAudits,
  reportSubject,
  type SharedAudit,
  type StoredFreeAudit,
} from "../lib/free-audit-share";
import { fetchPageForAudit } from "../lib/page-fetch";
import type { AuditCheck, AuditResult } from "../lib/seo-audit";

// A saved free on-page audit behind the private link emailed by "Email me this
// report" (11 December 2026). The visitor can run the same page again with the
// same keyphrase and see what changed. Never indexed.
export const Route = createFileRoute("/audit/$token")({
  loader: ({ params }) => getFreeAuditReport({ data: { token: params.token } }),
  head: () => ({
    meta: [
      { title: "Your saved SEO audit | ForgeXD" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: SavedAuditPage,
});

const fieldClass =
  "mt-2 w-full border border-foreground/25 bg-background px-4 py-3 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-brand-orange";
const labelClass = "text-xs font-bold uppercase text-foreground";

function longDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

type Rerun = {
  result: AuditResult;
  checkedAt: string;
  auditedUrl: string;
  redirectNote: string;
  seoTitle: string;
  metaDescription: string;
  slug: string;
};

function SavedAuditPage() {
  const saved = Route.useLoaderData();
  return (
    <main className="overflow-hidden bg-background text-foreground">
      <section className="relative bg-brand-ink text-primary-foreground print:hidden">
        <SiteHeader />
        <div className="relative z-10 mx-auto max-w-[1400px] px-5 pb-14 pt-10 md:px-10 lg:px-16">
          <p className="eyebrow mb-4 text-brand-orange">Saved audit</p>
          <h1 className="type-h1 max-w-4xl">
            {saved ? "Your on page SEO audit" : "This report link does not work"}
          </h1>
          <p className="type-lead mt-6 max-w-2xl text-primary-foreground/70">
            {saved
              ? `Saved ${longDate(saved.savedOn)}. Fix the page, then run the audit again below to see what changed.`
              : "Saved reports are kept for 12 months, so this one may have been deleted, or the link may not be complete. You can run a new audit in a few seconds."}
          </p>
        </div>
      </section>

      <section className="px-5 py-12 md:px-10 md:py-16 lg:px-16 print:p-0">
        <div className="mx-auto max-w-[1400px]">
          {saved ? (
            <SavedAudit audit={saved.audit} />
          ) : (
            <Link to="/tools/free-on-page-seo-audit-tool" className="btn btn-primary">
              Run a free audit <ArrowUpRight size={20} aria-hidden />
            </Link>
          )}
        </div>
      </section>

      <footer className="mx-auto flex max-w-[1400px] flex-col gap-4 border-t border-foreground/15 px-5 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between md:px-10 lg:px-16 print:hidden">
        <span>© 2026 ForgeXD</span>
        <FooterLinks />
      </footer>
    </main>
  );
}

function SavedAudit({ audit }: { audit: StoredFreeAudit }) {
  const [rerun, setRerun] = useState<Rerun | null>(null);
  const page = reportSubject(audit);
  const savedPage = audit.source === "url" ? audit.auditedUrl || audit.url : page;
  const nowShare: SharedAudit | undefined = rerun
    ? {
        ...audit,
        result: rerun.result,
        savedAt: rerun.checkedAt,
        auditedUrl: audit.source === "url" ? rerun.auditedUrl : "",
        redirectNote: rerun.redirectNote,
        seoTitle: rerun.seoTitle,
        metaDescription: rerun.metaDescription,
        slug: rerun.slug,
      }
    : undefined;

  return (
    <>
      <CheckAgain audit={audit} onDone={setRerun} />

      {rerun && nowShare && (
        <>
          <Comparison before={audit.result} after={rerun.result} />
          <h2 className="mt-12 font-display text-2xl font-medium md:text-3xl print:hidden">
            Your audit now
          </h2>
          <Results
            className="mt-6"
            result={rerun.result}
            redirectNote={rerun.redirectNote}
            keyphrase={audit.keyphrase}
            page={audit.source === "url" ? rerun.auditedUrl : page}
            checkedAt={rerun.checkedAt}
            restored={false}
            share={nowShare}
          />
        </>
      )}

      <h2 className="mt-12 font-display text-2xl font-medium md:text-3xl print:hidden">
        {rerun ? "Your saved audit" : "The audit you saved"}
      </h2>
      <div className={rerun ? "print:hidden" : ""}>
        <Results
          className="mt-6"
          result={audit.result}
          redirectNote={audit.redirectNote}
          keyphrase={audit.keyphrase}
          page={savedPage}
          checkedAt={audit.savedAt}
          restored={false}
        />
      </div>
    </>
  );
}

/** Runs the saved page again with the same keyphrase and settings. */
function CheckAgain({ audit, onDone }: { audit: StoredFreeAudit; onDone: (rerun: Rerun) => void }) {
  const fetchPage = useServerFn(fetchPageForAudit);
  const isUrl = audit.source === "url";
  const [content, setContent] = useState("");
  const [seoTitle, setSeoTitle] = useState(audit.seoTitle);
  const [metaDescription, setMetaDescription] = useState(audit.metaDescription);
  const [slug, setSlug] = useState(audit.slug);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pageUrl = audit.url || audit.auditedUrl;

  async function run(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (!isUrl) {
      if (!content.trim()) {
        setError("Paste your updated content first.");
        return;
      }
      onDone({
        result: auditContent(content, {
          keyphrase: audit.keyphrase,
          contentType: audit.contentType,
          seoTitle,
          metaDescription,
          slug,
        }),
        checkedAt: new Date().toISOString(),
        auditedUrl: "",
        redirectNote: "",
        seoTitle,
        metaDescription,
        slug,
      });
      return;
    }
    setBusy(true);
    try {
      const response = await fetchPage({ data: { url: pageUrl } });
      if (!response.ok) {
        setError(response.error);
        return;
      }
      // The live page's own title and meta description are read again, so a
      // rewrite shows up in the new score.
      const fetched = auditFetchedPage(response, {
        requestedUrl: pageUrl,
        keyphrase: audit.keyphrase,
        contentType: audit.contentType,
        seoTitle: "",
        metaDescription: "",
      });
      onDone({
        result: fetched.result,
        checkedAt: new Date().toISOString(),
        auditedUrl: fetched.auditedUrl,
        redirectNote: fetched.redirectNote,
        seoTitle: fetched.title,
        metaDescription: fetched.description,
        slug: fetched.path,
      });
    } catch {
      setError("The page could not be fetched right now. Please try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={run}
      className="border border-foreground/15 bg-card p-6 md:p-9 print:hidden"
      aria-labelledby="check-again-title"
    >
      <p className="flex items-center gap-2 text-xs font-bold uppercase text-brand-orange">
        <RotateCcw size={15} /> Check it again
      </p>
      <h2 id="check-again-title" className="mt-3 font-display text-2xl font-medium md:text-3xl">
        {isUrl ? "Audit the live page again" : "Audit your updated content"}
      </h2>
      <p className="mt-3 max-w-3xl text-lg leading-8 text-muted-foreground">
        Same focus keyphrase, <strong className="text-foreground">“{audit.keyphrase}”</strong>
        {isUrl ? (
          <>
            , on <span className="break-all text-foreground">{pageUrl}</span>. You will see what you
            fixed, what is left and anything new.
          </>
        ) : (
          <>
            . Your draft was not saved, so paste the updated version here. You will see what you
            fixed, what is left and anything new.
          </>
        )}
      </p>

      {!isUrl && (
        <div className="mt-6 grid gap-5 lg:grid-cols-[1.25fr_0.75fr]">
          <label className="block">
            <span className={labelClass}>Paste text or HTML</span>
            <textarea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              rows={10}
              className={`${fieldClass} resize-y font-mono text-[13px] leading-6`}
              placeholder="Paste your updated article, page copy or the HTML from your editor."
            />
          </label>
          <div className="space-y-5">
            <label className="block">
              <span className={labelClass}>SEO title</span>
              <input
                value={seoTitle}
                onChange={(event) => setSeoTitle(event.target.value)}
                className={fieldClass}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Meta description</span>
              <textarea
                value={metaDescription}
                onChange={(event) => setMetaDescription(event.target.value)}
                rows={3}
                className={`${fieldClass} resize-y`}
              />
            </label>
            <label className="block">
              <span className={labelClass}>URL slug</span>
              <input
                value={slug}
                onChange={(event) => setSlug(event.target.value)}
                className={fieldClass}
              />
            </label>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-5 flex items-start gap-2 text-sm leading-6 text-brand-ember">
          <CircleAlert size={16} className="mt-1 shrink-0" />
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="mt-6 inline-flex items-center justify-center gap-3 bg-brand-orange px-6 py-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:cursor-not-allowed disabled:opacity-45"
      >
        {busy ? (
          <>
            <Loader2 size={17} className="animate-spin" /> Fetching the page…
          </>
        ) : (
          <>
            Run the audit again <ArrowRight size={17} />
          </>
        )}
      </button>
    </form>
  );
}

function Comparison({ before, after }: { before: AuditResult; after: AuditResult }) {
  const c = compareAudits(before, after);
  const headline =
    c.change > 0
      ? `Your score went up ${c.change} ${c.change === 1 ? "point" : "points"}, from ${c.before} to ${c.after}`
      : c.change < 0
        ? `Your score went down ${-c.change} ${c.change === -1 ? "point" : "points"}, from ${c.before} to ${c.after}`
        : `Your score stayed at ${c.after}`;
  return (
    <div className="mt-10 border border-foreground/15 bg-card">
      <div className="border-b border-foreground/15 p-6 md:p-9">
        <p className="text-xs font-bold uppercase text-brand-orange">Before and after</p>
        <h2
          className={`mt-2 font-display text-3xl font-medium md:text-4xl ${
            c.change > 0 ? "text-brand-olive" : c.change < 0 ? "text-brand-ember" : ""
          }`}
        >
          {headline}
        </h2>
      </div>
      <div className="grid md:grid-cols-3">
        <ChangeList
          title="Fixed since then"
          empty="Nothing from the saved fix list passes yet."
          checks={c.fixed}
        />
        <ChangeList
          title="Still to fix"
          empty="Nothing left from the saved fix list."
          checks={c.stillOpen}
        />
        <ChangeList title="New since then" empty="No new issues." checks={c.newIssues} last />
      </div>
    </div>
  );
}

function ChangeList({
  title,
  empty,
  checks,
  last = false,
}: {
  title: string;
  empty: string;
  checks: AuditCheck[];
  last?: boolean;
}) {
  return (
    <div
      className={`border-foreground/15 p-6 md:p-9 ${last ? "" : "border-b md:border-b-0 md:border-r"}`}
    >
      <p className="text-xs font-bold uppercase text-foreground">
        {title} <span className="text-muted-foreground">({checks.length})</span>
      </p>
      {checks.length ? (
        <ul className="mt-4 space-y-2 text-lg leading-8">
          {checks.map((check) => (
            <li key={check.id}>{check.title}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-lg leading-8 text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}
