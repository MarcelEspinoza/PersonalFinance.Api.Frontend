import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { money, monthLabel, shortDate } from "../../utils/civilDate";
import { LedgerService, ledgerErrorMessage } from "../../services/ledgerService";
import type { PayrollReview, PayrollReviewItem } from "../../types/ledger";

interface Props {
  boundaryId: string | null;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}

export function PayrollReviewDialog({ boundaryId, onOpenChange, onDone }: Props) {
  const [review, setReview] = useState<PayrollReview | null>(null);
  const [expenses, setExpenses] = useState<Set<string>>(new Set());
  const [forecasts, setForecasts] = useState<Set<string>>(new Set());
  const [closePrevious, setClosePrevious] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!boundaryId) return;
    setReview(null);
    setError(null);
    LedgerService.getPayrollReview(boundaryId)
      .then((data) => {
        setReview(data);
        setExpenses(new Set(data.expensesToMove.filter((item) => item.canMove && !item.sameDayAsPayroll).map((item) => item.id)));
        setForecasts(new Set());
        setClosePrevious(!data.previousClosed);
      })
      .catch((err) => setError(ledgerErrorMessage(err, "No he podido revisar el mes anterior.")));
  }, [boundaryId]);

  const toggle = (set: Set<string>, update: (next: Set<string>) => void, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    update(next);
  };

  const handleSubmit = async () => {
    if (!boundaryId || !review) return;
    setBusy(true);
    setError(null);
    try {
      if (expenses.size > 0) await LedgerService.movePayrollEntries(boundaryId, [...expenses]);
      if (forecasts.size > 0) await LedgerService.movePayrollForecasts(boundaryId, [...forecasts]);
      if (closePrevious && !review.previousClosed)
        await LedgerService.closeMonth(review.previousYear, review.previousMonth);
      onDone();
      onOpenChange(false);
    } catch (err) {
      setError(ledgerErrorMessage(err, "No he podido aplicar los cambios."));
    } finally {
      setBusy(false);
    }
  };

  const renderItem = (item: PayrollReviewItem, selected: Set<string>, update: (next: Set<string>) => void) => (
    <label
      key={item.id}
      className={`flex items-start gap-3 rounded-lg border bg-background p-3 text-sm ${item.canMove ? "" : "opacity-60"}`}
    >
      <input
        type="checkbox"
        className="mt-1 accent-primary"
        disabled={!item.canMove || busy}
        checked={selected.has(item.id)}
        onChange={() => toggle(selected, update, item.id)}
      />
      <span className="min-w-0 flex-1">
        <span className="flex justify-between gap-2">
          <span className="truncate font-medium">{item.description || item.conceptName || "Sin descripción"}</span>
          <span className="tabular-nums">{money(item.amount)}</span>
        </span>
        <span className="block text-xs text-muted-foreground">
          {shortDate(item.valueDate ?? item.dueDate)}
          {item.conceptName && item.description ? ` · ${item.conceptName}` : ""}
          {item.sameDayAsPayroll ? " · mismo día que la nómina: márcalo si fue después" : ""}
          {item.linkedEntries > 1 ? ` · se mueve junto con ${item.linkedEntries - 1} más` : ""}
        </span>
        {item.reason && <span className="block text-xs text-negative">{item.reason}</span>}
      </span>
    </label>
  );

  const current = review ? monthLabel(review.boundary.year, review.boundary.month) : "";
  const previous = review ? monthLabel(review.previousYear, review.previousMonth) : "";

  return (
    <Dialog open={boundaryId !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-xl border bg-card p-6 shadow-xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ha entrado la nómina de {current}</DialogTitle>
          <DialogDescription>
            Desde el cobro ({review ? shortDate(review.boundary.receivedOn) : "…"}) los gastos cuentan para {current}.
            Revisa qué pasa del mes anterior y si quieres cerrar {previous}.
          </DialogDescription>
        </DialogHeader>

        {!review && !error && <p className="py-6 text-sm text-muted-foreground">Revisando…</p>}

        {review && (
          <div className="grid gap-5 py-4">
            <section className="grid gap-2">
              <h3 className="text-sm font-semibold">Gastos después de la nómina que aún están en {previous}</h3>
              {review.expensesToMove.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hay ninguno.</p>
              ) : (
                review.expensesToMove.map((item) => renderItem(item, expenses, setExpenses))
              )}
            </section>

            <section className="grid gap-2">
              <h3 className="text-sm font-semibold">Pagos previstos de {previous} sin pagar</h3>
              <p className="text-xs text-muted-foreground">Marca los que quieras pasar a {current}; el resto se queda donde está.</p>
              {review.pendingForecasts.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hay ninguno.</p>
              ) : (
                review.pendingForecasts.map((item) => renderItem(item, forecasts, setForecasts))
              )}
            </section>

            {!review.previousClosed && (
              <label className="flex items-start gap-3 rounded-xl border bg-secondary p-4 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 accent-primary"
                  checked={closePrevious}
                  disabled={busy}
                  onChange={(e) => setClosePrevious(e.target.checked)}
                />
                <span>
                  Cerrar {previous}
                  <span className="mt-1 block text-xs text-muted-foreground">
                    Si lo dejas abierto, puedes cerrarlo luego desde el mes.
                  </span>
                </span>
              </label>
            )}
          </div>
        )}

        {error && (
          <p className="rounded-lg border border-negative/25 bg-negative-soft p-3 text-sm text-negative">{error}</p>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Ahora no
          </Button>
          <Button type="button" onClick={handleSubmit} disabled={busy || !review}>
            {busy ? "Aplicando…" : "Aplicar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
