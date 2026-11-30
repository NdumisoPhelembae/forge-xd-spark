// Cluster architecture audit (Topical Authority Playbook, "Main Course" and
// the Authority SEO Framework). One cluster per offer: six decision-driving
// posts that link to each other and to one destination page, which converts
// and does not link back. Pure functions for the browser and the server.
// Rules: docs/seo-tool-build-guide.md, section 2.10.

export const POST_TYPES = [
  "Cost",
  "Comparison",
  "Question",
  "Examples",
  "Template",
  "Listicle",
  "Brandjacking",
  "Other article",
] as const;
export type PostType = (typeof POST_TYPES)[number];

/** The six foundation posts, in the playbook's publishing order. */
export const CORE_TYPES: PostType[] = [
  "Cost",
  "Comparison",
  "Question",
  "Examples",
  "Template",
  "Listicle",
];

export const TYPE_HELP: Record<PostType, { question: string; formula: string }> = {
  Cost: {
    question: "How much does this cost?",
    formula: "How much does it cost to hire a [specialist]?",
  },
  Comparison: {
    question: "What is the difference between these two options?",
    formula: "[Option A] vs [Option B]: what's the actual difference?",
  },
  Question: {
    question: "Should I do this or not?",
    formula: "Should I [action] or [alternative]?",
  },
  Examples: {
    question: "What does this actually look like?",
    formula: "[Number] [niche] [asset type] examples that [outcome]",
  },
  Template: {
    question: "Give me something I can use right now.",
    formula: "[Task or process] template (copy and paste ready)",
  },
  Listicle: {
    question: "Who or what are the best options available?",
    formula: "Best [specific options] for [specific audience] in [year]",
  },
  "Other article": {
    question: "Supports the topic but is not one of the six decision posts.",
    formula:
      "Guides, explainers and news. They can link into the cluster but do not count towards the six.",
  },
  Brandjacking: {
    question: "What does a well known book, framework or figure get right or wrong?",
    formula: "Your critique or application of [book, framework or name]",
  },
};

export const MAX_POSTS = 12;
export const MAX_CLUSTERS = 20;

/** Guesses the post type from its title, using the playbook's title formulas. */
export function guessType(title: string): PostType {
  const t = title.toLowerCase();
  if (/\b(cost|costs|price|prices|pricing|how much|fees?|rates?|budget)\b/.test(t)) return "Cost";
  if (/\bvs\.?\b|\bversus\b|difference between|compared to|\bor\b.*\?$/.test(t))
    return "Comparison";
  if (
    /\btemplates?\b|\bchecklist\b|\bcalculator\b|\bscripts?\b|copy.?(and.?)?paste|\bspreadsheet\b|\bgenerator\b/.test(
      t,
    )
  )
    return "Template";
  if (/\bexamples?\b|\bsamples?\b|\bcase stud(y|ies)\b/.test(t)) return "Examples";
  if (/^\s*\d+\s|\bbest\b|\btop \d+\b/.test(t)) return "Listicle";
  // Only a real question is a question post; guides and explainers are not one of the six.
  if (
    !t.trim().endsWith("?") &&
    !/^\s*(should|is|are|can|do|does|did|will|would|which|what|why|how|when|where|who)\b/.test(t)
  )
    return "Other article";
  return "Question";
}

