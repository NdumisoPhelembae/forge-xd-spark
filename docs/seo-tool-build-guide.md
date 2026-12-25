# ForgeXD SEO Intelligence: Build Guide

Version 1.0, 28 November 2026. Owner: Ndumiso Khoza.

This is the guide for anyone building ForgeXD SEO Intelligence (the new tool) or the free on-page audit tool. Read it before
starting any work on the tool. It records how sources are read, which rules are locked,
and how the work is done, so the same questions are not argued twice.

If something here is wrong or out of date, Ndumiso decides and this file is updated in
the same commit as the change.

---

## 1. How to read the ForgeXD sources

### 1.1 Order of authority

When two sources give different answers, the higher one wins:

1. **Ndumiso's direct decisions** in conversation. These override everything below.
2. **ForgeXD SOPs and frameworks**: the methods of record (SOP-001, SOP-002, SOP-003,
   SEO Audit SOP, SEO Content Production SOP, SEO Checklist, Meta Description Framework,
   Keyword Research and Mapping Playbook, Topical Authority Playbook, Authority SEO
   Framework, GEO Framework, GEO Playbook).
3. **ForgeXD internal strategy documents**: the SEO Social Listening Strategy, the Content
   Calendar and the Competitor Keyword Matrix.
4. **ForgeXD public guides**: written for readers and simplified on purpose (for example
   Content Gap Analysis Through Social Listening).
5. **Course notes and training exercises**: where the methods came from (the course notes
   and the M1 Visibility Gap answer key). They explain the thinking but do not set values.

### 1.2 Context before conflict

Before calling two documents contradictory, check what each one is for:

| Check | Example |
|---|---|
| Method or teaching exercise? | SOP-001 benchmarks versus the M1 answer key's exercise values |
| General rule or a specialised workflow inside it? | Meta 120 to 156 characters (any page) versus 140 to 155 (CTR rewrites) |
| Who is the reader: client, internal team or public? | SOP-002 (client) versus the public Content Gap guide |
| Target or minimum? | Write 800+ words (production target) versus pass at 500+ (audit minimum) |
| Original or refinement? | The course's flat "CTR below 4%" rule versus SOP-001's position benchmarks |

It is only a real conflict when two sources have the **same job and the same reader** and
still give different answers. Then ask Ndumiso. Do not pick one silently, and do not
report a difference as a contradiction without doing this check first.

---

## 2. Locked method rules

These are the values the tool uses. Each one names its source and where it applies.

### 2.1 Visibility Gap (SOP-001)

Since 24 December 2026 the report has two lenses, market (this table) and the site itself; see
"Visibility Gap: two lenses" in section 6. The 7 December blend is retired.

- Scope: queries with average position 5.0 or better only. Positions 6 and beyond are a
  ranking problem, not a CTR problem.
- Expected CTR by position: 1.0 to 1.9 = 28%, 2.0 to 2.9 = 15%, 3.0 to 3.9 = 11%,
  4.0 to 4.9 = 8%, 5.0 = 6%.
- Missed clicks = max(0, round((expected CTR minus actual CTR) × impressions)).
- Status: Underperforming when actual CTR is below expected, otherwise On Track.
- Order: filter to Underperforming, sort by missed clicks, highest first.
- Flag any query showing exactly 2.5% CTR as a likely Search Console placeholder, not a
  measured rate.
- Data window: at least the last 90 days. Recommended minimum of 20 to 30 keywords.
- Branded and non-branded queries are separated before scoring. Branded CTR runs far
  higher at the same position and would hide the real gaps.
- Missed clicks are also shown as their monthly Google Ads cost: missed clicks × CPC.
  The user enters the CPC; higher tiers can pull it from DataForSEO.
- Automatic cost per click (built 30 November 2026, every paid plan, `autoCpc`; Ndumiso: only
  the top 10 keywords by missed clicks, because the full list can be huge): the
  report asks once per site for the country its customers search from (the Competitors tab's
  country is used when none is chosen; `sites.cpc_location`). The hourly job queues the
  site's 10 listed non brand keywords with the most missed clicks from its latest report
  (`cpc_keywords`), leaving out searches Google Ads refuses (over 80 characters, over
  10 words, symbols). They join the grouped daily search volume task per country, whose
  results already carry Google Ads cost per click, so prices are shared across accounts,
  at $0.06 per task. Choosing a country asks for prices straight away. Cost per click changes
  slowly (Ndumiso, 30 November 2026), so the stored price is rechecked from DataForSEO every 90
  days; this is only the price lookup, the Visibility Gap itself still updates from Search
  Console every week (competitor matrix keywords keep 30 days, for search volume). Every result
  is also kept in `dfs_volume_history`, and when a top keyword's price changed at the last
  check the CPC column shows "was $X" under the new price. Each keyword is priced with its
  own cost per click; the rest of the list, and keywords Google Ads has no figure for, use the
  typed average. The table
  adds a CPC column ("avg" marks the average), the CSV adds "Google Ads CPC", and the report
  says how many keywords are priced and how many are still on their way (usually within a
  day). Code: `src/lib/server/gap-cpc.server.ts`, `cpcFor` in `src/lib/visibility-gap.ts`.
