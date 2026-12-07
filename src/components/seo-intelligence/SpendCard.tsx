// Owner only (hidden for everyone else): paid data and AI spend this month and
// last, with paid data split by feature across every account.
import { useEffect, useState } from "react";
import { getSpendView, type SpendView } from "../../lib/spend-api";
import { monthName } from "../../lib/report-period";

const FEATURE: Record<string, string> = {
  serp: "Google results (rankings, competitors)",
  volume: "Search volumes",
  competitors: "Competitor discovery",
  ranked: "Keyword ideas",
  intents: "Search intent (cannibalisation)",
  backlinks: "Backlinks",
  content: "Mentions and tone",
  reviews: "Reviews",
  ai_answers: "AI answers",
  ai_known: "What AI knows about you",
  ai_mentions: "AI mentions",
};

const usd = (n: number) => `$${n < 10 ? n.toFixed(2) : n.toFixed(0)}`;

export function SpendCard() {
  const [view, setView] = useState<SpendView | null>(null);
  useEffect(() => {
    getSpendView()
      .then(setView)
      .catch(() => setView(null));
  }, []);
  if (!view) return null;
  return (
    <section className="mt-8 border border-foreground/15 bg-card p-6 md:p-10">
      <p className="text-xs font-bold uppercase text-brand-orange">Owner only</p>
      <h2 className="mt-2 font-display text-2xl font-medium">What paid data and AI cost</h2>
      <p className="mt-2 max-w-3xl text-base leading-7 text-muted-foreground">
        Across every account. Only you see this.
      </p>
      <div className="mt-6 grid gap-6 md:grid-cols-2">
        {view.months.map((m) => (
          <div key={m.month} className="border border-foreground/15 bg-background p-4">
            <p className="font-semibold">{monthName(m.month)}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Paid data {usd(m.dataTotal)} · AI {usd(m.ai)}
            </p>
            {m.data.length ? (
              <table className="mt-3 w-full text-sm">
                <tbody>
                  {m.data.map((r) => (
                    <tr key={r.feature} className="border-t border-foreground/10">
                      <td className="py-1.5 pr-2">{FEATURE[r.feature] ?? r.feature}</td>
                      <td className="py-1.5 text-right tabular-nums">{usd(r.cost)}</td>
                      <td className="py-1.5 pl-3 text-right text-muted-foreground tabular-nums">
                        {r.accounts} acc.
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                No paid data recorded by feature yet. It starts from 7 December 2026.
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
