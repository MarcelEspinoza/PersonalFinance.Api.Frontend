import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle, CheckCircle2, ChevronDown, Download, FileText, Inbox, Loader2, Mail, Pencil, Plus, RefreshCw,
  RotateCcw, Sparkles, Trash2, Upload, X,
} from "lucide-react";
import { PageHeader } from "../../components/PageHeader";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import { cn } from "../../lib/utils";
import { chatErrorMessage } from "../../services/chatService";
import { ContractsService, moneyImpactLabel, notifyContractsChanged } from "../../services/contractsService";
import type {
  ContractDetail, ContractSummary, ContractVersion, ContractVersionStatus, GmailState,
} from "../../types/contracts";
import { money, shortDate } from "../../utils/civilDate";
import { FormError } from "../Trips/TripForms";
import { ContractFormDialog, billingLabels, renewalLabels } from "./ContractForms";

const statusLabels: Record<ContractVersionStatus, string> = {
  pending_match: "Sin asignar",
  stored: "Guardado, sin explicar",
  pending_explanation: "La IA lo está leyendo",
  explained: "Explicado",
  failed: "No se pudo explicar",
};

const gmailMessages: Record<string, { text: string; ok: boolean }> = {
  connected: { text: "Gmail conectado. Revisaremos la etiqueta cada 15 minutos.", ok: true },
  denied: { text: "No diste permiso para leer Gmail. Puedes intentarlo de nuevo cuando quieras.", ok: false },
  error: { text: "No se pudo conectar Gmail. Inténtalo de nuevo.", ok: false },
};

function dateTime(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });
}

function fileSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function contractCopyRequestUrl(contract: ContractDetail, gmailEmail: string | null) {
  const service = contract.service ? ` (${contract.service})` : "";
  const subject = `Solicitud de copia de mi contrato con ${contract.company}`;
  const body = [
    "Hola:",
    "",
    `Soy cliente de ${contract.company}${service}. Les pido una copia completa de mi contrato y de las condiciones generales y particulares que tengo vigentes hoy, incluyendo el precio, la permanencia y la forma de darme de baja.`,
    "",
    "Lo solicito según el artículo 63 del Real Decreto Legislativo 1/2007 (Ley General para la Defensa de los Consumidores y Usuarios) y el artículo 15 del Reglamento (UE) 2016/679 (RGPD). Les agradeceré que me lo envíen en PDF a este correo en el plazo de un mes.",
    "",
    "Mis datos para identificarme:",
    "- Nombre y apellidos: ",
    "- DNI/NIE: ",
    "- Número de cliente o de contrato: ",
    "",
    "Gracias.",
  ].join("\n");
  const params = [
    ["view", "cm"], ["fs", "1"], ["su", subject], ["body", body],
    ...(gmailEmail ? [["authuser", gmailEmail]] : []),
  ].map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
  return `https://mail.google.com/mail/?${params}`;
}

