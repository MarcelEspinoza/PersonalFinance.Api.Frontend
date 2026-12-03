import { useState } from "react";
import { Moon, Pencil, Plus, Sun, Trash2 } from "lucide-react";
import { Button } from "../../components/ui/button";
import { careProviderName, duration, type ZeusCareStay, type ZeusUsage } from "../../services/zeusService";
import { shortDate, today } from "../../utils/civilDate";

const weekDays = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

type Props = {
  month: string;
  usages: ZeusUsage[];
  stays: ZeusCareStay[];
  busy: boolean;
  onAdd: (date: string) => void;
  onEdit: (usage: ZeusUsage) => void;
  onRemove: (usage: ZeusUsage) => void;
};

function isoDate(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return value.toISOString().slice(0, 10);
}

function monthDays(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const leadingBlanks = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: leadingBlanks }, () => null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(isoDate(year, monthNumber, day));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function staysByDate(stays: ZeusCareStay[]) {
  const result = new Map<string, ZeusCareStay[]>();
  for (const stay of stays) {
    if (stay.kind === "cancellation") continue;
    const days = stay.kind === "night" ? Math.max(stay.nights, 1) : 1;
    for (let offset = 0; offset < days; offset++) {
      const date = addDays(stay.date, offset);
      result.set(date, [...(result.get(date) ?? []), stay]);
    }
  }
  return result;
}

function providerShortName(stay: ZeusCareStay) {
  return stay.provider === "alessia" ? "Alessia" : "Guardería";
}

export function ZeusCalendar({ month, usages, stays, busy, onAdd, onEdit, onRemove }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const cells = monthDays(month);
  const careByDate = staysByDate(stays);
  const todayDate = today();
  const selectedDate = selected?.startsWith(month) ? selected : null;
  const selectedUsages = selectedDate ? usages.filter(usage => usage.date === selectedDate) : [];
  const selectedStays = selectedDate ? careByDate.get(selectedDate) ?? [] : [];

  const choose = (date: string) => {
    const hasRecords = usages.some(usage => usage.date === date) || careByDate.has(date);
    if (hasRecords) setSelected(date);
    else onAdd(date);
  };

  return (
    <div>
      <div className="grid grid-cols-7 border-b bg-muted/30 text-center text-xs font-medium text-muted-foreground">
        {weekDays.map(day => <div key={day} className="py-2">{day}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((date, index) => {
          if (!date) return <div key={`blank-${index}`} className="min-h-16 border-b border-r bg-muted/10 sm:min-h-24" />;
          const dayUsages = usages.filter(usage => usage.date === date);
          const dayStays = careByDate.get(date) ?? [];
          const isSelected = date === selectedDate;
          return (
            <button key={date} type="button" disabled={busy} onClick={() => choose(date)}
              aria-label={`${shortDate(date)}${dayUsages.length || dayStays.length ? ", con registros" : ", agregar horas"}`}
              aria-pressed={isSelected}
              className={`min-h-16 min-w-0 border-b border-r p-1 text-left align-top transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-500 sm:min-h-24 sm:p-1.5 ${isSelected ? "bg-teal-50 dark:bg-teal-950/40" : ""}`}>
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium ${date === todayDate ? "bg-teal-600 text-white" : ""}`}>
                {Number(date.slice(8))}
              </span>
              <div className="mt-0.5 space-y-0.5">
                {dayUsages.map(usage => (
                  <div key={usage.id} className={`truncate rounded px-1 py-0.5 text-[10px] leading-tight sm:text-xs ${usage.isPlanned
                    ? "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                    : "bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200"}`}>
                    <span className="hidden sm:inline">{usage.startTime?.slice(0, 5)}–{usage.endTime?.slice(0, 5)} · </span>
                    <strong>{duration(usage.minutes)}</strong>
                  </div>
                ))}
                {dayStays.map(stay => (
                  <div key={stay.id} className="flex items-center gap-1 truncate rounded bg-indigo-50 px-1 py-0.5 text-[10px] leading-tight text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200 sm:text-xs">
                    {stay.kind === "night" ? <Moon className="h-3 w-3 shrink-0" /> : <Sun className="h-3 w-3 shrink-0" />}
                    <span className="hidden truncate sm:inline">{providerShortName(stay)}</span>
                  </div>
                ))}
              </div>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-b px-5 py-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-teal-100 dark:bg-teal-900" />Horas usadas</span>
        <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-amber-100 dark:bg-amber-900" />Horas previstas</span>
        <span className="flex items-center gap-1"><Moon className="h-3 w-3 text-indigo-600" />Noche</span>
        <span className="flex items-center gap-1"><Sun className="h-3 w-3 text-indigo-600" />Día con cuidador</span>
      </div>
      {selectedDate && (
        <div className="space-y-3 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">{shortDate(selectedDate)}</h3>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onAdd(selectedDate)}>
              <Plus className="h-4 w-4" />Agregar horas
            </Button>
          </div>
          {selectedUsages.map(usage => (
            <div key={usage.id} className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {usage.isPlanned && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200">Previsto</span>}
                  {usage.startTime && usage.endTime && <span className="text-sm text-muted-foreground">{usage.startTime.slice(0, 5)}–{usage.endTime.slice(0, 5)}</span>}
                  <strong className="text-teal-700 dark:text-teal-300">{duration(usage.minutes)}</strong>
                </p>
                {usage.note && <p className="mt-1 break-words text-sm text-muted-foreground">{usage.note}</p>}
              </div>
              <div className="flex shrink-0 gap-1">
                <Button variant="ghost" size="icon" aria-label={`Corregir registro del ${shortDate(usage.date)}`} disabled={busy}
                  onClick={() => onEdit(usage)}><Pencil className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" aria-label={`Borrar registro del ${shortDate(usage.date)}`} disabled={busy}
                  onClick={() => onRemove(usage)}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
          ))}
          {selectedStays.map(stay => (
            <div key={stay.id} className="flex items-start gap-3 rounded-lg border px-4 py-3 text-sm">
              {stay.kind === "night" ? <Moon className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" /> : <Sun className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />}
              <div className="min-w-0">
                <p className="font-medium">
                  {stay.kind === "night" ? `Noche ${shortDate(selectedDate)}–${shortDate(addDays(selectedDate, 1))}` : `${stay.startTime?.slice(0, 5)}–${stay.endTime?.slice(0, 5)}`} · {careProviderName(stay.provider)}
                </p>
                {stay.note && <p className="mt-1 break-words text-muted-foreground">{stay.note}</p>}
                <p className="mt-1 text-xs text-muted-foreground">Se gestiona en la sección de estancias, más abajo.</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
