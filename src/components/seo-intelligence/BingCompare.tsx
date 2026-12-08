// Google and Bing compared (9 December 2026), inside the Bing tab: searches one
// engine ranks well and the other does not, and pages Bing has not shown, with
// a button that sends them to Bing once the owner has allowed it.
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { submitToBing } from "../../lib/bing-api";
import type { BingState } from "../../lib/server/bing.server";
import type { Split } from "../../lib/engines";
import { fmtNum, localDate } from "../../lib/format";
import { Callout, ErrorMessage } from "./Patterns";

const label = "text-xs font-bold uppercase text-brand-orange";
const primary =
  "inline-flex min-h-11 items-center justify-center gap-2 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60";

const pos = (v: number | undefined) => (v ? v.toFixed(1) : "None");
const pathOf = (url: string) => {
  try {
    return decodeURIComponent(new URL(url).pathname) || "/";
  } catch {
    return url;
  }
};

function SplitTable({ rows, first }: { rows: Split[]; first: "bing" | "google" }) {
  const bingFirst = first === "bing";
  return (
    <div className="mt-4 overflow-x-auto border border-foreground/15">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-background text-xs font-bold uppercase text-muted-foreground">
          <tr>
            <th className="px-4 py-3">Search</th>
            <th className="px-4 py-3 text-right">
              {bingFirst ? "Bing position" : "Google position"}
            </th>
            <th className="px-4 py-3 text-right">
              {bingFirst ? "Google position" : "Bing position"}
            </th>
            <th className="px-4 py-3 text-right">
              {bingFirst ? "Google impressions" : "Google clicks"}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.query} className="border-t border-foreground/10">
              <td className="px-4 py-2">{r.query}</td>
              <td className="px-4 py-2 text-right tabular-nums">
                {pos(bingFirst ? r.bing?.position : r.google?.position)}
              </td>
              <td className="px-4 py-2 text-right tabular-nums">
                {bingFirst ? pos(r.google?.position) : r.bing ? pos(r.bing.position) : "Not shown"}
              </td>
              <td className="px-4 py-2 text-right tabular-nums">
                {fmtNum(bingFirst ? (r.google?.impressions ?? 0) : (r.google?.clicks ?? 0))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BingCompare({
  compare,
  owner,
  canSubmit,
  onSubmitted,
}: {
  compare: NonNullable<BingState["compare"]>;
  owner: boolean;
  canSubmit: boolean;
  onSubmitted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const waiting = compare.missing.filter((m) => !m.submittedAt).length;
  const batch = Math.min(waiting, 10);
  const submit = async () => {
    setBusy(true);
    setResult(null);
    const r = await submitToBing().catch(() => ({
      ok: false as const,
      error: "Bing did not accept the pages just now. Try again later.",
    }));
    setBusy(false);
    setResult(
      r.ok
        ? {
            ok: true,
            text: r.sent
              ? `${fmtNum(r.sent)} page${r.sent === 1 ? "" : "s"} sent to Bing. Bing usually crawls submitted pages within a few days.`
              : "Every page on this list has already been sent.",
          }
        : { ok: false, text: r.error },
    );
    onSubmitted();
  };
  const none =
    !compare.betterOnBing.length && !compare.betterOnGoogle.length && !compare.missing.length;
  return (
    <div className="mt-10 border-t border-foreground/10 pt-8">
      <p className={label}>Google and Bing compared</p>
      <h3 className="mt-3 font-display text-2xl font-medium">Where the two engines disagree</h3>
      <p className="mt-3 text-lg leading-8 text-muted-foreground">
        The last four weeks on each engine. When one ranks a page well and the other does not, the
        page already answers the search, and the gap usually has a specific fix.
      </p>
      {none && (
        <Callout kind="note" className="mt-6">
          Nothing to fix here: your searches rank in similar places on both engines.
        </Callout>
      )}
      {compare.betterOnBing.length > 0 && (
        <>
          <h4 className="mt-8 text-lg font-semibold">Ranks on Bing, not yet on Google</h4>
          <p className="mt-1 text-base text-muted-foreground">
            Bing puts these in its top five; Google has them on page two or lower, where few people
            look. Check the title uses the search&rsquo;s own words, and link to the page from your
            related pages.
          </p>
          <SplitTable rows={compare.betterOnBing} first="bing" />
        </>
      )}
      {compare.betterOnGoogle.length > 0 && (
        <>
          <h4 className="mt-8 text-lg font-semibold">Ranks on Google, not on Bing</h4>
          <p className="mt-1 text-base text-muted-foreground">
            Google puts these in its top five; Bing shows them but ranks them tenth or lower. Make
            sure the title and headings say what people search, and that Bing has the latest version
            of the page. Searches Bing does not report at all are left out, because far fewer people
            search on Bing.
          </p>
          <SplitTable rows={compare.betterOnGoogle} first="google" />
        </>
      )}
      {compare.missing.length > 0 && (
        <>
          <h4 className="mt-8 text-lg font-semibold">Pages Bing has not shown</h4>
          <p className="mt-1 text-base text-muted-foreground">
            These earn clicks on Google, but Bing has not shown them once in{" "}
            {compare.weeks >= 12 ? "twelve weeks" : "the weeks it reports"}. Bing may not have them
            in its index, which can also keep them out of AI assistants that search through Bing.
          </p>
          <ul className="mt-4 divide-y divide-foreground/10 border border-foreground/15">
            {compare.missing.map((m) => (
              <li
                key={m.url}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-sm"
              >
                <a
                  href={m.url}
                  target="_blank"
                  rel="noreferrer"
                  className="break-all hover:text-brand-orange"
                >
                  {pathOf(m.url)}
                </a>
                <span className="shrink-0 text-muted-foreground">
                  {fmtNum(m.clicks)} Google clicks
                  {m.submittedAt ? `, sent to Bing ${localDate(m.submittedAt)}` : ""}
                </span>
              </li>
            ))}
          </ul>
          {owner &&
            (canSubmit ? (
              batch > 0 && (
                <button
                  type="button"
                  onClick={() => void submit()}
                  disabled={busy}
                  className={`mt-4 ${primary}`}
                >
                  {busy && <Loader2 size={15} className="animate-spin" />}
                  Send {fmtNum(batch)} page{batch === 1 ? "" : "s"} to Bing
                </button>
              )
            ) : (
              <div className="mt-4">
                <a href="/app/auth/bing?submit=1" className={primary}>
                  Allow ForgeXD to send pages to Bing
                </a>
                <p className="mt-2 text-sm text-muted-foreground">
                  Bing asks you to approve this once. ForgeXD only sends pages from this list, and
                  only when you click.
                </p>
              </div>
            ))}
          {result &&
            (result.ok ? (
              <Callout kind="note" className="mt-4">
                {result.text}
              </Callout>
            ) : (
              <ErrorMessage>{result.text}</ErrorMessage>
            ))}
        </>
      )}
    </div>
  );
}