function GmailCard({ state, onChange }: { state: GmailState | null; onChange: (state: GmailState) => void }) {
  const [label, setLabel] = useState(state?.label ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setLabel(state?.label ?? ""); }, [state?.label]);

  const run = async (key: string, action: () => Promise<void>, fallback: string) => {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(chatErrorMessage(err, fallback));
    } finally {
      setBusy(null);
    }
  };

  const connect = () => run("connect", async () => {
    window.location.assign(await ContractsService.connectGmail());
  }, "No se pudo iniciar la conexión con Gmail.");

  if (!state) return null;

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 font-semibold"><Mail className="h-4 w-4" /> Correos de Gmail</h2>
          <p className="text-sm text-muted-foreground">
            La app solo lee los correos que pongas en una etiqueta de Gmail (por ejemplo, con un filtro automático) y los guarda.
            La IA te explica cada correo apenas llega. Nunca envía, borra ni modifica tus correos.
          </p>
        </div>
        {state.connected && (
          <span className="inline-flex items-center gap-1 rounded-full bg-positive-soft px-2.5 py-1 text-xs font-medium text-positive">
            <CheckCircle2 className="h-3.5 w-3.5" /> Conectado
          </span>
        )}
      </div>
      {!state.configured ? (
        <p className="text-sm text-muted-foreground">La conexión con Google no está configurada en el servidor.</p>
      ) : !state.connected ? (
        <div className="space-y-2">
          {state.needsReconnect && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              Google cerró el acceso. Vuelve a conectar Gmail para seguir recibiendo los cambios.
            </p>
          )}
          <Button onClick={() => void connect()} disabled={busy !== null}>
            {busy === "connect" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
            {state.needsReconnect ? "Volver a conectar Gmail" : "Conectar Gmail"}
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm">
            Cuenta: <span className="font-medium">{state.email}</span>
            {state.lastSyncedAt && <span className="text-muted-foreground"> · Última revisión: {dateTime(state.lastSyncedAt)}</span>}
          </p>
          <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
            event.preventDefault();
            void run("label", async () => onChange(await ContractsService.setGmailLabel(label.trim())), "No se pudo guardar la etiqueta.");
          }}>
            <label className="flex flex-col gap-1.5 text-sm font-medium">Etiqueta de Gmail
              <Input value={label} maxLength={100} onChange={event => setLabel(event.target.value)} className="w-56" required />
            </label>
            <Button type="submit" variant="outline" disabled={busy !== null || !label.trim() || label.trim() === state.label}>
              {busy === "label" && <Loader2 className="h-4 w-4 animate-spin" />} Guardar
            </Button>
          </form>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy !== null}
              onClick={() => void run("sync", async () => { onChange(await ContractsService.syncGmail()); notifyContractsChanged(); }, "No se pudo revisar Gmail.")}>
              {busy === "sync" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Revisar ahora
            </Button>
            <Button variant="ghost" disabled={busy !== null} onClick={() => {
              if (!window.confirm("¿Desconectar Gmail? Los contratos y documentos que ya tienes se quedan guardados.")) return;
              void run("disconnect", async () => onChange(await ContractsService.disconnectGmail()), "No se pudo desconectar Gmail.");
            }}>
              {busy === "disconnect" && <Loader2 className="h-4 w-4 animate-spin" />} Desconectar
            </Button>
          </div>
        </div>
      )}
      {state.error && (
        <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {state.error}
        </p>
      )}
      <FormError message={error} />
    </Card>
  );
}

function PendingItem({ version, contracts, onDone }: {
  version: ContractVersion;
  contracts: ContractSummary[];
  onDone: (openContractId?: string) => void;
}) {
  const [mode, setMode] = useState<"idle" | "assign" | "create">("idle");
  const [contractId, setContractId] = useState("");
  const [company, setCompany] = useState(version.suggestedCompany ?? "");
  const [service, setService] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<string | undefined>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      onDone(await action());
    } catch (err) {
      setError(chatErrorMessage(err, fallback));
      setBusy(false);
    }
  };

  return (
    <li className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium">{version.subject ?? "(Sin asunto)"}</p>
          <p className="truncate text-xs text-muted-foreground">{version.sender} · {dateTime(version.receivedAt)}</p>
        </div>
        {mode === "idle" && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy || contracts.length === 0} onClick={() => setMode("assign")}>Asignar a un contrato</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setMode("create")}>Crear contrato</Button>
            <Button size="sm" variant="ghost" disabled={busy} aria-label="Descartar"
              onClick={() => {
                if (!window.confirm("¿Descartar este correo? No se explicará ni se guardará.")) return;
                void run(async () => { await ContractsService.dismiss(version.id); return undefined; }, "No se pudo descartar el correo.");
              }}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
      {mode === "assign" && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
          event.preventDefault();
          void run(async () => { await ContractsService.assign(version.id, contractId); return contractId; }, "No se pudo asignar el correo.");
        }}>
          <select className="h-9 min-w-56 rounded-md border bg-background px-3 text-sm" value={contractId}
            onChange={event => setContractId(event.target.value)} required disabled={busy}>
            <option value="">Elige el contrato…</option>
            {contracts.map(contract => (
              <option key={contract.id} value={contract.id}>{contract.company}{contract.service ? ` · ${contract.service}` : ""}</option>
            ))}
          </select>
          <Button size="sm" type="submit" disabled={busy || !contractId}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Asignar</Button>
          <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => setMode("idle")}>Cancelar</Button>
        </form>
      )}
      {mode === "create" && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
          event.preventDefault();
          void run(async () => (await ContractsService.createFromPending(version.id, company.trim(), service.trim() || null)).id,
            "No se pudo crear el contrato.");
        }}>
          <Input className="w-48" value={company} maxLength={150} placeholder="Empresa" required disabled={busy}
            onChange={event => setCompany(event.target.value)} />
          <Input className="w-48" value={service} maxLength={150} placeholder="Servicio (opcional)" disabled={busy}
            onChange={event => setService(event.target.value)} />
          <Button size="sm" type="submit" disabled={busy || !company.trim()}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Crear</Button>
          <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => setMode("idle")}>Cancelar</Button>
        </form>
      )}
      <FormError message={error} />
    </li>
  );
}

