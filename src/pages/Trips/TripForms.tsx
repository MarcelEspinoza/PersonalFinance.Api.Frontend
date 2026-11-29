import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, Loader2, Search } from "lucide-react";
import { Button } from "../../components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { chatErrorMessage } from "../../services/chatService";
import { TripsService, shiftMonths, tripDate } from "../../services/tripsService";
import { EntryStatus } from "../../types/ledger";
import type { Trip, TripCandidateEntry } from "../../types/trips";
import { money, today } from "../../utils/civilDate";

const fieldClass = "flex flex-col gap-1.5 text-sm font-medium";

export const entryStatusLabels: Record<EntryStatus, string> = {
  [EntryStatus.Planned]: "Previsto",
  [EntryStatus.Pending]: "Vencido",
  [EntryStatus.Paid]: "Pagado",
  [EntryStatus.Skipped]: "Descartado",
};

export function FormError({ message }: { message: string | null }) {
  return message ? (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-negative/20 bg-negative-soft p-3 text-sm text-negative">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      {message}
    </div>
  ) : null;
}

export function TripFormDialog({ trip, onClose, onSaved }: {
  trip: Trip | null;
  onClose: () => void;
  onSaved: (trip: Trip, created: boolean) => void;
}) {
  const [name, setName] = useState(trip?.name ?? "");
  const [destination, setDestination] = useState(trip?.destination ?? "");
  const [startDate, setStartDate] = useState(trip?.startDate ?? today());
  const [endDate, setEndDate] = useState(trip?.endDate ?? today());
  const [notes, setNotes] = useState(trip?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Indica el nombre del viaje.");
      return;
    }
    if (!startDate || !endDate) {
      setError("Indica las fechas de salida y regreso.");
      return;
    }
    if (endDate < startDate) {
      setError("La fecha de regreso no puede ser anterior a la de salida.");
      return;
    }
    setBusy(true);
    try {
      const payload = {
        name: name.trim(),
        destination: destination.trim() || null,
        startDate,
        endDate,
        notes: notes.trim() || null,
      };
      const saved = trip ? await TripsService.update(trip.id, payload) : await TripsService.create(payload);
      onSaved(saved, !trip);
    } catch (err) {
      setError(chatErrorMessage(err, "No se pudo guardar el viaje."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{trip ? "Editar viaje" : "Nuevo viaje"}</DialogTitle>
          <DialogDescription>Ponle nombre y fechas. Después podrás vincular sus gastos para ver cuánto te cuesta.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <fieldset disabled={busy} className="space-y-4">
            <label className={fieldClass}>Nombre
              <Input value={name} maxLength={150} onChange={event => setName(event.target.value)} placeholder="Vacaciones de verano" required />
            </label>
            <label className={fieldClass}>Destino
              <Input value={destination} maxLength={150} onChange={event => setDestination(event.target.value)} placeholder="Opcional" />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={fieldClass}>Salida
                <Input type="date" value={startDate} onChange={event => {
                  setStartDate(event.target.value);
                  if (event.target.value && endDate < event.target.value) setEndDate(event.target.value);
                }} required />
              </label>
              <label className={fieldClass}>Regreso
                <Input type="date" value={endDate} min={startDate} onChange={event => setEndDate(event.target.value)} required />
              </label>
            </div>
            <label className={fieldClass}>Notas
              <textarea value={notes} maxLength={500} rows={3} onChange={event => setNotes(event.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm font-normal" placeholder="Opcional" />
            </label>
            <FormError message={error} />
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {trip ? "Guardar cambios" : "Crear viaje"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TripEntriesPicker({ trip, onClose, onSaved }: {
  trip: Trip;
  onClose: () => void;
  onSaved: (trip: Trip) => void;
}) {
  const [from, setFrom] = useState(() => shiftMonths(trip.startDate, -1));
  const [to, setTo] = useState(trip.endDate);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<TripCandidateEntry[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!from || !to || to < from) {
      setCandidates([]);
      setLoading(false);
      setLoadError(from && to ? "La fecha final no puede ser anterior a la inicial." : null);
      return;
    }
    let active = true;
    setLoading(true);
    setLoadError(null);
    const load = async () => {
      try {
        const data = await TripsService.candidates({ from, to, search: query || undefined });
        if (active) setCandidates(data);
      } catch (err) {
        if (active) setLoadError(chatErrorMessage(err, "No se pudieron cargar los gastos."));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [from, to, query, reload]);

  const toggle = (id: string, checked: boolean) =>
    setSelected(current => checked ? [...current, id] : current.filter(item => item !== id));
  const selectedTotal = candidates
    .filter(entry => selected.includes(entry.id))
    .reduce((total, entry) => total + entry.amount, 0);

  const submit = async () => {
    if (selected.length === 0) {
      setError("Marca al menos un gasto para vincularlo.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSaved(await TripsService.linkEntries(trip.id, selected));
    } catch (err) {
      setError(chatErrorMessage(err, "No se pudieron vincular los gastos."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Vincular gastos · {trip.name}</DialogTitle>
          <DialogDescription>Elige los gastos de Mes que forman parte del viaje. No se crean ni se borran movimientos.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={fieldClass}>Desde
              <Input type="date" value={from} onChange={event => setFrom(event.target.value)} />
            </label>
            <label className={fieldClass}>Hasta
              <Input type="date" value={to} min={from} onChange={event => setTo(event.target.value)} />
            </label>
            <label className={fieldClass}>Buscar
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input className="pl-9" value={search} onChange={event => setSearch(event.target.value)} placeholder="Hotel, vuelo…" />
              </div>
            </label>
          </div>
          {loading ? (
            <p role="status" className="flex gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Cargando gastos…</p>
          ) : loadError ? (
            <div className="space-y-2">
              <FormError message={loadError} />
              <Button type="button" variant="outline" onClick={() => setReload(value => value + 1)}>Reintentar</Button>
            </div>
          ) : candidates.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No hay gastos en estas fechas. Prueba con otro rango o con otra búsqueda.
            </p>
          ) : (
            <ul className="max-h-[45dvh] divide-y overflow-y-auto rounded-lg border">
              {candidates.map(entry => {
                const inThisTrip = entry.tripId === trip.id;
                return (
                  <li key={entry.id}>
                    <label className={`flex items-start gap-3 px-3 py-2.5 text-sm ${inThisTrip ? "opacity-60" : "cursor-pointer hover:bg-accent"}`}>
                      <input type="checkbox" className="mt-1" disabled={inThisTrip || busy}
                        checked={inThisTrip || selected.includes(entry.id)}
                        onChange={event => toggle(entry.id, event.target.checked)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{entry.description}</span>
                        <span className="block text-xs text-muted-foreground">
                          {tripDate(entry.dueDate)} · {entry.conceptName} · {entryStatusLabels[entry.status] ?? entry.status}
                        </span>
                        {inThisTrip && <span className="block text-xs text-muted-foreground">Ya está en este viaje</span>}
                        {entry.tripId && !inThisTrip && (
                          <span className="block text-xs text-warning">En «{entry.tripName}»: se moverá a este viaje</span>
                        )}
                      </span>
                      <span className="shrink-0 font-medium tabular-nums">{money(entry.amount)}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <FormError message={error} />
        </div>
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <p className="text-sm text-muted-foreground">
            {selected.length} {selected.length === 1 ? "gasto seleccionado" : "gastos seleccionados"} · {money(selectedTotal)}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
            <Button type="button" onClick={() => void submit()} disabled={busy || selected.length === 0}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Vincular
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
