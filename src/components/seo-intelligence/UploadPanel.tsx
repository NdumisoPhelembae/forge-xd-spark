import { useRouter } from "@tanstack/react-router";
import { FileUp, Loader2, Upload } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { uploadGapReport } from "../../lib/gap-report";
import {
  ExportError,
  monthsFromFilters,
  parseQueriesCsv,
  type QueryRow,
} from "../../lib/visibility-gap";
import { PERIODS } from "../../lib/gap-format";
import { isZip, readZip } from "../../lib/zip-read";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

async function readExport(file: File): Promise<{ rows: QueryRow[]; months: number | null }> {
  if (file.size > MAX_FILE_BYTES)
    throw new ExportError("That file is too large. The limit is 10 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isZip(bytes))
    return { rows: parseQueriesCsv(new TextDecoder().decode(bytes)), months: null };
  if (typeof DecompressionStream === "undefined") {
    throw new ExportError("Your browser cannot open zip files. Unzip it and upload Queries.csv.");
  }
  // Skip the hidden copies macOS adds when it zips a folder.
  const entries = readZip(bytes).filter(
    (e) => !e.name.startsWith("__MACOSX/") && !/(^|\/)\._/.test(e.name),
  );
  const queries = entries.find(
    (e) => /quer/i.test(e.name) && e.name.toLowerCase().endsWith(".csv"),
  );
  const filters = entries.find((e) => /filter/i.test(e.name));
  let rows: QueryRow[] | null = null;
  if (queries) rows = parseQueriesCsv(await queries.read());
  else {
    // Localised exports may name the file differently: try each CSV.
    for (const entry of entries.filter((e) => e.name.toLowerCase().endsWith(".csv"))) {
      try {
        rows = parseQueriesCsv(await entry.read());
        break;
      } catch {
        /* try the next file */
      }
    }
  }
  if (!rows) {
    throw new ExportError(
      "We could not open Queries.csv inside that zip file. Double click the zip to unzip it, then upload Queries.csv from the folder.",
    );
  }
  return { rows, months: filters ? monthsFromFilters(await filters.read()) : null };
}

export function UploadPanel({
  siteUrl,
  brandTerms,
  cpc,
  onCancel,
}: {
  siteUrl?: string;
  brandTerms?: string;
  cpc?: number;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [months, setMonths] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    if (!file) {
      setError("Choose your Search Console export first.");
      return;
    }
    setBusy(true);
    try {
      const parsed = await readExport(file);
      const result = await uploadGapReport({
        data: {
          siteUrl: String(form.get("siteUrl") ?? ""),
          rows: parsed.rows,
          settings: {
            brandTerms: String(form.get("brandTerms") ?? ""),
            cpc: Number(form.get("cpc") || 0),
            months: parsed.months ?? months,
          },
        },
      });
      if (!result.ok) setError(result.error);
      else {
        await router.invalidate();
        onCancel?.();
      }
    } catch (err) {
      setError(
        err instanceof ExportError
          ? err.message
          : "We could not read that file. Upload Queries.csv or the zip from Search Console.",
      );
    } finally {
      setBusy(false);
    }
  }

  const field =
    "mt-2 w-full border border-foreground/20 bg-background px-4 py-3 text-base outline-none focus:border-brand-orange";

  return (
    <form onSubmit={submit} className="mt-8 space-y-6" noValidate>
      <div>
        <label htmlFor={`${id}-site`} className="text-sm font-semibold">
          Website
        </label>
        <input
          id={`${id}-site`}
          name="siteUrl"
          required
          defaultValue={siteUrl}
          placeholder="example.com"
          autoComplete="url"
          className={field}
        />
      </div>

      <div>
        <label htmlFor={`${id}-file`} className="text-sm font-semibold">
          Search Console export
        </label>
        <label
          htmlFor={`${id}-file`}
          className="mt-2 flex cursor-pointer items-center gap-4 border border-dashed border-foreground/30 bg-background px-5 py-5 transition-colors hover:border-brand-orange"
        >
          <FileUp size={22} className="shrink-0 text-brand-orange" />
          <span className="text-base">
            {file ? file.name : "Choose the zip file, or Queries.csv from inside it"}
          </span>
        </label>
        <input
          id={`${id}-file`}
          type="file"
          accept=".csv,.zip,text/csv,application/zip"
          className="sr-only"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-period`} className="text-sm font-semibold">
            Date range of the export
          </label>
          <select
            id={`${id}-period`}
            value={months}
            onChange={(e) => setMonths(Number(e.target.value))}
            className={field}
          >
            {PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <p className="mt-2 text-sm text-muted-foreground">Read from the zip when it is there.</p>
        </div>
        <div>
          <label htmlFor={`${id}-cpc`} className="text-sm font-semibold">
            Average cost per click in USD (optional)
          </label>
          <input
            id={`${id}-cpc`}
            name="cpc"
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            defaultValue={cpc || ""}
            placeholder="1.50"
            className={field}
          />
          <p className="mt-2 text-sm text-muted-foreground">
            Your typical Google Ads CPC across these keywords. Used to show missed clicks as ad
            spend.
          </p>
        </div>
      </div>

      <div>
        <label htmlFor={`${id}-brand`} className="text-sm font-semibold">
          Brand names (optional)
        </label>
        <input
          id={`${id}-brand`}
          name="brandTerms"
          defaultValue={brandTerms}
          placeholder="Your business name, product names, separated by commas"
          className={field}
        />
        <p className="mt-2 text-sm text-muted-foreground">
          Searches for your brand are reported on their own, so they do not hide the real gaps. Your
          domain name is added for you.
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="border-l-2 border-brand-orange bg-background px-4 py-3 text-base"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-3 bg-brand-orange px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-ember disabled:opacity-60"
        >
          {busy ? <Loader2 size={17} className="animate-spin" /> : <Upload size={17} />}
          {busy ? "Building your report" : "Build my report"}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
        )}
      </div>
      <p className="text-sm leading-6 text-muted-foreground">
        Your file is read in your browser. Only the query rows are saved, and the Free plan keeps
        your latest report only.
      </p>
    </form>
  );
}