function VersionCard({ version, onChanged }: { version: ContractVersion; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unread = (version.status === "explained" || version.status === "stored") && !version.readAt;
  const retrying = version.status === "pending_explanation" && !!version.lastError;
  const canExplain = version.status === "stored" || version.status === "failed" || retrying;

  const run = async (key: string, action: () => Promise<void>, fallback: string) => {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(chatErrorMessage(err, fallback));
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className={cn("space-y-3 rounded-lg border p-4", unread && "border-amber-300 bg-amber-50/50 dark:border-amber-500/40 dark:bg-amber-500/5")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{version.subject ?? (version.source === "manual" ? "Documento subido" : "(Sin asunto)")}</p>
          <p className="text-xs text-muted-foreground">
            {dateTime(version.receivedAt)}{version.documentType ? ` · ${version.documentType}` : ""} · {statusLabels[version.status]}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canExplain && (
            <Button size="sm" disabled={busy !== null}
              onClick={() => void run("explain", async () => { await ContractsService.explain(version.id); notifyContractsChanged(); onChanged(); }, "No se pudo obtener la explicación.")}>
              {busy === "explain" ? <Loader2 className="h-4 w-4 animate-spin" /> : version.status === "stored" ? <Sparkles className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
              {busy === "explain" ? "Leyendo…" : version.status === "stored" ? "Explícamelo" : "Reintentar"}
            </Button>
          )}
          {unread && (
            <Button size="sm" variant="outline" disabled={busy !== null}
              onClick={() => void run("read", async () => { await ContractsService.markRead(version.id); notifyContractsChanged(); onChanged(); }, "No se pudo marcar como leído.")}>
              {busy === "read" && <Loader2 className="h-4 w-4 animate-spin" />} {version.status === "stored" ? "Ya lo vi" : "Entendido"}
            </Button>
          )}
        </div>
      </div>
      {version.status === "stored" && busy !== "explain" && (
        <p className="text-sm text-muted-foreground">
          Documento guardado. Pulsa "Explícamelo" si quieres que la IA te diga en palabras simples qué cambia.
        </p>
      )}
      {busy === "explain" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> La IA está leyendo el documento. Puede tardar hasta un minuto.</p>
      )}
      {version.status === "pending_explanation" && !retrying && busy !== "explain" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> La IA lo está leyendo. En unos minutos verás la explicación aquí.</p>
      )}
      {(version.status === "failed" || retrying) && version.lastError && busy !== "explain" && (
        <p className="text-sm text-negative">{version.lastError}</p>
      )}
      {version.summary && <p className="text-sm">{version.summary}</p>}
      {version.changes.length > 0 && (
        <ul className="space-y-2">
          {version.changes.map((change, index) => (
            <li key={index} className="text-sm">
              <span className={cn("mr-2 inline-block rounded px-1.5 py-0.5 text-xs font-medium",
                change.impact === "money" ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                  : change.impact === "rights" ? "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300"
                    : "bg-muted text-muted-foreground")}>
                {change.impact === "money" ? "Dinero" : change.impact === "rights" ? "Tus derechos" : "Info"}
              </span>
              <span className="font-medium">{change.title}.</span> {change.detail}
            </li>
          ))}
        </ul>
      )}
      {version.status === "explained" && (
        <div className="grid gap-1 text-sm sm:grid-cols-2">
          <p><span className="text-muted-foreground">Lo que pagas: </span>{moneyImpactLabel(version.moneyImpact, version.impactAmount)}</p>
          {version.effectiveDate && <p><span className="text-muted-foreground">Desde: </span>{shortDate(version.effectiveDate)}</p>}
          {version.actionDescription && (
            <p className="sm:col-span-2">
              <span className="text-muted-foreground">Qué puedes hacer: </span>{version.actionDescription}
              {version.actionDeadline && <span className="font-medium"> (hasta el {shortDate(version.actionDeadline)})</span>}
            </p>
          )}
          {version.reminderId && <p className="text-xs text-muted-foreground sm:col-span-2">Te creamos un recordatorio antes de la fecha límite.</p>}
        </div>
      )}
      {version.documents.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {version.documents.map(document => (
            <Button key={document.id} size="sm" variant="ghost" disabled={busy !== null}
              onClick={() => void run(`doc-${document.id}`, () => ContractsService.download(document.id, document.fileName), "No se pudo descargar el documento.")}>
              {busy === `doc-${document.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {document.fileName} <span className="text-muted-foreground">({fileSize(document.size)})</span>
            </Button>
          ))}
        </div>
      )}
      <FormError message={error} />
    </li>
  );
}

function ContractDetailPanel({ contract, gmailEmail, onEdit, onDeleted, onChanged }: {
  contract: ContractDetail;
  gmailEmail: string | null;
  onEdit: () => void;
  onDeleted: () => void;
  onChanged: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setBusy("upload");
    setError(null);
    try {
      await ContractsService.upload(contract.id, file);
      onChanged();
    } catch (err) {
      setError(chatErrorMessage(err, "No se pudo subir el documento."));
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const remove = async () => {
    if (!window.confirm(`¿Borrar el contrato de ${contract.company} con todos sus documentos? No se puede deshacer.`)) return;
    setBusy("delete");
    setError(null);
    try {
      await ContractsService.remove(contract.id);
      notifyContractsChanged();
      onDeleted();
    } catch (err) {
      setError(chatErrorMessage(err, "No se pudo borrar el contrato."));
      setBusy(null);
    }
  };

  const facts: Array<[string, string | null]> = [
    ["Precio", contract.price != null
      ? `${money(contract.price)}${contract.billingFrequency ? ` · ${billingLabels[contract.billingFrequency].toLowerCase()}` : ""}` : null],
    ["Inicio", contract.startDate ? shortDate(contract.startDate) : null],
    ["Fin", contract.endDate ? shortDate(contract.endDate) : null],
    ["Permanencia hasta", contract.commitmentEndDate ? shortDate(contract.commitmentEndDate) : null],
    ["Renovación", contract.renewalType ? renewalLabels[contract.renewalType] : null],
    ["Cómo darse de baja", contract.cancellationMethod],
    ["Preaviso", contract.cancellationNoticeDays != null ? `${contract.cancellationNoticeDays} días` : null],
    ["Concepto", contract.conceptName],
    ["Dominios de correo", contract.senderDomains],
  ];

  return (
    <div className="space-y-5 border-t pt-4">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onEdit} disabled={busy !== null}><Pencil className="h-4 w-4" /> Editar</Button>
        <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => fileInput.current?.click()}>
          {busy === "upload" ? <><Loader2 className="h-4 w-4 animate-spin" /> Subiendo y analizando…</> : <><Upload className="h-4 w-4" /> Subir contrato (PDF o texto)</>}
        </Button>
        <input ref={fileInput} type="file" accept="application/pdf,.pdf,text/plain,.txt" className="hidden"
          onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); }} />
        {!contract.versions.some(version => version.source === "manual") && (
          <Button size="sm" variant="outline" disabled={busy !== null}
            title="Abre Gmail con un correo ya escrito para pedir a la empresa una copia de tu contrato"
            onClick={() => window.open(contractCopyRequestUrl(contract, gmailEmail), "_blank", "noopener,noreferrer")}>
            <Mail className="h-4 w-4" /> Pedir copia del contrato
          </Button>
        )}
        <Button size="sm" variant="ghost" className="text-negative" disabled={busy !== null} onClick={() => void remove()}>
          {busy === "delete" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Borrar
        </Button>
      </div>
      <FormError message={error} />
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {facts.filter(([, value]) => value).map(([label, value]) => (
          <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>
        ))}
      </dl>
      {contract.billing && (
        <div className="rounded-lg bg-muted/50 p-3 text-sm">
          <p className="font-medium">En tus finanzas</p>
          {contract.billing.ruleAmount != null && <p>Pago recurrente previsto: {money(contract.billing.ruleAmount)}</p>}
          {contract.billing.nextDueDate && (
            <p>Próximo cargo: {shortDate(contract.billing.nextDueDate)}{contract.billing.nextAmount != null ? ` · ${money(contract.billing.nextAmount)}` : ""}</p>
          )}
          {contract.billing.ruleAmount == null && !contract.billing.nextDueDate && (
            <p className="text-muted-foreground">No hay pagos previstos para este concepto.</p>
          )}
        </div>
      )}
      {contract.notes && <p className="whitespace-pre-line text-sm text-muted-foreground">{contract.notes}</p>}
      <div className="space-y-3">
        <h3 className="font-semibold">Historial de documentos y cambios</h3>
        {contract.versions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Todavía no hay documentos. Sube el contrato, pídele una copia a {contract.company} con "Pedir copia del contrato" o espera a que llegue un correo suyo a tu etiqueta de Gmail.
          </p>
        ) : (
          <ul className="space-y-3">
            {contract.versions.map(version => <VersionCard key={version.id} version={version} onChanged={onChanged} />)}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function ContractsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [contracts, setContracts] = useState<ContractSummary[] | null>(null);
  const [pending, setPending] = useState<ContractVersion[]>([]);
  const [gmail, setGmail] = useState<GmailState | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ContractDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [formContract, setFormContract] = useState<ContractDetail | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [list, pendingList, gmailState] = await Promise.all([
        ContractsService.list(), ContractsService.pending(), ContractsService.gmail(),
      ]);
      setContracts(list);
      setPending(pendingList);
      setGmail(gmailState);
    } catch (err) {
      setError(chatErrorMessage(err, "No se pudieron cargar tus contratos."));
    }
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      setDetail(await ContractsService.get(id));
    } catch (err) {
      setError(chatErrorMessage(err, "No se pudo cargar el contrato."));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => { void loadAll(); }, [loadAll]);

  useEffect(() => {
    const result = searchParams.get("gmail");
    if (!result) return;
    setNotice(gmailMessages[result] ?? gmailMessages.error);
    const next = new URLSearchParams(searchParams);
    next.delete("gmail");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const toggle = (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      setDetail(null);
      return;
    }
    setExpandedId(id);
    setDetail(null);
    void loadDetail(id);
  };

  const refreshExpanded = () => {
    void loadAll();
    if (expandedId) void loadDetail(expandedId);
  };

  const openContract = (id?: string) => {
    void loadAll();
    notifyContractsChanged();
    if (id) {
      setExpandedId(id);
      setDetail(null);
      void loadDetail(id);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contratos"
        description="Guarda tus contratos y entiende, en palabras simples, cada cambio de condiciones que te envían las empresas."
        actions={<Button onClick={() => setFormContract(null)}><Plus className="h-4 w-4" /> Nuevo contrato</Button>}
      />
      {notice && (
        <div role="status" className={cn("flex items-start justify-between gap-2 rounded-lg border p-3 text-sm",
          notice.ok ? "border-positive/30 bg-positive-soft text-positive" : "border-negative/20 bg-negative-soft text-negative")}>
          {notice.text}
          <button type="button" aria-label="Cerrar" onClick={() => setNotice(null)}><X className="h-4 w-4" /></button>
        </div>
      )}
      {error && (
        <div className="space-y-2">
          <FormError message={error} />
          <Button size="sm" variant="outline" onClick={() => void loadAll()}>Reintentar</Button>
        </div>
      )}
      <GmailCard state={gmail} onChange={state => { setGmail(state); void loadAll(); }} />
      {pending.length > 0 && (
        <Card className="space-y-3 p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Inbox className="h-4 w-4" /> Correos sin asignar ({pending.length})</h2>
          <p className="text-sm text-muted-foreground">No sabemos de qué contrato son. Asígnalos para guardarlos en su contrato.</p>
          <ul className="space-y-3">
            {pending.map(version => (
              <PendingItem key={version.id} version={version} contracts={contracts ?? []} onDone={openContract} />
            ))}
          </ul>
        </Card>
      )}
      {contracts === null && !error ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando contratos…</p>
      ) : contracts && contracts.length === 0 ? (
        <Card className="space-y-2 p-8 text-center">
          <FileText className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="font-medium">Aún no tienes contratos</p>
          <p className="text-sm text-muted-foreground">Crea uno (luz, internet, seguro…) y sube el PDF, o conecta Gmail para que lleguen solos.</p>
        </Card>
      ) : (
        <ul className="space-y-3">
          {contracts?.map(contract => {
            const expanded = expandedId === contract.id;
            return (
              <li key={contract.id}>
                <Card className={cn("p-4", !contract.isActive && "opacity-70")}>
                  <button type="button" className="flex w-full items-center justify-between gap-3 text-left"
                    aria-expanded={expanded} onClick={() => toggle(contract.id)}>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {contract.company}
                        {contract.service && <span className="font-normal text-muted-foreground">· {contract.service}</span>}
                        {!contract.isActive && <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-normal">Inactivo</span>}
                        {contract.unreadCount > 0 && (
                          <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-medium text-white">
                            {contract.unreadCount} {contract.unreadCount === 1 ? "novedad" : "novedades"}
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {contract.price != null && `${money(contract.price)}${contract.billingFrequency ? ` ${billingLabels[contract.billingFrequency].toLowerCase()}` : ""} · `}
                        {contract.versionCount} {contract.versionCount === 1 ? "documento" : "documentos"}
                        {contract.commitmentEndDate && ` · Permanencia hasta ${shortDate(contract.commitmentEndDate)}`}
                        {contract.conceptName && ` · ${contract.conceptName}`}
                      </p>
                    </div>
                    <ChevronDown className={cn("h-5 w-5 shrink-0 transition-transform", expanded && "rotate-180")} />
                  </button>
                  {expanded && (
                    detail?.id === contract.id ? (
                      <ContractDetailPanel contract={detail} gmailEmail={gmail?.connected ? gmail.email : null} onEdit={() => setFormContract(detail)}
                        onChanged={refreshExpanded}
                        onDeleted={() => { setExpandedId(null); setDetail(null); void loadAll(); }} />
                    ) : detailLoading ? (
                      <p className="flex items-center gap-2 border-t pt-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
                    ) : null
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Las explicaciones las genera una IA y pueden tener errores. Ante una decisión importante, revisa el documento original.
      </p>
      {formContract !== undefined && (
        <ContractFormDialog contract={formContract} onClose={() => setFormContract(undefined)}
          onSaved={(saved, created) => {
            setFormContract(undefined);
            void loadAll();
            if (created || expandedId === saved.id) {
              setExpandedId(saved.id);
              setDetail(saved);
            }
          }} />
      )}
    </div>
  );
}
