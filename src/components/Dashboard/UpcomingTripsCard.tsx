import { ChevronRight, Loader2, Plane } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { chatErrorMessage } from "../../services/chatService";
import { TripsService, nightsLabel, tripDate, tripNights } from "../../services/tripsService";
import type { Trip } from "../../types/trips";
import { money, today } from "../../utils/civilDate";
import { Button } from "../ui/button";

const maxTrips = 5;

export function UpcomingTripsCard() {
  const { user } = useAuth();
  const userId = user?.id;
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setTrips(null);
    setError(null);
    if (!userId) return;
    void TripsService.list({ from: today() }).then(data => {
      if (active) setTrips([...data].sort((a, b) => a.startDate.localeCompare(b.startDate)).slice(0, maxTrips));
    }).catch(err => {
      if (active) setError(chatErrorMessage(err, "No se pudieron cargar tus próximos viajes."));
    });
    return () => { active = false; };
  }, [userId, reload]);

  return (
    <section className="h-full space-y-4 rounded-xl border bg-card p-5" aria-label="Próximos viajes">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><Plane className="h-4 w-4" /> Próximos viajes</h2>
        <Button asChild size="sm" variant="ghost"><Link to="/trips">Ver viajes <ChevronRight className="h-4 w-4" /></Link></Button>
      </div>
      {error ? (
        <div role="alert" className="space-y-2 text-sm text-negative">
          <p>{error}</p>
          <Button size="sm" variant="outline" onClick={() => setReload(value => value + 1)}>Reintentar viajes</Button>
        </div>
      ) : !trips ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando tus próximos viajes…</p>
      ) : trips.length === 0 ? (
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>No tienes viajes por delante. ¿Ya estás pensando en tu próxima escapada?</p>
          <Button asChild size="sm" variant="outline"><Link to="/trips">Planificar un viaje</Link></Button>
        </div>
      ) : (
        <ul className="divide-y">
          {trips.map(trip => (
            <li key={trip.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="truncate font-medium">{trip.name}{trip.destination && <span className="text-muted-foreground"> · {trip.destination}</span>}</p>
                <p className="text-xs text-muted-foreground">{tripDate(trip.startDate)} – {tripDate(trip.endDate)} · {nightsLabel(tripNights(trip))}</p>
              </div>
              <div className="flex gap-4 text-right">
                <div><p className="text-xs text-muted-foreground">Total</p><p className="font-semibold tabular-nums">{money(trip.totalAmount)}</p></div>
                <div><p className="text-xs text-muted-foreground">Pendiente</p><p className={trip.pendingAmount > 0 ? "font-semibold tabular-nums text-negative" : "font-semibold tabular-nums"}>{money(trip.pendingAmount)}</p></div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
