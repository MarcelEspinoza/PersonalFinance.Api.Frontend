import { ChevronRight, Loader2, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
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
  const totalRemaining = budgets?.limited.reduce((total, line) => total + line.remaining, 0) ?? 0;

  return (
    <section className="space-y-4 rounded-xl border bg-card p-5" aria-label="¿Cuánto me queda?">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><Wallet className="h-4 w-4" /> ¿Cuánto me queda?</h2>
        <Button asChild size="sm" variant="ghost"><Link to="/monthly">Ver el mes <ChevronRight className="h-4 w-4" /></Link></Button>
      </div>
      {error ? (
        <div role="alert" className="space-y-2 text-sm text-negative">
          <p>{error}</p>
          <Button size="sm" variant="outline" onClick={() => setReload(value => value + 1)}>Reintentar presupuestos</Button>
        </div>
      ) : !budgets ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando presupuestos del mes…</p>
      ) : budgets.limited.length === 0 && budgets.unlimited.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tienes gastos variables con límite este mes. Puedes ponerles un presupuesto desde el plan de gastos.</p>
      ) : (
        <>
          {budgets.limited.length > 0 && (
            <ul className="space-y-3">
              {budgets.limited.map(line => <BudgetRow key={line.conceptId} line={line} />)}
            </ul>
          )}
          {budgets.limited.length > 0 && (
            <div className="flex items-center justify-between border-t pt-3 text-sm">
              <span className="font-medium">Te queda en total</span>
              <span className="text-lg font-semibold tabular-nums text-positive">{money(totalRemaining)}</span>
            </div>
          )}
          {budgets.unlimited.length > 0 && (
            <div className="space-y-1.5 border-t pt-3">
              <p className="text-xs font-medium text-muted-foreground">Otros gastos variables sin límite</p>
              <ul className="space-y-1 text-sm">
                {budgets.unlimited.map(line => (
                  <li key={line.conceptId} className="flex items-center justify-between gap-3">
                    <span className="truncate">{line.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">gastado {money(line.spent)} (sin límite)</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function BudgetRow({ line }: { line: BudgetLine }) {
  const ratio = line.limit > 0 ? line.spent / line.limit : 0;
  const over = line.spent > line.limit;
  const tone = over ? "negative" : ratio > warningRatio ? "warning" : "positive";
  return (
    <li className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
        <span className="min-w-0 truncate font-medium" title={line.name}>{line.name}</span>
        {over ? (
          <span className="shrink-0 font-semibold tabular-nums text-negative">Te pasaste {money(line.spent - line.limit)}</span>
        ) : (
          <span className={cn("shrink-0 font-semibold tabular-nums", tone === "warning" ? "text-warning" : "text-positive")}>
            Quedan {money(line.remaining)}
          </span>
        )}
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={`${line.name}: ${Math.round(ratio * 100)} % del límite usado`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(ratio * 100))}
      >
        <div
          className={cn("h-full rounded-full", tone === "negative" ? "bg-negative" : tone === "warning" ? "bg-warning" : "bg-positive")}
          style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">Gastado {money(line.spent)} de {money(line.limit)}</p>
    </li>
  );
}
