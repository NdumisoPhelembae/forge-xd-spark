// What Google shows on a search besides the ten blue links, read from a stored
// search result: an AI Overview and the sites it cites, a featured snippet and
// whose it is, People also ask, ads, videos and a map pack. These explain why
// a keyword can earn fewer clicks than its position suggests. Pure, shared by
// the server and the browser.

export type SerpFeatures = {
  aiOverview: boolean;
  /** Domains the AI Overview cites, without www, in order. */
  aiCited: string[];
  /** Domain of the featured snippet, or null when there is none. */
  snippet: string | null;
  peopleAlsoAsk: boolean;
  ads: boolean;
  video: boolean;
  localPack: boolean;
  /** The People also ask questions, for content briefs (results from 1 December 2026). */
  questions?: string[];
};

type Item = {
  type?: string;
  domain?: string;
  title?: string;
  references?: Array<{ domain?: string }> | null;
  items?: Array<{ references?: Array<{ domain?: string }> | null }> | null;
};

const bare = (d: string) => d.toLowerCase().replace(/^www\./, "");

export function parseFeatures(result: unknown): SerpFeatures {
  const items = ((result as { items?: Item[] | null } | null)?.items ?? []) as Item[];
  const ai = items.find((i) => i?.type === "ai_overview");
  const cited: string[] = [];
  const add = (refs: Array<{ domain?: string }> | null | undefined) => {
    for (const r of refs ?? []) {
      const d = r?.domain ? bare(String(r.domain)) : "";
      if (d && !cited.includes(d)) cited.push(d);
    }
  };
  if (ai) {
    add(ai.references);
    for (const el of ai.items ?? []) add(el?.references);
  }
  const snippet = items.find((i) => i?.type === "featured_snippet");
  const paa = items.find((i) => i?.type === "people_also_ask");
  const questions = ((paa?.items ?? []) as Array<{ title?: string }>)
    .map((q) => String(q?.title ?? "").trim())
    .filter(Boolean)
    .slice(0, 8);
  const has = (t: string) => items.some((i) => i?.type === t);
  return {
    aiOverview: Boolean(ai),
    aiCited: cited.slice(0, 20),
    snippet: snippet?.domain ? bare(String(snippet.domain)) : null,
    peopleAlsoAsk: has("people_also_ask"),
    ads: has("paid"),
    video: has("video"),
    localPack: has("local_pack") || has("map"),
    questions,
  };
}

export const matches = (domain: string, site: string) => {
  const d = bare(domain);
  const s = bare(site.replace(/^https?:\/\//, "").split("/")[0] ?? site);
  return d === s || d.endsWith(`.${s}`);
};

export type FeatureTag = {
  label: string;
  tone: "good" | "bad" | "neutral";
  detail: string;
  /** People also ask: the questions Google shows, to open under the tags. */
  questions?: string[];
};

/** Short tags for one search, from your site's point of view. */
export function featureTags(
  f: SerpFeatures,
  site: string,
  competitors: string[] = [],
): FeatureTag[] {
  const tags: FeatureTag[] = [];
  if (f.aiOverview) {
    const you = f.aiCited.some((d) => matches(d, site));
    const rivals = competitors.filter((c) => f.aiCited.some((d) => matches(d, c)));
    tags.push(
      you
        ? {
            label: "AI Overview cites you",
            tone: "good",
            detail: `Google's AI Overview links to your site among ${f.aiCited.length} sources.`,
          }
        : {
            label: rivals.length
              ? `AI Overview cites ${rivals[0]}`
              : "AI Overview, does not cite you",
            tone: "bad",
            detail: `Google shows an AI Overview above the results and does not cite you${
              f.aiCited.length ? `. It cites ${f.aiCited.slice(0, 4).join(", ")}` : ""
            }. It takes clicks even from top positions.`,
          },
    );
  }
  if (f.snippet)
    tags.push(
      matches(f.snippet, site)
        ? { label: "Featured snippet is yours", tone: "good", detail: "You hold the answer box." }
        : {
            label: `Snippet: ${f.snippet}`,
            tone: "bad",
            detail: `${f.snippet} holds the answer box above the results.`,
          },
    );
  if (f.ads) tags.push({ label: "Ads", tone: "neutral", detail: "Paid ads show on this search." });
  if (f.peopleAlsoAsk) {
    const qs = f.questions ?? [];
    tags.push({
      label: qs.length
        ? `People also ask: ${qs.length} question${qs.length === 1 ? "" : "s"}`
        : "People also ask",
      tone: "neutral",
      detail: qs.length
        ? "Google shows a box of related questions on this search. Answer them on your page, each under its own heading, to win a place in the box."
        : "Google shows a box of related questions on this search. Answer them on your page to win a place in the box.",
      questions: qs,
    });
  }
  if (f.video) tags.push({ label: "Videos", tone: "neutral", detail: "Google shows videos." });
  if (f.localPack)
    tags.push({ label: "Map pack", tone: "neutral", detail: "Google shows a local map." });
  return tags;
}