- Estimated cost per click (Ndumiso, 1 December 2026: "STILL NO AUTOMATED CPC"): ghosttraders.co's
  top 10 keywords had no Google Ads price in South Africa, so the ad value waited for a typed
  average. Now every paid site also gets an estimate per country: the volume weighted median Google
  Ads cost per click of the searches the site ranks for in the top 20 (Labs ranked keywords, 500
  rows, about $0.07, from the account's data budget), counting only searches with a price and
  leaving out brand searches (domain name and brand terms); at least 3 priced searches are needed.
  Order for each keyword: its own Google Ads price, then a typed average, then the estimate. The
  table marks estimated prices "est", the note under the settings names the price, how many
  searches it came from and three examples, and the average field shows it as its placeholder.
  Worked out right away when a country is chosen or a report is opened without one, kept in
  `cpc_estimates` and rechecked every 90 days by the hourly job. If the site ranks for nothing
  advertisers bid on, the note says so and asks for an average. Code: `estimateCpc`,
  `ensureEstimate` in `gap-cpc.server.ts`, `typicalCpc` in `visibility-gap.ts`. Migration 032.
- Minimum impressions (Ndumiso's rule, 29 November 2026, added on top of SOP-001): only
  underperforming keywords with at least 100 impressions in the window are listed and
  counted in "Keywords to fix". Smaller ones stay in the missed clicks and ad value totals,
  and the report says how many were left out. The user can change the minimum per report.
- How the tool applies this (built in Phase 2): the CSV or the Search Console zip is read
  in the browser and only the query rows are sent to the server, which rescores them.
  Missed clicks over the export window are divided by the months it covers (read from
  Filters.csv in the zip, or chosen by the user) to give monthly figures. The domain name
  is always added as a brand term. Code: `src/lib/visibility-gap.ts`.

### 2.2 CTR Optimization (SOP-003)

- Input: the Underperforming list from SOP-001.
- New title: keyword near the front, 50 to 60 characters, at least one click trigger
  (number, bracketed note, question, year or direct benefit), matched to search intent.
- New meta description: 140 to 155 characters, keyword used naturally, a value statement,
  not a repeat of the title.
- Title and meta are always rewritten together.
- While a test runs: do not change the slug, H1 or body content.
- Measure after 28 days, never earlier. Improved keywords move to On Track. The rest
  queue for a second rewrite.
- Every change is logged: keyword, URL, old and new title, old and new meta, date.
- Before suggesting a rewrite, warn when CTR fell but position did not move. The cause may
  be the SERP layout (ads, featured snippet, AI answer, People Also Ask), which no rewrite
  fixes.
- How the tool applies this (built in Phase 4, CTR Optimization tab, Starter and above with
  Search Console connected): the keyword comes from the Visibility Gap fix list (or Rewrite
  on a table row). The ranking page is read from Search Console (query filter, page
  dimension, last 90 days) and its current title and meta are read from the live page, or
  pasted when it cannot be read. Saving needs every check to pass: title 50 to 60 characters,
  every keyword word within the first part of the title, a click trigger, meta 140 to 155
  characters with the keyword, meta not a restatement of the title, no dashes between words,
  and both rewritten. Baseline: the 28 settled days before the change for that query on that
  page. After 28 days plus the 2 day data lag, the hourly job (or opening the log) measures
  the 28 days after: On Track when CTR reaches the benchmark for the new position, otherwise
  Needs a second rewrite, which a new attempt replaces. Verdict made robust (30 November 2026,
  `src/lib/ctr-verdict.ts`): (1) a comparison group, the site's untouched keywords within 1.5
  positions of the tested keyword's baseline position, present in both windows with 20+
  impressions each (needs 5+ keywords and 500+ impressions), whose click rate change over the
  same two windows is taken out of the result ("lift" = after CTR over before CTR times the
  group's ratio); (2) a confidence label from a two proportion test: Clear (z 2.58+), Likely
  (1.65+), No clear change (enough data to see a 20% change, none seen), Too little data yet
  (under 100 impressions a side); (3) Visibility up, keep it (Ndumiso: impressions rising a lot
  with a flat click rate can mean AI answers are taking the clicks, and the change still added
  value): impressions up 30%+ and 20+ points more than the comparison group, position held, and
  the click rate not clearly worse. Order: clearly worse than similar keywords (lift -15% or
  worse, Clear) is a rewrite even if the benchmark is met; then On Track when the benchmark is met
  or the keyword beat similar keywords by 10%+ with Clear or Likely confidence; then Visibility
  up; otherwise rewrite. The log and the result email show the comparison, impressions change and
  confidence. The SERP layout warning shows when CTR
  fell and position moved less than 0.5. Code: `src/lib/ctr-rules.ts`,
  `src/lib/server/ctr.server.ts`.

### 2.3 Meta descriptions (Meta Description Framework)

- General audit range: 120 to 156 characters. (The SOP-003 range of 140 to 155 applies
  only inside the CTR rewrite workflow.)
- Order: mirror the searcher's intent, state the outcome, close with a CTA.
- CTA by intent:
  - Informational: Learn more, Read the full guide, Find out how.
  - Consideration: See how it works, Compare your options, Find out if it's right for you.
  - Transactional: Shop now, Get started, Enroll today, Join now.
- Keyphrase used once. Unique on the site. No hyphens or em dashes.

### 2.4 Titles

- Free on-page audit: measured in pixels, 400 to 600px (Google's display width).
- CTR rewrite workflow: 50 to 60 characters, per SOP-003.

### 2.5 Content length

| Content type | Audit minimum (tool pass mark) | Production target (what ForgeXD writes) |
|---|---|---|
| Standard blog post | 500+ words | 800 to 1,500 words |
| Cornerstone | 900+ words, best 1,500 | 1,500 to 2,500 words |
| Product or service page | 200+ words | 200+ words |

The tool checks the minimum. The production target belongs to the Content Production SOP.

### 2.6 On-page writing checks (Content Production SOP and SEO Checklist)

- Keyphrase in the introduction, SEO title, meta description, slug and at least one image alt.
- 30% to 75% of H2 and H3 headings carry the keyphrase or a synonym.
- Keyphrase density 0.5% to 3.0%, spread across the page.
- Sentences over 20 words: no more than 25%. Passive voice: under 10%.
- Paragraphs: 150 words at most. Transition words: at least 30% of sentences.
- No three sentences in a row starting with the same word.
- A subheading at least every 300 words. One H1 only.
- 2 to 5 internal links with descriptive anchors (no "click here" or "read more").
- Outbound links never use the focus keyphrase as anchor.
- At least 2 images.
- Keyphrase not used on another page of the same site (needs site data, so paid tiers).

### 2.7 Keyword mapping (Keyword Research and Mapping Playbook)

- One keyphrase per page, never repeated across the site.
- Every keyphrase has an intent: informational, consideration or transactional.
- Research each market separately (South Africa, UK, US).
- Cornerstone pages are built first.
- Cannibalisation check from real data: a query where two or more pages of the same site rank.
- How the tool applies this (built in Phase 4, Cannibalisation tab, Starter and above with
  Search Console connected): query and page pairs for the last 90 settled days, up to 100,000
  rows. A search counts when it has at least the report's minimum impressions (default 100),
  is not a brand search, and two or more pages each take at least 10% of its impressions
  (#section links count as the same page). The main page is the one with the most clicks,
  then the better position. Strong split when the other pages take 30% or more. The advice
  links the others to the main page with the search as anchor text, refocuses them, or
  merges with a 301; it never suggests removing a page without one. Runs on first visit,
  weekly with the live refresh, and by hand once a day; only the latest result is kept.
  Code: `src/lib/cannibalisation.ts`, `src/lib/server/cannibal.server.ts`.
- Intent aware verdicts (Ndumiso, 4 December 2026: "what is an order block" and "how to
  trade order blocks" must not be flagged; overlap line 4 of 10 approved). Every group gets
  one verdict, worked out when the result is read so Google results that arrive later count:
  - Not competing: the main page or every other page averages below position 20.
  - Competing: the main page and its strongest rival in the top 20 earn the most from the
    same search (from the same Search Console pull), or Google changed which page it showed
    first on 3 or more days in the last 28 (date, query and page pull for up to 150 close
    searches), or the two main searches share 4 or more of Google's top 10 results.
  - Different intent: the two main searches share 3 or fewer of the top 10. Leave both,
    link them to each other.
  - Watch: no evidence yet (results not compared, no country set, or allowance used up).
  Google results come from the standard queue only, stored results reused for 30 days, in
  the site's chosen country and the Competitors tab's device. Monthly allowance of searches
  compared (usage metric `cannibal_serp`): Starter 50, Pro 150, Agency and Enterprise 500 per
  site. Intent labels (Labs Search Intent, one task per run) are shown as tags. Paid steps
  never stop the free tests. The headline count and the site audit count only Competing.

### 2.8 Competitor gap types (Competitor Keyword Matrix and course notes)

| Gap type | Rule | Strategy |
|---|---|---|
| Dominated | A competitor in positions 1 to 3; you absent or below 5 | Close the gap with deeper, more specific content |
| Untapped | Nobody in the top 10 | Publish first and most completely |
| Defend | You in positions 1 to 3; competitors absent or weak | Refresh, interlink and add media to hold the position |
| Contest | Everyone between 4 and 10, nobody dominant | Differentiate on depth and business framing |

Priority:

- High: volume above 5,000 and transactional intent and a competitor gap.
- Mid: volume 1,000 to 5,000, or informational intent with a clear angle.
- Low: volume under 1,000, or no clear way to stand out.

How the tool applies this (built in Phase 5, Competitors tab, Pro and above, per site):
- Setup per site: one country (South Africa, UK, US and others), mobile or desktop, and up to
  3 competitors. "Suggest competitors" uses DataForSEO Labs (live, about $0.02) at most once
  per site every 30 days; generic sites (Wikipedia, YouTube, Reddit, social networks, Amazon)
  are left out. The site's own domain is never a competitor.
- Keywords: Pro 50, Agency 150 per site (1,000 per account). Intent is guessed (brand words
  Navigational; buying words such as best, price, course, broker, vs Transactional; otherwise
  Informational) and can be changed. Intents follow the Competitor Keyword Matrix: Transactional,
  Informational, Navigational.
- SERPs: standard queue, 40 results asked for so the top 20 organic positions are covered
  (videos, People Also Ask and other features count towards the depth; 20 gave about 12 organic),
  en. Each snapshot records how many organic positions the check covered, and the table says
  "Not in top N" with that number. Results from the older 20 result request are not reused. Every result is stored (dfs_serp) and reused by any
  account for 7 days, so a keyword and country is paid for once a week at most. Finished tasks
  are collected every 5 minutes. Positions count subdomains. Agency can refresh a keyword by hand
  once a week, not within 24 hours of the last check.
- Gap type rules as in the table above, made exact: Defend when you are in 1 to 3 and no
  competitor is above you (a competitor above you is Contest); Dominated when a competitor is in
  1 to 3 and you are absent or below 5; Untapped when nobody tracked is in the top 10; Contest
  otherwise. Wording (Ndumiso, 1 December 2026, reading "Dominated" as "I dominate"): the rules
  stay as the framework sets them, but the table names who holds the search. The badge reads
  "Dominated by B" (the best placed competitor), Defend reads "You lead: defend", the line under
  each keyword says who is where ("fluxcharts.com dominates at position 1; you are at 12") before
  the strategy, an Untapped keyword you already rank for in 11 to 20 says to strengthen that page
  rather than publish a new one, and each summary card states what the type means for you
  (`MEANING`, `gapExplained` in `src/lib/matrix.ts`). The CSV keeps the framework names.
  Priority: High above 5,000 searches, Transactional and a competitor in the picture
  (any type but Untapped); Mid from 1,000; Low under 1,000 or no volume yet.
- Search volume and CPC: one grouped task per country a day for keywords with no volume or
  volume older than 30 days (volume is monthly data).
- History (Ndumiso, 30 November 2026: "saved versions allow comparison"): each weekly check is a
  snapshot (position, ranking page, competitor positions, gap). Snapshots and stored SERPs are
  kept 36 months; the app shows 12 months on Pro and the full 36 months on Agency (Ndumiso,
  30 November 2026). Compare
  with 1 to 36 months ago, plus a position chart per keyword.
- Several countries (Ndumiso, 30 November 2026: "Tracking a site in several countries... this
  is very important do it"): a site has its main country plus up to 2 more on Pro and up to 4
  more on Agency (Starter has none). Each keyword counts once per country against the per site
  and account keyword allowance, so 50 keywords in 2 countries use 100 slots; adding a country
  that no longer fits is refused with the count. Every country gets its own weekly search, own
  snapshots (snapshots carry the country) and own volume and CPC, all from the same monthly
  data budget. Buttons above the table switch the country shown; history and the stored top 20
  follow it. The weekly digest reports competitor moves in the main country only.
- Spending: recorded from DataForSEO's own cost figures. Internal monthly budget per account,
  Pro $5 and Agency $25, after which refreshes pause until the 1st; the app shows the share
  used, never dollar amounts. A service wide daily cap, `DATAFORSEO_DAILY_LIMIT_USD` in
  Environment (default $3), sits on top of the limit in the DataForSEO dashboard.
- Export: CSV with the matrix columns (Keyword, Your Brand, Competitor A to C, Search Volume,
  CPC, Intent, Gap Type, Priority, Recommended Strategy, Expected Outcome, Checked).
- Each stored SERP records what came back (organic count, item types, total results). An empty
  result is logged and asked for again the next day instead of being reused for 7 days. The
  history row shows the stored top 20 with you and each competitor marked.
- Keyword ideas (built 30 November 2026): DataForSEO Labs ranked keywords, top 20 positions,
  highest volume first: 500 searches per competitor plus 1,000 for the site itself, once per site
  every 30 days (about $0.35 for 3 competitors). Kept: searches at least one competitor ranks for,
  with the site's own position, Labs intent mapped to the matrix intents (commercial and
  transactional as Transactional), sorted by how many competitors rank, then volume. Filters: not
  in your top 20 (default), shared by 2 or more competitors, a word. "Track selected" adds them to
  the matrix within the plan's keyword limit.
- Global sites: Google results are always for a place, so there is no worldwide SERP. A site picks
  its main market and can add more countries (see Several countries above). Code: `src/lib/matrix.ts`, `src/lib/server/matrix.server.ts`,
  `src/lib/server/dataforseo.server.ts`.

### 2.9 Content gaps from social listening

- Discovery (course framework): Collect from 3+ platforms, Code into 3 to 5 themes,
  Gap test against the top 10 results, Frame the angle.
- Angle formula: audience segment + specific pain point + the honest answer competitors avoid.
- **Tool scoring uses SOP-002**: search volume potential, audience pain level and
  competitor coverage, each scored 1 to 5. Act at 10 or more.
- Before logging a gap, check it against the site's existing content.
- The public guide's 8-point scoring and the internal strategy's weighted scoring stay in
  their own documents. The tool does not use them.
- How the tool applies this (built in Phase 5, "Gaps and calendar" tab, Pro and above, per
  site): a Listening Log with the SOP's types (Brand, Competitor, Audience question, Gap), date,
  platform, source link and angle, with the Monday, Wednesday, Friday cadence shown. Gaps are
  scored 1 to 5 on search volume potential, audience pain and competitor coverage (5 = barely
  covered); the Gap Shortlist shows totals of 10 and above, highest first. Every new Gap or
  Audience question is checked against the site's pages (read from /sitemap.xml,
  /sitemap_index.xml or /wp-sitemap.xml, up to 5,000 pages, cached 7 days, reread at most hourly)
  and the searches it already ranks for; matches are flagged, not blocked. "Add to calendar"
  carries the gap's score and angle across. The Content Calendar uses the ForgeXD SEO Content
  Calendar's columns (content type adds Consideration; formats add How-to, Case study and Point
  of view from the GEO Playbook), flags a focus keyword used twice, exports to CSV, and the
  monthly review shows the last 28 settled days of Search Console clicks, impressions and
  position for each published item. Code: `src/lib/gaps.ts`, `src/lib/server/gaps.server.ts`.

### 2.10 Clusters (Topical Authority Playbook and Authority SEO Framework)

- One cluster per offer. Six posts: cost, comparison, question, examples, template and listicle.
- Each post links to at least 2 others in the cluster and to the destination page.
- The destination page converts. It does not link back into the cluster.
- Publishing order: cost and comparison first, then question, then examples and templates.
- Brandjacking: 10% to 20% of output at most, one per cluster at most.
- How the tool applies this (built in Phase 5, Clusters tab, Pro and above, per site): the user
  names each cluster after its offer, gives its destination page and adds posts by address
  (pages on the site only, up to 12 per cluster, 20 clusters per site). Each post's type is
  guessed from its title using the playbook's title formulas (cost, comparison, template,
  examples, listicle, otherwise question) and can be changed; brandjacking is set by hand.
  "Check this cluster" reads the destination and every post (at most once every 2 minutes)
  and checks: destination page live (fix first, Execution step 2), every post live, all six
  types covered, cost and comparison in place before later stage posts, every post links to
  the destination, every post links to at least 2 other cluster posts, posts no other cluster
  post links to, the destination not linking back into the cluster, at most one brandjacking
  post, cost titles using "hire" (for services), question titles ending in a question mark,
  and templates with an email form (may be gated). A link map shows each post's links, and
  "Write next" lists the missing types in publishing order with their title formulas. The
  brandjacking share across all clusters is flagged above 20%. Links match with or without
  www, a trailing slash, query or #. Code: `src/lib/clusters.ts`,
  `src/lib/server/clusters.server.ts`.
- Suggested clusters (Ndumiso's idea, 30 November 2026; rule based, no AI): every site audit
  crawl now keeps its live, indexable pages with titles and the links between them (one list
  per site, replaced each crawl). "Suggest clusters from my site" finds destination pages by
  address (/services/, /courses/, /product/, /pricing/ and similar) or a title naming a
  service, course or programme, never a question or cost style title. Articles are matched to
  the destination sharing the rarest topic words in title and address (weighted by how rare
  the word is on the site; words on over a third of a large site are ignored), plus one point
  when the article already links to it, up to 12 per cluster. Each suggestion shows post
  types, which posts already link to the destination, posts already in another cluster, and
  missing types; the user unticks posts, fixes types, renames, then creates it. Also listed:
  offer pages with no articles, and topics with 3 or more articles but no offer page. Type guessing (Ndumiso, 30 November 2026):
  educational posts default to Question, because they answer a question the reader has;
  titles with "free", "cheap" or "affordable" are Cost posts (on sites selling free and paid
  options, "best free X" is the cost post). "Other article" can be set by hand and does not
  count towards the six. Offer pages: an offer folder or top level offer address, or a title
  naming the offer; posts about offers ("Free trading course with certificate", questions,
  cost style titles) are articles. LMS and shop utility pages (certificates, lessons, topics,
  quizzes, groups, forums, product categories) are ignored. "This is a blog post, not an
  offer" on a suggestion remembers the page for that site and rebuilds the suggestions.
  Every suggested post shows its address, and pages whose title the crawl could not read are
  flagged and named from their address. Rules cannot tell a post about a course from the
  course itself every time; AI is the planned improvement. AI
  grouping by meaning can be added on top later. Code: `src/lib/cluster-suggest.ts`.

### 2.11 GEO (GEO Framework and GEO Playbook)

- Three levels, fixed in this order: AI Identity and Clarity, Topical Authority, Earned Presence.
- Citation Readiness: 9 components, each rated Weak, Developing or Strong.
- The tool can measure on the page: an answer in the first 150 words, a summary list near
  the top, question or answer headings, specific verifiable claims, schema present and
  correctly typed, Open Graph matching the page, and meta descriptions not duplicated.
- Level 3 (earned presence) is a guided self-assessment. It cannot be crawled.
- How the GEO page check applies this (built in Phase 2): eight on-page checks, each
  Weak, Developing or Strong (0, 1 or 2 points), scored out of 100 (Strong 75 and up,
  Developing 40 and up). Level 1 AI Identity and Clarity: specific verifiable claims, schema
  typed for the content, Open Graph matching the page, meta description not copied from the
  homepage. Level 2 Citation Structure: answer in the first 150 words, summary list in the
  first third, question or answer headings (40% or more), closing section naming the brand
  (GEO Playbook, Step 4). The server fetches and meters; the browser analyses. A page that
  cannot be loaded does not use a check. Code: `src/lib/geo-check.ts`.
- Automated and merged (Ndumiso, 1 December 2026: "Citation Readiness is like the unautomated
  version of the GEO page checker... we should automate it"). One GEO tab: Citation Readiness on
  top, the GEO page check below it ("See what to fix" on any assessed page fills it in; #citation
  opens the same tab). What changed:
  - Two access checks come first in both tools, because nothing else matters if assistants cannot
    read the site: AI crawlers allowed (robots.txt read per crawler, RFC 9309 groups: search
    crawlers Googlebot, Bingbot, OAI-SearchBot, Claude-SearchBot, PerplexityBot and user crawlers
    ChatGPT-User, Claude-User are scored; training crawlers GPTBot, ClaudeBot, Google-Extended are
    reported but never scored, since blocking them is a business choice; a robots.txt that answers
    with a server error is flagged; a request identifying as OAI-SearchBot, Claude-SearchBot or
    PerplexityBot that the server refuses while a normal request works is flagged as bot protection
    or a firewall; cached an hour per site; `src/lib/ai-access.ts`,
    `src/lib/server/ai-access.server.ts`), and Readable without JavaScript (words of text in the
    page's HTML: 250+ Strong, 80+ Developing, below that Weak, with an app shell or many scripts
    named as the likely cause, because ChatGPT, Claude and Perplexity do not run JavaScript). A
    Weak access check replaces the diagnosis with "fix access first". They are not scored as
    components, so the framework's nine stay intact.
  - The page check adds "Updated date and named author" to Level 1 (a date within 18 months and an
    author from schema, meta or rel=author for Strong).
  - Pages are picked automatically: the homepage plus the top 5 pages by clicks from Search Console
    (last 90 settled days), or the most linked pages from the latest site audit, leaving out
    accounts, carts, search, legal and contact pages, files and addresses with a query. The user
    can still choose pages. Every page runs through the full GEO page check and its score is shown.
  - Measured instead of asked: Brand Parsability (homepage heading and opening: says who it is for,
    no vague words such as innovative, solutions, cutting edge, unlock, transform; under 12 words
    is Weak), and Platform presence (profile links in the schema sameAs and on the homepage, share
    buttons ignored; LinkedIn, YouTube, Reddit, X, Facebook, Instagram, TikTok). The user only
    marks which found profiles are active, since activity cannot be crawled. Still asked: other
    platforms' descriptions (optional), pillars and cadence, proprietary proof, external
    corroboration, community. Every component shows where its rating came from (measured, both,
    or your answers) and the result says how many of the nine were measured.
  - Proof next to the score: visits from AI assistants over the last 28 days against the 28
    before, from Google Analytics. Until Analytics opens to the account (Google's review of
    analytics.readonly, then GA4_PUBLIC=1) the card says it is coming; once open and connected it
    fills itself in, with no further build.
  - Connector: citation_readiness returns the latest assessment, access checks, components with
    their source, page scores and AI assistant visits.
  - Not done yet: the two rule tweaks from the review (question headings rewarding past 40%, and
    years and prices counting as specific figures).
- Replaced by AI visibility (Ndumiso, 1 December 2026: "THE CITATION REDINESS IS THE WEAKEST PART
  ... NOW ITS MORE LIKE A GUIDE NOT A TOOL ... SINCE GOOGLE ANALYTICS MEASURE VISITS AND DATAFORSEO
  MEASURE MENTION I WILL BE GREAT TO ADD IT THERE AND ALSO IF POSSIBLE ADD OVERALL SITE AI FEATURE
  WHICH COMES FROM GOOGLE CONSOLE ... MAKE SURE THIS DOESNT FEEL DISCONNECTED"). The questionnaire
  and nine component score are gone from the app; past assessments stay in the database, hidden.
  The GEO tab now tells one story, Seen, Mentioned, Visited, Fix, with the GEO page check below:
  - Seen: impressions in Google's AI Overviews and AI Mode from the Search Console Generative AI
    report. Google has not put it in the API, so the user uploads the export (Performance,
    Generative AI, Export, Download CSV; the zip or Pages.csv). The browser reads it (pages, and the
    dates file for the daily line), the server keeps every upload so the next one shows the change.
    Shows the last 28 days against the 28 before, or against the previous upload. If Google adds
    the report to the API, switch to reading it automatically. Code: `readGenAiExport` in
    `src/lib/ai-visibility.ts`, `src/lib/server/ai-impressions.server.ts`.
  - Mentioned (Pro and above): LLM Mentions aggregated metrics, three requests a check (about
    $0.30, from the account's monthly data budget): Google AI answers citing the site's domain in
    the site's country (falls back to the United States), ChatGPT answers citing it (United States,
    English only, the only market the data covers), and Google AI answers naming the brand (first
    brand term, or the domain name) with the sites cited most in those answers, shown as the places
    worth earning a mention. Manual check once a week, then refreshed monthly by the scheduler.
    Code: `src/lib/server/ai-mentions.server.ts`.
  - Visited: AI assistant visits from Google Analytics (section on GA4), unchanged.
  - Fix, the site scan: the full GEO page check on the homepage and top 5 pages (picked as above,
    or chosen), then the two access checks for the whole site, stored per scan. Uses the monthly
    allowance Citation Readiness had (Free 1, Starter 4, Pro and above unlimited; 10 a day per
    site). Code: `src/lib/server/geo-scan.server.ts`, `buildScan` in `src/lib/ai-visibility.ts`.
  - The page table joins all of it by path (trailing slash and query ignored): AI impressions, AI
    visits, GEO score and weakest check, most seen first; each row opens the GEO page check.
  - Off your site: a static guide to Level 3 (consistent descriptions, mentions on the sites
    assistants cite, reviews and case studies, communities, active profiles). Not scored.
  - Connector: citation_readiness is replaced by ai_visibility (seen, mentioned, visited, scan,
    joined pages). Code: `src/lib/server/geo-overview.server.ts`, `src/lib/geo-overview-api.ts`,
    `src/components/seo-intelligence/AiVisibilityPanel.tsx`. Migration 031.
- Cut back the same night (Ndumiso, 1 December 2026: "JUST LEAVE THIS \"GEO page check\" AND THIS
  \"Visited / Visits from AI assistants\" THAN REMOVE THE REST"). The GEO tab now shows only the AI
  assistant visits card (`AiVisitsPanel.tsx`, from Google Analytics) and the GEO page check. Seen
  (Search Console export upload), Mentioned, the site scan, the page table, the Off your site guide
  and the Level 3 note under the page check are gone from the app; the connector's ai_visibility
  tool is removed (the analytics tool already returns AI visits) and the monthly mention refresh no
  longer runs. Plan text no longer lists site scans. The server code and tables from migration 031
  stay in the repo unused, so the parts can come back without a migration.
- How the Citation Readiness Assessment applies this (built in Phase 5, Citation Readiness
  tab, Pro and above, per site): step 1 reads the homepage and 1 to 5 articles from the same
  site (10 runs per site a day); step 2 asks seven questions. Questionnaire options use the
  framework's own Weak, Developing and Strong wording. Scored from the pages: Specific
  Verifiable Claims (average across all pages read), Citation Structure (Strong only when
  every article, at least 2, uses the full structure), and Description Consistency (the
  homepage meta, social sharing and schema descriptions plus the descriptions the user pastes
  from other platforms, each compared with the core description: 50% shared words is
  consistent, under 30% is different; Strong needs at least one outside description). From
  answers: Brand Parsability (shown the homepage heading, opening and descriptions first),
  Pillar Definition (Strong needs 3 to 4 pillars each with new content in 3 months), Proprietary
  Proof, Platform Authority (LinkedIn, YouTube, Reddit, industry directories and publications;
  Strong at 3 active), External Corroboration, Community Validation. Score out of 100 like the
  page check. The diagnosis follows section 6 "Reading the Assessment", and "Do these next"
  lists up to 3 gaps in sequencing order: Level 1 first, then Level 2, then Level 3, Weak
  before Developing. The server rescores from the cleaned scan and answers. Earlier scores are
  listed to show progress. Code: `src/lib/citation.ts`, `src/lib/server/citation.server.ts`.

### 2.12 Site audit (SEO Audit SOP)

- Checks: 404s with their linking pages, missing titles, missing meta, broken or
  redirected internal links, LCP above 2.5 seconds, cannibalisation.
- Severity: Critical (blocks indexing or causes 404s), High (affects rankings),
  Medium (affects CTR or experience).
- Plan: Week 1 Critical, Week 2 High, Week 3 Core Web Vitals, Week 4 recrawl and resubmit
  the sitemap.
- Never recommend removing a page without a 301 redirect.
- Output: the SEO Audit Action Memo.
- How the tool applies this (built in Phase 5, Site audit tab, Pro and above, per site):
  a background crawl inside the app process (2 at a time, 4 requests at once, 150 ms apart,
  12 minute budget; a crawl cut off by a restart is requeued after 15 minutes). It starts at
  the address the homepage settles on and the sitemap's pages, follows internal links on the
  same host (with or without www), obeys robots.txt rules for all crawlers, and skips files,
  /wp-admin, feeds and query string links the sitemap does not list. Every request is a single
  hop so each 301 and 404 is seen. Checks and severities: robots.txt blocking the homepage
  (Critical), broken pages that are linked or in the sitemap, with up to 10 linking pages
  (Critical), missing titles (High, Critical on the homepage), internal links to redirects with
  the final address (High), missing meta descriptions (High, as Phase 4 schedules them in Week 2),
  noindex pages in the sitemap (High), LCP above 2.5 s (High, Week 3), duplicate descriptions
  and titles, titles over 60 characters and descriptions outside 120 to 156 (Medium). Pages
  whose canonical points to another crawled page are skipped for title and description checks.
  Page speed: homepage plus the top pages by clicks (or by internal links), 10 pages, mobile,
  Chrome UX Report field data first and PageSpeed Insights lab data when a page has none, cached
  28 days per site. The memo shows the headline counts, the four week Priority Action Plan, each
  error group with its impact, fix steps and affected addresses, the Core Web Vitals table and the
  latest cannibalisation count; exports the Error Log as CSV and prints to PDF. Crawls that fail
  do not count towards the 4 a month. Phase 1 (keyword research) stays with the Competitor Keyword
  Matrix. PageSpeed daily allowance (built 30 November 2026): every lab test takes one call from a
  service wide counter per Pacific day (`api_daily_usage`, `src/lib/server/api-quota.server.ts`),
  capped at 23,000 (`PAGESPEED_DAILY_LIMIT` overrides it) below Google's 25,000. Real visitor
  data needs no call. When the cap is reached the crawl still finishes; the pages still to test
  are kept in `site_speed.pending_urls`, the memo says they will be checked tomorrow, and the
  hourly job `finishWaitingSpeed` tests them once the allowance resets and puts the results into
  the site's latest audit (`withSpeed`). Manual lab rechecks were dropped (30 November 2026):
  PageSpeed Insights already does that free, and it does not change the field data Google ranks on. Code:
  `src/lib/site-audit.ts`, `src/lib/server/site-audit.server.ts`.

### 2.12a At a glance and opportunities (built 1 December 2026)

Ndumiso asked for a study of Semrush (public help pages and his own account's home page only; no
reverse engineering of their code, which their terms forbid) and approved the affordable features
it pointed to: "ok lets do it". Each is rebuilt on ForgeXD's own methods and uses data the tool
already has, so none adds a running cost. Code: `src/lib/seo-insights.ts`.

- Site Health (site audit memo and summary row): 100 minus points for each failing check type, up
  to 20 for Critical, 8 for High, 3 for Medium (SEO Audit SOP severities). A check on one page costs
  40% of its points, on a fifth of the HTML pages or more all of them, so fixing every page of one
  check gives back its whole cost. The memo explains the rule and names the three biggest costs.
  Semrush keeps its own formula private; it says errors weigh more than warnings, the score depends
  on unique failing checks and their occurrences, not on pages crawled. Ours follows that idea only.
- Visibility (Competitors tab bars, summary row): the clicks each site's positions earn on the
  tracked keywords against first place everywhere. Click rate by position: SOP-001 for 1 to 5, then
  a ForgeXD tail (6: 5%, 7: 4%, 8: 3%, 9: 2.5%, 10: 2%, 11 to 15: 1%, 16 to 20: 0.5%, beyond 20:
  nothing). Unweighted by volume, so 100% means first for every keyword. Computed for you and each
  competitor from the matrix's main country; the change uses the comparison snapshot.
- Opportunities tab (Starter and above with Search Console): the last 28 settled days against the
  28 before (Search Console, query and page dimensions, 25,000 rows each, four requests), weekly by
  the hourly job (20 sites an hour), pulled on first visit, Update now once a day; latest result per
  site in `gsc_trends` (migration 033). Quick ranking wins: non brand searches in positions 3.5 to
  20 with 50+ impressions, ranked by extra clicks at position 3 (impressions times 11% minus current
  clicks); these sit outside SOP-001's top five, so the advice is ranking work, not a title rewrite.
  Pages losing clicks: 20+ clicks before, down 10 or more and a fifth or more (pages that vanished
  included), with position and impressions before and after. Rising searches: non brand, 100+
  impressions, up half or more (new ones marked). Code: `src/lib/server/gsc-trends.server.ts`.
- Summary row above the tabs: Site Health, Visibility, organic clicks (28 days, page totals),
  keywords with impressions, AI assistant visits (GA4), each with its change; each card opens its
  tab. Code: `src/lib/server/site-summary.server.ts`, `SiteSummaryRow.tsx`.
- Ask your assistant: ready-made questions on the Opportunities tab that open Claude with the text
  filled in (claude.ai/new?q=) or copy it, answered through the ForgeXD connector. The connector
  gained an `opportunities` tool returning the three lists and totals.
- Site audit AI checks: AI search and user crawlers (not training ones) blocked from the homepage in
  robots.txt become a High issue "robots.txt blocks AI search crawlers" (skipped when robots.txt
  already blocks the homepage for everyone); llms.txt is reported in the memo but never scored,
  because Google does not use it.

- Clean up (Ndumiso, 1 December 2026): SOP numbers (SOP-001, SOP-002, SOP-003, "SEO Audit SOP")
  are no longer shown anywhere a user reads them, including the landing page method names and
  terms; they stay in code comments, this guide and the connector's instructions. The connector is
  called "ForgeXD MCP Connector" everywhere in the app ("that's what people are familiar with").
- Analytics tab: the assistant chips (ChatGPT, Claude, Gemini, Perplexity) filter the "Pages AI
  assistants send visitors to" table, with each page's visits, change and key events for that
  assistant alone (`AiPage.byAssistant`, stored with reports pulled from 1 December 2026). A report
  pulled before that has no split, so Update now is allowed again for it the same day.

- Internal link suggestions (Ndumiso approved, 1 December 2026): the trends pull adds a fifth
  Search Console request, query and page pairs for the current window, so each quick win shows the
  page Google ranks for it. With the latest crawl inventory (`site_pages`) each quick win also gets
  that page's internal link count and up to five pages that should link to it: pages that rank for
  searches sharing the quick win's words (scored by those impressions) or whose title and address
  share at least half its words (50 points a word), leaving out pages that already link there.
  Anchor text: the search itself. No crawl yet: the page shows, the links wait for a site audit.
  Code: `addLinkSuggestions` in `src/lib/seo-insights.ts`.
- Indexing check (Search Console URL Inspection API: free, same read only permission, 2,000
  inspections a day per property): weekly, 3 sites an hour, up to 150 pages a site, chosen at each
  trends pull (`pagesToInspect`): crawled pages with no impressions in 28 days first (half the
  list), then the top 50 pages by clicks, then quick win pages. Results in `url_inspections` and a
  run summary with last week's count in `inspection_runs` (migration 034). Google's coverage state
  is mapped to a plain reason and fix (crawled not indexed, discovered not indexed, unknown to
  Google, noindex, Google chose another page, blocked by robots.txt, soft 404, not found,
  redirects). Shown as the Indexing section of the Site audit tab; the connector has an `indexing`
  tool. Stops on lost access or Google's daily limit. Code: `src/lib/server/url-inspection.server.ts`.
- Weekly digest additions: Site Health with last crawl's, AI crawlers blocked, the top 3 quick wins
  with extra clicks, pages losing clicks with the biggest loss, and pages not indexed with last
  week's count (when checked that week).

- First steps checklist (1 December 2026): above the summary row, the steps that get a new account
  to useful numbers, each ticked off from real data and linking to its tab: add your site, connect
  Search Console (property chosen), run your first site audit (a finished crawl), rewrite your first
  title (a CTR test), add competitors (Pro and above: competitors saved), connect Google Analytics
  (when Analytics is open to the account: property chosen), add the ForgeXD MCP Connector (paid
  plans, not clients: any token for the person). Hidden when every step is done or closed (closing
  is remembered in that browser). Code: `checklistFor` in `site-summary.server.ts`, `FirstSteps.tsx`.
- Client report for Agency stays paused (see the client view notes below) until Ndumiso settles the
  four open questions.

- Search features per keyword (Ndumiso approved, 1 December 2026): SERP tasks now ask for
  asynchronous AI Overviews (`load_async_ai_overview`, $0.0006 extra, so a 40 result task is
  $0.003) and are read in the advanced format, which carries the AI Overview with the domains it
  cites. Each stored SERP keeps `features` (migration 035): AI Overview and cited domains, featured
  snippet domain, People also ask, ads, videos, map pack (`src/lib/serp-features.ts`). Shown as
  tags under each keyword in the Competitors table (from that week's SERP, naming a tracked
  competitor the AI Overview cites) and in the Visibility Gap table for the top 10 keywords, which
  the hourly job now also checks weekly through the shared SERP queue (about $0.03 a week a site,
  same device as the matrix or mobile, from the monthly data budget). An AI Overview that does not
  cite you, or someone else's snippet, explains a low CTR that no title rewrite fixes. The
  connector's visibility_gap tool returns `searchFeatures` per keyword.

- Content briefs (1 December 2026): a Brief button on each quick win and rising search. The brief
  reads the top 5 ranking pages (from a search check within 14 days, otherwise one is queued on the
  standard queue, never live; the brief builds when it arrives, on the next read or the hourly job,
  and gives up after a day) and gives: intent, market, your page that already ranks (update it, one
  keyphrase per page), length (median of the ranking pages, at least 800 words), topics at least
  half the pages cover, People also ask questions no ranking heading answers, angles only one page
  covers, the AI Overview and who it cites, internal links from the quick win, the Content
  Production rules, and the pages read. Copy as Markdown, or ask Claude through the ForgeXD MCP
  Connector (`content_brief` tool, read only; briefs are created in the app). Allowance a month:
  Starter 10, Pro 30, Agency and Enterprise 100 (usage `brief`). Search features now keep the People
  also ask questions. Code: `src/lib/content-brief.ts`, `src/lib/server/brief.server.ts`, migration
  036.

- Keyword map: built and removed the same day (Ndumiso, 1 December 2026: "i really dont see the
  value"). It repeated the Cannibalisation tab (shared main keyword), the Indexing check (pages
  ranking for nothing) and the quick wins and rising searches (searches with no page in the top
  20), so it added length without new decisions. Do not bring it back in that form.
- The dashboard no longer shows the signed in email under the welcome line, so screens can be
  recorded or shared (Ndumiso, 1 December 2026). It stays in the account menu.

- Social channels in Google Search (checked 1 December 2026): Search Console's platform properties
  (Instagram, TikTok, X, YouTube; globally available since 29 July 2026) show clicks, impressions
  and searches for social accounts. Ndumiso added his Instagram, YouTube and TikTok, but the
  Search Console API's site list returned only his websites, so the data is not reachable by the
  API yet. Recheck when Google says platform properties work with the API (property list in
  `listProperties`); then build a "Social in Google Search" section per channel.

### 2.13 Dashboards

- Built for leaders making decisions, not analysts reading tables.
- Order: KPI cards first (missed clicks, ad value, keywords to fix), then filters by page
  and date range, then rolled-up charts. Raw tables come last, if at all.

---

## 3. Locked product and technical decisions

| Area | Decision |
|---|---|
| Location | Everything lives on forgexd.co.za. Free on-page tool: /tools/free-on-page-seo-audit-tool. New tool: logged-in area at /app, public landing page at /seo-intelligence. Legal pages: /privacy-policy (includes the Google API Limited Use statement) and /terms. Every page footer links to both through `FooterLinks` |
| Name and copy | Product name: **ForgeXD SEO Intelligence**. Short name in the interface: **SEO Intelligence**. The same name goes on Google's sign in screen and verification. Brand block, used exactly as written: "ForgeXD / SEO Intelligence / UNDERSTAND. ANALYSE. OPTIMISE. / Turn website content into actionable SEO insights. Identify weaknesses, uncover optimisation opportunities and prioritise improvements that matter." Keep its British spelling (analyse, optimise, prioritise) |
| Hosting | xCloud (Node, PM2 process `lovable-forgexd.co.za`). No Supabase |
| Environment (xCloud > Lovable > Environment) | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` (MySQL, same server, 127.0.0.1); `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (OAuth client "SEO Intelligence web"); `GOOGLE_API_KEY` (key "SEO Intelligence server", restricted to PageSpeed Insights and Chrome UX Report, and to the server IP 207.246.91.242: update the restriction if the server IP changes); `APP_ENCRYPTION_KEY` (32 random bytes, base64, encrypts stored Google tokens); `EMBED_DATA_DIR`. Values never go in chat or the repo. `/api/health` shows which are set and whether the database connects, without revealing values |
| Sign in | Google only for V1 (every user of the tool has a Google account through Search Console). Signing in asks only for `openid email profile`. `webmasters.readonly` is asked for separately at `/app/auth/google?connect=search-console`, with offline access for weekly refreshes. Redirect URI: `https://forgexd.co.za/app/auth/google/callback`. Sessions: random token in an HttpOnly, Secure, SameSite=Lax cookie (`fx_session`, 30 days); only its SHA-256 hash is stored. `/app` is noindex and never cached |
| Code layout | Server only modules live in `src/lib/server/*.server.ts` (db, migrations, accounts, usage, crypto, google-auth, app-routes). Plan limits live in `src/lib/plans.ts` and must match section 3.1. Schema changes are new entries in `migrations.server.ts`, never edits to shipped ones. Integration tests run against a real MySQL or MariaDB through the DB_* variables |
| Database | MySQL on xCloud when accounts arrive. Until then the embed credit check uses a JSON file at `EMBED_DATA_DIR` (/home/forgexd/embed-data) |
| Adding packages | Use `bun add <package> --lockfile-only`, then check the lockfile diff touches only that package before pushing. A full install is blocked from the build environment, but lockfile-only works (tested with mysql2: 21 lines added, nothing else changed) |
| Payments | A dedicated ForgeXD Stripe account inside the Phelembe Holdings organisation (separate from GhostTraders), priced in USD. PayPal added later, also as a separate ForgeXD account. ForgeXD sells globally, so no ZAR pricing. Prices are shown excluding VAT; Stripe Tax is off until the tax registrations are confirmed with the accountant. Built: Stripe Checkout for new subscriptions, in-app plan changes confirmed in a ForgeXD dialog with the exact amount: upgrades happen now and charge the difference (nothing changes if the card fails); downgrades, including yearly to monthly, wait for the renewal date with no credit (Ndumiso's decision: "that is how business works"), using a Stripe subscription schedule that the customer can cancel with Keep [plan], the Stripe customer portal for cards, invoices and cancelling, and a signed webhook at /api/billing/stripe/webhook that sets the plan. Prices are created automatically from plans.ts by lookup key, so nothing is set up by hand in Stripe. past_due keeps the paid plan while Stripe retries |
| Google sign in | Request only `webmasters.readonly` and `analytics.readonly` (added 30 November 2026, each on its own Google screen) plus basic sign in scopes. Never add Drive, Gmail or other restricted scopes (they need a paid yearly security assessment). Get the app verified by Google before launch: an unverified app is capped at 100 users for the lifetime of the project |
| Page speed (Core Web Vitals) | The real user data Google ranks on (field data) is a rolling 28 day average, so checking more often than every 28 days is wasted. Page speed is not tied to the crawl: one scheduled check per site every 28 days on 10 sampled pages (homepage plus top pages by clicks), mobile, results cached. Use the Chrome UX Report API for field data first; fall back to PageSpeed Insights (lab data) for pages without enough traffic for field data. PageSpeed Insights is free but capped at 25,000 queries a day per project: the tool stops itself at 23,000 a day and carries the rest to the next day, and never creates extra projects for quota. Neither API supplies Search Console data; that comes only from the Search Console API |
| Data sources | Search Console API and PageSpeed Insights API (free). DataForSEO pay as you go only on tiers whose price covers it |
| Live Search Console (built in Phase 4) | Starter and above. Connect at `/app/auth/google?connect=search-console` (refused below Starter, and flagged if the user unticks the Search Console box). The user picks one property per site (domain properties listed first). Each pull is web search, query dimension, the last 90 settled days (ending 2 days ago), top 5,000 queries, saved as a Visibility Gap report with source `search_console` and the user's previous brand names and CPC. Refresh: automatic every 7 days by an hourly in-process job (`scheduler.server.ts`, started on the first request), 20 sites an hour, oldest first, so each site keeps the weekday it was connected and any backlog simply waits for the next hour. Paid plans can also Update now by hand once every 24 hours, because Search Console's data changes daily (Ndumiso, 30 November 2026: don't be strict, the Search Console API allows 30,000,000 queries a day per project; a short lived weekly only rule was reverted the same day). The cannibalisation check follows the same rule. Free keeps its one live update a month. Tokens refresh automatically; if Google says access was removed, the connection is deleted and the user is asked to reconnect. Disconnect revokes the token at Google. The same job deletes reports past each plan's history (12 months Starter and Pro, 16 Agency) and old device fingerprints. Needs the Google Search Console API enabled in the Google Cloud project |
| History and exports (built in Phase 4) | Paid plans pick any kept Visibility Gap report from a "Report from" list (past reports are read only) and see missed clicks a month report by report. Exports: Visibility Gap fix list, CTR Optimization log and cannibalisation results as CSV (Excel ready, formula safe), and the Visibility Gap report as a branded PDF through the browser's Save as PDF, with the full list and the three headline numbers. Free sees an upgrade note instead |
| Not built | Domain age, DNS lookup and mobile friendliness checks |
| AI | Since 5 December 2026 the app has its own AI layer: built-in reads on every paid plan and on-demand features paid with AI credits (section 3.17). Before that there was no AI in the app; the MCP connector (built 1 December 2026, section 3.4) lets each user's own assistant read their data. CTR rewrites stay rule-checked: assistants check drafts with the SOP-003 rules and rewrites are only saved in the app, which runs the same checks. Citation Readiness was replaced by AI visibility (section 2.11) |
| Pricing frame | Free plan, paid tiers up to about $200 a month, custom Enterprise |
| Tier names and prices | Free $0. Starter $19 a month or $190 a year. Pro $59 a month or $590 a year. Agency $225 a month or $2,250 a year (from 5 December 2026; Pro was $49 and Agency $199, and Agency $179 before 30 November 2026). The pricing page has a Monthly / Yearly switch, opening on Monthly; existing subscribers keep the price they signed up at. Enterprise custom. Annual billing gives 2 months free. Features per tier are in section 3.1 |
| Visibility Gap Calculator | Needs an account (it handles the user's own Search Console data). No usage limit on any plan, because it costs nothing to run. CSV upload is available on every plan, paid ones included, alongside the live Search Console connection |
| Two separate products | The free on-page audit tool and its widget stay as they are, with their own purpose. The new SEO tool (Free, Starter, Pro, Agency, Enterprise) is built separately and has its own free tier. Do not mix features or limits between them. The new tool has no embeddable widget |
| GEO checks | Free: 1 check a month (changed from 2 on 30 November 2026), Starter 20, Pro and above unlimited. Counted on the server (hashed IP plus a device signature, deleted after 30 days), so clearing the cache or switching browser does not reset it |
| DataForSEO use | Standard queue only, never live mode. Search volume lookups from all users are grouped into one task per country at most every 3 hours (up to 1,000 keywords per task; changed from once a day on 30 November 2026 so new prices arrive within hours), so competitor results arrive within a few hours rather than instantly. Rates checked 28 November 2026: SERP $0.0006 per 10 results (each extra 10 results costs the same again), search volume $0.06 per task, Labs $0.012 per task plus $0.00012 per row. The search volume response already includes CPC and competition, so ad spend needs no extra call. Set a daily spending limit in the DataForSEO dashboard and an internal monthly budget per account (Agency $25), after which refreshes pause until next month. Results for the same keyword and country are shared across users for 7 days, so a lookup is paid once. Allowances are counted on the server |
| Widget (free on-page tool only) | Credit line lives only in the host page snippet. The frame never prints its own. A confirmed missing, hidden or nofollow credit link stops the tool immediately, with no grace period. Pages the server cannot read are never blocked |
| Free tool | Ungated, with no account needed (Authority SEO Framework: "Ungate your resources") |
| Strategy work | The Digital Business Strategy Framework is consulting, not a tool feature. The tool hands off to it when results show a business problem rather than an SEO one |

### 3.1 Features per tier

| | Free | Starter | Pro | Agency | Enterprise |
|---|---|---|---|---|---|
| Who it's for | Owner curious about their numbers | Owner fixing one site | Business growing one main site | Agencies and freelancers | Large sites, groups |
| Job | See the gap | Fix the gap | Build authority | Run it for clients | Custom |
| Sites | 1 | 1 | Up to 3 | 10 | Custom |
| Visibility Gap (SOP-001) | Live from Search Console, 1 update a month, + CSV; latest report only; PDF, no CSV | Live from Search Console (weekly) + CSV | Live + CSV | Live on every site + CSV | Live + CSV |
| Branded split, missed clicks as ad spend | Yes (own CPC) | Yes, Google Ads CPC on the top 10 keywords | Same | Same | Same |
| CTR Optimization log, 28-day check (SOP-003) | 2 rewrites a month | Yes | Yes | Yes | Yes |
| Cannibalisation finder | No | Yes | Yes | Yes | Yes |
| GEO page checks | 5 per month (Free, from 5 December 2026), plus 1 GEO site scan | 20 per month, plus 4 GEO site scans | Unlimited site scans, plus AI mentions | Full | Full |
| Site audit and SEO Audit Action Memo | 100 pages, 1 crawl a month | 500 pages, 2 crawls a month | 2,000 pages per crawl, 4 crawls a month | 5,000 pages per crawl per site | 10,000 pages per crawl |
| Cluster architecture audit | No | No | Yes | Yes | Yes |
| Gap tracker and content calendar (SOP-002) | No | No | Yes | Yes | Yes |
| Competitor Keyword Matrix | No | No | 50 keywords, weekly refresh, top 20, up to 3 countries | 1,000 keyword pool (max 150 per site), weekly refresh, top 20, 3 competitors per site, up to 5 countries | Custom |
| White-label PDF reports | No | No | No | Yes | Yes |
| Seats | 1 | 1 | 1 | 3 team seats (owner + 2); client seats paused | Custom |
| History and export | Latest report only, Visibility Gap PDF | 12 months, PDF and CSV | 12 months, PDF and CSV | 16 months (matches Search Console's own retention), PDF and CSV | Custom |

Free and Starter changed by Ndumiso on 30 November 2026: Free connects Search Console with 1 live
update a month (no weekly refresh; connecting or changing the property uses it, and a failed pull
gives it back), 2 CTR rewrites a month, 1 GEO page check, 1 GEO site scan (was Citation Readiness) and 1 site
audit crawl of up to 20 pages a month, and can save the Visibility Gap report as PDF. Starter steps
up so it is never below Free: 4 GEO site scans and 2 crawls of up to 100 pages a
month, on top of weekly live updates, unlimited CTR rewrites and 20 GEO checks. Monthly allowances
are counted on the server per account (usage counters live_pull, ctr_test, citation, geo_check).

Why Free keeps only the latest report: a Search Console query export does not say which
site it came from, so uploads cannot be tied to one site. Free limits what users keep,
not what they run. On paid plans every upload is assigned to one of the plan's sites.

Caps that protect margin (counted on the server):

| Limit | Pro | Agency |
|---|---|---|
| Competitor keywords | 50 per account | 1,000 per account, max 150 per site |
| Refresh | Weekly automatic | Weekly automatic, 1 manual refresh per keyword per week |
| SERP depth | Top 20 | Top 20 |
| Competitors | 3 per site, swap any time | 3 per site, swap any time |
| Countries and devices | Main country plus up to 2 more, 1 device per site; each country counts each keyword again | Main country plus up to 4 more; same counting against the pool |
| Competitor data (Labs) | 500 rows per competitor per monthly pull | Same; competitor discovery once per site per month |
| Crawl | 2,000 pages, 4 crawls a month, no JavaScript rendering | 5,000 pages per site, 4 crawls a month |
| Page speed | 10 sampled pages per site, every 28 days | Same |

Add-on packs (Agency): 5 extra sites for $49 a month; 500 extra competitor keywords for
$15 a month.

Daily refresh and deeper results are where costs multiply (daily is 7 times weekly, top 100
is 10 times top 10), so neither is in a standard plan. They belong to Enterprise.

Margin check (research, November 2026): worst case gross margin about 77% Starter,
84% Pro and 76% Agency; typical 82% to 92%. Payment fees, not APIs, are the biggest cost
line, which is another reason to push annual billing.


---

### 3.2 Operations (built 30 November 2026)

- **Nightly database backups.** xCloud cannot back up this kind of site and the server had no
  whole-server backups, so the app backs itself up. From 00:00 UTC (02:00 in South Africa) the
  hourly job dumps every table to a gzipped SQL file in `BACKUP_DIR` (default
  `~/forgexd-db-backups`), keeps the newest 14, and, when `BACKUP_S3_ENDPOINT`,
  `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID` and `BACKUP_S3_SECRET_ACCESS_KEY` are set (any S3
  compatible storage; `BACKUP_S3_REGION` defaults to auto for Cloudflare R2), uploads a copy
  sealed with AES-256-GCM using `APP_ENCRYPTION_KEY`. Keep that key somewhere safe outside the
  server: without it the off site copies cannot be opened. JSON columns are written as JSON text
  (the driver returns them as objects). A test restores a real backup into a second database.
  Restore: `gunzip -c file.sql.gz | mysql -u USER -p DATABASE`; open an off site copy with
  `npx tsx scripts/decrypt-backup.ts file.enc > file.sql.gz`. `/api/health` shows the last good
  backup and whether off site storage is set. Code: `src/lib/server/backup.server.ts`.
- **Alerts.** Failures in scheduled jobs (Search Console updates, competitor matrix, page speed,
  CTR measuring, crawls, backups), Stripe webhooks, escaped errors, and the PageSpeed and
  competitor data daily caps email `ALERT_EMAIL` (default hello@forgexd.co.za), each problem at
  most every 6 hours with a count of repeats (`ops_alerts`). An outside uptime check on
  `/api/health` covers the server being down, which the app cannot report itself.
- **Email.** Sent through any SMTP mailbox: `SMTP_HOST`, `SMTP_PORT` (465 uses TLS, 587
  STARTTLS), `SMTP_USER`, `SMTP_PASSWORD`, optional `MAIL_FROM`. Without them nothing is sent and
  nothing fails. User emails: welcome on first sign in, the 28 day CTR result, and site audit
  finished, each sent once (`email_log`). CTR and audit emails carry a signed link to
  `/app/email/unsubscribe`, which asks before turning them off (so link scanners cannot), and can
  turn them back on (`users.email_notifications`). Code: `src/lib/server/mail.server.ts`.
- **Weekly digest** (built 30 November 2026). Monday from 06:00 in South Africa (04:00 UTC) to the
  end of Tuesday, one email per account owner, only with what Search Console does not show
  itself, per site: missed clicks a month and the change since the report a week earlier, their
  Google Ads value, keywords to fix and the biggest gap; CTR verdicts that came in that week and
  the next result due; site audit issue counts against the previous crawl (when a crawl finished
  that week); tracked keywords where you lost 3+ places or dropped out. Accounts with nothing to
  report get nothing. Same opt out as the other notification emails. Code:
  `src/lib/server/digest.server.ts`.
- **Page change tracking** (built 30 November 2026, Changes tab, Starter 10 pages, Pro and Agency
  25 per site, Enterprise 50; Ndumiso: only what Search Console does not do). Weekly, the hourly
  job checks each site's top pages by clicks (last 28 settled days) with single requests and
  records changes to status code, redirect, title, meta description, H1, canonical, noindex,
  content length (100+ words and 20%+) and internal links out (3+ or down to none). The first
  check is a baseline. Each site audit crawl also compares the internal links pointing to every
  page against the previous crawl (3+ and 30%+, or down to none). Title and meta changes on a
  page with a CTR test in the last 10 days are marked as the user's own rewrite. 14 days after a
  change, plus the 2 day data lag, the page's clicks, impressions and position for the 14 days
  before and after are filled in. The weekly digest lists the week's changes. Code:
  `src/lib/page-changes.ts`, `src/lib/server/page-watch.server.ts`.
- **Daily email limit.** The current mailbox sends 250 emails a day. User emails stop at
  `MAIL_DAILY_LIMIT` (default 200) a day and digests at three quarters of it, carrying on the next
  hour or day, so alerts always have room. Move to a dedicated sending service before this
  becomes a limit.

### 3.3 Google Analytics (built 30 November 2026)

Why (agreed with Ndumiso the same day, after an honest look): AI assistant visits on their own add
little, because GA4 shows them with a custom channel group, part of that traffic arrives as Direct,
and clicks from Google's AI Overviews and AI Mode count as Google organic. The value is in the
joins: visits per page next to the changes the tool tracked, and organic key events per landing
page, which later turn missed clicks into missed leads and let CTR tests check visitor quality.
Ndumiso chose to start Google verification now, before clients arrive.

- Scope: `analytics.readonly`, asked for at `/app/auth/google?connect=analytics` on its own Google
  screen (owner only) and added to the same Google connection as Search Console
  (`include_granted_scopes`). Google Cloud: Google Analytics Data API and Google Analytics Admin
  API enabled; the old Google Analytics API is not used. The scope justification is saved in
  Data Access; the demo video and submission follow.
- Hidden until approved: Google asks that unverified scopes not reach a live app's users, so the
  Analytics tab and the connect route show only for the owner accounts (`OWNER_EMAILS` in
  `billing.server.ts`). `GA4_PUBLIC=1` in Environment opens it to every paid plan, with no deploy.
- Search Console connected now means the connection's scope includes `webmasters.readonly`
  (`isConnected`), because a connection can hold Analytics alone. Disconnecting Search Console
  revokes the token, so Analytics stops too. Disconnecting Analytics revokes the token when it
  holds only Analytics; when Search Console shares it, Analytics stops being read (Google cannot
  take back one permission alone; the Google account permissions page removes it fully). Either
  way the properties and every stored Analytics report are deleted.
- Property: one GA4 property per site, picked from the Admin API account summaries
  (`sites.ga4_property`, `ga4_name`); the choice is checked against the user's own list.
- Reads (Data API `runReport`, last 28 whole days against the 28 before, ending yesterday):
  (1) session source and landing page, filtered to AI assistant sources (ChatGPT, Perplexity,
  Claude, Gemini, Copilot, Meta AI, DeepSeek, Grok, Mistral, You.com; `src/lib/ai-referrals.ts`);
  (2) organic search landing pages (`sessionDefaultChannelGroup` Organic Search): sessions,
  engaged sessions, key events; (3) property totals, to tell "no key events set up" apart from
  "none from search". Landing pages are grouped without query strings. Stored per pull in
  `ga4_reports`, kept 16 months.
- Refresh: weekly by the hourly job (20 sites an hour), Update now once a day. Lost access is
  shown in the tab, not alerted; other failures email the alert address.
- Tab (after Changes): three headline numbers, assistants with their change, pages AI assistants
  send visitors to, organic landing pages with engagement, key events and conversion rate, and a
  "Changed by you" column from the Changes tab (latest change in 90 days). The tab states that AI
  figures are a floor.
- Privacy policy updated the same day (Google user data section, collected data, sharing,
  retention). Code: `src/lib/server/analytics.server.ts`, `src/lib/analytics-api.ts`,
  `src/components/seo-intelligence/AnalyticsPanel.tsx`.
- Approved by Google on 2 December 2026 (analytics.readonly, project forgexd-seo-intelligence).
  `GA4_PUBLIC=1` opens it to paid plans. Do not change the OAuth consent screen without a reason:
  any change sends the app back into review.
- Missed leads in the Visibility Gap (built 2 December 2026; Ndumiso: "cool build them"). Each
  non brand keyword's missed clicks times the organic conversion rate (key events per visit from
  Google search, last 28 days, capped at 1) of the page Google shows most for it. Pages with fewer
  than 30 such visits, or keywords with no known page, use the site's organic rate and show
  "site". The ranking page comes from `Trends.landing` (query and page pairs at the weekly trends
  pull, for the gap report's top five keywords); trends pulled before this may refresh early.
  Shown as a notice line, a "Missed leads a month" column, the printed summary and the CSV; the
  connector's visibility_gap returns them too. No key events on the property, or under 30 visits
  from Google search, says so instead.
  - Fixed the same evening (Ndumiso: "clarity is missing under missed leads what does 102 sites
    mean"). GhostTraders showed a site rate of 100%: key events were counted per event, and a key
    event that fires on ordinary visits made every visit a lead. Now a lead is a visit with at
    least one key event (`sessionKeyEventRate`), and above 50% of search visits the leads are
    hidden with a note naming the property's key events (Admin API keyEvents list) and saying to
    switch off ones like page_view or scroll. Reports without converting visits refresh in the
    background, as do trends without ranking pages. Each cell shows the rate under the number
    ("at 2.1% page rate" or "site rate"), and the notice says what a lead is and which events count.
- People also ask tags now show how many questions Google lists and open them under the keyword,
  with the advice to answer each under its own heading on the ranking page. Code: `src/lib/missed-leads.ts`,
  `src/lib/server/missed-leads.server.ts`.
- Visitor quality in the CTR verdict (built the same day). At measurement, visits from Google
  search landing on the tested page (path with and without the trailing slash) in the 28 days
  before the change and the 28 after: visits, engaged visits, key events. Needs 20 visits in each
  window. Better when the engaged share rises 5 points or key events per visit rise 20% (with 5
  key events in all), worse when they fall as much, otherwise the same. It informs; it does not
  change the click verdict. Shown on the test card and in the result email; the connector's
  ctr_tests returns it. Tests measured in the last 180 days without it are filled in (5 at a
  time, retried weekly). Stored in `ctr_tests.quality` (migration 037). Code:
  `src/lib/visitor-quality.ts`, `testQuality` in `ctr.server.ts`.

### 3.4 AI assistant connector (MCP, built 1 December 2026)

Why (Ndumiso, 1 December 2026: "i love mcp because it allows people to take advantage of ai
without knowing APIs"): people ask their own assistant in plain language ("what should I fix this
week on ghosttraders.co?") and it reads their SEO Intelligence data. The user's assistant does the
thinking, so a question costs ForgeXD nothing.

- Address: `https://forgexd.co.za/mcp`. Streamable HTTP, each POST answered with one JSON response
  (no server sent events, no sessions), protocol versions 2025-11-25, 2025-06-18, 2025-03-26 and
  2024-11-05. Methods: initialize, ping, tools/list, tools/call (resources and prompts lists are
  empty). Code: `src/lib/server/mcp.server.ts`.
- Sign in (OAuth 2.1, as the MCP specification asks; `mcp-auth.server.ts`, `mcp-routes.server.ts`):
  discovery at `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`;
  dynamic client registration at `/mcp/oauth/register` (public clients only; redirect addresses
  https, localhost, or an app's own scheme; 30 registrations an hour per address); authorize at
  `/mcp/oauth/authorize`, which sends people who are not signed in through Google sign in and back
  (the `fx_next` cookie, ten minutes, only for this page), then shows a ForgeXD consent page saying
  what the assistant can and cannot do, tied to the session by an HMAC so other sites cannot submit
  it; PKCE S256 required; `resource` must be the /mcp address. Codes last 10 minutes and work once.
  Access tokens last 1 hour, refresh tokens 90 days and rotate on every use. Only SHA-256 hashes of
  codes and tokens are stored (`mcp_clients`, `mcp_codes`, `mcp_tokens`).
- Who: every paid plan (Starter and up), owners and team members; not clients, not Free (they see
  an upgrade page). Each token is for the person and the account they were working in when they
  approved, and is checked against current access on every call (`userForPerson`, the same
  resolution as a browser session), so a lapsed plan or removed seat cuts it off at once.
- Tools, read only except save_ctr_draft: list_sites, weekly_priorities (audit Critical and High, biggest Visibility
  Gap keywords, CTR tests needing a rewrite or due this week, page changes that lost 20% or more of
  clicks, strong cannibalisation splits, and the SOP order to work in), visibility_gap, ctr_tests,
  check_ctr_rewrite (SOP-003 checks on a draft), get_rewrite_context, save_ctr_draft, page_changes, site_audit, cannibalisation,
  competitors (by country), analytics, ai_visibility (seen, mentioned, visited and the site scan, joined by page; replaced citation_readiness on 1 December 2026). Each takes an optional site (domain); the choice applies to
  that request only (`requestContext().siteId`, read by `activeSiteId`), so it never changes the
  site open in the app. Results follow the same plan limits as the app.
- Rewrites by the assistant (Ndumiso, 1 December 2026: the assistant should do the CTR rewrite,
  following the SOP-003 rules): get_rewrite_context returns the ranking page, its live title and
  meta, position, CTR, benchmark and the rules; save_ctr_draft saves a title and meta only when
  they pass every SOP-003 check against the live page (`saveDraft` in `ctr.server.ts`, one draft
  per site, keyword and page in `ctr_drafts`). It is the connector's only change, and it publishes
  nothing and starts no test, because the test baseline assumes the user published the change that
  day. The CTR Optimization tab lists "Drafts from your AI assistant"; Review and publish opens the
  usual rewrite screen filled in, and starting the test deletes the draft. The consent page says
  so.
- In the app: "AI assistants" in the profile menu shows the address with a copy button, steps for
  Claude (Settings, Connectors, Add custom connector), example questions, and the connected
  assistants with last use and Disconnect.

### 3.5 Progress, schema, matrix colours and the gap table (built 3 December 2026)

Ndumiso, 2 December 2026: "build these ... Gap table cleanup ... Competitor Matrix edge cases ...
What I did, what happened timeline ... Goals and forecast ... Schema check in the site audit ...
Brand search check ... FIRST PRIORITY BUILD".

- Gap table: when Google Analytics gives missed leads, the leads notice comes first and the Google
  Ads columns (CPC, ad value) and the CPC notice sit behind a "Show Google Ads value" switch, off by
  default; the summary line under it still states the monthly ad value. Without leads, nothing
  changes. Cost cells no longer wrap.
- Competitor Matrix: positions carry a dot: green for the top 3, amber for 4 to 10, red past page
  one or not ranking, with a legend above the table. The three cases the framework leaves to
  Contest stay Contest (his rules are not changed) but are explained plainly: in the top 3 with a
  competitor above ("Contest with A"), a competitor in the top 3 and you at 4 or 5 ("close
  behind"), and nobody you track in the top 3 ("the top spots are open").
- Progress tab (Starter and above, after Opportunities): one place for the goal, the timeline and
  brand searches. Data comes with the weekly trends pull, which now also asks Search Console for 16
  months by day (whole weeks kept; a week missing days is dropped so it never looks like a dip)
  and the same by day for searches matching the brand terms (`includingRegex`, case ignored).
  Trends pulled before this refresh early, and in the background when the tab opens.
  - Timeline: weekly clicks (6 or 16 months) with a dot on each week something happened: page
    changes (from the Changes check), CTR rewrites and their results, ready content briefs, and
    calendar posts marked Published. Below, the list with filters; each line shows the whole
    site's clicks in the 4 weeks before that week against the 4 after, stated as a pointer, not
    proof. Code: `src/lib/progress.ts`, `src/lib/server/progress.server.ts`,
    `ProgressPanel.tsx`.
  - Goal: one per site (`site_goals`, migration 038): clicks or impressions over 28 days, a
    percent increase and a date at least four weeks and at most two years away; the baseline is
    the last 28 days when set. States: Reached, On track (the straight line through the last 12
    whole weeks reaches the target by the date), Behind, Date passed. The chart shows the goal
    pace as a dashed line for click goals.
  - Brand searches: brand clicks and impressions for the last 28 days against the 28 before,
    their share of all clicks, monthly bars for 16 months (part months lighter), the year on year
    change once 13 whole months exist, and the top brand searches. Terms come from the Visibility
    Gap settings. Totals are a floor, as Google hides rare searches.
  - Connector: new tool `progress`.
- Site audit schema check: every crawled page's JSON-LD (including `@graph`) and microdata types
  are read. New issues: `schema_invalid` (High, a block that does not parse), `schema_incomplete`
  (Medium, required properties missing per type, see `SCHEMA_REQUIRED`, and a homepage with no
  Organization), `schema_missing` (Medium, week 3, no structured data). Crawls from before this
  are not flagged. The memo lists coverage and the most used types.

### 3.6 Google updates (built 3 December 2026)

Ndumiso, 2 December 2026 (with a screenshot of another tool's update tracker): "I love this feature
it track how you did after an update ... what increase, traffic, overall CTR, overall impression, is
it AI impression that increased/decreased and which content got a boost which content lost ... can
we pull this off".

- Source: Google's Search Status Dashboard feed (`https://status.search.google.com/incidents.json`),
  read every 6 hours by the hourly job; ranking updates only (titles with "update", service
  Ranking), so outages are left out. Table `google_updates` (migration 039).
- Windows: the 56 days after the start against the 56 days up to and including it (the same
  windows the screenshot used). Until 56 days have settled, an early read uses equal shorter
  windows, from 7 days; early reads are redone daily, the full read is kept. Results per site in
  `update_impacts`.
- Per update: clicks, impressions, CTR and average position before and after (Search Console totals
  with no dimension, so they match Search Console), brand and non brand clicks (Visibility Gap
  brand terms), the 10 pages and 10 non brand searches that gained and lost the most clicks (10
  clicks in either window to count), pages that started or stopped showing, and visits from AI
  assistants by assistant from Google Analytics when connected. Gained or lost means clicks moved
  5% or more.
- AI Overviews: Google counts AI Overview and AI Mode impressions inside web impressions and does
  not report them apart, in the API or Search Console, so the card says so rather than guessing.
- Shown in the Progress tab (section "Google updates") with a sparkline 8 weeks either side, and as
  dashed lines on the timeline chart. Measured in the background (a few per site an hour, and when
  the tab opens). Starter and above. Connector tool `google_updates`.
- Code: `src/lib/google-updates.ts`, `src/lib/server/google-updates.server.ts`.

### 3.7 Search Console archive and the Google updates tab (built 3 December 2026)

Ndumiso, 3 December 2026: "it deserves its own place/tab ... a graph first ... toggle some metric
on/off ... let businesses track how they have been doing year after year in each update ... sort of
data analytics layer/intelligence layer", then "i approve every recommendations made here ... feel
free to build", with: compare the last 36, 24, 12 and 6 months; "yes we should save our data ... in
most of what we do"; updates leave Progress completely, except the update lines on the timeline
chart "so that publisher can see that the changes i made and the drop i see might be due to the
coincidence with google update"; free accounts get a glimpse, all paid plans get it.

- Archive (`gsc-archive.server.ts`, migration 040): Google keeps 16 months, so for every connected
  site on every plan the tool keeps its own copy: daily totals (`gsc_daily`), daily clicks by
  device and by the top 25 countries (`gsc_daily_split`), and weekly snapshots of the top 1,000
  pages and 2,000 searches (`gsc_weekly_rows`). The first run fills the 16 months Google still has;
  then the hourly job tops up the last 7 days once a day and adds 10 missing weeks per run. A new
  property starts the archive again. Kept with no end date. 24 months fill in around August 2027,
  36 months around August 2028.
- Tab "Google updates" (after Progress): the graph comes first. Clicks, impressions, CTR and average
  position toggle on and off, each on its own scale (position upside down); 3, 6, 12, 24, 36
  months; daily or weekly (whole weeks, CTR and position weighted by impressions); every update a
  band over its rollout, coloured by kind, filterable by kind, click to jump to its card; hover for
  numbers; notes as black dots (`site_notes`, migration 041, 200 a site).
- Update profile (`src/lib/update-profile.ts`, no AI call): for the chosen range, the record
  (gained, lost, held), the biggest gain and loss in clicks a month (each update on its own: the
  56 day windows overlap, so changes are never added up; a summed "net effect" was shown at first
  and removed the same night after it read +4,887 a month on a site with 2,725), clicks in the 28
  days before the first update against the last 28 days, each kind of update with its typical
  (median) change and, when it hurt
  as often as it helped, what to check (spam: link schemes, scaled content, hidden text, expired
  domain abuse, hacked pages; core: usefulness, experience, freshness, authorship; reviews; helpful
  content), sections by first folder that gained or lost 10% in two or more updates, pages at risk
  (lost 20% of 10 or more clicks in two or more updates, each with a refresh question for the
  assistant), pages Google keeps rewarding, recovery time (weeks until weekly clicks are back to 95%
  of the before average), and the brand check. Uses the change after allowing for the season when
  last year's same weeks exist.
- Per update, added to the card's What moved: allowing for the season (the change against the same
  weeks 52 weeks earlier, from the archive or Search Console), clicks by device and by top country,
  sections, "Was it just you?" (tracked keywords in the Competitors tab: who moved up and down
  between the last snapshot before the update and the last in its window), and AI Overviews on
  tracked keywords before and after (weekly results checks). Reads from before this redo themselves.
- Units: position shows "up 1.4" or "down 1.4" places, CTR the change in points, dates as 24 Sep.
- Plans: Free gets the last 12 months: the graph, every update in that period measured, and the
  profile (Ndumiso, 5 December 2026; before that Free had 6 months and only the latest update).
  Starter and up get everything saved; the client report (print to PDF with the brand header) is
  Pro and up. On every plan, an update is only measured when the site's saved Search Console data
  starts before the days it is compared with; otherwise its card says so, instead of "measuring".
  Under 8 weeks of data, the graph draws days instead of weeks.
- Alerts: an email when Google starts an update (each connected account, within 4 days of the
  start), the early read after a week, and the full read at 56 days, only for updates from the last
  70 days so measuring history never sends mail (`google_update` email kind). The weekly digest
  adds a line for new updates and for early and full reads.
- Progress keeps the dashed update lines on its timeline only.
- Connector: `google_updates` adds the last 12 months profile and the new per update fields.

### 3.8 Navigation (3 December 2026)

Ndumiso, 3 December 2026, after the UI audit: group the tabs; "Group names: Overview, Rankings,
Content, AI search, Site health" kept, "should be stand alone 'Google updates'", and "overview its
best" as the landing page.

- Six sections in one row, the tools of the open section as smaller buttons under it: Overview
  (Progress), Rankings (Visibility Gap, Opportunities, Competitors, Cannibalisation), Google
  updates (alone), Content (CTR Optimization, Gaps and calendar, Clusters), AI search (GEO,
  Analytics when open), Site health (Site audit, Changes). Going back to a section reopens the
  tool last used in it. `/app` opens Overview; `/app#<tool>` still opens any tool (email links).
  Team, Branding, Assistants and billing stay in the account menu.
- Analytics split the same night (Ndumiso: "Analytics is not really accurate doesnt capture whats
  under it ... this sections dont belong in the same tab .analytics was good as tab when we were
  doing the google video verification but other than that is misleading"): AI visits (AI search;
  the AI assistant visits card, filters by assistant and the pages they send visitors to) and
  Landing pages (Rankings; organic visits and key events cards and the landing page table). The
  connection (connect, property, update, disconnect) moved to the account menu as Google
  Analytics; Google's sign in still returns to `/app#analytics`, which opens it. Each view shows a
  one line source with Manage connection. The GEO tab's Visited card was removed (it repeated AI
  visits). Code: `AnalyticsPanel` with `view` settings, ai or landing.

### 3.9 Connected features: one story across the tool (built 3 December 2026)

Ndumiso, 3 December 2026: "lets find gaps within the tool or features that if they are connected
they will communicate a complete story", then "i approve build all of them", with one exception:
"this is not really accurate so lets not blend it 'Cannibalisation'". Cannibalisation stays its own
tool and is never folded into the page profile, the content pipeline or This week.

- **This week (Overview):** the ranked list of what to do, from CTR rewrites and retries, internal
  links, losing pages, pages at risk from Google updates, indexing and audit problems, weighted by
  clicks. Done actions are checked 28 days later against the 4 weeks before. Code:
  `src/lib/actions.ts`, `actions.server.ts`, `ThisWeek.tsx`, table `actions_done` (042).
- **Page profile:** any page link opens a side panel with the page's clicks history, searches
  (live Search Console), changes, CTR tests, audit problems, indexing, clusters, GEO score, Analytics
  visits and Google update effects. Code: `page-profile.server.ts`, `PageProfile.tsx`
  (`PageLink`, `PageProfileProvider`).
- **Site audit sorted by what earns:** each problem page shows its clicks a month (last 4 saved
  weeks) and pages that earn most come first in every group.
- **Content pipeline:** a ready brief goes onto the calendar once ("Add to calendar", headline,
  intent, angle from the questions the top pages skip). Calendar items carry a topic cluster
  (`calendar_items.cluster_id`, 043); clusters list the pieces planned for them; published items
  show the focus keyword's own position and clicks from the saved weekly history. `#calendar`
  opens the calendar view.
- **AI search picture (GEO tab):** per page, AI Overviews on the searches it is Google's main page
  for and whether the site is cited (stored search checks, last 45 days), its latest GEO score and
  AI visits, with one next step. Pages with an AI Overview and no citation come first. "Check this
  page" fills in the GEO page check. Code: `ai-picture.server.ts`, `AiSearchPicture.tsx`.
- **Leads everywhere:** with Google Analytics connected and key events that are leads (see the
  suspect rule in the Analytics section), quick wins, losing pages, Google update movers, the
  monthly report and the goal show clicks as leads at the page's own converting rate (30 visits or
  more), otherwise the site rate. A clicks goal also reads in leads. Code: `leadRates`, `leadsAt`
  in `missed-leads.ts`, `Leads.tsx`.
- **Competitors in daily views:** "Top spot held by" in the Visibility Gap table and quick wins,
  from the latest stored search check (45 days), with "Track it" adding the keyword to the
  Competitor matrix, which queues its check in the standard queue. Code: `top-spots.server.ts`,
  `TopSpot.tsx`.
- **Reports (Overview, Pro and above):** monthly, 3, 6 or 12 months ending with a chosen whole month (Ndumiso: "since seo is a long game ... trimester report,6months report and 12 months report"), each against the same length before it, and shorter ones against a year ago; where you were (clicks,
  impressions, CTR, position against the month before and a year ago), what we did (Progress
  events), what happened to pages (clicks a month against the month before), Google updates that
  started that month with their effect, and what's next (top of This week). Print or save as PDF
  with the account's report branding. Code: `monthly-report.server.ts`, `MonthlyReportPanel.tsx`.

### 3.10 Sharing reports, Google accounts and first steps (built 3 December 2026)

- **Sharing reports.** Ndumiso: "the report you should be able to either download or shareble link
  that we can track views also have an option to send it by email". Download PDF prints the page.
  Copy share link and Email it save a frozen copy (the report, the account's branding and lead
  rates of that day) behind `/r/<token>` (table `report_shares`, 045). The page is `noindex`.
  Opens are counted except by the owner's own account and link previews (WhatsApp, Slack, email
  scanners and other bots). The Reports tab lists shared links with views, last opened, emailed
  count, Copy and Stop sharing. The email carries the link, never the report; up to 5 people at a
  time, 100 report emails per account a month (usage metric `report_email`).
- **Google accounts.** Sign in and connections are separate. Connecting while signed in attaches
  the connection to the signed in person, whichever Google account grants it; no second ForgeXD
  account is made. Search Console stays in `google_connections`, Analytics has its own
  `google_analytics_connections` (044), each with the granting `google_email` shown in the tool.
  Revoking at Google only happens when it cannot cut off the other connection. Connect always
  shows Google's account picker.
- **First steps.** Ndumiso: "add your website should be removed cause its basically connect search
  console instead add connect google analytics. when someone click connect google search console
  dont take them to a tab initiate the actual process". Steps: Connect Google Search Console,
  Connect Google Analytics, site audit, first title rewrite, competitors, MCP Connector. Connect
  goes straight to Google's screen; once connected but no property is picked, the step reads
  "Pick the property" and opens the tab.

### 3.11 Accuracy audit (3 December 2026)

Ndumiso: "now audit for accuracy and consistent of both text, claim and capability of the tool".
- **Google data deletion.** The privacy policy promises stored Google data is deleted within 30
  days of disconnecting. `google-data-purge.server.ts` does it: disconnecting (or Google revoking
  access) stamps `users.gsc_disconnected_at` or `ga_disconnected_at` (046); an hourly job deletes
  that account's Search Console tables (archive, trends, update results, indexing checks and
  reports from the live connection) or its Analytics reports after 30 days. Connecting again clears
  the stamp. Uploaded exports stay. The saved history is kept up to 36 months.
- **Disconnecting is not deleting (16 December 2026, replaces the 30 day rule above).** Ndumiso:
  "disconnecting and delecting are two different thing". Clicking Disconnect keeps everything and
  starts no clock; shared report links pause (`report_shares.paused_at`) until reconnecting or
  "Turn links back on now". When Google stops accepting our access on its own (revoked or lapsed),
  `markDisconnected` starts the 30 day clock, emails the owner at once and again on day 25
  (`users.gsc_reminded_at`), then deletes the saved history and live reports. AI reads and shared
  links are never removed by the clock. "Delete my Search Console data" on the disconnected screen
  deletes everything (only while disconnected). Migration 072 stopped clocks started before this.
- **One site plans switching site** now delete the old site row (every site table cascades) and
  start a new one, so no saved history from the old site shows on the new one.
- **Plan lists** (`PLAN_FEATURES`, one source for the pricing page and Plan and billing) now list
  what each plan really gets: Google updates, Opportunities, Analytics and briefs on Starter;
  reports and matrix history on Pro; 36 months of competitor history on Agency (not 16). The
  Enterprise line no longer promises daily tracking.

### 3.12 The free plan (locked in by Ndumiso, 4 December 2026)

Rule: Free shows value from the person's own Google data and never costs paid data (its paid data
budget is $0, so every paid call is refused). Free gets:
- Overview: Progress and This week; Reports in monthly length only, Download PDF, no share or email.
- Visibility Gap refreshed automatically every 30 days (its one live pull a month covers the first
  report after connecting; no Update now after that). Hidden: cost per click, ad value, Top spot,
  the AI Overview and People also ask tags.
- Opportunities refreshed every 30 days, without briefs, Top spot or Track it, and no manual update.
- Google updates in full, without the client report and without the competitor and AI Overview
  parts of each update.
- AI search: the GEO page check only, 3 a month (no AI search picture, no AI visits).
- Site audit: 1 crawl a month of up to 100 pages (500 until 8 December 2026). 2 CTR rewrites a month.
- No MCP connector, and no "Ask your assistant" questions.
Paid plans are to be revised once the new premium features are added, under the rule that a plan
uses 10 to 15% of its price in paid data at full use, with 20% as the hard cap.

### 3.13 AI answer tracking and what AI knows (Ndumiso, 4 December 2026)

Decisions: LLM Scraper for ChatGPT and Gemini (what people see in the apps, $0.0012 a result page
in the standard queue), Google AI Mode through the SERP API ($0.0012 standard), no Perplexity (Live
only, which breaks the standard queue rule), and LLM Responses with web search off for the monthly
known check. Questions per site: Starter 10 (ChatGPT, Gemini), Pro 25 and Agency/Enterprise 50 (plus
AI Mode). Known check: Pro and above. Free: none.
- Tables (047): `ai_questions`, `ai_answers` (one row per question, platform and week, 13 weeks
  kept), `ai_known` (per site, model, month and question, 13 months kept), `ai_tasks` (waiting
  standard queue tasks, dropped after 4 days).
- Hourly job: collect ready tasks per kind (tasks_ready then task_get), then post each site's
  missing answers for the current week (Monday, UTC) and, for Pro and above, the month's known
  check. New questions are posted straight away. Every post goes through the monthly budget check.
  Needs a country (the Visibility Gap or Competitors country); without one nothing is posted.
- Cited: the site's host (subdomains included) is in the answer's sources; its place in the list
  is kept. Named: a brand term is in the answer text or brand entities, without a citation.
- Known check: "What is {brand}?", "What can you tell me about {host}?" and the first tracked
  question, asked to the newest mid tier model each provider lists for the standard queue (GPT,
  Claude Sonnet, Gemini Flash), max 1,024 output tokens. "Knows you" when the answer names the brand
  and does not say it lacks information.
- Tab: AI answers under AI search (hidden on Free). Questions with suggestions from Search Console,
  per platform status with the last four weeks, full answer with sources and fan-out searches,
  weekly trend, most cited sites with competitors marked, fan-out searches to the content plan
  (Pro, calendar source "AI answers"), and the known check.
- Connector: `ai_answers` tool; `weekly_priorities` lists questions where other sites are cited.
  Reports (1, 3, 6, 12 months): answers that cited the site against the period before.

### 3.14 Backlinks (Ndumiso, 4 December 2026)

Decisions: the Backlinks data is Live only (no queue exists, so Live costs no more); Ndumiso
approved Live for backlinks alone. Google searches stay on the standard queue. No monthly minimum
(DataForSEO removed it). Plans: Starter gets the profile, weekly new and lost, the new and lost
lists and broken pages with links; Pro and above add the competitor link gap and links per page.
Free: none. Own section, Links, with Backlinks as its first tab. No toxic link score or disavow
advice: spam scores only filter outreach lists.
- Table (048): `backlink_data`, the latest result per site and part (summary, timeseries, new,
  lost, pages, gap).
- Refresh: the first pull starts when the tab (or the connector) is first opened; then the hourly
  job refreshes due parts, 10 sites an hour: new and lost counts weekly (a year of weeks), the
  rest every 30 days. The gap is redone at once when the tracked competitors change. A part that
  fails is tried again in a day, never hourly, so an error never keeps spending. Every call goes
  through the monthly budget check.
- Broken pages with links: the 1,000 most linked pages (domain pages, by referring domains); the
  top 150 are checked by our own crawler, without following redirects (404, 410 or 5xx is
  broken); broken pages from the latest site audit are added with their linking sites from bulk
  referring domains. The redirect target is the live page sharing the most address words (at
  least a quarter overlap), favouring pages that earn clicks.
- Used elsewhere: This week action "Redirect /old/ to /new/" (value 30 + 5 per linking site), the
  site audit's broken page detail says how many sites link there, the page profile shows sites
  linking (Pro), the connector's `backlinks` tool, and weekly priorities.

### 3.15 Social listening (Ndumiso, 4 December 2026)

Decisions: its own section, Social listening (not under Links), with three tabs: Mentions,
Reviews and Listening log. The Listening Log and Gap Shortlist moved here from "Gaps and
calendar"; the content calendar stays under Content, renamed Content calendar (one panel,
`GapsPanel`, in two modes). Pro and above; Starter sees an upgrade note; Free does not see the
section. Content Analysis is Live only (no queue exists), approved like backlinks. Reviews use
the standard queue. All five review sources from the start, because clients are coming.
- SOP-002 automated: Monday, new web mentions (news, blogs, forums) of the brand and each
  tracked competitor (up to 3), last 7 days, logged as Brand (up to 20 a week) or Competitor (5
  each), negative first; the site's own pages and a competitor's own site never count.
  Wednesday, new forum questions on up to 5 core topics (suggested from Clusters), skipped when
  the site already covers them (sitemap and ranking searches), logged as Gap (SOP step 10) with
  suggested pain (how often similar questions came up in 30 days) and search volume potential
  (the site's own impressions on similar searches); competitor coverage stays the person's call
  on Friday. Up to 15 a week. Closed communities (Facebook groups) are not searchable and stay
  manual, which the tab says.
- Monthly: the tone split (positive, neutral, negative, most common feeling) for the brand and
  each competitor, and reviews: Google (business name and town), Trustpilot (domain),
  Tripadvisor (page address), App Store (app id), Google Play (app id), newest first, one billing
  block each. Ratings table with the matched business name to confirm; your 1 and 2 star reviews
  with no reply; competitors' 1 and 2 star reviews as pain points with Log as gap.
- Tables (049): `listening_settings`, `listening_mentions`, `listening_tone`,
  `listening_review_totals`, `listening_reviews`, `listening_tasks`, `listening_runs`. Mentions and
  reviews are kept 13 months.
- Running: the first visit sets the site up and starts Monday's check; saving new topics or review
  places reruns that part now. Hourly job: collect reviews, then up to 10 sites with something
  due. A failure waits a day ("failed" run marker), never hourly. Every call goes through the
  monthly budget check. About $1.30 a site a month.
- Connector: `social_listening` tool.

### 3.16 Plan revision (Ndumiso, 5 December 2026)

Rule: paid data (and AI) aim for 10 to 15% of a plan's price at full use, never above 20%.
- Prices: Pro $59 a month ($590 a year), was $49; Agency $225 ($2,250 a year), was $199.
  Starter stays $19. Stripe prices carry the amount in their lookup key, so existing subscribers
  keep the price they signed up at: a change that keeps the same plan and period keeps the
  subscription's own price, and an add-on line whose quantity stays the same keeps its own price.
- Add-ons: 3 sites for $49 (was 5), 250 competitor keywords for $25 (was 500 for $15). New add-on
  lookup keys carry the pack size (`_x3_`); keys without it are the old sizes (5 sites, 500
  keywords). The webhook stores the extra sites and keywords each pack gives
  (`subscriptions.addon_sites_extra`, `addon_keywords_extra`), so old packs keep their size.
- Spending cap a month: 20% of the plan's monthly price (Starter $3.80, Pro $11.80, Agency and
  Enterprise $45), plus 20% of each add-on pack's price.
- Agency: 500 competitor keywords (was 1,000; keywords already tracked stay), AI answers 30
  questions per site (was 50), 50 cannibalisation result comparisons per site (was 500).
- Keyword ideas every 60 days (was 30); AI mentions every 90 days (was 30), by hand every 30.
- Social listening is switched on per site: Pro 1 site, Agency and Enterprise 5
  (`listening_settings.enabled`). The first site opened takes a seat; others show a switch.
  After a downgrade the oldest sites keep running and the rest pause.
- Full use cost, monthly: Starter about $1.25 (6.6%), Pro about $8.25 (14.0%), Agency about $35
  (15.6%), including the planned AI credits and built-in AI layer.

### 3.17 AI credits and the Claude API (Ndumiso, 5 December 2026)

Decisions: built-in intelligence that makes a result more correct (cannibalisation verdicts,
listening themes, pain points, report summaries, the "What this means" box on each tab) is part
of every paid plan and never uses credits, so the product is equally right for everyone. Credits
pay only for what people ask for. No open chat box: "Ask about this" sees only its tab's data.
Free has no AI.
- Credits: 1 credit is about $0.002 of AI cost. Monthly allowance (Starter 150, Pro 400, Agency
  and Enterprise 1,500), about 1.5% of each price, used first and reset on the 1st. Top-up: 2,000
  credits for $20 (AI cost 20% of the price). A top-up is an add-on, not part of the subscription
  (Ndumiso, 5 December 2026): the card on file is charged at once on its own Stripe invoice
  (`pending_invoice_items_behavior=exclude`), and the credits are added only when that payment
  succeeds. A declined card voids the invoice and adds nothing; a payment still confirming is added
  once by the `invoice.paid` webhook. Top-up credits never expire, including after the
  subscription ends. (The first build billed top-ups on the next renewal, so a customer could
  cancel and keep used credits unpaid; fixed the same day.)
- Top-up safety (Ndumiso, 5 December 2026). Credits are added only when Stripe's own copy of the
  invoice shows it paid in full, in US dollars, by the buyer's customer account; a webhook body is
  never trusted on its own (on top of the signature check, 5 minute replay window and once per
  event). If the pay call errors, Stripe is asked what happened before anything is undone: paid
  adds the credits, void removes the record, unknown keeps it for the webhook. A refund
  (`charge.refunded`) takes back the refunded share of that top-up's unused credits, counted per
  top-up so a repeated report takes nothing more. A dispute (`charge.dispute.*`) takes back all
  of that top-up's unused credits and pauses top-ups; won or closed with a warning lifts the pause,
  lost keeps it until ForgeXD clears `ai_credit_state.topup_blocked`. The owner is emailed on each
  dispute change. Plan credits and the subscription are left alone. Refunds (Ndumiso, 5 December 2026): no
  special system. Responsive customer support, and refund straight away when a customer asks,
  so it never becomes a dispute. A refund made in Stripe takes back the refunded share of the
  top-up automatically (migration 053). Each feature has a ceiling checked
  before the call; the actual cost is charged after (`src/lib/ai-credits.ts`,
  `src/lib/server/ai-credits.server.ts`, tables 051).
- Models (prices checked 5 December 2026): Sonnet 5.5 ($2 in, $10 out per million tokens) for
  writing people will publish; Haiku 5.5 ($0.10 in, $0.50 out) for sorting and grouping.
- Client: `src/lib/server/claude.server.ts`. Key in `ANTHROPIC_API_KEY` (environment only);
  service-wide daily cap `CLAUDE_DAILY_LIMIT_USD` (default $10). The rulebook
  (`src/lib/ai-rulebook.ts`, a placeholder from the SOPs until Ndumiso writes his) and each
  feature's instructions are sent first and cached.
- Stripe: the webhook endpoint must also send `invoice.paid`.


#### The rest of the AI layer (built 5 December 2026)

Built in, no credits, written by the cheaper model, saved in `ai_reads` (migration 054) with a
hash of what each was written from:
- Cannibalisation Watch read: for searches on Watch, reads both pages' title, H1, H2 and H3
  headings and opening text, and says what each page is for, whether they answer the same
  question, and what to do. The verdict stays with the code; the read only advises. The first
  five Watch searches are read when the tab opens, the rest on request. Redone at most every 30
  days unless the pages change.
- Social listening: the month's forum questions grouped into themes with an angle (SOP-002 angle
  formula), and each competitor's 1 and 2 star reviews grouped into pain points with what to
  show instead. The AI returns ids only; the tool rebuilds every group from the real items, so
  counts and quotes cannot be invented. Weekly at most.
- Report summary: a headline and up to four points at the top of the 1, 3, 6 and 12 month
  report, written from facts the tool formats itself (changes worked out in code). Any figure
  not in those facts is dropped. Kept on shared report links.

With credits (better model), charged at actual cost, saved so opening again is free, nothing
charged when the AI fails:
- Brief write-up: H1, angle, opening paragraph, outline with H2 and H3, questions to answer,
  copyable as Markdown. Figures must come from the brief.
- Why they're cited and you're not: in AI answers, when the site is not cited, reads the answer
  and up to two cited pages (and the person's own page, if given) and lists what the cited pages
  do and what to change.
- Review reply drafts on the site's own unanswered 1 and 2 star reviews: under 90 words, no
  promises, [contact details] placeholder, copy to post on the review site.
Code: `src/lib/ai-layer.ts`, `src/lib/server/ai-layer.server.ts`,
`src/lib/server/ai-writeups.server.ts`, `src/lib/ai-layer-api.ts`,
`src/components/seo-intelligence/AiReads.tsx`.

### 3.18 The AI layer, first part (5 December 2026)

- "What this means for you" on 16 tabs (`INSIGHT_TABS` in `app.tsx`): Haiku 5.5 writes a headline,
  up to 3 points and one first step from the tab's own data, which is the connector's summary of
  that tab (`TAB_TOOL` in `insight.server.ts`). Saved in `ai_insights` with a hash of the data;
  rewritten only when the data changes and at most once a day per tab. Any point whose figures do
  not appear in the data is dropped; a headline with an invented figure keeps the saved version.
  Built in, no credits. Haiku keeps it near $0.25 a site a month; Sonnet would be about four times.
- "Ask about this" on the same tabs: Sonnet 5.5 answers from that tab's data only (sent in the
  cached system prompt, so follow ups are cheap), last 4 turns kept, about 10 credits a question.
- CTR Optimization: "Write 3 options with AI" in the rewrite editor (Sonnet, about 5 credits).
  Facts sent: keyword, page, current title and meta, position, CTR, benchmark, impressions and the
  titles Google shows now when stored. Every option is checked with the editor's own rules
  (`checkRewrite`); failures get one retry with what they broke; only passing options are shown;
  "Use this" fills the fields for editing before saving.
- The rest of the AI layer (Watch reads, listening themes and pain points, report summaries,
  brief write-ups, why cited, review replies) is built: see "The rest of the AI layer" above.

### The move to forgexd.studio (8 December 2026)

ForgeXD sells worldwide, and a .co.za domain tells Google the site is for South Africa (a country code domain cannot be retargeted). forgexd.com and forgexd.co were taken; Ndumiso chose forgexd.studio, with forgexdstudio.com and forgexd.agency registered to point at it.

- Every address in the code is forgexd.studio: page tags, sitemap, robots.txt, emails, sign in (`APP_URL`), the ForgeXD MCP Connector (`MCP_BASE_URL`), the audit widget and the legal pages. The CMS stays at cms.forgexd.co.za.
- forgexd.co.za still reaches the same server (an xCloud alias). `src/lib/canonical.ts` answers GET and HEAD requests on it with a permanent redirect to the same page on forgexd.studio, except `/api/` (payment webhooks), `/mcp` and `/.well-known/` (connectors already set up), `/app/auth/` (Google sign ins in flight) and `/embed.js`, `/embed/` (the widget on partner sites).
- The connector accepts the old address `https://forgexd.co.za/mcp` as a token resource, so connections made before the move keep working.
- Google sign in: forgexd.studio verified in Search Console, branding moved to forgexd.studio and published; both domains stay authorized, both callback addresses stay registered.
- Sessions are per domain, so people sign in again once on forgexd.studio.

### Pages not meant for search are left out of the audit (8 December 2026)

Ndumiso: paginated archives (/blog/page/2/), cart, checkout, wishlist and certificate pages "shouldn't be flagged at all and we should learn to detect such in future".

- Built in, from the address (`builtInSkip` in `src/lib/site-audit.ts`): /page/N/, ?paged=N, comment pages, and a first path part of cart, checkout, account, my-account, wishlist, dashboard, login, register, lost password, order received, thank you, certificates and the like, including WordPress numbered copies (cart-2, checkout-3).
- Built in, from the HTML: a `rel="prev"` link (a later page of an archive) and the shop's cart, checkout and account body classes.
- Learned per site: "Not for search?" on any issue row skips that page, or every page like it (`/cart-*`, `/blog/page/*`, `/certificates/*`). Stored in `audit_skips`; the latest audit is filtered at once and every later crawl uses them. "Check these again" undoes it.
- Left out means no title, description, duplicate or length checks, duplicates that only matched such pages go, and a broken or redirected link that only such pages carry goes. Links from real pages to a broken address still count.
- The audit keeps every issue found (`allIssues`), so skips can be undone and run again; old audits were filtered once on deploy.
- Admin shows the patterns marked on the most sites, as candidates for the built-in rules.

### How information is shown (8 December 2026)

Ndumiso asked for clear information architecture instead of text that reads like a newspaper. The shared pieces are in `src/components/seo-intelligence/Patterns.tsx`; use them on every tab.

- One order on every tab: what this is, the key numbers (`StatTiles`), what needs the user (`Callout`), the data, then how it is worked out (`MethodNotes`, closed by default).
- Callouts are sorted by what they ask of the user, so a broken setting never looks like a definition. `fix`: something the user must change, orange card, a one line title, steps behind "Show me how" (`Steps`). `insight`: an opportunity in their data, olive card, one action. `caution`: the data may be off, amber. `note`: context, plain grey. Red is for errors only.
- Numbers from the user's data are bold or big; fixed wording stays lighter.
- Information sits next to what it describes: definitions in an `InfoHint` on the column header, rows left out in a line above the table, settings behind a "Report settings" toggle.
- Text uses the full width of its section; no fixed reading width inside the tool.
- The Visibility Gap report was the first tab moved over. The rest follow in this order: Site audit, CTR tests, Social listening, Google updates, AI search, Analytics, Billing, Keyword Matrix, Monthly report, then the others.

### Free on-page audit: feedback fixes (11 December 2026)

From a Reddit user's feedback on the free tool, which Ndumiso passed on.

- One keyphrase matcher (`findKeyphrase` in `src/lib/seo-audit.ts`) for every keyphrase check:
  opening, SEO title, meta description, slug, use across the page, spread, subheadings, image alt
  text and outbound anchors. A match is the keyphrase's main words (small words such as in, for and
  the ignored) inside one sentence, in any order, singular or plural, with at most two extra words
  in between. So the opening and a subheading can no longer pass while the page count says 0. Each
  check shows the wording it matched. Subheadings and alt text now need every main word; the old
  "half the words" rule was what let the counts disagree. The slug keeps its partial credit warning.
- Under 150 words (`MIN_SCORABLE_WORDS`) the score is capped at 39, the band reads "Too short to
  score reliably", density is a note instead of a fix, and content length is pinned to the top of
  the fix list.
- The last audit (draft, settings and result) is kept in the browser
  (`src/lib/seo-audit-report.ts`, key `forgexd.freeAudit.last`, a separate key in the widget) and
  Start over clears it. Results have Copy fix list (plain text) and Print or save as PDF.
- A URL audit no longer puts the page source in the Paste box. "Edit the fetched content" loads just
  the article as clean HTML (`articleHtml`).
- The tool page hero has an Audit a URL button that jumps to the tool and opens the URL tab.

## 4. Method to feature map

| Method | Feature | Data | Running cost |
|---|---|---|---|
| Content Production SOP + Checklist | Free on-page audit (live) | Pasted content, file or URL | None |
| SOP-001 | Visibility Gap report | Search Console | Free |
| SOP-003 | CTR Optimization workflow and log, 28-day check | Search Console + fetcher | Free |
| Keyword Mapping Playbook | Cannibalisation finder | Search Console | Free |
| SEO Audit SOP | Site crawl + SEO Audit Action Memo | Crawler + PageSpeed API | Server load |
| Topical Authority Playbook | Cluster architecture audit | Crawler | Server load |
| GEO Framework | AI visibility and GEO site scan | Fetcher, Search Console export, LLM Mentions, GA4 | None |
| Competitor Keyword Matrix | Gap type classification | DataForSEO | Paid per lookup |
| SOP-002 | Gap tracker feeding the content calendar | Manual entry first | None |

Each paid feature carries its method's name in the interface and links to the playbook
behind it. The named methods are the product's proof (GEO Framework, Level 2: proprietary proof).

---

## 5. How the work is done

### 5.1 Code and repo

- Work through GitHub: pull from `NdumisoPhelembae/forge-xd-spark`, push to `main`.
- Never force push, rebase, amend or squash pushed commits. The repo syncs with Lovable.
- Commit as `NdumisoPhelembae <82335263+NdumisoPhelembae@users.noreply.github.com>`.
- Run lint, typecheck and tests before every push.
- Hand-edit `src/routeTree.gen.ts` when adding or renaming routes.
- Check a change in a real browser (desktop and mobile widths) before calling it done.

### 5.2 Writing and design

- No hyphens or em dashes in any user-facing copy. URLs and code are fine.
- When Ndumiso supplies copy, use his exact words.
- Never name service providers (hosting, payments, data, email, analytics) in public copy or legal pages. Describe them by what they do. Google is the exception where users connect it directly. Contact email: hello@forgexd.co.za.
- No AI lingo (delve, leverage, unlock, game changer, cutting edge, seamlessly, robust).
- Brand: body text 18px, labels 12px, headings in a single colour.
- Background images and patterns sit behind content as backgrounds. They never take a
  column or space in the layout.
- Put a feature where its user needs it (for example the embed code under the tool),
  not in a new standalone section.
- Before inventing a pattern, check how it was already done on GhostTraders or the
  existing site and match it.

### 5.3 Lessons already learned

| Mistake | Rule that came out of it |
|---|---|
| CTA image added as a column, pushing text to the centre | Backgrounds stay backgrounds. When asked to remove something, remove it entirely |
| Embed code given its own big section with unwrapped code | Keep features in context. Wrap code blocks |
| Two "Powered by ForgeXD" lines from a fallback in the frame | One source of truth for anything shown once |
| "Open the full tool" link sending widget users away | Never add a CTA that takes users away from something they already have |
| Called document differences contradictions without checking context | Run the check in section 1.2 first |

---

## 6. Open decisions (not locked)

None.

Build order (agreed in outline): Phase 0 setup (Google Cloud project and verification,
MySQL database, DataForSEO account, Stripe and PayPal keys), Phase 1 foundation (accounts,
sites, plans and meters, app shell), Phase 2 Free tier launch, Phase 3 payments, Phase 4
Starter, Phase 5 Pro, Phase 6 Agency. Enterprise handled manually.

Done after Phase 4: the invoice list with PDF downloads on the Plan and billing page, read
from Stripe. Card updates and cancelling stay in the Stripe customer portal, so card
details never touch our server. Google app verification and live Stripe keys are done.
PayPal is queued for later, through Stripe's own PayPal option.

Phase 6 (Agency) order: team seats (done; client view paused), white-label PDF reports (done), automatic CPC
in the Visibility Gap (done), add-on packs (done). Phase 6 is complete.

Competitor swap limit, reviewed 30 November 2026: swapping a competitor costs nothing in the
built design, because competitor positions are read from the stored top 20 results the site
already pays for, and keyword ideas are pulled at most once per site every 30 days whatever the
competitors are. What does cost is changing the country or device (every keyword's results are
bought again), which the monthly spending budget already caps. Dropped by Ndumiso the same day
("it was my idea anyway"): competitors can be swapped any time.

Add-on packs (built 30 November 2026, Agency; resized 5 December 2026 to +3 sites for $49 and
+250 keywords for $25 a month, with packs bought before keeping their old size): originally +5 sites for $49 a month ($490 a year) and +500
competitor keywords for $15 a month ($150 a year), up to 10 packs of each, billed with the plan
and on the same interval (Stripe needs every line of a subscription on one interval). Each pack
kind is one subscription line with a quantity, priced by lookup key like the plans
(`seo_intelligence_addon_<kind>_<interval>_usd_<amount>`), so nothing is set up by hand. The
plan line is found by its lookup key wherever Stripe lists it. Adding packs happens now and
charges the difference (card must succeed); fewer packs wait for the renewal date with no credit,
like downgrades, through the same subscription schedule; packs cannot be added while a change is
waiting. A pack cannot be removed while the account still uses what it gives (sites, or competitor
keywords across the account). Moving to yearly swaps the packs to yearly prices; leaving Agency
drops them. The webhook stores the packs on the subscription (`addon_sites`, `addon_keywords`),
and the limits add them: sites 10 + 5 per pack, keyword pool 1,000 + 500 per pack (the 150 per
site cap stays). Code: `src/lib/server/addons.server.ts`, `changeToTarget` in
`src/lib/server/billing.server.ts`, `AddonPanel` in `BillingPanel.tsx`.

Landing page optimised 30 November 2026: focus keyphrase "Search Console SEO tool" (SEO title
"Search Console SEO Tool | ForgeXD SEO Intelligence", 50 characters; meta description 141
characters; a keyphrase line under the brand block, whose wording stays exactly as written; H2
"How the Search Console SEO tool turns data into a fix list"; a FAQ answering "What is a Search
Console SEO tool?"). Added: an example report beside the hero, marked "Example data"; trust points
(free plan with no card, read only access, cancel any time); a problem section; a who it is for
section (a founder line was tried and removed at Ndumiso's request); a button on every plan card; FAQPage schema; a closing Start free band. The page was linked
from nowhere but the sitemap, so "SEO Intelligence" joined the main menu on every page (the full
menu now shows from 1280px wide, the menu button below that, so seven items fit). No outbound links.

Early access ended 30 November 2026 (the tool is live): the landing page hero says Start free
and goes to /app, the FAQ says anyone can start now on Free with no card, and the signup band
at the bottom is the ForgeXD newsletter.

White-label reports (built 30 November 2026): the account owner sets a name, logo (PNG, JPG or
WebP, scaled in the browser to fit 600 by 240 and stored as a PNG under about 200 KB), brand colour
and an optional contact line under "Report branding" in the profile menu. Save as PDF on the
Visibility Gap report and the SEO Audit Action Memo then prints the agency's header (logo or name,
a bar in the brand colour) and a "Prepared by" footer, with no ForgeXD branding. Everyone else's PDFs
carry the ForgeXD header and footer. Team members print with the agency's branding; a downgraded
account prints as ForgeXD. Code: `src/lib/server/branding.server.ts`,
`src/components/seo-intelligence/ReportBrand.tsx`.

Client view paused (Ndumiso, 30 November 2026): a client saw the whole working tool with
changes refused, which is not stakeholder reporting. "Clients care about the value, not the
tool. Either do this right or leave it." Client invites are refused and the option is hidden;
"15 client seats" is off the plan text. The view only protection stays in the code as the
base for the real thing. Questions to answer before building the client report:
- What one page a business owner needs: 3 or 4 headline outcomes, the work done this month,
  what is next. What is hidden (most of the tool).
- How the agency curates it: choose what each client sees, a monthly note, approval first.
- Delivery: login, private expiring link, monthly PDF, email summary.
- Branding: the agency's name, logo and colour (shares work with white-label PDFs).

Team seats (built 30 November 2026):
- "3 team seats" counts the owner: Agency is the owner plus 2 team members.
- The owner adds people by Google email from the profile menu, "Team and clients". There is no
  invitation email: the seat is taken up when that address signs in (Google confirms the
  address), and the owner's account appears under "Work in" in their profile menu.
- Team members use every tool on every site of the owner's account. Clients see only the sites
  the owner ticks, with view only access. Each member keeps their own choice of site.
- Billing, the Search Console connection and the team list stay with the owner.
- Seats end the moment the owner's plan stops including them; members fall back to their own
  account. Removing someone sends them back to their own account.
- How: every request runs in its own context (src/server.ts, request-context.server.ts) that
  records who is acting. Sign in resolves the account being worked on; clients' change
  requests (POST) cannot write to the database except sessions, their membership and Google
  token refreshes, so view only holds across every tool. Background jobs start outside any
  request context. Code: `src/lib/server/team.server.ts`.

Phase 5 order (multi site support, Citation Readiness, the gap tracker, the site audit, the cluster audit and the Competitor Keyword Matrix done): multi site support, full Citation Readiness with the Level 3
questionnaire, gap tracker and content calendar (SOP-002), site audit, cluster audit,
Competitor Keyword Matrix.

Multi site support (done):
- Every tool works on the user's active site (users.active_site_id, migration 008). If
  that is missing or not theirs, the first site by id is used.
- A site switcher sits above the tool tabs. Pro and Agency can add a site by address, up
  to the plan limit, and remove one after a confirm step. Removing deletes that site's
  reports, history, CTR tests and cannibalisation results, and cannot be undone.
- One site plans show the site with a "Need more sites?" link; uploading for a new address
  still switches their one site and clears its old data.
- Uploading a report or choosing a Search Console property makes that site active. On
  multi site plans each site keeps its own Search Console property.
- Reports, history, the live refresh, cannibalisation (latest result per site) and CTR
  tests are all per site. The weekly refresh loops over sites, not users.

Test mode lock: while Stripe runs on test keys (`sk_test_`), only the owner accounts can
check out or change plans (Ndumiso's Gmail and hello@forgexd.co.za, or the comma separated
`BILLING_TEST_EMAILS` if set). Everyone else sees "Upgrades open soon". Live keys open
billing to everyone automatically. Publish the Google app only after this is in place.

Going live: only `STRIPE_SECRET_KEY` (sk_live) and a new live `STRIPE_WEBHOOK_SECRET`
change; the publishable key is not used because Stripe Checkout collects the card. On the
first start with live keys, test subscriptions are deleted, the plans they gave drop to Free,
and test customer ids are cleared (rows record `livemode`; old rows without it count as
test). Live rows are never touched. Prices are recreated in live mode by lookup key.

### Paid data safety (7 December 2026)

Agreed after reviewing an outside proposal (most of it already existed; these three were real gaps):
- Budget held before posting: `checkBudget` checks the account's month and the service's day and
  holds the estimate under one database lock (`GET_LOCK('fx_dfs_budget')`), so calls at the same
  moment cannot both pass on the same money. `recordSpend` takes the real cost off the hold; what is
  left stops counting after 15 minutes (`dfs_holds`, migration 055).
- Spend by feature: every paid call names its feature (`DfsFeature`), recorded in
  `dfs_spend_feature`. The owner sees this month and last, by feature, under Plan and billing.
- Outage switch: 5 provider failures in a row (server errors, no answer, or the account's payment
  and spending limit errors; not bad requests) pause every paid call for 60 minutes and email the
  owner. Reading results already paid for carries on. A successful paid call clears the count
  (`dfs_health`).
Skipped on purpose: a single refresh jobs table (each feature already tracks pending, done and
failed), PostgreSQL locks (the database is MySQL), and a provider abstraction before a second paid
provider exists.

### First steps (7 December 2026)
Connect goes straight to Google. Back from Google, and on "Pick the property", the property picker
opens inside First steps under its step, with the list already loaded and scrolled into view; no
second screen or extra button (people struggled with that, mostly on phones). The Analytics tab
loads its property list without a button too.

### Admin (7 December 2026)
Ndumiso needs to manage the platform without code: `/admin`, inside the app, same database (no
WordPress or outside tool, so nothing to keep in sync). Only admin emails get in: `ADMIN_EMAILS`
(comma separated) or, if unset, the billing owner list. The account menu shows "Admin" to them.
- Overview: accounts, new this week and month, active (from session activity), accounts by plan,
  paying subscribers and estimated monthly revenue (test subscriptions left out), sign ups a day for
  30 days, Search Console and Analytics connections, and this month's paid data and AI cost.
- Users: search by email, name or site; filter by plan; sort by newest, recently active or data
  cost; 50 a page. Each account opens with its sites and properties, subscription, this month's
  paid data by feature and AI credits by feature, and top-up credits left.
- Remove account: type the account's email to confirm; a live Stripe subscription is cancelled at
  once first (the removal stops if Stripe refuses); everything saved for the account goes with it;
  admin accounts cannot be removed; each removal is written to `admin_log` (migration 056).
- Sign up email: every new account emails each admin with the running total. New accounts are now
  found by looking the Google account up first (the database reported an unchanged row like a new
  one, so a second sign in in the same second could resend the welcome email).
Actions beyond removal (changing plans, comping a month) are to be decided as needs show; plan
changes must go through Stripe.

### Google's AI clicks (7 December 2026, updated 24 December 2026)
Since 9 December 2026 the Search Analytics API returns generative AI data: `scope: "generativeAi"`
with `type: "web"` gives clicks, impressions and CTR from AI Overviews and AI Mode together, by
page, country, device or date, from 18 May 2026, with no queries and no average position. The
default scope (`overall`) already includes AI results, so every other number stays as it was.
The AI visibility gap tab reads it by page (below).

### Visibility Gap: two lenses (locked by Ndumiso, 24 December 2026)
Replaces the 7 December blend. Ndumiso: "we gonna have two types of visibility gap", one against
the industry standard (the original method) and one against the site itself, both with the
results page context. The blend answered neither question and is gone.
- Scope stays SOP-001: Search Console average position 1.0 to 5.0. Positions 6 to 10 are a
  ranking problem and belong on Opportunities, with no missed clicks number (below 5 the rates
  are too noisy to give a missed clicks figure).
- Position always comes from Search Console, the same source as the clicks and impressions.
  The weekly results check is a cross check only: when the site's blue link sat 2 or more places
  from Search Console's average, the row shows "On Google at the last check: N" (an AI Overview
  citation can make Search Console's position look higher than the blue link).
- Market lens (the default, and what the CTR editor, digests, This week, All sites, missed leads
  and the connector use): SOP-001's table, unchanged.
- Site lens: the site's own impressions weighted CTR at the same position bracket, from its other
  non brand keywords (the keyword itself left out, the 2.5% placeholder left out). Keywords with an
  AI Overview at the last check are compared with the site's other AI Overview keywords, the rest
  with the rest, so the AI Overview is never counted twice. A group needs 5 other keywords and
  1,000 other impressions; otherwise that keyword uses the market and says "Market standard used".
- Verdict from both: below both = Fix first; below market only = Normal for your site (results
  page, niche or brand); below site only = Hidden win; neither = healthy; too little site data =
  below market only, no verdict shown.
- Friction from the weekly check (no invented multipliers): high = AI Overview (cited or not) or
  map pack; moderate = ads, someone else's featured snippet, People also ask, videos; low = none.
  The site's own snippet is not friction. Keywords not checked show no friction and are never
  assumed (the wording guess "likely AI answer" is gone). The report says how many listed keywords
  were checked, and splits off missed clicks on heavy friction pages ("Heavy friction" tile).
- AI Overview not citing the site: Get cited links to the AI visibility gap tab instead of a
  rewrite; cited ones show Cited. They leave the CTR Optimization list.
- Clients see the two lens names, one line on what each compares with, the verdict and friction
  labels. Never the table, thresholds, weights or formulas (unchanged rule).
- CTR tests store `market_ctr` and `site_ctr` at the start (migration 079). The admin's Usage view
  has a method check: per lens, clicks it said were missing against clicks the rewrites gained,
  totals across all accounts only, shown from 5 measured tests.
Code: `analyse(rows, settings, cpcs, serp, { lens, siteUrl })`, `frictionFor`, `sameSite` in
`src/lib/visibility-gap.ts`; `gapSerpFeatures` adds `siteRank`; `src/lib/server/method-check.server.ts`.

### AI visibility gap (locked by Ndumiso, 24 December 2026)
A tab under AI search (paid plans), next to GEO, which keeps its own purpose and is not changed.
- Ranked on page 1, not cited: the Visibility Gap's checked keywords where the site's blue link is
  in the top 10, Google shows an AI Overview and does not cite the site, with the sites it cites
  and how often over the last 35 days ("AI Overview in 3 of 4 checks, cited you in 1").
- Who the AI Overviews cite instead: cited domains counted once per keyword across those keywords.
- Your pages in Google's AI answers (Search Console, 28 settled days, kept a day per site in
  `ai_gap_pages`, deleted with the site and with the rest of the Search Console data): strong in
  search but almost absent from AI answers (1,000+ impressions, under 1% from AI), and shown a lot
  by AI but rarely clicked (200+ AI impressions, under 0.5% AI CTR). The second is a prompt to
  check the page is up to date, not a diagnosis.
- Labels: Google's AI Overviews and AI Mode only, together, by page; not other AI assistants (the
  AI answers tab covers those).
Code: `src/lib/server/ai-gap.server.ts`, `src/components/seo-intelligence/AiGapPanel.tsx`.

## Progress since you joined (8 December 2026)

The Progress tab opens with "Since you joined": up to six measures, each comparing the same length of time before and now, from data the tool already keeps (nothing extra is fetched or paid for).

- Clicks and impressions: the 28 days before the site was added against the latest 28 days. Shown only once the latest 28 days start after joining, and only when the before window has at least 21 days of data; until then a note gives the first comparison date.
- Searches on page one: queries in the top 10 in the last full week before joining against the latest week.
- Cited in AI answers: tracked questions cited in the first week of tracking against the latest week.
- Visits from AI assistants: the first Analytics read against the latest, when the two do not overlap.
- Featured snippets and AI Overviews: top keywords checked at least twice a week apart, first check against latest.

Gains lead and are highlighted; falls are shown plainly. Wording is always "since you joined", never a claim that ForgeXD caused it. The first weekly digest of each month opens with the same numbers (shared wording in `src/lib/since-joined.ts`). Code: `src/lib/server/since-joined.server.ts`. Note: `before` is a reserved word in MySQL, so never use it as a column alias.

## Bigger crawls, crawled gently (8 December 2026)

Crawl sizes: Free 100 pages once a month, Starter 500 twice, Pro 2,000, Agency 5,000 per site and Enterprise 10,000, each 4 times a month. The crawler runs on our own server, so size costs server time, not money. Rules that keep both servers safe (`src/lib/site-audit.ts` and `site-audit.server.ts`):

- Queue: at most 2 crawls at once and only one of them large (over 500 pages); a small crawl may go ahead of a waiting large one. No crawl starts while the app's memory is over 60% used.
- Pace: 4 pages at a time with a 150 ms pause. robots.txt Crawl-delay is honoured (one page at a time, capped at 3 seconds). A 429 or 503 answer, or pages averaging over 3 seconds, drops to one page at a time with double the pause; the page is tried once more later. The pace recovers step by step when the site is quick again. The audit says when the site answered slowly.
- Time budget: about 0.3 seconds a page, from 12 minutes up to an hour; a crawl that runs out of time says so instead of claiming the page limit.
- Heartbeat: `site_crawls.heartbeat_at` updates every 10 pages; only a crawl silent for 15 minutes is put back in the queue, and never one still running in this process.
- Not visited: pages users marked as not for search, utility pages (cart, checkout, account, feeds) and, when the sitemap lists the posts, numbered archive pages. Addresses kept in memory are capped at three times the page limit and links per page at 300.
- The audit result column is LONGTEXT (migration 059).

## Content groups (8 December 2026)

A **Content groups** tab (Content section, first) on every plan, competing with page and topic grouping in other Search Console tools but adding what to do about each group.

- Data: the weekly archive (`gsc_weekly_rows`, top pages and 2,000 searches a week). The latest four weeks against the four before; growing and decaying need eight weeks. A change counts when it is at least 10% and at least 5 clicks.
- Pages, in this order, each page in one group only: the owner's own groups (address patterns: `/courses/*` or a word the address contains; table `content_groups`, migration 060, up to 50 groups and 20 patterns each), the homepage, files (PDF and documents), sections (the first part of the address shared by three or more pages), topics (a phrase shared by three or more addresses; longer phrases preferred; a phrase in more than half the items is too general), then Other pages. On sites of 20 or more pages where one folder holds over 80% (such as /blog/), that folder is grouped by topic instead.
- Searches: the brand terms first, then topics the same way, then Other searches.
- Google Analytics visits and key events per page from the latest Analytics read, when connected; files show "Not tracked", never zero.
- Each group opens to its top 20 items and one line on what to do: the page or search that moved it most.
- Files that earn clicks get their own fix: they cannot be tracked or convert, so each one should sit on a page with a summary and a download button.
- Code: `src/lib/content-groups.ts` (pure), `src/lib/server/content-groups.server.ts`, `src/lib/content-groups-api.ts`, `ContentGroupsPanel.tsx`.

### Content decay heatmap (8 December 2026)

On the Content groups tab: the top 60 pages by clicks (plus any decaying page among the next 60) by calendar month, over the last 16 full months from the weekly archive (each week counts in the month it starts; months before the archive starts are left out, not shown as zero). Each square is shaded against that page's own best month. A page is decaying when its best three months in a row averaged 20 clicks or more, ended before the last three months, and the last three months are at least 40% lower. The five that lost the most clicks a month lead a "Refresh first" list. Order by most clicks or most faded; 25 rows shown, all on request. Code: `decayMatrix` and `lastMonths` in `src/lib/content-groups.ts`, `decayFor` in `content-groups.server.ts`.

## All sites (8 December 2026)

An **All sites** tab under Overview, shown once an account has two or more sites (Pro and Agency). One row per site the person can see: clicks over the latest 28 days against the 28 before (from `gsc_daily`; no comparison unless the earlier window has 21 days), clicks a month missed from the latest Visibility Gap, Site Health and its change, and the first item of that site's This week list. Sites that need attention come first: clicks down 15% or more, or Site Health under 60%. Opening a site switches to it and opens the tool for its first action. Totals across sites sit above the table. `candidates()` now reads CTR tests for the site it is given (`listTests(userId, siteId)`), not the active site. Code: `src/lib/server/all-sites.server.ts`, `AllSitesPanel.tsx`.

## Bing Webmaster Tools (8 December 2026)

Connected once per account owner with Bing's own sign in, read only (`webmaster.read`), from its own **Bing** tab under Rankings (`/app#bing`), also reachable from the account menu. The tab is always shown: before connecting it offers Connect Bing, so Bing is never hidden behind the profile menu (Ndumiso, 9 December 2026). Needs `BING_CLIENT_ID` and `BING_CLIENT_SECRET` in xCloud Environment; the redirect address registered in Bing is `https://forgexd.studio/app/auth/bing/callback`. Without them the panel says it is being switched on. Registered on 8 December 2026 under the ForgeXD Bing account; both keys are in xCloud Environment.

- Rule: Bing and Google are never mixed. Bing data lives in its own tables (`bing_connections`, `bing_daily`, `bing_weekly_rows`, `sites.bing_site`, migration 061). The Visibility Gap, CTR tests and Google updates stay Google only.
- Each ForgeXD site is matched to a verified Bing site by host, preferring https and the same www form. No match: the panel explains how to add the site in Bing (it can import from Search Console) and offers Find my sites again.
- Daily read from the hourly jobs (sites read in the last 20 hours are skipped): clicks and impressions by day, and searches and pages by Bing's weekly buckets (repeats within a bucket are added up, position weighted by impressions).
- Shown so far: the Bing panel (28 day clicks with change, top 15 searches), Clicks from Bing in Since you joined, and a Bing clicks column in All sites. Planned next: pages missing from Bing with a submit button (needs `webmaster.manage`), searches where Bing ranks far better than Google, Bing crawl errors in Site Health, Copilot citations when Bing's API offers them.
- Disconnecting deletes the connection and every stored Bing number. The privacy policy has a Bing section.
- Bing's API returns positions as given; check against Bing's own dashboard on the first real connection.

### Google and Bing compared (9 December 2026)

In the Bing tab, from the last four weeks of each engine (`src/lib/engines.ts`, `compareFor` in `bing.server.ts`):

- Ranks on Bing, not yet on Google: Bing top 5 with 5 or more impressions, Google position 10 or lower with 10 or more impressions; most Google impressions first. Fix: title in the search's own words, internal links.
- Ranks on Google, not on Bing: Google top 5 with 5 or more clicks, and Bing shows it (5 or more impressions) at position 10 or lower; most Google clicks first. A search missing from Bing's report is not listed: far fewer people search on Bing, so absence is not evidence (first real data, 9 December 2026, filled the list with brand and PDF searches Bing simply never reported).
- Pages Bing has not shown: Google clicks of 10 or more in four weeks (5 until 9 December 2026: Bing sees a small share of Google's searches, so smaller pages with no Bing impressions were noise) and no Bing impressions in up to twelve weeks of Bing page data (needs at least four weeks). Matched without scheme, www or trailing slash.
- Sending pages to Bing needs the owner's separate permission (`webmaster.manage`, asked through `/app/auth/bing?submit=1`; `bing_connections.can_submit`, migration 062). Up to 10 pages per click through `SubmitUrlBatch`, never the same page twice (`bing_submissions`). Connecting again read only turns the permission off. The privacy policy says so.

### Bing's crawl in Site health (9 December 2026)

Each daily Bing read also fetches `GetCrawlStats` (the latest day: pages crawled, crawl errors, pages in Bing's index) and `GetCrawlIssues` (addresses with problems, their HTTP code, Bing's issue flags and how many pages link to them), stored in `bing_crawl` (migration 063, deleted on disconnect). One kind per address, worst first (`crawlKind` in `src/lib/engines.ts`): malware, server errors, not found, could not reach (DNS or time out), important pages blocked by robots.txt. Redirects and ordinary robots.txt blocks are left out. Shown in the Site audit tab as "What Bing's crawler found" (`BingCrawlCard.tsx`), each kind with its fix and up to 15 addresses.

## Work with ForgeXD (9 December 2026)

The partnership model from the "Work with ForgeXD: the partnership model" doc, in the app. Owners only (`OwnerContext` / `useIsOwner`); team members and client view accounts never see it.

- **Work with ForgeXD tab** (Overview): one business, two capabilities; the site's own missed clicks, click value and top three This week items; the four steps with prices (SEO Intelligence, Growth Roadmap $750 to $1,500 credited to month one, Growth Partnership from $1,000 a month, Growth Engine and Scale from $2,500 a month); the six month minimum and no ranking promises.
- **Application, never a checkout:** goal, way of working, budget range and start (`src/lib/partners.ts`), plus what the tool knows about the site. Saved in `partner_applications` (migration 064), one a day per account, and emailed to the ForgeXD inbox (`ALERT_EMAIL`, else hello@forgexd.studio). Reply promised within two working days.
- **Waiting list:** set `PARTNER_WAITLIST=1` in xCloud Environment when every place is taken; the tab and button switch to "Join the waiting list".
- **Prompts** (`WorkPrompt.tsx`), only where the owner's own numbers show a loss: Visibility Gap when missed click value is $1,000 a month or more (or 300 missed clicks a month when not priced), Site audit when there are 10 or more Critical and High errors, Progress when clicks or page one searches fell since joining. "Not now" hides each for 90 days in that browser.

## Deploys and missing files (9 December 2026)

xCloud rebuilds the app in place: the build empties `.output` and refills it while the old process still runs, and only then restarts it. A file the old process loads lazily in those seconds is briefly missing (`ERR_MODULE_NOT_FOUND` for a path under `/.output/`). On 9 December a scheduler tick hit this 37 seconds into a deploy and emailed "An unexpected error escaped a handler". `isDeployRace` (`src/lib/deploy-race.ts`) now recognises it and `alert()` logs it instead of emailing; the next tick runs on the new build. Any other missing module still alerts.

Zero downtime releases (9 December 2026): visitors saw "This page didn't load" during every deploy for the same reason. The live server now runs from `.output-live` (`npm run start`), not `.output`. `npm run build` is `vite build && node scripts/release.mjs`: the release step copies the finished build to `.output-next`, carries over hashed server chunks and browser assets from earlier builds up to 7 days old (so the old process and pages already open still find their files until the restart), then swaps it into `.output-live` with two renames. The build can empty `.output` freely; nothing live reads it. Where there is no Node build (Lovable publishing) the step does nothing.

## Sales by channel (9 December 2026)

Answers "should we invest in SEO or keep paying for ads?" and "which brings sales: AI, search or direct?" in the owner's own numbers. **Sales by channel** tab under Overview, second. Pro, Agency and Enterprise (`salesByChannel`); Free and Starter see the tab with sample numbers, greyed, and a See plans link.

- **Data:** each Google Analytics read (weekly, or Update now) also reads the last 12 full months by `yearMonth`, `sessionDefaultChannelGroup` and `sessionSource`: sessions, leads (sessions × `sessionKeyEventRate`, so a visit counts once) and `totalRevenue`; plus `advertiserAdCost` by month when Google Ads is linked (otherwise that report fails quietly). Stored as `channels` on the report. Reports without it count as older format, so Update now works the same day.
- **Channels** (`src/lib/channels.ts`): AI assistants by source first (any channel group), then Google search, Bing search, other search engines, paid ads (paid groups, cross-network, display, paid social), direct, other websites, social, email, other.
- **Tab:** donut of each channel's share of leads (or revenue when tracked), with a list; a 12 month table of visits, leads, conversion rate and revenue; leads by channel month by month (top 6 plus everything else); search against ads in money (search clicks bought as ads, leads a month from search and from ads, cost of one lead from each, what search leads are worth); the honest AI note (AI visits often show as Direct, and people search the name after an AI answer) with branded search clicks by month.
- **Search clicks bought as ads:** the top 100 non branded clicked searches over four weeks × their Google Ads price (the price queue now includes them for these plans, kept 90 days), the site's typical price for any without one, as a month.
- **Owner values** (optional, `sites.seo_spend_usd`, `sites.lead_value_usd`, migration 065): SEO spend a month gives search cost per lead; lead value turns leads into dollars when the site tracks no revenue.
- **Elsewhere:** Leads from search in Since you joined; the first digest each month says search's share of last month's leads; Work with ForgeXD shows search's share of leads and the application email includes it.
- Colours follow the channel, never its rank, from the validated categorical set; every chart has a list or table beside it.

## Experimental money estimates (9 December 2026)

Three additions that turn the fix list into leads and money. The two estimates carry an **Experimental** tag (`Experimental.tsx`, with a hover note) until real sites show they hold up. Logic: `src/lib/lead-worth.ts` (pure, tested in `lead-worth.test.ts`); server: `lead-worth.server.ts`.

1. **Tracking check (not experimental).** `trackingCheck(report)` on the latest Analytics report, shown at the top of Sales by channel: set up (names the key events, says if revenue is recorded), revenue only, no key events and no revenue (with click by click steps, including switching on Form interactions for `form_submit`), key events firing on most visits (the same over 50% rule as missed leads), or too few visits. Without this, a site with no tracking reads zero leads and search looks worthless.
2. **Missed leads as a range, in money.** The Visibility Gap's missed leads a month (unchanged: non branded, page rate when the page has enough visits, else site rate) gets a line under the stats: a low to high range from the 90% Wilson interval of the site's search conversion rate, both ends rounded down. Money only with a value per lead: revenue per lead from search over the last 3 full months when the site records revenue and has at least 10 search leads in them, otherwise the owner's lead value from Sales by channel, otherwise leads only. A failure here never hides the missed leads.
3. **A CTR test's lead change.** Visitor quality now also reads visits with a key event for the page and for the whole site over the same two 28 day windows. `leadChange` compares the page's leads after with what it would have had moving like the rest of the site (site minus page), and only calls up or down when the difference beats ordinary noise for counts that size (1.645 × square root). Needs 10 leads on the page across both windows and 10 on the rest of the site before; otherwise "too few to judge". Money uses the same value per lead. The click verdict stays the main verdict. Tests measured before 9 December have no lead change.

Remove the Experimental tag only after checking estimates against real outcomes on several sites.

Follow up the same day: Sales by channel moved to its own top tab (after Overview). "Search against ads, in money" carries the Experimental tag. When the tracking check says key events count ordinary visits, or there are none, every lead based figure (leads a month, cost of one lead, leads times lead value) shows "Fix tracking first" instead of a number; revenue based worth still shows. The monthly email line and the Since you joined search leads measure are skipped for those sites too.

## AI replies cut off: thinking off (9 December 2026)

Sonnet 5.5 and Haiku 5.5 think by default, and thinking counts toward `max_tokens`. Our budgets (300 to 1,800) were sized for plain answers, so replies came back cut off mid word, rewrites failed every check, insights read "Nothing to explain", and people were charged for half answers. `callClaude` now sends `thinking: {"type": "between_tools"}` for Sonnet 5.5 (it rejects "disabled") and `{"type": "disabled"}` for Haiku 5.5 (it rejects "between_tools"), both at default effort. A reply with `stop_reason: "max_tokens"` is never used: it is retried once with twice the room, then fails with a message (nothing is charged on failure). `stop_reason: "refusal"` fails with a message. Tested in `claude.server.test.ts`. Check the thinking settings again whenever the models change.

Cannibalisation the same day: a file (PDF and the like) in a group means the best HTML page owns the search and the file gets a noindex (X-Robots-Tag) or a canonical to the page, unless the verdict is low. Watch advice no longer says "No change for now" next to an AI read that suggests a change, and a failed read says so instead of disappearing. The rulebook now forbids quoting data field names.

## Type scale for the tool (9 December 2026)

Every panel takes its text from named roles in `src/styles.css`, next to the website's type system: `t-page` (Sora 600, 26 then 30px), `t-section` (Sora 600, 20 then 22px), `t-number` (Sora 600, stat values), `t-sub` (Manrope 700, 18px), `t-body` (16px, 1.6), `t-secondary` (14px), `t-label` (12px, 700, 0.08em capitals) and `t-measure` (75ch reading width). Rules: nothing below 12px; 12px only for labels and chart axis text; every sentence at least 14px; anything people read (advice, explanations, AI answers, callouts) is `t-body`. Sora is always 600 in the tool. Do not put Tailwind `text-*` size, `leading-*`, `tracking-*` or font weight classes next to a role class: utilities win over the role. The insight box is a working summary: an 18px summary line, a short list, and "Do this first" with an orange edge; AI answers show at body size in full colour.

## Visual upgrades (9 December 2026)

Learned from how competitors present information, built our own way and only on real data:
- **Headline tiles** (`SiteSummaryRow`): each says where its number comes from ("From your Search Console", "From your site audits", and so on), and Site Health and clicks get a small trend line (`Sparkline.tsx`): the last 12 whole weeks of clicks, and the last eight audits' scores. Each audit's score is kept in `site_crawls.health_score` (migration 066), worked out once on first read. No trend line where there is no real history (keywords, Visibility, AI visits).
- **Google update marks** (`UpdateMarks.tsx`): dashed orange lines where updates started, with the name on hover and a "Google update" key, on the page profile chart and the Visibility Gap history chart (Progress already had them). Dates come from `getUpdateDates`, fetched once per page.
- **You against one competitor** (Competitors tab, under Visibility): paired bars for visibility, keywords in the top 3, on page one and in the top 20 (checks cover the top 20 only), starting on the competitor with the highest visibility.
- **Pages by their worst problem** (Site audit): one split bar (`SplitBar` in `Patterns.tsx`) of pages with no problems, Medium, High and Critical.
- **Your areas at a glance** (top of Progress, `overview-cards.server.ts`): Rankings (missed clicks a month, trend across reports), Content (title tests won), Site health (Critical and High problems) and Sales (search's share of last month's leads, only when tracking records real leads). An area with no data is left out. Trend dots are olive when the number moved the good way.

## Free audit front door (9 December 2026)

After a URL audit on the free on-page tool (not inside the embed), a dark panel offers the next step: "That was one page. See every page, with your real Google data", with "Start free with Google" to `/app#audit` (sign in keeps the tab). The audit (address, keyphrase, score, band, top five fixes, time) is kept in the browser under `forgexd.freeAudit`. On arrival in the app, `claimFreeAudit` checks it (`cleanPending`: real http(s) address, score 0 to 100, at most 7 days old) and saves it to `page_checks` (migration 067) under the user's site with that address. A brand new account with no site gets the site added and the page reloads; an audit of some other site is not saved; non owners never add sites; the same audit claimed twice is kept once. The browser copy is cleared after any answer. Saved checks show as "Page checks" on the Site audit tab. Sales by channel moved between Links and Site health. Next: keyword-aware page checks inside the tool will add to the same table.

## Backups: 7 on the server, 5 off site (10 December 2026)

Ndumiso's R2 storage has a 10 GB limit. The server keeps the newest 7 backups (`KEEP_LOCAL`), and after each upload the off site copies beyond the newest 5 are deleted (`KEEP_OFFSITE`, `pruneOffsite`: ListObjectsV2 on `db/`, then DELETE, all signed with Signature Version 4). A failed clean up emails "Old off site backups could not be removed" but never fails the backup. Backups still run once every 24 hours from 00:00 UTC. When off site storage is set up but no backup has reached it yet, the hourly job backs up straight away (and again each hour while it fails) instead of waiting for the night, so a new storage setup is proven within the hour. Check `/api/health`: `backup.last.offsite` true means the latest good backup reached off site storage.

## Email me this report (11 December 2026)

After any audit on the free on-page tool page (not inside the embed, which stays separate like the front door panel), "Email me this report" opens a small form. The visitor gives an email address and gets one email with a private link to `/audit/<token>`. No account, no password, and the results never wait on it. The saved page shows the old results and a "Check again" form (URL audits refetch the live page; pasted or uploaded audits ask for the new text). Running it shows "Before and after": the score change and three lists, fixed since then, still to fix, new since then (`compareAudits` in `free-audit-share.ts`). The new run can be emailed too.

Storage: `free_audit_reports` (migration 068). Only the results are kept, never the pasted draft. The token is stored as a SHA-256 hash, and the email address and IP only as keyed hashes (for limits); both hashes are cleared after 30 days and reports are deleted after 12 months (`pruneFreeReports`, hourly). The email holds only the date, the score and the button, so nothing a visitor typed is ever sent to an address they typed (no relay for spam). Limits: 5 an hour and 20 a day per IP, 3 a day per address, 40 a day in total (`FREE_REPORT_EMAIL_DAILY_LIMIT`), and these emails count toward the shared user email limit in `emailUser`. A hidden honeypot field gets a fake success. A failed send deletes the row. `/audit/` is disallowed in robots and the page is noindex. The privacy policy says the address is used only for that one email, never for marketing, so these addresses are not leads. Using them as leads needs a separate, unticked opt in and a policy change first.

## Low balance email and last check dates, admin only (25 December 2026)

The data account ran out of money unnoticed and the weekly Google checks stopped. Two things now prevent that:
- **Low balance email** (`data-balance.server.ts`, migration 080): the hourly job reads the account's balance (a free call). Under $10 (`DATAFORSEO_LOW_BALANCE_USD` changes it) it emails the alerts address, with a reminder every 3 days; when empty it emails again, then daily. A top up resets it. Admin > System status shows the balance.
- **Last Google check** (`data-checks.server.ts`): on the admin page only, one row per paid site for the Visibility Gap and Competitors. Ndumiso: nothing marked admin only belongs on the customer portal, even when only admins can see it.

## Announced Google updates are not started updates (25 December 2026)

Google now lists core updates on its dashboard before they start, so an entry's own begin can be the announcement. `startOf` in `google-updates.ts` reads the entry's notes: "Preannounced" with no "Released" note means it has not started and is left out everywhere (no marks, reads or emails); a "Released ... on <date>" note gives the real start. A corrected start clears the stored reads so they are measured again. Migration 081 removes the January 2027 read that was made and emailed too early, and lets the real January emails be sent.
