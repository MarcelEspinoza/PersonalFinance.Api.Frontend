import { useEffect, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { LedgerService } from "../../services/ledgerService";
import { EntryDirection, EntryStatus, type MonthlySummary } from "../../types/ledger";
import { money, nextMonth, shortDate, today } from "../../utils/civilDate";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../ui/dialog";

interface SavingsMove {
  id: string;
  date: string;
  description: string;
  amount: number;
}

const firstSavingsMonth = { year: 2026, month: 12 };
const savingsConceptPrefix = "ahorro";

function monthsToRead() {
  const [year, month] = today().split("-").map(Number);
  const last = nextMonth(year, month);
  const months: { year: number; month: number }[] = [];
  let current = firstSavingsMonth;
  while (current.year < last.year || (current.year === last.year && current.month <= last.month)) {
    months.push(current);
    current = nextMonth(current.year, current.month);
  }
  return months;
}

function savingsMoves(summary: MonthlySummary): SavingsMove[] {
  return [...summary.expenseGroups, ...summary.incomeGroups]
    .flatMap(group => group.concepts)
    .filter(concept => concept.name.toLowerCase().startsWith(savingsConceptPrefix))
    .flatMap(concept => concept.entries)
    .filter(entry => entry.status === EntryStatus.Paid)
    .map(entry => {
      const amount = entry.actualAmount ?? entry.forecastAmount;
      return {
        id: entry.id,
        date: entry.valueDate ?? entry.dueDate,
        description: entry.description ?? "",
        amount: entry.direction === EntryDirection.Out ? amount : -amount,
      };
    });
}

function signedMoney(amount: number) {
  return amount < 0 ? `-${money(-amount)}` : `+${money(amount)}`;
}

export function SavingsTile() {
  const { user } = useAuth();
  const userId = user?.id;
  const [moves, setMoves] = useState<SavingsMove[] | null>(null);
  useEffect(() => {
    let active = true;
    if (!userId) return;
    void Promise.all(monthsToRead().map(({ year, month }) => LedgerService.getMonth(year, month).catch(() => null)))
      .then(summaries => {
        if (!active) return;
        const all = summaries.flatMap(summary => (summary ? savingsMoves(summary) : []));
        const unique = [...new Map(all.map(move => [move.id, move])).values()];
        setMoves(unique.sort((a, b) => b.date.localeCompare(a.date)));
      });
    return () => { active = false; };
  }, [userId]);

  if (!moves) return null;
  const total = moves.reduce((sum, move) => sum + move.amount, 0);
  const saved = moves.filter(move => move.amount > 0).reduce((sum, move) => sum + move.amount, 0);

  return (
    <li>
      <Dialog>
        <DialogTrigger asChild>
          <button type="button" className="w-full rounded-lg bg-muted/50 px-3 py-2 text-left hover:bg-muted">
            <p className="flex items-center justify-between gap-1 text-xs text-muted-foreground">
              <span className="truncate">Mi ahorro</span>
              <span className="shrink-0">Ver historial</span>
            </p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums text-positive">{money(total)}</p>
          </button>
        </DialogTrigger>
        <DialogContent className="flex max-h-[90vh] max-w-lg flex-col">
          <DialogHeader>
            <DialogTitle>Mi ahorro: {money(total)}</DialogTitle>
            <DialogDescription>Apartado {money(saved)} · recuperado {money(saved - total)}</DialogDescription>
          </DialogHeader>
          {moves.length > 0 && (
            <ul className="divide-y overflow-y-auto text-sm">
              {moves.map(move => (
                <li key={move.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate text-muted-foreground">{shortDate(move.date)} · {move.description}</span>
                  <span className={move.amount < 0 ? "tabular-nums text-negative" : "tabular-nums text-positive"}>
                    {signedMoney(move.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-1 text-xs text-muted-foreground">
            <p>Para apartar: al importar, ponle a la retirada la categoría «Ahorro e inversión».</p>
            <p>Para devolverlo a tu cuenta: ponle al ingreso la categoría «Ahorro recuperado» (créala en Ingresos la primera vez).</p>
          </div>
        </DialogContent>
      </Dialog>
    </li>
  );
}
