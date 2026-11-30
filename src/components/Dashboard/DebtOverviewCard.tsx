import { CalendarClock, ChevronRight, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { cn } from "../../lib/utils";
import { ledgerErrorMessage } from "../../services/ledgerService";
import { LoansService, type LoanOverview, type LoanOverviewItem } from "../../services/loansService";
import { money, today } from "../../utils/civilDate";
import { Button } from "../ui/button";

function shortDate(value: string) {
  return `${value.slice(8, 10)}/${value.slice(5, 7)}`;
}

function personName(item: LoanOverviewItem) {
  return item.counterpartyName ?? item.title;
}

function itemAmount(item: LoanOverviewItem) {
  return item.nextAmount != null && item.nextAmount > 0 ? item.nextAmount : item.remainingAmount;
}

export function DebtOverviewCard({ year, month }: { year: number; month: number }) {
  const { user } = useAuth();
  const userId = user?.id;
  const [overview, setOverview] = useState<LoanOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setOverview(null);
    setError(null);
    if (!userId) return;
    void LoansService.getOverview(year, month).then(({ data }) => {
      if (active) setOverview(data);
    }).catch(err => {
      if (active) setError(ledgerErrorMessage(err, "No se han podido cargar tus deudas y cobros."));
    });
    return () => { active = false; };
  }, [year, month, userId, reload]);

  const todayDate = today();
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}`;
  const items = (overview?.items ?? [])
    .filter(item => item.nextDate?.startsWith(monthPrefix))
    .sort((a, b) => a.nextDate!.localeCompare(b.nextDate!));

  return (
    <section className="h-full space-y-4 rounded-xl border bg-card p-5" aria-label="Deudas y cobros">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><CalendarClock className="h-4 w-4" /> Deudas y cobros del mes</h2>
        <Button asChild size="sm" variant="ghost"><Link to="/loans">Ver todo <ChevronRight className="h-4 w-4" /></Link></Button>
      </div>
      {error ? (
        <div role="alert" className="space-y-2 text-sm text-negative">
          <p>{error}</p>
          <Button size="sm" variant="outline" onClick={() => setReload(value => value + 1)}>Reintentar deudas</Button>
        </div>
      ) : !overview ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando deudas y cobros…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Este mes no debes nada ni te deben nada.</p>
      ) : (
        <ul className="divide-y">
          {items.map(item => <DebtRow key={`${item.source}:${item.id}`} item={item} overdue={item.nextDate! < todayDate} />)}
        </ul>
      )}
    </section>
  );
}

function DebtRow({ item, overdue }: { item: LoanOverviewItem; overdue: boolean }) {
  const incoming = item.direction === "in";
  const name = personName(item);
  return (
    <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <div className="min-w-0">
        <p className="truncate font-medium" title={name}>{name}</p>
        <p className={cn("text-xs", overdue ? "font-medium text-negative" : "text-muted-foreground")}>
          {incoming ? "Te debe" : "Le debes"} · {overdue ? "vencido el " : ""}{shortDate(item.nextDate!)}
        </p>
      </div>
      <span className={cn("shrink-0 font-semibold tabular-nums", incoming ? "text-positive" : "text-negative")}>
        {incoming ? "+" : "−"}{money(itemAmount(item))}
      </span>
    </li>
  );
}
