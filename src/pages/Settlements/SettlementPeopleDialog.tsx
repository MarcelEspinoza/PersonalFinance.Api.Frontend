import { useEffect, useState } from 'react';
import { Check, Loader2, Trash2, X } from 'lucide-react';
import {
  settlementService,
  type SettlementPerson,
  type SettlementRecurringLine,
} from '../../services/settlementService';
import { LedgerService, ledgerErrorMessage } from '../../services/ledgerService';
import type { ChartGroup } from '../../types/ledger';

/**
 * Alta y edición de las personas con las que se comparten gastos. El teléfono
 * se queda solo en la base de datos: es lo único que hace falta para abrir el
 * chat de WhatsApp con el mensaje ya escrito. «Cómo sale en el banco» sirve
 * para que, al importar el extracto, sus transferencias se apunten solas en su
 * liquidación.
 */
type PersonDraft = { name: string; phone: string; bank: string };

const fromPerson = (person: SettlementPerson): PersonDraft => ({
  name: person.name,
  phone: person.phoneNumber ?? '',
  bank: person.bankName ?? '',
});

/** The server needs at least 4 letters to recognise the name in the bank text. */
const bankNameTooShort = (bank: string) =>
  bank.trim().length > 0 && bank.replace(/[^A-Za-z0-9À-ÿ]/g, '').length < 4;

const parseAmount = (value: string) => Number(value.replace(',', '.'));

type RecurringKind = 'Charge' | 'Deduction';
type RecurringDraft = { description: string; kind: RecurringKind; amount: string; conceptId: string };
const emptyRecurring: RecurringDraft = { description: '', kind: 'Charge', amount: '', conceptId: '' };

