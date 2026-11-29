import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  Coins,
  Info,
  Layers3,
  List,
  Loader2,
  MessageCircle,
  MinusCircle,
  Pencil,
  PiggyBank,
  Plus,
  ShieldCheck,
  Tags,
  Undo2,
  Upload,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "../../components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { ImportAssistantPanel } from "../../components/Imports/ImportAssistantPanel";
import { ImportConceptPicker } from "../../components/Imports/ImportConceptPicker";
import { PlannedEntryPickerDialog } from "../../components/Imports/PlannedEntryPickerDialog";
import { PayrollReviewDialog } from "../../components/Ledger/PayrollReviewDialog";
import { SharedExpenseDialog } from "../../components/Imports/SharedExpenseDialog";
import {
  directionForAmount,
  formatAmount,
  formatCivilDate,
  normalizeReminderRepeat,
  plannedEntryLabel,
  plannedAllocationsFor,
  remainingIncludingRows,
  remainingText,
  truncateText,
} from "../../components/Imports/importAssistantUtils";
import { cn, normalizeSearchText } from "../../lib/utils";
import { LedgerService, ledgerErrorMessage } from "../../services/ledgerService";
import { ReminderService } from "../../services/reminderService";
import { settlementService } from "../../services/settlementService";
import { pasanacoService } from "../../services/pasanacoService";
import { ConceptKind, ConceptNature } from "../../types/ledger";
import type {
  Account,
  ChartGroup,
  ImportBatchResult,
  ImportChatActionType,
  ImportChatMessage,
  ImportChatProposedAction,
  ImportFinding,
  ImportReview,
  ImportRow,
  ImportSplitTarget,
  ImportPlannedAllocation,
  PlannedAllocationSaveOptions,
  PlannedCandidate,
  PendingImport,
  UpdateLedgerEntryPayload,
} from "../../types/ledger";
import { useImportProgress } from "../../contexts/ImportProgressContext";
import { money, monthLabel, shortDate } from "../../utils/civilDate";

function monthName(firstDay: string): string {
  return monthLabel(Number(firstDay.slice(0, 4)), Number(firstDay.slice(5, 7)));
}

const PAYROLL_CONCEPT_NAME = "Nómina";

/** A payroll can open the month it was received in or the next one; the next one comes first. */
function payrollMonthOptions(row: ImportRow) {
  const received = row.settledDate ?? row.valueDate;
  const year = Number(received.slice(0, 4));
  const month = Number(received.slice(5, 7));
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  return [next, { year, month }].map((option) => ({
    ...option,
    key: `${option.year}-${option.month}`,
    label: monthLabel(option.year, option.month),
  }));
}

