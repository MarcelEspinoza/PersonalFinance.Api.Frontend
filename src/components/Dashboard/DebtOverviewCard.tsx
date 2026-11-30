import { ArrowDownLeft, ArrowUpRight, CalendarClock, ChevronRight, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { cn } from "../../lib/utils";
import { ledgerErrorMessage } from "../../services/ledgerService";
import { LoansService, type LoanOverview, type LoanOverviewItem } from "../../services/loansService";
import { money, today } from "../../utils/civilDate";
import { Button } from "../ui/button";

function fullDate(value: string) {
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

function byNextDate(a: LoanOverviewItem, b: LoanOverviewItem) {
  if (!a.nextDate || !b.nextDate) return a.nextDate ? -1 : b.nextDate ? 1 : a.title.localeCompare(b.title);
  return a.nextDate.localeCompare(b.nextDate) || a.title.localeCompare(b.title);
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

  const items = overview ? [...overview.items].sort(byNextDate) : [];
  const todayDate = today();

  return (
    <section className="space-y-4 rounded-xl border bg-card p-5" aria-label="Deudas y cobros">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><CalendarClock className="h-4 w-4" /> Deudas y cobros</h2>
        <Button asChild size="sm" variant="ghost"><Link to="/loans">Ver detalle <ChevronRight className="h-4 w-4" /></Link></Button>
      </div>
      {error ? (
        <div role="alert" className="space-y-2 text-sm text-negative">
          <p>{error}</p>
          <Button size="sm" variant="outline" onClick={() => setReload(value => value + 1)}>Reintentar deudas</Button>
        </div>
      ) : !overview ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando deudas y cobros…</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div><p className="text-xs text-muted-foreground">Pendiente por pagar</p><p className="mt-1 text-xl font-semibold text-negative">{money(overview.payable)}</p></div>
            <div><p className="text-xs text-muted-foreground">Pagos con fecha este mes</p><p className="mt-1 text-xl font-semibold">{money(overview.dueThisMonth)}</p></div>
            <div><p className="text-xs text-muted-foreground">Pendiente por cobrar</p><p className="mt-1 text-xl font-semibold text-positive">{money(overview.receivable)}</p></div>
          </div>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tienes deudas ni cobros pendientes. ¡Todo al día!</p>
          ) : (
            <ul className="divide-y border-t">
              {items.map(item => <DebtRow key={`${item.source}:${item.id}`} item={item} todayDate={todayDate} />)}
            </ul>
          )}
          {overview.payable > 0 && (
            <p className="text-sm">
              Último pago activo previsto: <strong>{overview.lastPaymentDate ? fullDate(overview.lastPaymentDate) : "Fecha por definir"}</strong>
            </p>
          )}
          {overview.incompleteSchedules > 0 && (
            <p className="text-xs text-muted-foreground">Hay {overview.incompleteSchedules} pagos sin calendario completo o con fechas vencidas. La fecha final no se puede asegurar.</p>
          )}
          {overview.archivedLoans > 0 && (
            <p className="text-xs text-muted-foreground">{overview.archivedLoans} préstamos archivados quedan fuera de este seguimiento; no se han marcado como pagados.</p>
          )}
        </>
      )}
    </section>
  );
}

function DebtRow({ item, todayDate }: { item: LoanOverviewItem; todayDate: string }) {
  const incoming = item.direction === "in";
  const total = item.totalAmount ?? item.remainingAmount;
  const paid = item.paidAmount ?? Math.max(0, total - item.remainingAmount);
  const ratio = total > 0 ? Math.min(1, Math.max(0, paid / total)) : 0;
  const overdue = !!item.nextDate && item.nextDate < todayDate;
  const name = item.counterpartyName ?? item.title;
  return (
    <li className="space-y-2 py-3 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <span className={cn("mt-0.5 rounded-full p-1", incoming ? "bg-positive-soft text-positive" : "bg-negative-soft text-negative")}>
            {incoming ? <ArrowDownLeft className="h-3.5 w-3.5" /> : <ArrowUpRight className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium" title={name}>
              {name}
              {item.counterpartyName && <span className="text-muted-foreground"> · {item.title}</span>}
            </p>
            <p className="text-xs text-muted-foreground">
              <span className={incoming ? "text-positive" : "text-negative"}>{incoming ? "Me deben" : "Debo"}</span>
              {" · "}
              {item.nextDate ? (
                <span className={cn(overdue && "font-medium text-negative")}>
                  {overdue ? "Vencido el" : incoming ? "Próximo cobro" : "Próximo pago"} {fullDate(item.nextDate)}
                  {item.nextAmount != null && item.nextAmount > 0 && ` · ${money(item.nextAmount)}`}
                </span>
              ) : (
                <span>Sin fecha prevista</span>
              )}
            </p>
          </div>
        </div>
        <div className="flex gap-4 text-right text-sm">
          <div><p className="text-xs text-muted-foreground">Total</p><p className="font-semibold tabular-nums">{money(total)}</p></div>
          <div><p className="text-xs text-muted-foreground">{incoming ? "Cobrado" : "Pagado"}</p><p className="font-semibold tabular-nums">{money(paid)}</p></div>
          <div><p className="text-xs text-muted-foreground">Pendiente</p><p className={cn("font-semibold tabular-nums", incoming ? "text-positive" : "text-negative")}>{money(item.remainingAmount)}</p></div>
        </div>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={`${name}: ${Math.round(ratio * 100)} % ${incoming ? "cobrado" : "pagado"}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
      >
        <div className={cn("h-full rounded-full", incoming ? "bg-positive" : "bg-primary")} style={{ width: `${ratio * 100}%` }} />
      </div>
    </li>
  );
}