import { createFileRoute } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { getSharedReport } from "../lib/report-share-api";
import { periodName } from "../lib/report-period";
import { fmtDate } from "../lib/format";
import { ReportBody } from "../components/seo-intelligence/MonthlyReportPanel";
import { LeadRatesStatic } from "../components/seo-intelligence/Leads";
import { BrandingContext } from "../components/seo-intelligence/branding-context";
import { PrintFooter, PrintHeader } from "../components/seo-intelligence/ReportBrand";

// A shared SEO report: a frozen copy behind a private link. Each open is counted
// for the person who shared it. Never indexed.
export const Route = createFileRoute("/r/$token")({
  loader: ({ params }) => getSharedReport({ data: { token: params.token } }),
  head: () => ({
    meta: [
      { title: "SEO report" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: SharedReportPage,
});

function SharedReportPage() {
  const shared = Route.useLoaderData();
  if (shared && "paused" in shared) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-24">
        <p className="t-label text-brand-orange">Shared report</p>
        <h1 className="t-page mt-3">This report is paused</h1>
        <p className="mt-4 text-lg leading-8 text-muted-foreground">
          The person who shared this report has paused it for now. The link opens again when they
          turn it back on, so there is no need for a new one.
        </p>
      </main>
    );
  }
  if (!shared) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-24">
        <p className="t-label text-brand-orange">Shared report</p>
        <h1 className="t-page mt-3">This link no longer works</h1>
        <p className="mt-4 text-lg leading-8 text-muted-foreground">
          The person who shared this report has stopped sharing it, or the link is not complete. Ask
          them for a new link.
        </p>
      </main>
    );
  }
  const r = shared.report;
  const site = r.siteUrl?.replace(/^https?:\/\//, "").replace(/\/$/, "") ?? "";
  const title = `${r.span === 1 ? "Monthly" : `${r.span} month`} SEO report, ${periodName(r)}`;
  return (
    <BrandingContext.Provider value={shared.branding}>
      <LeadRatesStatic rates={shared.rates}>
        <main className="mx-auto max-w-5xl px-5 py-10 md:px-8 md:py-14 print:max-w-none print:p-0">
          <PrintHeader title={title} subtitle={site} preview />
          <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
            <p className="text-sm text-muted-foreground">
              Shared {fmtDate(shared.sharedOn)}. Figures are from Google Search Console and stay as
              they were on that day.
            </p>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 border border-foreground/25 px-4 py-2 text-sm font-semibold hover:border-foreground/60"
            >
              <Download size={15} /> Download PDF
            </button>
          </div>
          <ReportBody r={r} />
          <PrintFooter preview />
        </main>
      </LeadRatesStatic>
    </BrandingContext.Provider>
  );
}