const findingStyle: Record<string, { box: string; icon: ReactNode }> = {
  ok: { box: "border-positive/30 bg-positive-soft/40", icon: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-positive" /> },
  warning: { box: "border-warning/30 bg-warning-soft/40", icon: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" /> },
  info: { box: "bg-muted/30", icon: <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" /> },
};

const SHARED_EXPENSE_CONCEPT_NAME = "Anticipos y devoluciones de gastos compartidos";

const explainReviewPrompt =
  "Explícame la revisión con este formato: En resumen (1–2 líneas), Qué hacer (máximo 5 pasos numerados) y Detalle (una línea por aviso). Sé breve.";

const createdBatchMessage = (result: ImportBatchResult) => {
  const confirmed = result.confirmedPendingRows ?? 0;
  const confirmedText =
    confirmed === 1
      ? " Además, 1 movimiento que seguía pendiente se ha marcado como pagado."
      : confirmed > 1
        ? ` Además, ${confirmed} movimientos que seguían pendientes se han marcado como pagados.`
        : "";
  return `Lote creado: ${result.acceptedRows} filas para revisar.${confirmedText}`;
};

type ChatActionState = "pending" | "running" | "done" | "dismissed" | "failed";

type ImportChatAction = ImportChatProposedAction & { state: ChatActionState; error?: string };

type ImportChatEntry = ImportChatMessage & { actions?: ImportChatAction[]; issues?: string[] };

class ChatActionError extends Error {}

const chatActionNote: Partial<Record<ChatActionState, string>> = {
  done: "El usuario confirmó",
  dismissed: "El usuario descartó",
  failed: "No se pudo aplicar",
};

/** Historial que se reenvía al asistente: solo texto, más lo que el usuario decidió sobre cada propuesta. */
const toChatHistory = (entries: ImportChatEntry[]): ImportChatMessage[] =>
  entries.map(({ role, content, actions }) => {
    const notes = (actions ?? [])
      .filter((action) => chatActionNote[action.state])
      .map((action) => `[${chatActionNote[action.state]}: ${action.summary}]`);
    return { role, content: notes.length > 0 ? `${content}\n${notes.join("\n")}` : content };
  });

const chatActionIcons: Record<ImportChatActionType, typeof Tags> = {
  set_row_concept: Tags,
  create_concept: Plus,
  link_planned: CalendarClock,
  link_reminder: Bell,
  link_settlement: Users,
  unlink_obligation: Undo2,
  allocate_planned: Layers3,
  share_expense: Users,
  unlink_planned: Undo2,
  skip_planned: MinusCircle,
  update_planned: Pencil,
  create_reminder: Bell,
  pay_pasanaco_quota: Coins,
  create_pasanaco: PiggyBank,
};

const pasanacoRoundMonth = (startYear: number, startMonth: number, round: number) =>
  new Date(startYear, startMonth - 1 + round - 1, 1).toLocaleDateString("es-ES", { month: "long", year: "numeric" });

/** "open"/"minimized" only differ on small screens, where the panel is a bottom sheet. */
type AssistantView = "closed" | "open" | "minimized";

/** Loads the review together with the planned entries its rows can be deducted from. */
const fetchReviewData = async (
  batchId: string,
  withCandidates = true,
): Promise<{ review: ImportReview; candidates: PlannedCandidate[]; candidateWarning: string | null }> => {
  const [review, candidateData] = await Promise.all([
    LedgerService.getImportReview(batchId),
    withCandidates
      ? LedgerService.getPlannedCandidates(batchId)
          .then((candidates) => ({ candidates, warning: null }))
          .catch((err: unknown): { candidates: PlannedCandidate[]; warning: string } => ({
            candidates: [],
            warning: ledgerErrorMessage(err, "No se han podido cargar los previstos. Sus opciones no están disponibles; recarga la revisión."),
          }))
      : { candidates: [], warning: null },
  ]);
  return {
    review,
    candidates: review.status === "Applied" ? [] : candidateData.candidates,
    candidateWarning: candidateData.warning,
  };
};

const rowQuestion = (row: ImportRow) =>
  `Sobre el movimiento del ${formatCivilDate(row.valueDate)} «${truncateText(row.rawDescription, 60)}» de ${formatAmount(row.amount, row.currency)}: `;

const findingQuestion = (finding: ImportFinding) => {
  const detail = truncateText(finding.detail ?? "", 160);
  return `Sobre el aviso «${finding.title}»${detail ? ` (${detail})` : ""}: `;
};

const groupQuestion = (description: string, count: number, total: number) =>
  `Sobre el comercio «${truncateText(description, 60)}» (${count === 1 ? "1 movimiento" : `${count} movimientos`}, total ${money(total)}): `;

/** Days in advance a proposed reminder starts notifying (1 when the assistant doesn't say). */
const reminderNoticeDays = (action: ImportChatProposedAction) => Math.max(0, Math.round(action.notifyDaysBefore ?? 1));

export function ImportsPage() {
  const importProgress = useImportProgress();
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [review, setReview] = useState<ImportReview | null>(null);
  const [pendingImports, setPendingImports] = useState<PendingImport[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [showNewAccount, setShowNewAccount] = useState(false);
  const [newAccountName, setNewAccountName] = useState("");
  const [newAccountEntity, setNewAccountEntity] = useState("");
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [reviewMode, setReviewMode] = useState<"groups" | "unassigned" | "rows">("groups");
  const [assistantView, setAssistantView] = useState<AssistantView>("closed");
  const [plannedCandidates, setPlannedCandidates] = useState<PlannedCandidate[]>([]);
  const [candidateWarning, setCandidateWarning] = useState<string | null>(null);
  const [plannedPickerRow, setPlannedPickerRow] = useState<ImportRow | null>(null);
  const [plannedPickerSaving, setPlannedPickerSaving] = useState(false);
  const [plannedPickerError, setPlannedPickerError] = useState<string | null>(null);
  const [conceptRow, setConceptRow] = useState<ImportRow | null>(null);
  const [conceptGroups, setConceptGroups] = useState<ChartGroup[]>([]);
  const [newConceptName, setNewConceptName] = useState("");
  const [newConceptGroupId, setNewConceptGroupId] = useState("");
  const [newConceptNature, setNewConceptNature] = useState<ConceptNature>(ConceptNature.Variable);
  const [saveConceptRule, setSaveConceptRule] = useState(true);
  const [creatingConcept, setCreatingConcept] = useState(false);
  const [splitRow, setSplitRow] = useState<ImportRow | null>(null);
  const [payrollBoundaryId, setPayrollBoundaryId] = useState<string | null>(null);
  const [sharedExpenseRow, setSharedExpenseRow] = useState<ImportRow | null>(null);
  const [settlementRow, setSettlementRow] = useState<ImportRow | null>(null);
  const [settlementTargets, setSettlementTargets] = useState<ImportSplitTarget[]>([]);
  const [settlementTargetId, setSettlementTargetId] = useState("");
  const [settlementLoading, setSettlementLoading] = useState(false);
  const [settlementSaving, setSettlementSaving] = useState(false);
  const [settlementError, setSettlementError] = useState<string | null>(null);
  const [settlementReload, setSettlementReload] = useState(0);
  const [splitParts, setSplitParts] = useState<Array<{ conceptId: string; amount: string; target: string; search: string }>>([]);
  const [splitTargets, setSplitTargets] = useState<ImportSplitTarget[]>([]);
  const [splitTargetsLoading, setSplitTargetsLoading] = useState(false);
  const [splitTargetsError, setSplitTargetsError] = useState<string | null>(null);
  const [splitTargetsReload, setSplitTargetsReload] = useState(0);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [savingSplit, setSavingSplit] = useState(false);
  const splitRowId = splitRow?.id;
  const splitBatchId = review?.id;
  const settlementRowId = settlementRow?.id;
  const settlementBatchId = review?.id;
  useEffect(() => {
    if (!settlementRowId || !settlementBatchId) return;
    let active = true;
    setSettlementLoading(true);
    setSettlementError(null);
    LedgerService.getImportSplitTargets(settlementBatchId)
      .then(targets => { if (active) setSettlementTargets(targets.filter(target => target.kind === "settlement")); })
      .catch(loadError => { if (active) setSettlementError(ledgerErrorMessage(loadError, "No se han podido cargar las liquidaciones.")); })
      .finally(() => { if (active) setSettlementLoading(false); });
    return () => { active = false; };
  }, [settlementRowId, settlementBatchId, settlementReload]);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 3000);
    return () => window.clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (!splitRowId || !splitBatchId) return;
    let active = true;
    setSplitTargetsLoading(true);
    setSplitTargetsError(null);
    LedgerService.getImportSplitTargets(splitBatchId)
      .then(targets => { if (active) setSplitTargets(targets); })
      .catch(loadError => {
        if (active) setSplitTargetsError(ledgerErrorMessage(loadError, "No se han podido cargar los pendientes."));
      })
      .finally(() => { if (active) setSplitTargetsLoading(false); });
    return () => { active = false; };
  }, [splitRowId, splitBatchId, splitTargetsReload]);
  const importWorking =
    importProgress.status === "preparing" ||
    importProgress.status === "uploading" ||
    importProgress.status === "processing";

  const loadAccounts = async () => {
    setLoading(true);
    try {
      const [loaded, pending] = await Promise.all([
        LedgerService.getAccounts(),
        LedgerService.getPendingImports(),
      ]);
      setAccounts(loaded);
      setPendingImports(pending);
      setAccountId((current) => current || loaded[0]?.id || "");
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se han podido cargar las cuentas y las importaciones pendientes."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAccounts();
  }, []);

  const reloadReview = async (batchId: string, withCandidates = true) => {
    const data = await fetchReviewData(batchId, withCandidates);
    setReview(data.review);
    setPlannedCandidates(data.candidates);
    setCandidateWarning(data.candidateWarning);
  };

  const resumeImport = async (batchId: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const data = await fetchReviewData(batchId);
      setReview(data.review);
      setPlannedCandidates(data.candidates);
      setCandidateWarning(data.candidateWarning);
      setAccountId(data.review.accountId);
      setFile(null);
      setChatMessages([]);
      setAssistantView("closed");
      setMessage("Has retomado el mismo lote con sus cambios guardados. El chat y las propuestas pendientes de otra pestaña no se transfieren: conserva esa pestaña como referencia.");
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido retomar la importación."));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const result = importProgress.result;
    if (importProgress.status !== "completed" || !result || review) return;

    let active = true;
    void fetchReviewData(result.id)
      .then((data) => {
        if (!active) return;
        setReview(data.review);
        setPlannedCandidates(data.candidates);
        setCandidateWarning(data.candidateWarning);
        setMessage(createdBatchMessage(result));
      })
      .catch((err) => {
        if (active) setError(ledgerErrorMessage(err, "No se ha podido cargar el lote importado."));
      });
    return () => {
      active = false;
    };
  }, [importProgress.status, importProgress.result, review]);

  const openNewAccount = () => {
    setNewAccountName("");
    setNewAccountEntity("");
    setShowNewAccount(true);
  };

  const createAccount = async (event: FormEvent) => {
    event.preventDefault();
    const name = newAccountName.trim();
    if (!name) return;

    setCreatingAccount(true);
    setError(null);
    try {
      const created = await LedgerService.createAccount({
        name,
        type: "checking",
        currency: "EUR",
        openingBalance: 0,
        openingDate: new Date().toISOString().slice(0, 10),
        entity: newAccountEntity.trim() || undefined,
      });
      setAccounts((current) => [...current, created]);
      setAccountId(created.id);
      setShowNewAccount(false);
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido crear la cuenta."));
    } finally {
      setCreatingAccount(false);
    }
  };


  const upload = async () => {
    if (!accountId || !file) {
      setError("Selecciona una cuenta y un CSV.");
      return;
    }

    setError(null);
    setMessage(null);
    try {
      const result = await importProgress.startImport(accountId, file);
      await reloadReview(result.id);
      setMessage(createdBatchMessage(result));
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido importar el CSV."));
    }
  };

  const prepareCategoriesAndRules = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const chart = await LedgerService.seedChartOfAccounts();
      const mappings = await LedgerService.seedImportMappings();
      setMessage(
        `Categorías preparadas: ${chart.conceptsCreated} nuevas; ${mappings.created} reglas añadidas y ${mappings.updated} actualizadas.`,
      );
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se han podido preparar las categorías y reglas."));
    } finally {
      setBusy(false);
    }
  };

  const updateConcept = async (row: ImportRow, conceptId: string) => {
    if (!review) return;
    setBusy(true);
    setError(null);
    try {
      await LedgerService.selectImportConcept(review.id, row.id, conceptId || null);
      await reloadReview(review.id);
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido guardar el concepto."));
    } finally {
      setBusy(false);
    }
  };

  const openCreateConcept = async (row: ImportRow) => {
    setBusy(true);
    setError(null);
    try {
      const chart = await LedgerService.getChartOfAccounts();
      const kind: ConceptKind = row.amount >= 0 ? ConceptKind.Income : ConceptKind.Expense;
      const groups = chart.groups.filter(
        (group) => (group.kind === kind || group.kind === ConceptKind.Transfer) && group.isActive,
      );
      if (groups.length === 0) {
        setError("No hay grupos activos para ese tipo de movimiento.");
        return;
      }
      setConceptGroups(groups);
      setNewConceptGroupId(groups.find((group) => group.kind === kind)?.id ?? groups[0].id);
      setNewConceptName("");
      setNewConceptNature(ConceptNature.Variable);
      setSaveConceptRule(row.amount < 0 && !row.rawDescription.toUpperCase().includes("TRANSFER"));
      setConceptRow(row);
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se han podido cargar las categorías."));
    } finally {
      setBusy(false);
    }
  };

  const createConceptForRow = async (event: FormEvent) => {
    event.preventDefault();
    if (!review || !conceptRow) return;

    setCreatingConcept(true);
    setError(null);
    try {
      await LedgerService.createImportConcept(review.id, conceptRow.id, {
        groupId: newConceptGroupId,
        name: newConceptName.trim(),
        nature: newConceptNature,
        saveForFuture: saveConceptRule,
      });
      await reloadReview(review.id);
      setConceptRow(null);
      setMessage(
        saveConceptRule
          ? `Categoría «${newConceptName.trim()}» creada y guardada para futuras filas de este comercio.`
          : `Categoría «${newConceptName.trim()}» creada y asignada a esta fila.`,
      );
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido crear la categoría."));
    } finally {
      setCreatingConcept(false);
    }
  };

  const splitConceptOptions = (amount: number) => {
    const rowKind = amount >= 0 ? ConceptKind.Income : ConceptKind.Expense;
    const ownAccountConceptIds = new Set(accounts.map((account) => account.transferConceptId).filter(Boolean));
    return (review?.concepts ?? []).filter((concept) => {
      const kind = concept.kind.toLowerCase();
      return kind === rowKind || (kind === ConceptKind.Transfer &&
        concept.name !== SHARED_EXPENSE_CONCEPT_NAME && !ownAccountConceptIds.has(concept.id));
    });
  };

  const openSplitRow = (row: ImportRow) => {
    setSplitError(null);
    const existing = row.allocations ?? [];
    const firstConcept = row.confirmedConceptId ?? row.suggestedConceptId ?? "";
    const firstAmount = existing[0]?.amount ?? Math.floor(Math.abs(row.amount) * 50) / 100;
    const secondAmount = existing[1]?.amount ?? Math.abs(row.amount) - firstAmount;
    setSplitParts(existing.length > 0
      ? existing.map((part) => ({
          conceptId: part.conceptId, amount: String(part.amount), search: "",
          target: part.plannedEntryId ? `planned:${part.plannedEntryId}` :
            part.settlementId ? `settlement:${part.settlementId}` : "",
        }))
      : [
          { conceptId: firstConcept, amount: firstAmount.toFixed(2), target: "", search: "" },
          { conceptId: "", amount: secondAmount.toFixed(2), target: "", search: "" },
        ]);
    setSplitTargetsLoading(true);
    setSplitRow(row);
  };

  const saveRowSplit = async (event: FormEvent) => {
    event.preventDefault();
    if (!review || !splitRow || splitTargetsLoading || splitTargetsError || savingSplit) return;
    const allocations = splitParts.map((part) => ({
      conceptId: part.conceptId,
      amount: Number(part.amount.replace(",", ".")),
      plannedEntryId: part.target.startsWith("planned:") ? part.target.slice("planned:".length) : null,
      settlementId: part.target.startsWith("settlement:") ? part.target.slice("settlement:".length) : null,
    }));
    const totalCents = allocations.reduce((sum, part) => sum + Math.round(part.amount * 100), 0);
    if (allocations.length < 2 || allocations.length > 3 ||
        allocations.some((part) => !part.conceptId || !Number.isFinite(part.amount) || part.amount <= 0) ||
        new Set(allocations.map((part) => part.conceptId)).size !== allocations.length ||
        totalCents !== Math.round(Math.abs(splitRow.amount) * 100)) {
      setSplitError("Indica 2 o 3 conceptos distintos y reparte el importe completo del movimiento.");
      return;
    }

    setSavingSplit(true);
    setSplitError(null);
    setMessage(null);
    try {
      await LedgerService.splitImportRow(review.id, splitRow.id, { allocations });
      await reloadReview(review.id);
      setSplitRow(null);
      setMessage("División guardada. Los vínculos se harán efectivos al aplicar la importación.");
    } catch (err) {
      setSplitError(ledgerErrorMessage(err, "No se ha podido dividir el movimiento."));
    } finally {
      setSavingSplit(false);
    }
  };

  const updateGroupConcept = async (normalizedDescription: string, conceptId: string) => {
    if (!review) return;
    setBusy(true);
    setError(null);
    try {
      await LedgerService.selectImportGroupConcept(
        review.id,
        normalizedDescription,
        conceptId || null,
      );
      await reloadReview(review.id);
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido clasificar el grupo."));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!review) return;
    const linkedRows = review.rows.filter((row) => plannedAllocationsFor(row).length > 0).length;
    const linkedText =
      linkedRows === 0
        ? ""
        : linkedRows === 1
          ? " 1 movimiento se descontará de su previsto."
          : ` ${linkedRows} movimientos se descontarán de sus previstos.`;
    const sharedRows = review.rows.filter((row) => row.status === "Pending" &&
      row.allocations.some((part) => part.counterpartyId)).length;
    const sharedText = sharedRows > 0 ? ` Se registrarán ${sharedRows} gastos compartidos y sus importes por cobrar en Liquidaciones.` : "";
    const obligationRows = review.rows.filter((row) => row.status === "Pending" &&
      (row.reminderId || row.settlementId)).length;
    const obligationText = obligationRows > 0
      ? ` ${obligationRows} movimientos actualizarán sus recordatorios o liquidaciones, sin duplicar cobros ni pagos.`
      : "";
    if (!window.confirm(`¿Aplicar las filas con concepto al libro contable?${linkedText}${sharedText}${obligationText}`)) return;

    setBusy(true);
    setError(null);
    try {
      const result = await LedgerService.applyImport(review.id);
      setPendingImports((current) => current.filter((batch) => batch.id !== review.id));
      const settlementText = result.settlementPayments
        ? ` ${result.settlementPayments} transferencias apuntadas en Liquidaciones.`
        : "";
      setMessage(
        `Importación aplicada: ${result.applied} movimientos; ${result.matchedForecasts} previsiones actualizadas.${settlementText}`,
      );
      importProgress.clearImport();
      if (!result.payrollBoundaryIds?.length) {
        navigate("/dashboard");
        return;
      }
      setPayrollBoundaryId(result.payrollBoundaryIds[result.payrollBoundaryIds.length - 1]);
      // Applied batches have no planned candidates (the endpoint rejects them).
      await reloadReview(review.id, false);
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido aplicar el lote."));
    } finally {
      setBusy(false);
    }
  };

  const suggestPending = async () => {
    if (!review) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await LedgerService.seedChartOfAccounts();
      await LedgerService.seedImportMappings();
      const result = await LedgerService.suggestImport(review.id);
      await reloadReview(review.id);
      setReviewMode(result.remaining > 0 ? "unassigned" : "groups");
      setMessage(
        `Clasificación automática: ${result.mapped} por reglas específicas, ${result.suggested} por IA, ${result.fallback} por reglas generales y ${result.remaining} pendientes.${result.aiWarning ? ` IA: ${result.aiWarning}` : ""}`,
      );
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido completar la clasificación automática."));
    } finally {
      setBusy(false);
    }
  };

  const resetImport = () => {
    setReview(null);
    setPlannedCandidates([]);
    setCandidateWarning(null);
    setPlannedPickerRow(null);
    setSharedExpenseRow(null);
    setFile(null);
    setChatMessages([]);
    setChatInput("");
    setAssistantView("closed");
    setReviewMode("groups");
    importProgress.clearImport();
    setMessage(null);
    setError(null);
  };

  const discardPendingImport = async (batch: Pick<PendingImport, "id" | "fileName">) => {
    if (!window.confirm(`¿Descartar la importación de "${batch.fileName ?? "Extracto sin nombre"}"? Quedará marcada como descartada y se eliminará su borrador, sin modificar los movimientos ya guardados.`)) return;

    setBusy(true);
    setError(null);
    try {
      await LedgerService.discardImport(batch.id);
      setPendingImports((current) => current.filter((item) => item.id !== batch.id));
      if (review?.id === batch.id) resetImport();
      setMessage("Importación descartada. Ya no aparecerá entre las pendientes.");
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido descartar esta importación."));
    } finally {
      setBusy(false);
    }
  };

  const discardImport = async () => {
    if (!review) return;
    if (review.status === "Applied") {
      resetImport();
      return;
    }
    await discardPendingImport(review);
  };

  const [chatMessages, setChatMessages] = useState<ImportChatEntry[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);

  const expandAssistant = useCallback(() => setAssistantView("open"), []);
  const minimizeAssistant = useCallback(() => setAssistantView("minimized"), []);
  const closeAssistant = useCallback(() => setAssistantView("closed"), []);
  const toggleAssistant = () => setAssistantView((view) => (view === "open" ? "closed" : "open"));

  const askAssistant = async (text: string) => {
    if (!text || !review) return;

    const history = toChatHistory(chatMessages);
    setChatMessages((current) => [...current, { role: "user", content: text }]);
    setChatBusy(true);
    try {
      const result = await LedgerService.chatImport(review.id, text, history);
      const actions: ImportChatAction[] = (result.proposedActions ?? []).map((action) => ({
        ...action,
        state: "pending",
      }));
      setChatMessages((current) => [...current, {
        role: "assistant", content: result.reply, actions, issues: result.unrecognized ?? [],
      }]);
      if (result.appliedChanges > 0) {
        await reloadReview(review.id);
      }
    } catch (err) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: ledgerErrorMessage(err, "No he podido responder ahora mismo.") },
      ]);
    } finally {
      setChatBusy(false);
    }
  };

  const sendChat = () => {
    const text = chatInput.trim();
    if (!text || !review || chatBusy || review.status === "Applied") return;
    setChatInput("");
    void askAssistant(text);
  };

  const explainReview = () => {
    setAssistantView("open");
    void askAssistant(explainReviewPrompt);
  };

  /** Opens the assistant with a question about something on screen, without sending it. */
  const askAbout = (question: string) => {
    setAssistantView("open");
    setChatInput(question);
    // Wait for the panel to mount before focusing its input.
    window.setTimeout(() => {
      const input = chatInputRef.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    }, 0);
  };

  const openPlannedPicker = (row: ImportRow) => {
    setPlannedPickerError(null);
    setPlannedPickerRow(row);
  };

  const closePlannedPicker = () => {
    if (plannedPickerSaving) return;
    setPlannedPickerRow(null);
    setPlannedPickerError(null);
  };

  const savePlannedLink = async (
    plannedEntryId: string | null,
    allocations?: ImportPlannedAllocation[],
    options?: PlannedAllocationSaveOptions,
  ) => {
    if (!review || !plannedPickerRow) return;
    const batchId = review.id;
    setPlannedPickerSaving(true);
    setPlannedPickerError(null);
    try {
      if (allocations) {
        await LedgerService.setRowPlannedAllocations(batchId, plannedPickerRow.id, allocations, options);
      } else {
        await LedgerService.setRowPlannedEntry(batchId, plannedPickerRow.id, plannedEntryId);
      }
    } catch (err) {
      setPlannedPickerError(
        ledgerErrorMessage(
          err,
          allocations ? "No se ha podido guardar el reparto." :
            plannedEntryId ? "No se ha podido vincular el movimiento al previsto." : "No se ha podido quitar el vínculo.",
        ),
      );
      setPlannedPickerSaving(false);
      return;
    }
    setPlannedPickerRow(null);
    try {
      await reloadReview(batchId);
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido recargar la revisión."));
    } finally {
      setPlannedPickerSaving(false);
    }
  };

  const increasePlannedForImport = async (candidate: PlannedCandidate, reason: string) => {
    if (!review || !plannedPickerRow) return;
    const batchId = review.id;
    setPlannedPickerSaving(true);
    setPlannedPickerError(null);
    try {
      await LedgerService.increaseImportPlannedEntry(batchId, plannedPickerRow.id, candidate.id, reason);
    } catch (err) {
      setPlannedPickerError(ledgerErrorMessage(err, "No se ha podido aumentar el previsto."));
      setPlannedPickerSaving(false);
      return;
    }
    setPlannedPickerRow(null);
    try {
      await reloadReview(batchId);
      setMessage("Previsto aumentado y movimiento vinculado.");
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido recargar la revisión."));
    } finally {
      setPlannedPickerSaving(false);
    }
  };

  const pickPlannedEntry = (candidate: PlannedCandidate) => {
    if (candidate.id === plannedPickerRow?.plannedEntryId) {
      closePlannedPicker();
      return;
    }
    void savePlannedLink(candidate.id);
  };

  const unlinkPlanned = async (row: ImportRow) => {
    if (!review) return;
    setBusy(true);
    setError(null);
    try {
      await LedgerService.setRowPlannedEntry(review.id, row.id, null);
      await reloadReview(review.id);
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido quitar el vínculo con el previsto."));
    } finally {
      setBusy(false);
    }
  };

  const clearPasanacoQuota = async (row: ImportRow) => {
    if (!review) return;
    setBusy(true);
    setError(null);
    try {
      await LedgerService.clearImportRowPasanacoQuota(review.id, row.id);
      await reloadReview(review.id);
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido quitar la cuota del pasanaco."));
    } finally {
      setBusy(false);
    }
  };

  const runRowAction = async (action: () => Promise<void>, fallback: string) => {
    if (!review) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      await reloadReview(review.id);
    } catch (err) {
      setError(ledgerErrorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const markRowPayroll = (row: ImportRow, year: number, month: number) => review && runRowAction(
    () => LedgerService.setImportRowPayroll(review.id, row.id, year, month),
    "No se ha podido marcar la nómina.");

  const clearRowPayroll = (row: ImportRow) => review && runRowAction(
    () => LedgerService.clearImportRowPayroll(review.id, row.id),
    "No se ha podido quitar la marca de nómina.");

  const setRowPayrollOrder = (row: ImportRow, after: boolean) => review && runRowAction(
    () => LedgerService.setImportRowPayrollOrder(review.id, row.id, after),
    "No se ha podido guardar si fue antes o después de la nómina.");

  const unlinkObligation = async (row: ImportRow) => {
    if (!review) return;
    setBusy(true);
    setError(null);
    try {
      await LedgerService.setRowObligation(review.id, row.id, {});
      await reloadReview(review.id);
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido quitar el vínculo con lo pendiente."));
    } finally {
      setBusy(false);
    }
  };

  const createImportPerson = async (name: string) => {
    const person = await settlementService.createPerson(name, null, null);
    setReview(current => current ? { ...current, people: [...(current.people ?? []), person] } : current);
    return person;
  };

  const saveSettlementLink = async () => {
    if (!review || !settlementRow || !settlementTargetId) return;
    setSettlementSaving(true);
    setSettlementError(null);
    try {
      await LedgerService.setRowObligation(review.id, settlementRow.id, { settlementId: settlementTargetId });
      await reloadReview(review.id);
      setSettlementRow(null);
    } catch (err) {
      setSettlementError(ledgerErrorMessage(err, "No se ha podido vincular la liquidación."));
    } finally {
      setSettlementSaving(false);
    }
  };

  const setChatActionState = (entryIndex: number, actionIndex: number, state: ChatActionState, error?: string) =>
    setChatMessages((current) =>
      current.map((entry, index) =>
        index !== entryIndex || !entry.actions
          ? entry
          : {
              ...entry,
              actions: entry.actions.map((action, position) =>
                position === actionIndex ? { ...action, state, error } : action,
              ),
            },
      ),
    );

  const executeChatAction = async (batchId: string, action: ImportChatProposedAction) => {
    const rowIds = action.rowIds ?? [];
    switch (action.type) {
      case "link_reminder":
      case "link_settlement": {
        if (rowIds.length !== 1 || (action.type === "link_reminder"
          ? !action.reminderId || !action.dueDate : !action.settlementId)) {
          throw new ChatActionError("La propuesta no identifica el movimiento y el recordatorio o la liquidación.");
        }
        await LedgerService.setRowObligation(batchId, rowIds[0], {
          reminderId: action.type === "link_reminder" ? action.reminderId : null,
          reminderDueDate: action.type === "link_reminder" ? action.dueDate : null,
          settlementId: action.type === "link_settlement" ? action.settlementId : null,
        });
        return;
      }
      case "unlink_obligation": {
        if (rowIds.length === 0) throw new ChatActionError("La propuesta no indica los movimientos.");
        for (const rowId of rowIds) await LedgerService.setRowObligation(batchId, rowId, {});
        return;
      }
      case "create_concept": {
        const [firstRowId, ...otherRowIds] = rowIds;
        if (!firstRowId || !action.groupId || !action.name) {
          throw new ChatActionError("La propuesta está incompleta.");
        }
        const created = await LedgerService.createImportConcept(batchId, firstRowId, {
          groupId: action.groupId,
          name: action.name,
          nature: action.nature ?? ConceptNature.Variable,
          saveForFuture: action.saveForFuture,
        });
        const newConceptId = created.confirmedConceptId;
        if (otherRowIds.length > 0 && !newConceptId) {
          throw new ChatActionError("Se creó la categoría, pero no se pudo asignar al resto de movimientos.");
        }
        for (const rowId of otherRowIds) {
          await LedgerService.selectImportConcept(batchId, rowId, newConceptId ?? null, action.saveForFuture);
        }
        return;
      }
      case "set_row_concept": {
        if (!action.conceptId) throw new ChatActionError("La propuesta no indica la categoría.");
        for (const rowId of rowIds) {
          await LedgerService.selectImportConcept(batchId, rowId, action.conceptId, action.saveForFuture);
        }
        return;
      }
      case "link_planned": {
        if (!action.plannedEntryId || rowIds.length === 0) {
          throw new ChatActionError("La propuesta no indica el previsto o los movimientos.");
        }
        for (const rowId of rowIds) {
          await LedgerService.setRowPlannedEntry(batchId, rowId, action.plannedEntryId);
        }
        return;
      }
      case "allocate_planned": {
        if (rowIds.length !== 1 || !action.plannedAllocations?.length) {
          throw new ChatActionError("La propuesta no indica el movimiento y los importes del reparto.");
        }
        await LedgerService.setRowPlannedAllocations(batchId, rowIds[0], action.plannedAllocations);
        return;
      }
      case "share_expense": {
        if (rowIds.length !== 1 || !action.counterpartyId || !action.conceptId || action.amount == null) {
          throw new ChatActionError("La propuesta no indica la persona, la categoría y la parte que te deben.");
        }
        if (review?.rows.find((row) => row.id === rowIds[0])?.allocations.some((part) => part.counterpartyId)) {
          throw new ChatActionError("Este gasto ya está compartido. Abre «Compartir gasto» en la fila para editarlo.");
        }
        await LedgerService.shareImportRow(batchId, rowIds[0], {
          conceptId: action.conceptId,
          shares: [{ counterpartyId: action.counterpartyId, amount: action.amount }],
        });
        return;
      }
      case "unlink_planned": {
        if (rowIds.length === 0) throw new ChatActionError("La propuesta no indica los movimientos.");
        for (const rowId of rowIds) {
          await LedgerService.setRowPlannedEntry(batchId, rowId, null);
        }
        return;
      }
      case "skip_planned": {
        if (!action.plannedEntryId) throw new ChatActionError("La propuesta no indica el previsto.");
        await LedgerService.skipEntry(action.plannedEntryId);
        return;
      }
      case "update_planned": {
        if (!action.plannedEntryId) throw new ChatActionError("La propuesta no indica el previsto.");
        // PUT /ledger-entries/{id} is a partial update: omitted fields keep their current value.
        const payload: UpdateLedgerEntryPayload = {};
        if (action.amount != null) payload.forecastAmount = Math.abs(action.amount);
        if (action.dueDate) payload.dueDate = action.dueDate;
        if (payload.forecastAmount == null && payload.dueDate == null) {
          throw new ChatActionError("La propuesta no indica el nuevo importe ni la nueva fecha.");
        }
        await LedgerService.updateEntry(action.plannedEntryId, payload);
        return;
      }
      case "create_reminder": {
        const title = action.title?.trim();
        if (!title || !action.dueDate) {
          throw new ChatActionError("La propuesta no indica el título o la fecha del recordatorio.");
        }
        await ReminderService.create({
          title,
          dueDate: action.dueDate,
          amount: action.amount ?? null,
          isIncome: action.isIncome ?? false,
          repeat: normalizeReminderRepeat(action.repeat),
          notifyDaysBefore: reminderNoticeDays(action),
          emailEnabled: true,
          notes: action.notes ?? null,
          source: "ai",
        });
        return;
      }
      case "pay_pasanaco_quota": {
        if (rowIds.length !== 1 || !action.pasanacoParticipantId || !action.pasanacoMonth) {
          throw new ChatActionError("La propuesta no indica el movimiento, el participante y el mes de la cuota.");
        }
        await LedgerService.setImportRowPasanacoQuota(batchId, rowIds[0], {
          participantId: action.pasanacoParticipantId, month: action.pasanacoMonth,
        });
        return;
      }
      case "create_pasanaco": {
        if (!action.pasanaco?.participants?.length) {
          throw new ChatActionError("La propuesta no indica los datos del pasanaco.");
        }
        await pasanacoService.createWithParticipants(action.pasanaco);
        return;
      }
      default:
        throw new ChatActionError("Este tipo de cambio no está disponible.");
    }
  };

  const confirmChatActions = async (entryIndex: number, actionIndexes: number[]) => {
    if (!review) return;
    const batchId = review.id;
    const actions = chatMessages[entryIndex]?.actions ?? [];
    for (const actionIndex of actionIndexes) {
      const action = actions[actionIndex];
      if (!action || (action.state !== "pending" && action.state !== "failed")) continue;
      setChatActionState(entryIndex, actionIndex, "running");
      try {
        await executeChatAction(batchId, action);
        setChatActionState(entryIndex, actionIndex, "done");
      } catch (err) {
        const reason =
          err instanceof ChatActionError ? err.message : ledgerErrorMessage(err, "No se ha podido aplicar este cambio.");
        setChatActionState(entryIndex, actionIndex, "failed", reason);
      }
    }
    try {
      await reloadReview(batchId);
    } catch (err) {
      setError(ledgerErrorMessage(err, "No se ha podido recargar la revisión."));
    }
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setFile(event.target.files?.[0] ?? null);
  };

  const importGroups = useMemo(() => {
    if (!review) return [];
    const grouped = new Map<string, ImportRow[]>();
    review.rows.forEach((row) => {
      const key = row.normalizedDescription?.trim() || row.rawDescription.trim();
      const current = grouped.get(key) ?? [];
      current.push(row);
      grouped.set(key, current);
    });

    return Array.from(grouped, ([normalizedDescription, rows]) => {
      const selectedIds = new Set(
        rows
          .map((row) => row.confirmedConceptId ?? row.suggestedConceptId ?? "")
          .filter(Boolean),
      );
      return {
        normalizedDescription,
        rows,
        count: rows.length,
        total: rows.reduce((sum, row) => sum + row.amount, 0),
        selectedConceptId: selectedIds.size === 1 ? Array.from(selectedIds)[0] : "",
        suggestionSource: rows.find((row) => row.confirmedConceptId || row.suggestedConceptId)?.suggestionSource,
      };
    }).sort((a, b) => b.count - a.count || Math.abs(b.total) - Math.abs(a.total));
  }, [review]);

  const unassignedRows = useMemo(
    () => review?.rows.filter((row) => !(row.allocations?.length || row.confirmedConceptId || row.suggestedConceptId)) ?? [],
    [review],
  );
  const rowsByNumber = useMemo(
    () => new Map((review?.rows ?? []).map((row) => [row.rowNumber, row] as const)),
    [review],
  );
  const rowsById = useMemo(
    () => new Map((review?.rows ?? []).map((row) => [row.id, row] as const)),
    [review],
  );
  const conceptNameById = useMemo(
    () => new Map((review?.concepts ?? []).map((concept) => [concept.id, concept.name] as const)),
    [review],
  );
  const payrollQuestionRows = useMemo(() => {
    const payrollConceptIds = new Set((review?.concepts ?? [])
      .filter((concept) => concept.kind.toLowerCase() === "income" && concept.name.toLowerCase() === PAYROLL_CONCEPT_NAME.toLowerCase())
      .map((concept) => concept.id));
    return (review?.rows ?? []).filter((row) => {
      const conceptId = row.confirmedConceptId ?? row.suggestedConceptId;
      return row.status === "Pending" && row.amount > 0 && !row.allocations?.length &&
        !row.payrollPeriodMonth && !row.payrollDeclined && conceptId != null && payrollConceptIds.has(conceptId);
    });
  }, [review]);
  const plannedById = useMemo(
    () => new Map(plannedCandidates.map((candidate) => [candidate.id, candidate] as const)),
    [plannedCandidates],
  );
  const plannedDirections = useMemo(
    () => new Set(plannedCandidates.map((candidate) => candidate.direction)),
    [plannedCandidates],
  );

  const plannedNameFor = (plannedEntryId: string | null | undefined) => {
    const candidate = plannedEntryId ? plannedById.get(plannedEntryId) : undefined;
    return candidate ? plannedEntryLabel(candidate) : null;
  };

  /** Context the server summary doesn't include: remaining amounts, current links, email notice. */
  const chatActionDetails = (action: ImportChatAction, rows: ImportRow[]): string[] => {
    const planned = action.plannedEntryId ? plannedById.get(action.plannedEntryId) : undefined;
    const futureNote = action.saveForFuture ? "Se recordará para próximas importaciones." : null;
    const actionable = action.state === "pending" || action.state === "failed";
    const lines: Array<string | null> = [];

    switch (action.type) {
      case "link_reminder":
      case "link_settlement":
        lines.push(
          "Confirmar prepara el vínculo. Lo pendiente se actualiza al aplicar el extracto.",
          "Se conserva un solo movimiento bancario; no se crea otro ingreso ni gasto.",
          action.notes ?? null,
          action.type === "link_reminder" && action.repeat && action.repeat !== "none"
            ? "Al cubrirlo completo, el recordatorio avanzará a su próxima fecha."
            : null,
        );
        break;
      case "unlink_obligation":
        lines.push("La deuda o el recordatorio sigue pendiente. Solo se quita la relación con este movimiento.");
        break;
      case "create_concept":
        lines.push(`Nueva categoría «${action.name ?? ""}»${action.groupName ? ` en ${action.groupName}` : ""}`, futureNote);
        break;
      case "set_row_concept":
        lines.push(`Categoría: ${action.conceptName ?? conceptNameById.get(action.conceptId ?? "") ?? "—"}`, futureNote);
        break;
      case "link_planned":
        if (planned && actionable) {
          lines.push(
            `Vence el ${formatCivilDate(planned.dueDate)} · ahora ${remainingText(planned.remainingAfterLinks)}; después, ${remainingText(remainingIncludingRows(planned, rows))}`,
          );
        }
        break;
      case "allocate_planned":
        for (const part of action.plannedAllocations ?? []) {
          const candidate = plannedById.get(part.plannedEntryId);
          lines.push(`${money(part.amount)} para «${candidate ? plannedEntryLabel(candidate) : "Previsto"}»${
            candidate ? ` · vence el ${formatCivilDate(candidate.dueDate)}` : ""}`);
        }
        lines.push("Se conserva un solo movimiento bancario; no se descarta ningún previsto.");
        break;
      case "share_expense":
        lines.push(
          `${action.counterpartyName ?? "La otra persona"} te debe ${money(action.amount ?? 0)}.`,
          "El reparto se prepara ahora y la deuda se registra al aplicar el lote. El banco conserva el pago completo.",
          "Solo tu parte cuenta como gasto. La devolución no es un ingreso nuevo.",
        );
        break;
      case "unlink_planned": {
        const names = Array.from(
          new Set(rows.flatMap(plannedAllocationsFor).map((part) => plannedNameFor(part.plannedEntryId))
            .filter((name): name is string => Boolean(name))),
        );
        if (names.length > 0) {
          lines.push(`Ahora se descuenta${rows.length === 1 ? "" : "n"} de ${names.map((name) => `«${name}»`).join(", ")}.`);
        }
        break;
      }
      case "skip_planned": {
        const linked = planned?.linkedRowIds.length ?? 0;
        if (linked > 0) {
          lines.push(
            `Ojo: ${linked === 1 ? "1 movimiento de este extracto se descuenta" : `${linked} movimientos de este extracto se descuentan`} de este previsto.`,
          );
        }
        break;
      }
      case "update_planned":
        if (planned && action.amount != null && planned.linkedAmount > 0) {
          lines.push(
            `Con el nuevo importe y lo ya descontado de este extracto, ${remainingText(Math.abs(action.amount) - planned.linkedAmount)}.`,
          );
        }
        break;
      case "create_reminder": {
        const notes = action.notes?.trim();
        lines.push("El aviso también llegará por correo.", notes ? `Notas: ${notes}` : null);
        break;
      }
      case "pay_pasanaco_quota":
        lines.push(
          "Al aplicar el lote, la cuota quedará pagada en Pasanaco con la fecha del movimiento.",
          "No se crea otro ingreso: el cobro del banco es el que cuenta.",
        );
        break;
      case "create_pasanaco": {
        const setup = action.pasanaco;
        if (!setup) break;
        for (const participant of [...setup.participants].sort((a, b) => a.assignedNumber - b.assignedNumber)) {
          lines.push(`${participant.assignedNumber} · ${participant.name} · ${
            pasanacoRoundMonth(setup.startYear, setup.startMonth, participant.assignedNumber)}${
            participant.assignedNumber < setup.currentRound ? " · ya cobró" : ""}`);
        }
        lines.push(
          "Solo se crea el pasanaco con sus números. No se crean préstamos, gastos ni ingresos.",
          "Después escríbeme otra vez para marcar la cuota del movimiento.",
        );
        break;
      }
    }
    return lines.filter((line): line is string => Boolean(line));
  };

  const renderChatActions = (entry: ImportChatEntry, entryIndex: number) => {
    const actions = entry.actions ?? [];
    const issues = entry.issues ?? [];
    if (actions.length === 0 && issues.length === 0) return null;
    // Admin `api_call` proposals are never confirmed in bulk.
    const pendingIndexes = actions.flatMap((action, index) =>
      action.state === "pending" && (action.type as string) !== "api_call" ? [index] : [],
    );
    const locked = review?.status === "Applied" || actions.some((action) => action.state === "running");

    return (
      <div className="mt-3 space-y-2">
        {issues.length > 0 && (
          <div role="status" className="space-y-1 rounded-md border border-warning/40 bg-warning-soft/40 p-3 text-xs">
            {issues.map((issue, index) => <p key={index}>{issue}</p>)}
          </div>
        )}
        {actions.length > 0 && <p className="text-xs text-muted-foreground">
          Te propongo estos cambios. No se aplica nada hasta que pulses «Confirmar».
        </p>}
        {actions.map((action, actionIndex) => {
          const rows = (action.rowIds ?? [])
            .map((rowId) => rowsById.get(rowId))
            .filter((row): row is ImportRow => Boolean(row));
          const ActionIcon = chatActionIcons[action.type] ?? Info;
          const details = chatActionDetails(action, rows);
          return (
            <div key={actionIndex} className="rounded-md border bg-background p-3">
              <div className="flex items-start gap-2">
                <ActionIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <p className="min-w-0 flex-1 whitespace-pre-wrap break-words font-medium">{action.summary}</p>
              </div>
              {details.length > 0 && (
                <div className="mt-1 space-y-0.5 pl-6 text-xs text-muted-foreground">
                  {details.map((line, lineIndex) => (
                    <p key={lineIndex} className="break-words">
                      {line}
                    </p>
                  ))}
                </div>
              )}
              {rows.length > 0 && (
                <ul className="mt-1 space-y-0.5 pl-6 text-xs text-muted-foreground">
                  {rows.slice(0, 3).map((row) => (
                    <li key={row.id} className="truncate">
                      {shortDate(row.valueDate)} · {row.rawDescription} · {money(row.amount)}
                    </li>
                  ))}
                  {rows.length > 3 && <li>y {rows.length - 3} movimientos más</li>}
                </ul>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2 pl-6 text-xs">
                {(action.state === "pending" || action.state === "failed") && (
                  <>
                    <Button
                      size="sm"
                      disabled={locked}
                      onClick={() => void confirmChatActions(entryIndex, [actionIndex])}
                    >
                      <Check className="mr-1 h-3 w-3" /> {action.state === "failed" ? "Reintentar" : "Confirmar"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={locked}
                      onClick={() => setChatActionState(entryIndex, actionIndex, "dismissed")}
                    >
                      <X className="mr-1 h-3 w-3" /> Descartar
                    </Button>
                  </>
                )}
                {action.state === "running" && (
                  <span className="flex items-center gap-1 text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" /> Aplicando…
                  </span>
                )}
                {action.state === "done" && (
                  <span className="flex items-center gap-1 text-positive">
                    <CheckCircle2 className="h-3 w-3" /> Hecho
                  </span>
                )}
                {action.state === "dismissed" && <span className="text-muted-foreground">Descartado</span>}
              </div>
              {action.state === "failed" && action.error && (
                <p className="mt-1 pl-6 text-xs text-destructive">{action.error}</p>
              )}
            </div>
          );
        })}
        {pendingIndexes.length > 1 && (
          <Button size="sm" disabled={locked} onClick={() => void confirmChatActions(entryIndex, pendingIndexes)}>
            <Check className="mr-1 h-3 w-3" /> Confirmar todo ({pendingIndexes.length})
          </Button>
        )}
      </div>
    );
  };

  if (loading) {
    return <div className="flex items-center gap-2 py-12 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando cuentas…</div>;
  }

  return (
    <div
      className={cn(
        "lg:flex lg:items-start lg:gap-4",
        review && assistantView === "open" && "pb-[65vh] lg:pb-0",
        review && assistantView === "minimized" && "pb-16 lg:pb-0",
      )}
    >
    <div className="min-w-0 space-y-4 lg:flex-1">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Importar</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Un único lugar para traer movimientos y revisar extractos.
        </p>
      </div>

      {error && <div className="flex gap-2 rounded-md border border-negative/25 bg-negative-soft p-3 text-sm text-negative"><AlertCircle className="h-4 w-4 shrink-0" />{error}</div>}
      {candidateWarning && (
        <div role="status" className="flex gap-2 rounded-md border border-warning/30 bg-warning-soft/40 p-3 text-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />{candidateWarning}
        </div>
      )}
      {message && <div className="flex gap-2 rounded-md border border-positive/25 bg-positive-soft p-3 text-sm text-positive"><CheckCircle2 className="h-4 w-4 shrink-0" />{message}</div>}

      {!review && pendingImports.length > 0 && (
        <div className="space-y-3 rounded-lg border bg-card p-5">
          <div>
            <h2 className="font-semibold">Continuar una importación pendiente</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Recupera el mismo lote y los cambios que ya confirmaste, sin volver a subir el CSV.
              El chat de otra pestaña no se copia; mantenla abierta como referencia.
            </p>
          </div>
          <ul className="max-h-80 space-y-2 overflow-y-auto">
            {pendingImports.map((batch) => (
              <li key={batch.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium">{batch.fileName ?? "Extracto sin nombre"}</p>
                  <p className="text-xs text-muted-foreground">
                    {batch.accountName ?? "Sin cuenta"} · {batch.pendingRows} filas pendientes · {formatCivilDate(batch.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="ghost" disabled={busy || importWorking}
                    onClick={() => void discardPendingImport(batch)}>
                    <X className="mr-1 h-4 w-4" /> Descartar
                  </Button>
                  <Button type="button" variant="outline" disabled={busy || importWorking}
                    onClick={() => void resumeImport(batch.id)}>
                    Continuar
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!review && (
        <div className="rounded-lg border bg-card p-5 space-y-4">
          <div>
            <h2 className="font-semibold">Importar extracto de Revolut</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Las reglas y la IA clasifican en bloque; tú revisas solo los comercios dudosos.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label data-tour="import-account" className="min-w-64 space-y-1 text-sm">
              <span className="font-medium">Cuenta</span>
              <select className="h-9 w-full rounded-md border bg-background px-3" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Selecciona una cuenta</option>
                {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
              </select>
            </label>
            <Button type="button" variant="outline" onClick={openNewAccount} disabled={busy || importWorking}>Nueva cuenta</Button>
          </div>
          <label data-tour="import-file" className="flex cursor-pointer items-center gap-3 rounded-md border border-dashed p-4 text-sm">
            <Upload className="h-5 w-5 text-muted-foreground" />
            <span>{file?.name ?? "Seleccionar CSV de Revolut"}</span>
            <input className="sr-only" type="file" accept=".csv,text/csv" onChange={onFileChange} />
          </label>
          <div className="flex justify-between items-center">
            <Button type="button" variant="outline" onClick={() => void prepareCategoriesAndRules()} disabled={busy || importWorking}>Actualizar categorías y reglas</Button>
            <Button onClick={() => void upload()} disabled={busy || importWorking || !accountId || !file}>
              {importProgress.status === "preparing"
                ? "Preparando…"
                : importProgress.status === "uploading"
                ? `Subiendo ${importProgress.uploadPercentage}%`
                : importProgress.status === "processing"
                  ? "Analizando…"
                  : "Importar para revisar"}
            </Button>
          </div>
        </div>
      )}

      {review && (
        <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <div>
              <h2 className="font-semibold">{review.fileName}</h2>
              <p className="text-sm text-muted-foreground">{review.rows.length} filas · estado: {review.status}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                data-tour="import-assistant"
                aria-pressed={assistantView === "open"}
                className={cn(assistantView === "open" && "bg-accent text-accent-foreground")}
                onClick={toggleAssistant}
                disabled={review.rows.length === 0}
              >
                <MessageCircle className="h-4 w-4" /> {assistantView === "open" ? "Ocultar asistente" : "Asistente"}
              </Button>
              <Button type="button" variant="outline" onClick={() => void discardImport()} disabled={busy}>
                {review.status === "Applied" ? "Nueva importación" : "Cancelar y elegir otro"}
              </Button>
              {review.status !== "Applied" && (
                <Button type="button" variant="outline" onClick={() => void suggestPending()} disabled={busy || review.rows.length === 0}>
                  Clasificar automáticamente
                </Button>
              )}
              <Button data-tour="import-apply" onClick={() => void apply()} disabled={busy || review.status === "Applied" || review.rows.length === 0 || payrollQuestionRows.length > 0}>{busy ? "Aplicando…" : "Aplicar lote"}</Button>
            </div>
          </div>
          {review.status !== "Applied" && payrollQuestionRows.length > 0 && (
            <div className="border-b bg-warning-soft px-4 py-3 text-sm text-warning">
              Hay {payrollQuestionRows.length === 1 ? "una nómina" : `${payrollQuestionRows.length} nóminas`} sin contestar
              (fila {payrollQuestionRows.map((row) => row.rowNumber).join(", ")}). Indica qué mes abre o si es una paga extra para poder aplicar el lote.
            </div>
          )}
          {review.rows.length === 0 && (
            <div className="border-b bg-warning-soft px-4 py-3 text-sm text-warning">
              Este lote está vacío. Pulsa <strong>Cancelar y elegir otro</strong> y vuelve a importar el CSV.
            </div>
          )}
          {review.analysis && review.analysis.findings.length > 0 && (
            <div data-tour="import-review" className="space-y-3 border-b p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-semibold">Revisión automática</h3>
                  {review.analysis.bankBalance != null && (
                    <span className="text-xs text-muted-foreground">
                      Banco {money(review.analysis.bankBalance)}
                      {review.analysis.appBalance != null && <> · App {money(review.analysis.appBalance)}</>}
                      {review.analysis.bankBalanceDate && <> · {shortDate(review.analysis.bankBalanceDate)}</>}
                    </span>
                  )}
                </div>
                {review.status !== "Applied" && (
                  <Button type="button" variant="outline" size="sm" data-tour="import-explain" onClick={explainReview} disabled={chatBusy}>
                    <MessageCircle className="h-4 w-4" /> Explícame la revisión
                  </Button>
                )}
              </div>
              <ul className="space-y-2">
                {review.analysis.findings.map((finding, index) => {
                  const style = findingStyle[finding.severity] ?? findingStyle.info;
                  // Los avisos de una sola fila ya la nombran en el texto ("fecha · descripción · importe").
                  const listRows = finding.rowNumbers.length > 1 || !finding.detail.includes("·");
                  return (
                    <li key={index} className={`flex gap-2 rounded-md border p-3 text-sm ${style.box}`}>
                      {style.icon}
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{finding.title}</p>
                        <p className="text-muted-foreground">{finding.detail}</p>
                        {listRows && finding.rowNumbers.length > 0 && (
                          <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                            {finding.rowNumbers.slice(0, 8).map((rowNumber) => {
                              const row = rowsByNumber.get(rowNumber);
                              return row ? (
                                <li key={rowNumber}>{shortDate(row.valueDate)} · {row.rawDescription} · {money(row.amount)}</li>
                              ) : null;
                            })}
                            {finding.rowNumbers.length > 8 && <li>y {finding.rowNumbers.length - 8} más</li>}
                          </ul>
                        )}
                      </div>
                      {finding.severity !== "ok" && review.status !== "Applied" && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="-my-1 h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
                          title="Preguntar al asistente por este aviso"
                          aria-label="Preguntar al asistente por este aviso"
                          onClick={() => askAbout(findingQuestion(finding))}
                        >
                          <MessageCircle className="h-4 w-4" />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/30 px-4 py-3">
            <div className="flex rounded-lg border bg-card p-1">
              <button
                type="button"
                onClick={() => setReviewMode("groups")}
                className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium ${reviewMode === "groups" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                <Layers3 className="h-3.5 w-3.5" /> Comercios ({importGroups.length})
              </button>
              <button
                type="button"
                onClick={() => setReviewMode("unassigned")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium ${reviewMode === "unassigned" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                Sin clasificar ({unassignedRows.length})
              </button>
              <button
                type="button"
                onClick={() => setReviewMode("rows")}
                className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium ${reviewMode === "rows" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                <List className="h-3.5 w-3.5" /> Todas ({review.rows.length})
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Clasifica un comercio una vez para actualizar todas sus apariciones.
            </p>
          </div>
          <div key={reviewMode} className="max-h-[calc(100vh-14rem)] min-h-[16rem] overflow-auto">
            {reviewMode === "groups" ? (
              <table className="w-full table-fixed text-sm">
                <thead className="sticky top-0 z-10 bg-muted">
                  <tr>
                    <th className="w-[38%] px-4 py-2 text-left">Comercio / descripción</th>
                    <th className="w-[7%] px-3 py-2 text-right">Mov.</th>
                    <th className="w-[13%] px-3 py-2 text-right">Neto</th>
                    <th className="w-[32%] px-3 py-2 text-left">Concepto para el grupo</th>
                    <th className="w-[10%] px-3 py-2 text-left">Origen</th>
                  </tr>
                </thead>
                <tbody>
                  {importGroups.map((group) => (
                    <tr key={group.normalizedDescription} className="border-t">
                      <td className="px-4 py-2">
                        <div className="flex items-start gap-1">
                          <div className="min-w-0 flex-1">
                            <div className="line-clamp-2 break-words font-medium leading-snug" title={group.rows[0]?.rawDescription}>{group.rows[0]?.rawDescription}</div>
                            {group.count > 1 && <div className="mt-1 truncate text-xs text-muted-foreground" title={group.normalizedDescription}>{group.normalizedDescription}</div>}
                            {group.rows.filter((row) => row.reminderId || row.settlementId).map((row) => (
                              <button key={row.id} type="button" className="mt-1 block text-left text-xs text-primary hover:underline"
                                onClick={() => setReviewMode("rows")}>
                                {review.status === "Applied" ? "Vinculado a " : "Al aplicar: "}
                                {row.obligationName ?? (row.reminderId ? "recordatorio" : "liquidación")}
                              </button>
                            ))}
                          </div>
                          {review.status !== "Applied" && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
                              title="Preguntar al asistente por este comercio"
                              aria-label="Preguntar al asistente por este comercio"
                              onClick={() =>
                                askAbout(
                                  groupQuestion(group.rows[0]?.rawDescription ?? group.normalizedDescription, group.count, group.total),
                                )
                              }
                            >
                              <MessageCircle className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums">{group.count}</td>
                      <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${group.total < 0 ? "text-negative" : "text-positive"}`}>{money(group.total)}</td>
                      <td className="px-3 py-2">
                        <ImportConceptPicker
                          concepts={review.concepts}
                          value={group.selectedConceptId}
                          dataTour="import-concept"
                          className="w-full"
                          label={`Categoría de ${group.rows[0]?.rawDescription ?? group.normalizedDescription}`}
                          disabled={busy || review.status === "Applied"}
                          onChange={value => void updateGroupConcept(group.normalizedDescription, value)}
                        />
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{group.suggestionSource ?? "manual"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-muted">
                  <tr>
                    <th className="w-28 px-3 py-2 text-left">Fecha</th>
                    <th className="w-full px-3 py-2 text-left">Descripción</th>
                    <th className="px-3 py-2 text-right">Importe</th>
                    <th className="px-3 py-2 text-left">Concepto</th>
                    <th className="px-3 py-2 text-left">Origen</th>
                    <th className="px-3 py-2 text-left">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {(reviewMode === "unassigned" ? unassignedRows : review.rows).map((row) => {
                    const selected = row.confirmedConceptId ?? row.suggestedConceptId ?? "";
                    const splitSummary = row.allocations?.map((part) => {
                      if (part.counterpartyId) {
                        const person = review.people?.find((person) => person.id === part.counterpartyId);
                        return `${person?.name ?? "La otra persona"} te debe ${money(part.amount)}`;
                      }
                      const conceptName = review.concepts.find((concept) => concept.id === part.conceptId)?.name ?? "Concepto";
                      return `${conceptName}: ${part.amount.toFixed(2)}${
                        part.plannedEntryId ? " (previsto vinculado)" : part.settlementId ? " (liquidación vinculada)" : ""
                      }`;
                    }).join(" · ");
                    const isSharedExpense = row.allocations?.some((part) => part.counterpartyId);
                    const reviewOpen = review.status !== "Applied";
                    const linkedPlannedName = plannedNameFor(row.plannedEntryId);
                    const hasPlannedLinks = plannedAllocationsFor(row).length > 0;
                    const hasMultiplePlannedLinks = plannedAllocationsFor(row).length > 1;
                    const hasObligation = Boolean(row.reminderId || row.settlementId);
                    const linkedPlannedText = row.plannedAllocations?.length
                      ? row.plannedAllocations.map((part) => {
                          const candidate = plannedById.get(part.plannedEntryId);
                          const dueDate = candidate?.dueDate ?? part.dueDate;
                          return `${money(part.amount)} de «${candidate ? plannedEntryLabel(candidate) : part.plannedEntryName ?? "Previsto"}»${
                            dueDate ? ` (${formatCivilDate(dueDate)})` : ""}`;
                        }).join(" · ")
                      : linkedPlannedName ? `«${linkedPlannedName}»` : "un previsto";
                    const canLinkPlanned =
                      reviewOpen &&
                      row.status === "Pending" &&
                      !hasPlannedLinks &&
                      !hasObligation &&
                      plannedDirections.has(directionForAmount(row.amount));
                    return (
                      <tr key={row.id} className="border-t">
                        <td className="whitespace-nowrap px-3 py-2">
                          {row.valueDate}
                          {row.settledDate && row.settledDate !== row.valueDate && (
                            <div className="text-xs text-muted-foreground" title="El gasto cuenta en el mes de la compra; el saldo baja el día que el banco lo cobra.">
                              cobrado {row.settledDate}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <div className="line-clamp-2 break-words" title={row.rawDescription}>{row.rawDescription}</div>
                        </td>
                        <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${row.amount < 0 ? "text-negative" : "text-positive"}`}>{formatAmount(row.amount, row.currency)}</td>
                        <td className="px-3 py-2">
                          <div className="flex flex-col items-start gap-1">
                            {splitSummary ? (
                              <span className="text-xs font-medium text-primary">{splitSummary}</span>
                            ) : (
                              <ImportConceptPicker
                                concepts={review.concepts}
                                value={selected}
                                dataTour="import-concept"
                                className="h-8 min-w-52 max-w-xs"
                                label={`Categoría de ${row.rawDescription}`}
                                disabled={busy || review.status === "Applied"}
                                onChange={value => void updateConcept(row, value)}
                              />
                            )}
                            {hasPlannedLinks ? (
                              <div className="inline-flex max-w-full items-center gap-1 rounded-full border border-primary/30 bg-primary/10 py-0.5 pl-2 pr-1 text-xs text-primary">
                                <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                {reviewOpen ? (
                                  <>
                                    <button
                                      type="button"
                                      className="min-w-0 break-words text-left hover:underline disabled:opacity-50"
                                      title="Editar los previstos y el reparto"
                                      disabled={busy}
                                      onClick={() => isSharedExpense && !hasMultiplePlannedLinks
                                        ? setSharedExpenseRow(row) : openPlannedPicker(row)}
                                    >
                                      {row.plannedAllocations?.length ? "Reparto: " : "Descuenta de "}{linkedPlannedText}
                                    </button>
                                    <button
                                      type="button"
                                      className="shrink-0 rounded-full p-0.5 hover:bg-primary/15 disabled:opacity-50"
                                      title="Quitar el vínculo con el previsto"
                                      aria-label="Quitar el vínculo con el previsto"
                                      disabled={busy}
                                      onClick={() => void unlinkPlanned(row)}
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </>
                                ) : (
                                  <span className="min-w-0 break-words pr-1">
                                    {row.plannedAllocations?.length ? "Repartido: " : "Descontado de "}{linkedPlannedText}
                                  </span>
                                )}
                              </div>
                            ) : canLinkPlanned && isSharedExpense ? (
                              <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs"
                                disabled={busy} onClick={() => setSharedExpenseRow(row)}>
                                <CalendarClock className="h-3.5 w-3.5" /> Descontar tu parte de un previsto…
                              </Button>
                            ) : canLinkPlanned && splitSummary ? (
                              <span className="inline-flex cursor-not-allowed" title="Este movimiento está dividido">
                                <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" disabled>
                                  <CalendarClock className="h-3.5 w-3.5" /> Descontar de un previsto…
                                </Button>
                              </span>
                            ) : canLinkPlanned ? (
                              <Button
                                type="button"
                                variant="link"
                                size="sm"
                                className="h-auto p-0 text-xs"
                                disabled={busy}
                                onClick={() => openPlannedPicker(row)}
                              >
                                <CalendarClock className="h-3.5 w-3.5" /> Descontar de un previsto…
                              </Button>
                            ) : null}
                            {row.payrollPeriodMonth ? (
                              <div className="inline-flex max-w-full items-center gap-1 rounded-full border border-positive/30 bg-positive-soft/40 py-0.5 pl-2 pr-1 text-xs text-positive">
                                <Wallet className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span className="min-w-0 break-words pr-1">
                                  Nómina: abre {monthName(row.payrollPeriodMonth)}
                                </span>
                                {reviewOpen && row.status === "Pending" && (
                                  <button
                                    type="button"
                                    className="shrink-0 rounded-full p-0.5 hover:bg-positive/15 disabled:opacity-50"
                                    title="Quitar la marca de nómina"
                                    aria-label="Quitar la marca de nómina"
                                    disabled={busy}
                                    onClick={() => void clearRowPayroll(row)}
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            ) : reviewOpen && row.status === "Pending" && row.amount > 0 && !splitSummary ? (
                              <div className={`flex flex-wrap items-center gap-x-2 text-xs ${payrollQuestionRows.includes(row) ? "rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1" : ""}`}>
                                <Wallet className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                                {payrollQuestionRows.includes(row) && <span>¿Qué nómina es?</span>}
                                {payrollMonthOptions(row).map((option) => (
                                  <Button key={option.key} type="button" variant="link" size="sm" className="h-auto p-0 text-xs"
                                    disabled={busy} onClick={() => void markRowPayroll(row, option.year, option.month)}>
                                    Es la nómina de {option.label}
                                  </Button>
                                ))}
                                {payrollQuestionRows.includes(row) && (
                                  <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs"
                                    disabled={busy} onClick={() => void clearRowPayroll(row)}>
                                    Paga extra (no abre mes)
                                  </Button>
                                )}
                                {row.payrollDeclined && <span className="text-muted-foreground">Paga extra: no abre mes</span>}
                              </div>
                            ) : null}
                            {reviewOpen && row.status === "Pending" && (row.needsPayrollDecision || row.afterPayrollOnSameDay != null) && (
                              <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs">
                                <span>Mismo día que la nómina. ¿Fue antes o después de cobrarla?</span>
                                {[false, true].map((after) => (
                                  <Button key={String(after)} type="button" size="sm"
                                    variant={row.afterPayrollOnSameDay === after ? "default" : "outline"}
                                    className="h-6 px-2 text-xs" disabled={busy}
                                    onClick={() => void setRowPayrollOrder(row, after)}>
                                    {after ? "Después" : "Antes"}
                                    {row.afterPayrollOnSameDay == null && row.suggestedAfterPayroll === after ? " (sugerido)" : ""}
                                  </Button>
                                ))}
                              </div>
                            )}
                            {reviewOpen && row.status === "Pending" && row.financialMonth &&
                              row.financialMonth !== row.valueDate.slice(0, 7) && !row.payrollPeriodMonth && (
                              <span className="text-xs text-muted-foreground">
                                Cuenta en {monthName(`${row.financialMonth}-01`)} (después de la nómina)
                              </span>
                            )}
                            {row.pasanacoParticipantId && (
                              <div className="inline-flex max-w-full items-center gap-1 rounded-full border border-positive/30 bg-positive-soft/40 py-0.5 pl-2 pr-1 text-xs text-positive">
                                <Coins className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span className="min-w-0 break-words pr-1">
                                  {reviewOpen ? "Paga la " : "Pagó la "}{row.pasanacoQuotaLabel ?? "cuota del pasanaco"}
                                </span>
                                {reviewOpen && row.status === "Pending" && (
                                  <button
                                    type="button"
                                    className="shrink-0 rounded-full p-0.5 hover:bg-positive/15 disabled:opacity-50"
                                    title="Quitar la cuota del pasanaco"
                                    aria-label="Quitar la cuota del pasanaco"
                                    disabled={busy}
                                    onClick={() => void clearPasanacoQuota(row)}
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            )}
                            {hasObligation && (
                              <div className="inline-flex max-w-full items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-1 text-xs text-primary">
                                {row.reminderId ? <Bell className="h-3.5 w-3.5 shrink-0" /> : <Users className="h-3.5 w-3.5 shrink-0" />}
                                <span className="min-w-0 break-words">
                                  {reviewOpen ? "Al aplicar: " : "Vinculado a "}
                                  {row.obligationName ?? (row.reminderId ? "recordatorio" : "liquidación")}
                                </span>
                                {reviewOpen && row.status === "Pending" && (
                                  <button type="button" className="shrink-0 rounded-full p-0.5 hover:bg-primary/15"
                                    aria-label="Quitar el vínculo con lo pendiente" disabled={busy}
                                    onClick={() => void unlinkObligation(row)}>
                                    <X className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">{row.confirmedConceptId ? "manual" : row.suggestionSource ?? "manual"}</td>
                        <td className="px-3 py-2">
                          <div className="flex gap-1 whitespace-nowrap">
                            {row.amount > 0 && (
                              <Button type="button" variant="outline" size="sm"
                                disabled={busy || row.status !== "Pending" || !reviewOpen || hasPlannedLinks ||
                                  hasObligation || Boolean(row.allocations?.length) || Boolean(row.pasanacoParticipantId)}
                                onClick={() => {
                                  setSettlementTargetId("");
                                  setSettlementTargets([]);
                                  setSettlementError(null);
                                  setSettlementRow(row);
                                }}>
                                <Users className="h-3.5 w-3.5" /> Vincular devolución
                              </Button>
                            )}
                            {row.amount < 0 && (
                              <Button type="button" variant="outline" size="sm"
                                disabled={busy || row.status !== "Pending" || !reviewOpen || hasMultiplePlannedLinks || hasObligation}
                                title={hasMultiplePlannedLinks ? "Edita los vínculos para dejar un solo previsto antes de compartir el gasto" : "Separar tu gasto de lo que te deben"}
                                onClick={() => setSharedExpenseRow(row)}>
                                <Users className="h-3.5 w-3.5" /> {isSharedExpense ? "Editar reparto" : "Compartir"}
                              </Button>
                            )}
                            {reviewOpen && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                                title="Preguntar al asistente por este movimiento"
                                aria-label="Preguntar al asistente por este movimiento"
                                onClick={() => askAbout(rowQuestion(row))}
                              >
                                <MessageCircle className="h-4 w-4" />
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy || savingSplit || isSharedExpense || hasObligation || row.status !== "Pending" || review.status === "Applied"}
                              onClick={() => openSplitRow(row)}
                            >
                              <Layers3 className="h-3.5 w-3.5" /> {splitSummary ? "Editar partes" : "Dividir"}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy || savingSplit || isSharedExpense || row.status !== "Pending" || review.status === "Applied"}
                              onClick={() => void openCreateConcept(row)}
                            >
                              <Plus className="h-3.5 w-3.5" /> Crear categoría
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {sharedExpenseRow && review && (
        <SharedExpenseDialog
          key={sharedExpenseRow.id}
          row={sharedExpenseRow}
          people={review.people ?? []}
          concepts={review.concepts}
          plannedCandidates={plannedCandidates}
          plannedWarning={candidateWarning}
          onCreatePerson={createImportPerson}
          onClose={() => setSharedExpenseRow(null)}
          onSave={async (input) => {
            await LedgerService.shareImportRow(review.id, sharedExpenseRow.id, input);
            await reloadReview(review.id);
            setSharedExpenseRow(null);
          }}
          onRemove={async () => {
            await LedgerService.unshareImportRow(review.id, sharedExpenseRow.id);
            await reloadReview(review.id);
            setSharedExpenseRow(null);
          }}
        />
      )}

      <PlannedEntryPickerDialog
        row={plannedPickerRow}
        candidates={plannedCandidates}
        saving={plannedPickerSaving}
        error={plannedPickerError}
        people={review?.people ?? []}
        onPick={pickPlannedEntry}
        onSave={(allocations, options) => void savePlannedLink(null, allocations, options)}
        onCreatePerson={createImportPerson}
        onIncrease={(candidate, reason) => void increasePlannedForImport(candidate, reason)}
        onSplit={(row) => {
          setPlannedPickerRow(null);
          setPlannedPickerError(null);
          openSplitRow(row);
        }}
        onUnlink={() => void savePlannedLink(null)}
        onClose={closePlannedPicker}
      />

      <PayrollReviewDialog
        boundaryId={payrollBoundaryId}
        onOpenChange={(open) => {
          if (open) return;
          setPayrollBoundaryId(null);
          if (review?.status === "Applied") navigate("/dashboard");
        }}
        onDone={() => setMessage("Listo: el mes de la nómina está al día.")}
      />

      <Dialog open={settlementRow !== null} onOpenChange={(open) => !open && !settlementSaving && setSettlementRow(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Vincular devolución</DialogTitle>
          </DialogHeader>
          {settlementRow && (
            <div className="space-y-3">
              <p className="break-words rounded-md bg-muted p-3 text-sm">
                {settlementRow.rawDescription} · {formatAmount(settlementRow.amount, settlementRow.currency)}
              </p>
              {!settlementRow.confirmedConceptId && !settlementRow.suggestedConceptId && (
                <p className="text-sm text-muted-foreground">
                  Elige también una categoría para este movimiento antes de aplicar el extracto.
                </p>
              )}
              <Label htmlFor="refund-settlement">¿A quién corresponde esta devolución?</Label>
              <select id="refund-settlement" value={settlementTargetId}
                disabled={settlementLoading || settlementSaving || Boolean(settlementError)}
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                onChange={event => setSettlementTargetId(event.target.value)}>
                <option value="">Elige una liquidación pendiente</option>
                {settlementTargets.filter(target => target.direction === directionForAmount(settlementRow.amount))
                  .map(target => (
                    <option key={target.id} value={target.id}>
                      {target.label} · pendiente {money(target.remainingAmount)}
                    </option>
                  ))}
              </select>
              {settlementLoading && <p className="text-sm">Cargando liquidaciones…</p>}
              {settlementError && (
                <div role="alert" className="space-y-2 text-sm text-destructive">
                  <p>{settlementError}</p>
                  <Button type="button" variant="outline" onClick={() => setSettlementReload(value => value + 1)}>
                    Volver a cargar
                  </Button>
                </div>
              )}
              {settlementTargetId && (() => {
                const target = settlementTargets.find(item => item.id === settlementTargetId);
                if (!target) return null;
                const otherCents = (review?.rows ?? []).filter(item => item.id !== settlementRow.id && item.status === "Pending")
                  .reduce((sum, item) => sum + (item.settlementId === target.id ? Math.round(Math.abs(item.amount) * 100) : 0) +
                    (item.allocations ?? []).filter(part => part.settlementId === target.id)
                      .reduce((total, part) => total + Math.round(part.amount * 100), 0), 0);
                const remainingCents = Math.round(target.remainingAmount * 100) - otherCents - Math.round(settlementRow.amount * 100);
                return (
                  <p className="text-sm text-muted-foreground">
                    {remainingCents > 0
                      ? `Al aplicar el extracto quedarán ${money(remainingCents / 100)} pendientes.`
                      : remainingCents === 0
                        ? "Al aplicar el extracto quedará saldada la deuda."
                        : target.isExpenseReimbursement
                          ? `Al aplicar el extracto quedarán ${money(-remainingCents / 100)} a favor de quien te pagó.`
                          : "El importe supera lo pendiente de esta liquidación."}
                  </p>
                );
              })()}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={settlementSaving} onClick={() => setSettlementRow(null)}>Cancelar</Button>
                <Button type="button" disabled={!settlementTargetId || settlementLoading || settlementSaving || Boolean(settlementError)}
                  onClick={() => void saveSettlementLink()}>Guardar vínculo</Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={splitRow !== null} onOpenChange={(open) => !open && !savingSplit && setSplitRow(null)}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Dividir movimiento</DialogTitle>
          </DialogHeader>
          {splitRow && (
            <form onSubmit={(event) => void saveRowSplit(event)} className="space-y-4">
              <p className="rounded-md bg-muted p-3 text-sm">
                {splitRow.rawDescription} · {splitRow.amount.toFixed(2)} {splitRow.currency ?? ""}
              </p>
              <p className="text-sm text-muted-foreground">
                Reparte el importe entre 2 o 3 conceptos. Las partes deben sumar exactamente el total del banco.
                {" "}Puedes vincular cada parte a un previsto o una liquidación; solo se saldarán al aplicar el lote.
                {" "}Si una parte la pagó otra persona, usa «Dinero de paso (no es mío)» para que no cuente como gasto tuyo.
              </p>
              {splitTargetsLoading && <p role="status" className="text-sm text-muted-foreground">Cargando pendientes…</p>}
              {splitTargetsError && (
                <div role="alert" className="space-y-2 text-sm text-destructive">
                  <p>{splitTargetsError}</p>
                  <Button type="button" variant="outline" onClick={() => setSplitTargetsReload(value => value + 1)}>
                    Reintentar pendientes
                  </Button>
                </div>
              )}
              <div className="space-y-3">
                {splitParts.map((part, index) => (
                  <div key={index} className="grid grid-cols-[minmax(0,1fr)_130px_auto] items-end gap-2">
                    <div className="space-y-1.5">
                      <Label htmlFor={`split-concept-${index}`} className="block text-xs font-medium text-muted-foreground">
                        Parte {index + 1} · concepto
                      </Label>
                      <ImportConceptPicker
                        id={`split-concept-${index}`}
                        concepts={splitConceptOptions(splitRow.amount)}
                        value={part.conceptId}
                        placeholder="Selecciona un concepto"
                        label={`Categoría de la parte ${index + 1}`}
                        onChange={value => setSplitParts(current => current.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, conceptId: value, target: "", search: "" } : item))}
                        disabled={savingSplit}
                        required
                      />
                    </div>
                    <Field label="Importe">
                      <Input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={part.amount}
                        disabled={savingSplit}
                        onChange={(event) => setSplitParts((current) => current.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, amount: event.target.value } : item))}
                        required
                      />
                    </Field>
                    {splitParts.length > 2 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        aria-label={`Quitar parte ${index + 1}`}
                        disabled={savingSplit}
                        onClick={() => setSplitParts((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                    <div className="col-span-full min-w-0 space-y-1.5 rounded-md border p-3">
                      <Label htmlFor={`split-target-${index}`}>Pendiente de la parte {index + 1}</Label>
                      <Input type="search" aria-label={`Buscar pendiente de la parte ${index + 1}`}
                        placeholder="Buscar previsto o liquidación…"
                        value={part.search} disabled={savingSplit || splitTargetsLoading || Boolean(splitTargetsError)}
                        onChange={event => setSplitParts(current => current.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, search: event.target.value } : item))} />
                      <select id={`split-target-${index}`} value={part.target}
                        disabled={savingSplit || splitTargetsLoading || Boolean(splitTargetsError)}
                        className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm"
                        onChange={event => setSplitParts(current => current.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, target: event.target.value } : item))}>
                        <option value="">Sin vínculo: solo clasificar esta parte</option>
                        {part.target && !splitTargets.some(target => `${target.kind}:${target.id}` === part.target) && (
                          <option value={part.target}>Vínculo actual no disponible; quítalo o elige otro</option>
                        )}
                        {splitTargets.filter(target => {
                          const selected = `${target.kind}:${target.id}` === part.target;
                          const terms = normalizeSearchText(part.search).split(/\s+/).filter(Boolean);
                          return selected || (target.direction === directionForAmount(splitRow.amount) &&
                            (target.kind !== "planned" || target.conceptId === part.conceptId) &&
                            terms.every(term => normalizeSearchText(target.label).includes(term)));
                        }).map(target => (
                          <option key={`${target.kind}:${target.id}`} value={`${target.kind}:${target.id}`}>
                            {target.kind === "planned" ? "Previsto" : "Liquidación"} · {target.label} · {money(target.remainingAmount)}
                          </option>
                        ))}
                      </select>
                      <p className="text-xs text-muted-foreground">
                        {part.target ? "Vínculo seleccionado: se aplicará solo el importe de esta parte." :
                          "Sin vínculo, esta parte no cierra ningún previsto ni liquidación."}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              {splitError && <p role="alert" className="text-sm text-destructive">{splitError}</p>}
              {splitParts.length < 3 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={savingSplit}
                  onClick={() => setSplitParts((current) => [...current, { conceptId: "", amount: "", target: "", search: "" }])}
                >
                  <Plus className="h-4 w-4" /> Añadir parte
                </Button>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={savingSplit} onClick={() => setSplitRow(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={savingSplit || splitTargetsLoading || Boolean(splitTargetsError) ||
                  splitParts.some(part => part.target && !splitTargets.some(target => `${target.kind}:${target.id}` === part.target))}>
                  {savingSplit ? "Guardando…" : <><Check className="h-4 w-4" /> Guardar división</>}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={conceptRow !== null} onOpenChange={(open) => !open && setConceptRow(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Crear categoría para esta fila</DialogTitle>
          </DialogHeader>
          {conceptRow && (
            <form onSubmit={(event) => void createConceptForRow(event)} className="space-y-4">
              <p className="rounded-md bg-muted p-3 text-sm">
                {conceptRow.rawDescription} · {conceptRow.amount.toFixed(2)} {conceptRow.currency ?? ""}
              </p>
              <div className="space-y-2">
                <Label htmlFor="new-concept-name">Nombre</Label>
                <Input
                  id="new-concept-name"
                  value={newConceptName}
                  onChange={(event) => setNewConceptName(event.target.value)}
                  maxLength={120}
                  required
                  autoFocus
                  placeholder="p. ej., Crunchyroll"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-concept-group">Grupo</Label>
                <select
                  id="new-concept-group"
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={newConceptGroupId}
                  onChange={(event) => setNewConceptGroupId(event.target.value)}
                  required
                >
                  {conceptGroups.map((group) => (
                    <option key={group.id} value={group.id}>{group.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-concept-nature">Tipo de planificación</Label>
                <select
                  id="new-concept-nature"
                  className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={newConceptNature}
                  onChange={(event) => setNewConceptNature(event.target.value as ConceptNature)}
                >
                  <option value={ConceptNature.Variable}>Variable</option>
                  <option value={ConceptNature.Fixed}>Fijo</option>
                </select>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={saveConceptRule}
                  onChange={(event) => setSaveConceptRule(event.target.checked)}
                />
                <span>Recordar esta categoría para futuras filas del mismo comercio en esta cuenta.</span>
              </label>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setConceptRow(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={creatingConcept || !newConceptName.trim() || !newConceptGroupId}>
                  {creatingConcept ? "Creando…" : "Crear y asignar"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showNewAccount} onOpenChange={setShowNewAccount}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nueva cuenta</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void createAccount(e)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-account-name">Nombre</Label>
              <Input
                id="new-account-name"
                placeholder="Ej. Cuenta nómina"
                value={newAccountName}
                onChange={(e) => setNewAccountName(e.target.value)}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-account-entity">Entidad (opcional)</Label>
              <Input
                id="new-account-entity"
                placeholder="Ej. BBVA"
                value={newAccountEntity}
                onChange={(e) => setNewAccountEntity(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowNewAccount(false)}>Cancelar</Button>
              <Button type="submit" disabled={creatingAccount || !newAccountName.trim()}>
                {creatingAccount ? "Creando…" : "Crear cuenta"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>

      {review && assistantView !== "closed" && (
        <ImportAssistantPanel
          messages={chatMessages}
          busy={chatBusy}
          disabled={review.status === "Applied"}
          input={chatInput}
          onInputChange={setChatInput}
          onSend={sendChat}
          renderMessageExtras={(index: number) => {
            const entry = chatMessages[index];
            return entry ? renderChatActions(entry, index) : null;
          }}
          inputRef={chatInputRef}
          minimized={assistantView === "minimized"}
          onMinimize={minimizeAssistant}
          onExpand={expandAssistant}
          onClose={closeAssistant}
        />
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="space-y-1.5">
      <span className="block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