function RecurringLinesEditor({
  person,
  groups,
}: {
  person: SettlementPerson;
  groups: ChartGroup[];
}) {
  const [lines, setLines] = useState<SettlementRecurringLine[]>(person.recurringLines ?? []);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<RecurringDraft>(emptyRecurring);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(ledgerErrorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const add = () => {
    const amount = parseAmount(draft.amount);
    if (!draft.description.trim()) {
      setError('Ponle una descripción.');
      return;
    }
    if (!(amount > 0)) {
      setError('El importe tiene que ser mayor que cero.');
      return;
    }
    void run(async () => {
      const created = await settlementService.createRecurringLine(person.id, {
        kind: draft.kind,
        description: draft.description.trim(),
        amount,
        conceptId: draft.conceptId || null,
      });
      setLines((prev) => [...prev, created]);
      setDraft(emptyRecurring);
    }, 'No he podido añadir el cargo fijo.');
  };

  const saveAmount = (line: SettlementRecurringLine) => {
    const amount = parseAmount(amounts[line.id] ?? '');
    if (!(amount > 0)) {
      setError('El importe tiene que ser mayor que cero.');
      return;
    }
    void run(async () => {
      const updated = await settlementService.updateRecurringLine(person.id, line.id, {
        kind: line.kind,
        description: line.description,
        amount,
        conceptId: line.conceptId ?? null,
      });
      setLines((prev) => prev.map((item) => (item.id === line.id ? updated : item)));
      setAmounts((prev) => {
        const next = { ...prev };
        delete next[line.id];
        return next;
      });
    }, 'No he podido guardar el importe.');
  };

  const remove = (line: SettlementRecurringLine) =>
    void run(async () => {
      await settlementService.deleteRecurringLine(person.id, line.id);
      setLines((prev) => prev.filter((item) => item.id !== line.id));
    }, 'No he podido quitar el cargo fijo.');

  return (
    <div className="space-y-2 border-t border-border pt-2">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Cargos fijos cada mes</p>
        <p className="text-xs text-muted-foreground">
          Se añaden solos a cada liquidación nueva. Si eliges un recibo, la línea se une sola con él cuando esté pagado.
        </p>
      </div>

      {error && <p className="text-xs text-rose-700 dark:text-rose-400">{error}</p>}

      {lines.map((line) => {
        const amount = amounts[line.id] ?? String(line.amount);
        const changed = line.id in amounts && parseAmount(amount) !== line.amount;
        return (
          <div key={line.id} className="flex flex-wrap items-center gap-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="truncate text-foreground">{line.description}</p>
              <p className="text-xs text-muted-foreground">
                {line.kind === 'Deduction' ? 'A restar' : 'A sumar'}
                {line.conceptName ? ` · se une con «${line.conceptName}»` : ''}
              </p>
            </div>
            <input
              value={amount}
              inputMode="decimal"
              aria-label="Importe"
              onChange={(e) => setAmounts({ ...amounts, [line.id]: e.target.value })}
              className="w-24 rounded-lg border border-input px-2 py-1 text-right"
            />
            <span className="text-muted-foreground">€</span>
            {changed && (
              <button
                type="button"
                onClick={() => saveAmount(line)}
                disabled={busy}
                title="Guardar importe"
                className="rounded p-1 text-teal-600 hover:bg-muted disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => remove(line)}
              disabled={busy}
              title="Quitar cargo fijo"
              className="rounded p-1 text-muted-foreground/70 hover:bg-muted hover:text-rose-600 disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        );
      })}

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex-1 text-sm">
          <span className="mb-1 block text-muted-foreground">Descripción</span>
          <input
            value={draft.description}
            placeholder="Ej.: Seguro médico"
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            className="w-full rounded-lg border border-input px-3 py-2"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted-foreground">Tipo</span>
          <select
            value={draft.kind}
            onChange={(e) => setDraft({ ...draft, kind: e.target.value as RecurringKind })}
            className="rounded-lg border border-input px-2 py-2"
          >
            <option value="Charge">A sumar</option>
            <option value="Deduction">A restar</option>
          </select>
        </label>
        <label className="w-24 text-sm">
          <span className="mb-1 block text-muted-foreground">Importe</span>
          <input
            value={draft.amount}
            inputMode="decimal"
            placeholder="0,00"
            onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
            className="w-full rounded-lg border border-input px-3 py-2 text-right"
          />
        </label>
        <label className="w-full text-sm">
          <span className="mb-1 block text-muted-foreground">Unir sola con el recibo de (opcional)</span>
          <select
            value={draft.conceptId}
            onChange={(e) => setDraft({ ...draft, conceptId: e.target.value })}
            className="w-full rounded-lg border border-input px-2 py-2"
          >
            <option value="">Sin unir</option>
            {groups.map((group) => (
              <optgroup key={group.id} label={group.name}>
                {group.concepts
                  .filter((concept) => concept.isActive || concept.id === draft.conceptId)
                  .map((concept) => (
                    <option key={concept.id} value={concept.id}>
                      {concept.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={add}
          disabled={busy}
          className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-2 text-sm text-white hover:bg-teal-700 disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Añadir cargo
        </button>
      </div>
    </div>
  );
}

export function SettlementPeopleDialog({
  people,
  onClose,
  onSaved,
}: {
  people: SettlementPerson[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [drafts, setDrafts] = useState<Record<string, PersonDraft>>(() =>
    Object.fromEntries(people.map((p) => [p.id, fromPerson(p)])),
  );
  const [newPerson, setNewPerson] = useState<PersonDraft>({ name: '', phone: '', bank: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [groups, setGroups] = useState<ChartGroup[]>([]);

  useEffect(() => {
    let active = true;
    LedgerService.getChartOfAccounts()
      .then((chart) => {
        if (active) setGroups(chart.groups.filter((group) => group.concepts.length > 0));
      })
      .catch(() => {
        if (active) setGroups([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const patch = (person: SettlementPerson, change: Partial<PersonDraft>) =>
    setDrafts({ ...drafts, [person.id]: { ...(drafts[person.id] ?? fromPerson(person)), ...change } });

  const save = async (id: string) => {
    const draft = drafts[id];
    if (!draft) return;
    if (bankNameTooShort(draft.bank)) {
      setError('El nombre del banco necesita al menos 4 letras.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await settlementService.updatePerson(id, draft.name, draft.phone || null, draft.bank.trim() || null);
      await onSaved();
    } catch {
      setError('No he podido guardar los cambios.');
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!newPerson.name.trim()) {
      setError('Ponle un nombre.');
      return;
    }
    if (bankNameTooShort(newPerson.bank)) {
      setError('El nombre del banco necesita al menos 4 letras.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await settlementService.createPerson(
        newPerson.name.trim(),
        newPerson.phone || null,
        newPerson.bank.trim() || null,
      );
      setNewPerson({ name: '', phone: '', bank: '' });
      await onSaved();
      onClose();
    } catch {
      setError('No he podido añadir a esa persona.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="w-full max-w-lg rounded-xl bg-card shadow-xl">
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Personas y teléfonos</h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-muted-foreground/70 hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="max-h-[80vh] space-y-3 overflow-y-auto p-4">
          {error && (
            <p className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-sm text-rose-700 dark:text-rose-400">
              {error}
            </p>
          )}

          {people.length > 0 && (
            <p className="text-xs text-muted-foreground">
              En «Cómo sale en el banco» copia su nombre tal cual aparece en el extracto. Al
              importar el banco, sus transferencias se apuntan solas en su liquidación.
            </p>
          )}

          {people.map((person) => {
            const draft = drafts[person.id] ?? fromPerson(person);
            return (
              <div key={person.id} className="space-y-2 rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex-1 text-sm">
                    <span className="mb-1 block text-muted-foreground">Nombre</span>
                    <input
                      value={draft.name}
                      onChange={(e) => patch(person, { name: e.target.value })}
                      className="w-full rounded-lg border border-input px-3 py-2"
                    />
                  </label>
                  <label className="flex-1 text-sm">
                    <span className="mb-1 block text-muted-foreground">Teléfono</span>
                    <input
                      value={draft.phone}
                      placeholder="+34 600 00 00 00"
                      onChange={(e) => patch(person, { phone: e.target.value })}
                      className="w-full rounded-lg border border-input px-3 py-2"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex-1 text-sm">
                    <span className="mb-1 block text-muted-foreground">Cómo sale en el banco</span>
                    <input
                      value={draft.bank}
                      placeholder="Ej.: JENNY MABEL ESPINOZA"
                      onChange={(e) => patch(person, { bank: e.target.value })}
                      className="w-full rounded-lg border border-input px-3 py-2"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => save(person.id)}
                    disabled={busy}
                    className="rounded-lg bg-slate-800 dark:bg-slate-600 px-3 py-2 text-sm text-white hover:bg-slate-900 dark:hover:bg-slate-500 disabled:opacity-50"
                  >
                    Guardar
                  </button>
                </div>
                <RecurringLinesEditor person={person} groups={groups} />
              </div>
            );
          })}

          <div className="border-t border-border pt-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Añadir persona
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex-1 text-sm">
                <span className="mb-1 block text-muted-foreground">Nombre</span>
                <input
                  value={newPerson.name}
                  onChange={(e) => setNewPerson({ ...newPerson, name: e.target.value })}
                  className="w-full rounded-lg border border-input px-3 py-2"
                />
              </label>
              <label className="flex-1 text-sm">
                <span className="mb-1 block text-muted-foreground">Teléfono</span>
                <input
                  value={newPerson.phone}
                  placeholder="+34 600 00 00 00"
                  onChange={(e) => setNewPerson({ ...newPerson, phone: e.target.value })}
                  className="w-full rounded-lg border border-input px-3 py-2"
                />
              </label>
              <label className="w-full text-sm">
                <span className="mb-1 block text-muted-foreground">Cómo sale en el banco (opcional)</span>
                <input
                  value={newPerson.bank}
                  placeholder="Ej.: JENNY MABEL ESPINOZA"
                  onChange={(e) => setNewPerson({ ...newPerson, bank: e.target.value })}
                  className="w-full rounded-lg border border-input px-3 py-2"
                />
              </label>
              <button
                type="button"
                onClick={add}
                disabled={busy}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-2 text-sm text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Añadir
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default SettlementPeopleDialog;
