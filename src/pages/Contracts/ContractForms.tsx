import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "../../components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { chatErrorMessage } from "../../services/chatService";
import { ContractsService } from "../../services/contractsService";
import { LedgerService } from "../../services/ledgerService";
import type { BillingFrequency, ContractDetail, ContractPayload, RenewalType } from "../../types/contracts";
import type { ChartGroup } from "../../types/ledger";
import { FormError } from "../Trips/TripForms";

const fieldClass = "flex flex-col gap-1.5 text-sm font-medium";
const selectClass = "h-10 w-full rounded-md border bg-background px-3 text-sm font-normal";

export const billingLabels: Record<BillingFrequency, string> = {
  monthly: "Mensual",
  yearly: "Anual",
  other: "Otra",
};

export const renewalLabels: Record<RenewalType, string> = {
  automatic: "Automática",
  manual: "Manual",
};

function numberOrNull(value: string) {
  if (!value.trim()) return null;
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function ContractFormDialog({ contract, onClose, onSaved }: {
  contract: ContractDetail | null;
  onClose: () => void;
  onSaved: (contract: ContractDetail, created: boolean) => void;
}) {
  const [company, setCompany] = useState(contract?.company ?? "");
  const [service, setService] = useState(contract?.service ?? "");
  const [senderDomains, setSenderDomains] = useState(contract?.senderDomains ?? "");
  const [isActive, setIsActive] = useState(contract?.isActive ?? true);
  const [startDate, setStartDate] = useState(contract?.startDate ?? "");
  const [endDate, setEndDate] = useState(contract?.endDate ?? "");
  const [price, setPrice] = useState(contract?.price != null ? String(contract.price) : "");
  const [billingFrequency, setBillingFrequency] = useState<BillingFrequency | "">(contract?.billingFrequency ?? "");
  const [commitmentEndDate, setCommitmentEndDate] = useState(contract?.commitmentEndDate ?? "");
  const [renewalType, setRenewalType] = useState<RenewalType | "">(contract?.renewalType ?? "");
  const [cancellationMethod, setCancellationMethod] = useState(contract?.cancellationMethod ?? "");
  const [noticeDays, setNoticeDays] = useState(contract?.cancellationNoticeDays != null ? String(contract.cancellationNoticeDays) : "");
  const [conceptId, setConceptId] = useState(contract?.conceptId ?? "");
  const [notes, setNotes] = useState(contract?.notes ?? "");
  const [groups, setGroups] = useState<ChartGroup[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void LedgerService.getChartOfAccounts().then(chart => {
      if (active) setGroups(chart.groups);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!company.trim()) {
      setError("Indica el nombre de la empresa.");
      return;
    }
    const parsedPrice = numberOrNull(price);
    const parsedDays = numberOrNull(noticeDays);
    if (Number.isNaN(parsedPrice) || (parsedPrice ?? 0) < 0) {
      setError("El precio no es válido.");
      return;
    }
    if (Number.isNaN(parsedDays) || (parsedDays != null && (parsedDays < 0 || parsedDays > 365 || !Number.isInteger(parsedDays)))) {
      setError("Los días de preaviso deben ser un número entero entre 0 y 365.");
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      setError("La fecha de fin no puede ser anterior a la de inicio.");
      return;
    }
    const payload: ContractPayload = {
      company: company.trim(),
      service: service.trim() || null,
      senderDomains: senderDomains.trim() || null,
      isActive,
      startDate: startDate || null,
      endDate: endDate || null,
      price: parsedPrice,
      billingFrequency: billingFrequency || null,
      commitmentEndDate: commitmentEndDate || null,
      renewalType: renewalType || null,
      cancellationMethod: cancellationMethod.trim() || null,
      cancellationNoticeDays: parsedDays,
      conceptId: conceptId || null,
      notes: notes.trim() || null,
    };
    setBusy(true);
    try {
      const saved = contract
        ? await ContractsService.update(contract.id, payload)
        : await ContractsService.create(payload);
      onSaved(saved, !contract);
    } catch (err) {
      setError(chatErrorMessage(err, "No se pudo guardar el contrato."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{contract ? "Editar contrato" : "Nuevo contrato"}</DialogTitle>
          <DialogDescription>
            Guarda los datos clave. Lo que dejes vacío lo puede completar la IA cuando lea el contrato o sus cambios.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <fieldset disabled={busy} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={fieldClass}>Empresa
                <Input value={company} maxLength={150} onChange={event => setCompany(event.target.value)} placeholder="Vodafone" required />
              </label>
              <label className={fieldClass}>Servicio
                <Input value={service} maxLength={150} onChange={event => setService(event.target.value)} placeholder="Fibra y móvil" />
              </label>
            </div>
            <label className={fieldClass}>Dominios de correo de la empresa
              <Input value={senderDomains} maxLength={500} onChange={event => setSenderDomains(event.target.value)} placeholder="vodafone.es, vodafone.com" />
              <span className="text-xs font-normal text-muted-foreground">
                Sirve para reconocer sus correos automáticamente. Sepáralos con comas.
              </span>
            </label>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className={fieldClass}>Precio (€)
                <Input inputMode="decimal" value={price} onChange={event => setPrice(event.target.value)} placeholder="Opcional" />
              </label>
              <label className={fieldClass}>Se paga
                <select className={selectClass} value={billingFrequency} onChange={event => setBillingFrequency(event.target.value as BillingFrequency | "")}>
                  <option value="">Sin indicar</option>
                  {Object.entries(billingLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className={fieldClass}>Renovación
                <select className={selectClass} value={renewalType} onChange={event => setRenewalType(event.target.value as RenewalType | "")}>
                  <option value="">Sin indicar</option>
                  {Object.entries(renewalLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className={fieldClass}>Inicio
                <Input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} />
              </label>
              <label className={fieldClass}>Fin
                <Input type="date" value={endDate} min={startDate || undefined} onChange={event => setEndDate(event.target.value)} />
              </label>
              <label className={fieldClass}>Permanencia hasta
                <Input type="date" value={commitmentEndDate} onChange={event => setCommitmentEndDate(event.target.value)} />
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
              <label className={fieldClass}>Cómo darse de baja
                <Input value={cancellationMethod} maxLength={300} onChange={event => setCancellationMethod(event.target.value)} placeholder="Llamando al 1444, por la web…" />
              </label>
              <label className={fieldClass}>Días de preaviso
                <Input inputMode="numeric" value={noticeDays} onChange={event => setNoticeDays(event.target.value)} placeholder="Opcional" />
              </label>
            </div>
            <label className={fieldClass}>Concepto en tus gastos
              <select className={selectClass} value={conceptId} onChange={event => setConceptId(event.target.value)}>
                <option value="">Sin vincular</option>
                {groups.map(group => (
                  <optgroup key={group.id} label={group.name}>
                    {group.concepts.filter(concept => concept.isActive || concept.id === conceptId).map(concept => (
                      <option key={concept.id} value={concept.id}>{concept.name}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <span className="text-xs font-normal text-muted-foreground">
                Así verás lo que tienes previsto pagar y el próximo cargo de este contrato.
              </span>
            </label>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={isActive} onChange={event => setIsActive(event.target.checked)} className="h-4 w-4" />
              Contrato activo
            </label>
            <label className={fieldClass}>Notas
              <textarea value={notes} maxLength={1000} rows={3} onChange={event => setNotes(event.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm font-normal" placeholder="Opcional" />
            </label>
            <FormError message={error} />
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {contract ? "Guardar cambios" : "Crear contrato"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
