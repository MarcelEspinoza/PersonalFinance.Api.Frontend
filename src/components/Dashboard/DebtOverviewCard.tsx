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

const upcomingMonths = 6;

function shortDate(value: string) {
  return `${value.slice(8, 10)}/${value.slice(5, 7)}`;
}

function monthsAhead(value: string, months: number) {
  const date = new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1 + months, Number(value.slice(8, 10)));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

interface UpcomingGroup {
  key: string;
  name: string;
  incoming: boolean;
  nextDate: string;
  nextAmount: number;
  total: number;
  count: number;
}

function groupName(item: LoanOverviewItem) {
  if (item.counterpartyName) return item.counterpartyName;
  const [person] = item.title.split(" - ");
  return item.title.includes("(efectivo)") ? `${person} (efectivo)` : item.title;
}

function groupUpcoming(items: LoanOverviewItem[]): UpcomingGroup[] {
  const groups = new Map<string, UpcomingGroup>();
  for (const item of items) {
    const name = groupName(item);
    const incoming = item.direction === "in";
    const amount = item.nextAmount != null && item.nextAmount > 0 ? item.nextAmount : item.remainingAmount;
    const key = `${incoming ? "in" : "out"}:${name}`;
    const group = groups.get(key);
    if (group) {
      group.total += amount;
      group.count += 1;
    } else {
      groups.set(key, { key, name, incoming, nextDate: item.nextDate!, nextAmount: amount, total: amount, count: 1 });
    }
  }
  return [...groups.values()];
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

  const todayDate = today();
  const horizon = monthsAhead(todayDate, upcomingMonths);
  const allItems = overview ? [...overview.items].sort(byNextDate) : [];
  const items = groupUpcoming(allItems.filter(item => !!item.nextDate && item.nextDate <= horizon));
  const hiddenCount = allItems.filter(item => !item.nextDate || item.nextDate > horizon).length;

  return (
    <section className="h-full space-y-4 rounded-xl border bg-card p-5" aria-label="Deudas y cobros">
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
          {allItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tienes deudas ni cobros pendientes. ¡Todo al día!</p>
          ) : (
            <div className="space-y-2 border-t pt-3">
              <h3 className="text-xs font-medium text-muted-foreground">Próximos {upcomingMonths} meses</h3>
              {items.length === 0 ? (
                <p className="text-sm text-muted-foreground">No tienes pagos ni cobros en los próximos {upcomingMonths} meses.</p>
              ) : (
                <ul className="divide-y">
                  {items.map(group => <DebtRow key={group.key} group={group} todayDate={todayDate} />)}
                </ul>
              )}
              {hiddenCount > 0 && (
                <Link to="/loans" className="block text-xs text-muted-foreground hover:underline">
                  {hiddenCount === 1 ? "1 más" : `${hiddenCount} más`} sin fecha o más adelante · Ver todas
                </Link>
              )}
            </div>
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

function DebtRow({ group, todayDate }: { group: UpcomingGroup; todayDate: string }) {
  const { incoming, name } = group;
  const overdue = group.nextDate < todayDate;
  return (
    <li className="flex items-center gap-3 py-2 text-sm">
      <span className={cn("shrink-0 rounded-full p-1", incoming ? "bg-positive-soft text-positive" : "bg-negative-soft text-negative")} aria-label={incoming ? "Me deben" : "Debo"}>
        {incoming ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium" title={name}>{name}</p>
        <p className={cn("text-xs", overdue ? "font-medium text-negative" : "text-muted-foreground")}>
          {overdue ? "Vencido el" : incoming ? "Próximo cobro" : "Próximo pago"} {shortDate(group.nextDate)} · {money(group.nextAmount)}
          {group.count > 1 && <span className="text-muted-foreground"> · {group.count} {incoming ? "cobros" : "pagos"}</span>}
        </p>
      </div>
      <span className={cn("shrink-0 font-semibold tabular-nums", incoming ? "text-positive" : "text-negative")}>{money(group.total)}</span>
    </li>
  );
}
