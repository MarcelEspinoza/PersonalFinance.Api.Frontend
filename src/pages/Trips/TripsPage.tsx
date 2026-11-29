import { useEffect, useState } from "react";
import { CalendarDays, ChevronDown, Link2, Loader2, MapPin, Pencil, Plane, Plus, Trash2, Unlink } from "lucide-react";
import { PageHeader } from "../../components/PageHeader";
import { GoogleCalendarSyncStatus } from "../../components/GoogleCalendarConnection";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { cn } from "../../lib/utils";
import { chatErrorMessage } from "../../services/chatService";
import { TripsService, isUpcomingTrip, nightsLabel, tripDate, tripNights } from "../../services/tripsService";
import { EntryStatus } from "../../types/ledger";
import type { Trip, TripEntry } from "../../types/trips";
import { money, today } from "../../utils/civilDate";
import { FormError, TripEntriesPicker, TripFormDialog, entryStatusLabels } from "./TripForms";

export function TripsPage() {
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ trip: Trip | null } | null>(null);
  const [linking, setLinking] = useState<Trip | null>(null);
  const [showPast, setShowPast] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const load = async () => {
      try {
        const data = await TripsService.list();
        if (active) { setTrips(data); setError(null); }
      } catch (err) {
        if (active) setError(chatErrorMessage(err, "No se pudieron cargar tus viajes."));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [reload]);

  const replace = (trip: Trip) =>
    setTrips(current => current?.some(item => item.id === trip.id)
      ? current.map(item => item.id === trip.id ? trip : item)
      : [...(current ?? []), trip]);

  const removeTrip = async (trip: Trip) => {
    if (!window.confirm(`¿Borrar el viaje «${trip.name}»? Sus gastos NO se borrarán: solo dejarán de estar vinculados.`)) return;
    setBusy(trip.id);
    setError(null);
    try {
      await TripsService.remove(trip.id);
      setTrips(current => current?.filter(item => item.id !== trip.id) ?? null);
      setMessage("Viaje borrado. Sus gastos se conservan en Mes.");
    } catch (err) {
      setError(chatErrorMessage(err, "No se pudo borrar el viaje."));
    } finally {
      setBusy(null);
    }
  };

  const unlink = async (trip: Trip, entry: TripEntry) => {
    if (!window.confirm(`¿Desvincular «${entry.description}» de este viaje? El gasto se conserva en Mes.`)) return;
    setBusy(entry.id);
    setError(null);
    try {
      replace(await TripsService.unlinkEntry(trip.id, entry.id));
      setMessage("Gasto desvinculado. Sigue registrado en Mes.");
    } catch (err) {
      setError(chatErrorMessage(err, "No se pudo desvincular el gasto."));
    } finally {
      setBusy(null);
    }
  };

  const todayDate = today();
  const upcoming = (trips ?? []).filter(trip => isUpcomingTrip(trip, todayDate))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = (trips ?? []).filter(trip => !isUpcomingTrip(trip, todayDate))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));

  return (
    <div className="space-y-6">
      <PageHeader title="Viajes" description="Tus viajes con sus fechas y todos sus gastos, pagados y pendientes."
        actions={<Button onClick={() => setEditing({ trip: null })} disabled={loading || !!busy}><Plus className="h-4 w-4" />Nuevo viaje</Button>} />
      <GoogleCalendarSyncStatus />
      <FormError message={error} />
      {error && <Button variant="outline" onClick={() => setReload(value => value + 1)} disabled={loading}>Volver a cargar</Button>}
      {message && <p role="status" className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200">{message}</p>}
      {loading && !trips && <p role="status" className="flex gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" />Cargando tus viajes…</p>}
      {trips && (
        <>
          <section className="space-y-3" aria-labelledby="trips-upcoming-title">
            <h2 id="trips-upcoming-title" className="text-lg font-semibold">Próximos</h2>
            {upcoming.length === 0 ? (
              <Card className="flex flex-col items-center gap-3 border-dashed p-8 text-center">
                <Plane className="h-9 w-9 text-sky-600" />
                <p className="font-medium">No tienes viajes por delante</p>
                <p className="max-w-sm text-sm text-muted-foreground">Crea tu próximo viaje y vincula sus vuelos, hoteles y demás gastos para saber cuánto llevas pagado.</p>
                <Button onClick={() => setEditing({ trip: null })}>Planificar un viaje</Button>
              </Card>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {upcoming.map(trip => (
                  <TripCard key={trip.id} trip={trip} busy={busy}
                    onEdit={() => setEditing({ trip })} onDelete={() => void removeTrip(trip)}
                    onLink={() => setLinking(trip)} onUnlink={entry => void unlink(trip, entry)} />
                ))}
              </div>
            )}
          </section>
          {past.length > 0 && (
            <section className="space-y-3" aria-labelledby="trips-past-title">
              <button type="button" onClick={() => setShowPast(value => !value)} aria-expanded={showPast}
                className="flex items-center gap-2 text-lg font-semibold">
                <span id="trips-past-title">Pasados</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{past.length}</span>
                <ChevronDown className={cn("h-4 w-4 transition-transform", showPast && "rotate-180")} />
              </button>
              {showPast && (
                <div className="grid gap-3 lg:grid-cols-2">
                  {past.map(trip => (
                    <TripCard key={trip.id} trip={trip} busy={busy}
                      onEdit={() => setEditing({ trip })} onDelete={() => void removeTrip(trip)}
                      onLink={() => setLinking(trip)} onUnlink={entry => void unlink(trip, entry)} />
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
      {editing && (
        <TripFormDialog trip={editing.trip} onClose={() => setEditing(null)} onSaved={(trip, created) => {
          replace(trip);
          setEditing(null);
          setError(null);
          setMessage(created ? "Viaje creado. Ahora puedes vincular sus gastos." : "Viaje actualizado.");
        }} />
      )}
      {linking && (
        <TripEntriesPicker trip={linking} onClose={() => setLinking(null)} onSaved={trip => {
          setTrips(current => current?.map(item => item.id === trip.id ? trip : item) ?? null);
          setLinking(null);
          setError(null);
          setMessage("Gastos vinculados al viaje.");
          setReload(value => value + 1);
        }} />
      )}
    </div>
  );
}

function TripCard({ trip, busy, onEdit, onDelete, onLink, onUnlink }: {
  trip: Trip;
  busy: string | null;
  onEdit: () => void;
  onDelete: () => void;
  onLink: () => void;
  onUnlink: (entry: TripEntry) => void;
}) {
  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="rounded-xl bg-sky-50 p-2.5 text-sky-700 dark:bg-sky-950 dark:text-sky-300"><Plane className="h-5 w-5" /></div>
          <div className="min-w-0">
            <h3 className="truncate font-semibold">{trip.name}</h3>
            {trip.destination && <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="h-3 w-3" />{trip.destination}</p>}
            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
              <CalendarDays className="h-3 w-3" />{tripDate(trip.startDate)} – {tripDate(trip.endDate)} · {nightsLabel(tripNights(trip))}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="icon" onClick={onEdit} disabled={!!busy} aria-label={`Editar ${trip.name}`} title="Editar viaje"><Pencil className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" onClick={onDelete} disabled={!!busy} aria-label={`Borrar ${trip.name}`} title="Borrar viaje">
            {busy === trip.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/50 p-3 text-center">
        <div><p className="text-xs text-muted-foreground">Total</p><p className="mt-0.5 font-semibold tabular-nums">{money(trip.totalAmount)}</p></div>
        <div><p className="text-xs text-muted-foreground">Pagado</p><p className="mt-0.5 font-semibold tabular-nums text-positive">{money(trip.paidAmount)}</p></div>
        <div><p className="text-xs text-muted-foreground">Pendiente</p><p className={cn("mt-0.5 font-semibold tabular-nums", trip.pendingAmount > 0 && "text-warning")}>{money(trip.pendingAmount)}</p></div>
      </div>
      {trip.notes && <p className="whitespace-pre-line text-sm text-muted-foreground">{trip.notes}</p>}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">Gastos vinculados ({trip.entryCount})</p>
          <Button variant="outline" size="sm" onClick={onLink} disabled={!!busy}><Link2 className="h-4 w-4" />Vincular gastos</Button>
        </div>
        {trip.entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no hay gastos vinculados.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {trip.entries.map(entry => (
              <li key={entry.id} className={cn("flex items-center gap-3 px-3 py-2 text-sm", entry.status === EntryStatus.Skipped && "opacity-60")}>
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate", entry.status === EntryStatus.Skipped && "line-through")}>{entry.description}</p>
                  <p className="text-xs text-muted-foreground">{tripDate(entry.dueDate)} · {entry.conceptName} · {entryStatusLabels[entry.status] ?? entry.status}</p>
                </div>
                <span className="shrink-0 font-medium tabular-nums">{money(entry.amount)}</span>
                <Button variant="ghost" size="icon" onClick={() => onUnlink(entry)} disabled={!!busy}
                  aria-label={`Desvincular ${entry.description}`} title="Desvincular del viaje">
                  {busy === entry.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlink className="h-4 w-4" />}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
