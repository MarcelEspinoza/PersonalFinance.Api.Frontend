import { Loader2, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { cn } from "../../lib/utils";
import { LedgerService, ledgerErrorMessage } from "../../services/ledgerService";
import { ConceptNature, EntryDirection, EntryStatus, type MonthlyConcept, type MonthlySummary } from "../../types/ledger";
import { money } from "../../utils/civilDate";
import { Button } from "../ui/button";

interface BudgetLine {
  conceptId: string;
  name: string;
  limit: number;
  spent: number;
  remaining: number;
}

interface UnlimitedLine {
  conceptId: string;
  name: string;
  spent: number;
}

const warningRatio = 0.8;
const everydayPrefixes = ["Supermercado", "Ocio", "Restaurantes", "Mascotas"];
const combinedPrefixes = ["Ocio", "Restaurantes"];

function combineOcioAndRestaurants(lines: BudgetLine[]): BudgetLine[] {
  const parts = lines.filter(line => combinedPrefixes.some(prefix => line.name.startsWith(prefix)));
  if (parts.length < 2) return lines;
  const limit = parts.reduce((sum, line) => sum + line.limit, 0);
  const spent = parts.reduce((sum, line) => sum + line.spent, 0);
  const combined: BudgetLine = {
    conceptId: parts.map(line => line.conceptId).join("+"),
    name: "Ocio + restaurantes",
    limit,
    spent,
    remaining: Math.max(0, limit - spent),
  };
  const firstIndex = lines.indexOf(parts[0]);
  const rest = lines.filter(line => !parts.includes(line));
  rest.splice(Math.min(firstIndex, rest.length), 0, combined);
  return rest;
}

function conceptSpent(concept: MonthlyConcept) {
  return concept.entries
    .filter(entry => entry.direction === EntryDirection.Out && entry.status !== EntryStatus.Skipped)
    .reduce((total, entry) => total + (entry.status === EntryStatus.Paid
      ? entry.actualAmount ?? entry.forecastAmount
      : entry.forecastAmount), 0);
}

function buildBudgets(summary: MonthlySummary) {
  const reserves = new Map((summary.forecast?.reserveItems ?? [])
    .filter(item => !item.isIncome)
    .map(item => [item.conceptId, item]));
  const limited: BudgetLine[] = [];
  const unlimited: UnlimitedLine[] = [];
  const seen = new Set<string>();
  for (const concept of summary.expenseGroups.flatMap(group => group.concepts)) {
    if (concept.nature !== ConceptNature.Variable) continue;
    seen.add(concept.conceptId);
    const reserve = reserves.get(concept.conceptId);
    const limit = reserve?.limit ?? concept.budgetLimit ?? null;
    const spent = reserve ? reserve.used : conceptSpent(concept);
    if (limit != null && limit > 0) {
      limited.push({ conceptId: concept.conceptId, name: concept.name, limit, spent, remaining: Math.max(0, limit - spent) });
    } else if (spent > 0) {
      unlimited.push({ conceptId: concept.conceptId, name: concept.name, spent });
    }
  }
  for (const reserve of reserves.values()) {
    if (seen.has(reserve.conceptId) || reserve.limit <= 0) continue;
    limited.push({
      conceptId: reserve.conceptId, name: reserve.conceptName, limit: reserve.limit,
      spent: reserve.used, remaining: Math.max(0, reserve.limit - reserve.used),
    });
  }
  limited.sort((a, b) => b.remaining - a.remaining || (a.limit - a.spent) - (b.limit - b.spent));
  unlimited.sort((a, b) => b.spent - a.spent);
  return { limited, unlimited };
}

export function MonthBudgetsCard({ year, month }: { year: number; month: number }) {
  const { user } = useAuth();
  const userId = user?.id;
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setSummary(null);
    setError(null);
    if (!userId) return;
    void LedgerService.getMonth(year, month).then(data => {
      if (active) setSummary(data);
    }).catch(err => {
      if (active) setError(ledgerErrorMessage(err, "No se pudieron cargar tus presupuestos del mes."));
    });
    return () => { active = false; };
  }, [year, month, userId, reload]);

  const budgets = summary ? buildBudgets(summary) : null;

  if (error) {
    return (
      <section role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 text-sm text-negative" aria-label="Te queda este mes">
        <span>{error}</span>
        <Button size="sm" variant="outline" onClick={() => setReload(value => value + 1)}>Reintentar</Button>
      </section>
    );
  }
  if (!budgets) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando lo que te queda…</p>
    );
  }
  if (budgets.limited.length === 0) return null;
  const everyday = combineOcioAndRestaurants(budgets.limited.filter(line => everydayPrefixes.some(prefix => line.name.startsWith(prefix))));
  if (everyday.length === 0) return null;

  return (
    <section className="space-y-2" aria-label="Te queda este mes">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><Wallet className="h-4 w-4" /> Te queda este mes</h2>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {everyday.map(line => <BudgetTile key={line.conceptId} line={line} />)}
      </ul>
    </section>
  );
}

function shortName(name: string) {
  return name.split(" y ")[0];
}

function BudgetTile({ line }: { line: BudgetLine }) {
  const ratio = line.limit > 0 ? line.spent / line.limit : 0;
  const over = line.spent > line.limit;
  const tone = over ? "negative" : ratio > warningRatio ? "warning" : "positive";
  return (
    <li
      className="space-y-1 rounded-lg border bg-card p-3"
      title={`${line.name}: gastado ${money(line.spent)} de ${money(line.limit)}`}
    >
      <p className="truncate text-xs text-muted-foreground">{shortName(line.name)}</p>
      <p className={cn("text-lg font-semibold tabular-nums", tone === "negative" ? "text-negative" : tone === "warning" ? "text-warning" : "text-positive")}>
        {over ? `-${money(line.spent - line.limit)}` : money(line.remaining)}
      </p>
      <div className="h-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full", tone === "negative" ? "bg-negative" : tone === "warning" ? "bg-warning" : "bg-positive")}
          style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }}
        />
      </div>
    </li>
  );
}
