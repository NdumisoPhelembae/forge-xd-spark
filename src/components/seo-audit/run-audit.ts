// Running the free on-page audit on a fetched page, shared by the tool and the
// saved report page (which runs the same page again for a before and after).
// Browser only: it reads the page with DOMParser.
import { analyzeContent, type AuditResult, type ContentType } from "../../lib/seo-audit";
import type { FetchPageResult } from "../../lib/page-fetch.server";

export function hasHtmlMarkup(value: string) {
  return /<(?:!doctype|html|body|article|main|section|div|p|h[1-6]|a|img|ul|ol|li|table)\b/i.test(
    value,
  );
}

export function extractMetadata(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return {
    title: doc.querySelector("title")?.textContent?.trim() ?? "",
    description:
      doc.querySelector('meta[name="description"]')?.getAttribute("content")?.trim() ?? "",
  };
}

export type FetchedAudit = {
  result: AuditResult;
  /** The title and meta description used: the ones typed in, else the page's own. */
  title: string;
  description: string;
  /** The page path without slashes, for the slug field. */
  path: string;
  redirectNote: string;
  /** Where the page landed after redirects. */
  auditedUrl: string;
};

/** Audits a page the server fetched, the same way the tool always has. */
export function auditFetchedPage(
  response: Extract<FetchPageResult, { ok: true }>,
  settings: {
    requestedUrl: string;
    keyphrase: string;
    contentType: ContentType;
    seoTitle: string;
    metaDescription: string;
  },
): FetchedAudit {
  const meta = extractMetadata(response.html);
  const title = settings.seoTitle.trim() || meta.title;
  const description = settings.metaDescription.trim() || meta.description;
  let path = "";
  try {
    path = new URL(response.url).pathname.replace(/^\/+|\/+$/g, "");
  } catch {
    path = "";
  }
  const redirectNote = response.redirects.length
    ? `${settings.requestedUrl} redirected ${response.redirects.length} ${
        response.redirects.length === 1 ? "time" : "times"
      } before landing on ${response.url}. We audited the final page.`
    : "";
  const result = analyzeContent({
    content: response.html,
    keyphrase: settings.keyphrase,
    contentType: settings.contentType,
    seoTitle: title,
    metaDescription: description,
    slug: path ? `${new URL(response.url).origin}/${path}` : response.url,
    html: hasHtmlMarkup(response.html),
    pageUrl: response.url,
    ogImageCheck: response.ogImage,
  });
  return { result, title, description, path, redirectNote, auditedUrl: response.url };
}

/** Audits pasted or uploaded content. */
export function auditContent(
  content: string,
  settings: {
    keyphrase: string;
    contentType: ContentType;
    seoTitle: string;
    metaDescription: string;
    slug: string;
  },
): AuditResult {
  return analyzeContent({
    content,
    keyphrase: settings.keyphrase,
    contentType: settings.contentType,
    seoTitle: settings.seoTitle,
    metaDescription: settings.metaDescription,
    slug: settings.slug,
    html: hasHtmlMarkup(content),
  });
}
