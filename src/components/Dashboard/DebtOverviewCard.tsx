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
  return item.counterpartyName ?? item.title.split(" - ")[0];
}

function itemDetail(item: LoanOverviewItem) {
  const text = item.counterpartyName ? item.title : item.title.split(" - ").slice(1).join(" - ");
  if (!text) return null;
  const lower = text.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function itemAmount(item: LoanOverviewItem) {
  return item.nextAmount != null && item.nextAmount > 0 ? item.nextAmount : item.remainingAmount;
}

function daysBetween(from: string, to: string) {
  const start = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const end = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((end - start) / 86_400_000);
}

function whenLabel(days: number) {
  if (days < 0) return days === -1 ? "Venció ayer" : `Venció hace ${-days} días`;
  if (days === 0) return "Hoy";
  if (days === 1) return "Mañana";
  return `En ${days} días`;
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
  const incomingTotal = items.filter(item => item.direction === "in").reduce((sum, item) => sum + itemAmount(item), 0);
  const outgoingTotal = items.filter(item => item.direction !== "in").reduce((sum, item) => sum + itemAmount(item), 0);
  const net = incomingTotal - outgoingTotal;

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
        <p className="rounded-lg bg-muted/40 p-4 text-center text-sm text-muted-foreground">Este mes no debes nada ni te deben nada.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-positive-soft px-2 py-2">
              <p className="text-[11px] text-muted-foreground">Cobras</p>
              <p className="font-semibold tabular-nums text-positive">{money(incomingTotal)}</p>
            </div>
            <div className="rounded-lg bg-negative-soft px-2 py-2">
              <p className="text-[11px] text-muted-foreground">Pagas</p>
              <p className="font-semibold tabular-nums text-negative">{money(outgoingTotal)}</p>
            </div>
            <div className="rounded-lg bg-muted/50 px-2 py-2">
              <p className="text-[11px] text-muted-foreground">Neto</p>
              <p className={cn("font-semibold tabular-nums", net >= 0 ? "text-positive" : "text-negative")}>{net >= 0 ? "+" : "−"}{money(Math.abs(net))}</p>
            </div>
          </div>
          <ul className="divide-y">
            {items.map(item => <DebtRow key={`${item.source}:${item.id}`} item={item} days={daysBetween(todayDate, item.nextDate!)} />)}
          </ul>
        </>
      )}
    </section>
  );
}

function DebtRow({ item, days }: { item: LoanOverviewItem; days: number }) {
  const incoming = item.direction === "in";
  const name = personName(item);
  const detail = itemDetail(item);
  return (
    <li className="flex items-center gap-3 py-2.5 text-sm">
      <span
        className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold", incoming ? "bg-positive-soft text-positive" : "bg-negative-soft text-negative")}
        aria-hidden="true"
      >
        {name.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium" title={name}>
          {name} <span className={cn("text-xs font-normal", incoming ? "text-positive" : "text-negative")}>· {incoming ? "te debe" : "le debes"}</span>
        </p>
        <p className="truncate text-xs text-muted-foreground" title={detail ?? undefined}>
          {shortDate(item.nextDate!)} · <span className={cn(days < 0 && "font-medium text-negative")}>{whenLabel(days)}</span>
          {detail && <> · {detail}</>}
        </p>
      </div>
      <span className={cn("shrink-0 font-semibold tabular-nums", incoming ? "text-positive" : "text-negative")}>
        {incoming ? "+" : "−"}{money(itemAmount(item))}
      </span>
    </li>
  );
}