/** One form of an address for comparing links: host without www, no trailing slash, query or #. */
export function linkKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "") || "/"}`;
  } catch {
    return url;
  }
}

export type PageScan = {
  url: string;
  finalUrl: string;
  ok: boolean;
  error?: string;
  title: string;
  links: string[]; // linkKey form
  emailForm: boolean;
};

export type ClusterPost = { id: number; url: string; type: PostType; title: string };

export type CheckStatus = "pass" | "warn" | "fail";
export type ClusterCheck = {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  fix: string | null;
  items?: string[];
};

export type MatrixRow = {
  postId: number;
  url: string;
  title: string;
  type: PostType;
  ok: boolean;
  toDestination: boolean;
  toPosts: number;
  fromPosts: number;
};

export type ClusterResult = {
  checkedAt: string;
  passed: number;
  total: number;
  checks: ClusterCheck[];
  matrix: MatrixRow[];
  destinationLinksBack: string[];
  nextToPublish: PostType[];
};

const keysOf = (s: PageScan) => new Set([linkKey(s.url), linkKey(s.finalUrl)]);

export function analyseCluster(input: {
  destination: PageScan;
  posts: Array<ClusterPost & { scan: PageScan }>;
  checkedAt?: string;
}): ClusterResult {
  const { destination, posts } = input;
  const destKeys = keysOf(destination);
  const postKeys = posts.map((p) => keysOf(p.scan));
  const isPost = (key: string) => postKeys.findIndex((k) => k.has(key));

  const matrix: MatrixRow[] = posts.map((p, i) => {
    const links = new Set(p.scan.links);
    const others = posts.filter((_, j) => j !== i && [...postKeys[j]!].some((k) => links.has(k)));
    const from = posts.filter(
      (q, j) => j !== i && q.scan.ok && [...postKeys[i]!].some((k) => q.scan.links.includes(k)),
    );
    return {
      postId: p.id,
      url: p.url,
      title: p.scan.title || p.title,
      type: p.type,
      ok: p.scan.ok,
      toDestination: [...destKeys].some((k) => links.has(k)),
      toPosts: others.length,
      fromPosts: from.length,
    };
  });
  const live = matrix.filter((m) => m.ok);
  const name = (m: { title: string; url: string }) => m.title || m.url;

  const checks: ClusterCheck[] = [];
  const add = (c: ClusterCheck) => checks.push(c);

  add(
    destination.ok
      ? {
          id: "destination",
          label: "Destination page is live",
          status: "pass",
          detail: destination.title || destination.finalUrl,
          fix: null,
        }
      : {
          id: "destination",
          label: "Destination page is live",
          status: "fail",
          detail: `The destination page could not be loaded (${destination.error ?? "no response"}).`,
          fix: "Build or fix the destination page first: every post in the cluster points to it, so it must be live and ready to convert before anything else is published.",
        },
  );

  const broken = matrix.filter((m) => !m.ok);
  if (broken.length)
    add({
      id: "posts-live",
      label: "Every post is live",
      status: "fail",
      detail: `${broken.length} post${broken.length === 1 ? "" : "s"} could not be loaded.`,
      fix: "Fix or remove these addresses, and 301 redirect any post you take down.",
      items: broken.map((m) => m.url),
    });

  const core = posts.filter((p) => p.type !== "Brandjacking" && p.type !== "Other article");
  const have = new Set(core.map((p) => p.type));
  const missing = CORE_TYPES.filter((t) => !have.has(t));
  const doubled = CORE_TYPES.filter((t) => core.filter((p) => p.type === t).length > 1);
  add({
    id: "six-types",
    label: "All six post types are covered",
    status: missing.length === 0 ? "pass" : missing.length <= 2 ? "warn" : "fail",
    detail:
      missing.length === 0
        ? "Cost, comparison, question, examples, template and listicle posts are all in place."
        : `${6 - missing.length} of 6 covered. Missing: ${missing.join(", ")}.${doubled.length ? ` More than one: ${doubled.join(", ")}.` : ""}`,
    fix: missing.length
      ? "Write the missing post types. Each one answers a different question the buyer has before they choose."
      : null,
  });

  const later = core.filter((p) =>
    ["Question", "Examples", "Template", "Listicle"].includes(p.type),
  );
  const firstMissing = (["Cost", "Comparison"] as const).filter((t) => !have.has(t));
  add({
    id: "order",
    label: "Highest intent posts came first",
    status: firstMissing.length && later.length ? "warn" : "pass",
    detail:
      firstMissing.length && later.length
        ? `The cluster has ${later.length} later stage post${later.length === 1 ? "" : "s"} but no ${firstMissing.join(" or ")} post.`
        : "Cost and comparison posts are in place before the later stage posts.",
    fix:
      firstMissing.length && later.length
        ? "Publish the cost and comparison posts next: they catch the people closest to buying."
        : null,
  });

  const noDest = live.filter((m) => !m.toDestination);
  add({
    id: "to-destination",
    label: "Every post links to the destination page",
    status: noDest.length ? "fail" : "pass",
    detail: noDest.length
      ? `${noDest.length} of ${live.length} live post${live.length === 1 ? "" : "s"} have no link to the destination page.`
      : `All ${live.length} live posts link to the destination page.`,
    fix: noDest.length
      ? "Add a link to the destination page in each post, with natural anchor text that matches the reader's next step. Never leave a post without a conversion path."
      : null,
    items: noDest.map(name),
  });

  const fewLinks = live.filter((m) => m.toPosts < Math.min(2, posts.length - 1));
  add({
    id: "to-posts",
    label: "Every post links to at least two others in the cluster",
    status: fewLinks.length ? (fewLinks.length === live.length ? "fail" : "warn") : "pass",
    detail: fewLinks.length
      ? `${fewLinks.length} post${fewLinks.length === 1 ? "" : "s"} link to fewer than two other cluster posts.`
      : "Every post links to at least two others in the cluster.",
    fix: fewLinks.length
      ? "Link each post to at least two others in the cluster, so a reader moves from cost to comparison to examples instead of leaving."
      : null,
    items: fewLinks.map((m) => `${name(m)}: links to ${m.toPosts}`),
  });

  const orphans = live.filter((m) => m.fromPosts === 0 && posts.length > 1);
  if (orphans.length)
    add({
      id: "orphans",
      label: "Every post is linked from the cluster",
      status: "warn",
      detail: `${orphans.length} post${orphans.length === 1 ? " is" : "s are"} not linked from any other post in the cluster.`,
      fix: "Link to these posts from the related posts, so readers and search engines can reach them.",
      items: orphans.map(name),
    });

  const back = destination.ok
    ? posts
        .filter((p, i) => [...postKeys[i]!].some((k) => destination.links.includes(k)))
        .map((p) => p.scan.title || p.url)
    : [];
  add({
    id: "no-link-back",
    label: "The destination page does not link back into the cluster",
    status: back.length ? "warn" : "pass",
    detail: back.length
      ? `The destination page links to ${back.length} cluster post${back.length === 1 ? "" : "s"}.`
      : "The destination page keeps visitors on the offer.",
    fix: back.length
      ? "Remove links from the destination page back into the cluster. It converts; sending buyers back to the articles loses them."
      : null,
    items: back,
  });

  const brand = posts.filter((p) => p.type === "Brandjacking");
  if (brand.length > 1)
    add({
      id: "brandjacking",
      label: "At most one brandjacking post",
      status: "warn",
      detail: `${brand.length} brandjacking posts in this cluster.`,
      fix: "Keep one brandjacking post per cluster. Too many build other people's authority instead of yours.",
      items: brand.map((p) => p.scan.title || p.url),
    });

  const titleFor = (t: PostType) => posts.filter((p) => p.type === t && p.scan.ok);
  const costNoHire = titleFor("Cost").filter((p) => !/\bhire\b/i.test(p.scan.title));
  if (costNoHire.length)
    add({
      id: "cost-hire",
      label: 'Cost post title uses "hire"',
      status: "warn",
      detail:
        'For a service, "hire" in the title keeps you out of competition with large media sites covering the same topic.',
      fix: 'If the offer is a service, rework the title to "How much does it cost to hire a [specialist]?".',
      items: costNoHire.map((p) => p.scan.title || p.url),
    });
  const questionNoMark = titleFor("Question").filter((p) => !p.scan.title.trim().endsWith("?"));
  if (questionNoMark.length)
    add({
      id: "question-title",
      label: "Question post title is the exact question",
      status: "warn",
      detail:
        "The title should be the question people actually ask, so one post captures the related variations.",
      fix: "Use the real question as the title, ending with a question mark.",
      items: questionNoMark.map((p) => p.scan.title || p.url),
    });
  const gated = titleFor("Template").filter((p) => p.scan.emailForm);
  if (gated.length)
    add({
      id: "ungated",
      label: "Templates are ungated",
      status: "warn",
      detail: "These template pages have an email form, which may mean the resource is gated.",
      fix: "Put the template directly on the page with no email capture. Gated resources do not rank.",
      items: gated.map((p) => p.scan.title || p.url),
    });

  return {
    checkedAt: input.checkedAt ?? new Date().toISOString(),
    passed: checks.filter((c) => c.status === "pass").length,
    total: checks.length,
    checks,
    matrix,
    destinationLinksBack: back,
    nextToPublish: missing,
  };
}

/** Site wide: brandjacking should stay at 10 to 20% of output at most. */
export function brandjackingShare(types: PostType[]): { share: number; overLimit: boolean } {
  if (!types.length) return { share: 0, overLimit: false };
  const share = types.filter((t) => t === "Brandjacking").length / types.length;
  return { share, overLimit: share > 0.2 };
}
