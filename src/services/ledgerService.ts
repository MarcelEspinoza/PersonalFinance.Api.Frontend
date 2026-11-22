import apiClient from "../lib/apiClient";
import type {
  ChartConcept,
  ChartOfAccounts,
  ConfirmLedgerEntryPayload,
  CreateAccountInput,
  CreateImportConceptInput,
  CreateLedgerEntryPayload,
  Account,
  AccountBalance,
  ImportBatchResult,
  ImportChatMessage,
  ImportChatResponse,
  SplitImportRowInput,
  ShareImportRowInput,
  ImportReview,
  ImportSplitTarget,
  PendingImport,
  ImportRow,
  ImportPlannedAllocation,
  PlannedAllocationSaveOptions,
  MonthlyEntry,
  MonthlySummary,
  OwnTransferPayload,
  PayrollBoundary,
  PayrollReview,
  PlannedCandidate,
  SeedChartOfAccountsResult,
  UpdateAccountInput,
  UpdateLedgerEntryPayload,
} from "../types/ledger";

/**
 * Cliente del dominio nuevo. El usuario nunca viaja en la petición: el
 * backend lo saca del token, así que no hay forma de pedir los datos de otro.
 */
export const LedgerService = {
  getMonth: async (year: number, month: number): Promise<MonthlySummary> => {
    const { data } = await apiClient.get<MonthlySummary>(`/periods/${year}/${month}`);
    return data;
  },

  closeMonth: async (year: number, month: number, actualClosingBalance?: number | null) => {
    const { data } = await apiClient.post<MonthlySummary>(`/periods/${year}/${month}/close`, {
      actualClosingBalance: actualClosingBalance ?? null,
    });
    return data;
  },

  reopenMonth: async (year: number, month: number): Promise<MonthlySummary> => {
    const { data } = await apiClient.post<MonthlySummary>(`/periods/${year}/${month}/reopen`);
    return data;
  },

  createEntry: async (payload: CreateLedgerEntryPayload): Promise<MonthlyEntry> => {
    try {
      const { data } = await apiClient.post<MonthlyEntry>("/ledger-entries", payload);
      return data;
    } catch (error) {
      const message = ledgerErrorMessage(error, "");
      if (payload.afterPayrollOnSameDay != null || !message.includes("mismo día que la nómina")) throw error;
      const after = window.confirm(`${message}\n\nAceptar = después de cobrarla · Cancelar = antes`);
      const { data } = await apiClient.post<MonthlyEntry>("/ledger-entries", { ...payload, afterPayrollOnSameDay: after });
      return data;
    }
  },

  createOwnTransfer: async (payload: OwnTransferPayload): Promise<MonthlyEntry[]> => {
    const { data } = await apiClient.post<MonthlyEntry[]>("/ledger-entries/own-transfer", payload);
    return data;
  },

  updateEntry: async (id: string, payload: UpdateLedgerEntryPayload): Promise<MonthlyEntry> => {
    const { data } = await apiClient.put<MonthlyEntry>(`/ledger-entries/${id}`, payload);
    return data;
  },

  confirmEntry: async (id: string, payload: ConfirmLedgerEntryPayload): Promise<MonthlyEntry> => {
    const { data } = await apiClient.post<MonthlyEntry>(`/ledger-entries/${id}/confirm`, payload);
    return data;
  },

  unconfirmEntry: async (id: string): Promise<MonthlyEntry> => {
    const { data } = await apiClient.post<MonthlyEntry>(`/ledger-entries/${id}/unconfirm`);
    return data;
  },

  skipEntry: async (id: string): Promise<MonthlyEntry> => {
    const { data } = await apiClient.post<MonthlyEntry>(`/ledger-entries/${id}/skip`);
    return data;
  },

  unskipEntry: async (id: string): Promise<MonthlyEntry> => {
    const { data } = await apiClient.post<MonthlyEntry>(`/ledger-entries/${id}/unskip`);
    return data;
  },

  deleteEntry: async (id: string): Promise<void> => {
    await apiClient.delete(`/ledger-entries/${id}`);
  },

  getChartOfAccounts: async (): Promise<ChartOfAccounts> => {
    const { data } = await apiClient.get<ChartOfAccounts>("/chart-of-accounts");
    return data;
  },

  renameConcept: async (conceptId: string, name: string): Promise<ChartConcept> => {
    const { data } = await apiClient.put<ChartConcept>(`/chart-of-accounts/concepts/${conceptId}`, {
      name,
    });
    return data;
  },

  seedChartOfAccounts: async (
    budgetYear?: number,
    budgetMonth?: number,
  ): Promise<SeedChartOfAccountsResult> => {
    const { data } = await apiClient.post<SeedChartOfAccountsResult>(
      "/chart-of-accounts/seed",
      null,
      { params: { budgetYear, budgetMonth } },
    );
    return data;
  },

  getAccounts: async (includeInactive = false): Promise<Account[]> => {
    const { data } = await apiClient.get<Account[]>("/accounts", {
      params: includeInactive ? { includeInactive: true } : undefined,
    });
    return data;
  },

  getAccountBalance: async (id: string, year: number, month: number): Promise<AccountBalance> => {
    const { data } = await apiClient.get<AccountBalance>(`/accounts/${id}/balance`, {
      params: { year, month },
    });
    return data;
  },

  createAccount: async (payload: CreateAccountInput): Promise<Account> => {
    const { data } = await apiClient.post<Account>("/accounts", payload);
    return data;
  },

  updateAccount: async (id: string, payload: UpdateAccountInput): Promise<Account> => {
    const { data } = await apiClient.put<Account>(`/accounts/${id}`, payload);
    return data;
  },

  deleteAccount: async (id: string): Promise<void> => {
    await apiClient.delete(`/accounts/${id}`);
  },

  seedImportMappings: async (): Promise<{ created: number; updated: number }> => {
    const { data } = await apiClient.post<{ created: number; updated: number }>("/imports/mappings/seed");
    return data;
  },

  createImport: async (
    accountId: string,
    file: File,
    onUploadProgress?: (percentage: number) => void,
  ): Promise<ImportBatchResult> => {
    const form = new FormData();
    form.append("accountId", accountId);
    form.append("file", file);
    const { data } = await apiClient.post<ImportBatchResult>("/imports", form, {
      headers: { "Content-Type": "multipart/form-data" },
      onUploadProgress: (event) => {
        if (!event.total || !onUploadProgress) return;
        onUploadProgress(Math.min(100, Math.round((event.loaded * 100) / event.total)));
      },
    });
    return data;
  },

  getImportReview: async (batchId: string): Promise<ImportReview> => {
    const { data } = await apiClient.get<ImportReview>(`/imports/${batchId}`);
    return data;
  },

  getPendingImports: async (): Promise<PendingImport[]> => {
    const { data } = await apiClient.get<PendingImport[]>("/imports");
    return data;
  },

  discardImport: async (batchId: string): Promise<void> => {
    await apiClient.delete(`/imports/${batchId}`);
  },

  selectImportConcept: async (
    batchId: string,
    rowId: string,
    conceptId: string | null,
    saveForFuture = false,
  ) => {
    const { data } = await apiClient.put(`/imports/${batchId}/rows/${rowId}/concept`, {
      conceptId,
      saveForFuture,
    });
    return data;
  },

  createImportConcept: async (
    batchId: string,
    rowId: string,
    payload: CreateImportConceptInput,
  ): Promise<ImportRow> => {
    const { data } = await apiClient.post<ImportRow>(
      `/imports/${batchId}/rows/${rowId}/concept`,
      payload,
    );
    return data;
  },

  splitImportRow: async (
    batchId: string,
    rowId: string,
    payload: SplitImportRowInput,
  ): Promise<ImportRow> => {
    const { data } = await apiClient.put<ImportRow>(
      `/imports/${batchId}/rows/${rowId}/split`,
      payload,
    );
    return data;
  },

  selectImportGroupConcept: async (
    batchId: string,
    normalizedDescription: string,
    conceptId: string | null,
  ): Promise<{ updated: number }> => {
    const { data } = await apiClient.put<{ updated: number }>(
      `/imports/${batchId}/groups/concept`,
      { normalizedDescription, conceptId },
    );
    return data;
  },

  suggestImport: async (
    batchId: string,
  ): Promise<{ mapped: number; suggested: number; fallback: number; remaining: number; aiWarning?: string }> => {
    const { data } = await apiClient.post<{ mapped: number; suggested: number; fallback: number; remaining: number; aiWarning?: string }>(
      `/imports/${batchId}/suggest`,
    );
    return data;
  },

  applyImport: async (
    batchId: string,
  ): Promise<{ applied: number; matchedForecasts: number; settlementPayments?: number; payrollBoundaryIds?: string[]; batchId: string }> => {
    const { data } = await apiClient.post<{
      applied: number;
      matchedForecasts: number;
      settlementPayments?: number;
      payrollBoundaryIds?: string[];
      batchId: string;
    }>(
      `/imports/${batchId}/apply`,
    );
    return data;
  },

  /** Open planned entries near the batch dates that its rows can be deducted from. */
  getPlannedCandidates: async (batchId: string): Promise<PlannedCandidate[]> => {
    const { data } = await apiClient.get<PlannedCandidate[]>(`/imports/${batchId}/planned-candidates`);
    return data;
  },

  getImportSplitTargets: async (batchId: string): Promise<ImportSplitTarget[]> => {
    const { data } = await apiClient.get<ImportSplitTarget[]>(`/imports/${batchId}/split-targets`);
    return data;
  },

  /** Links a row to a planned entry (null unlinks it). The response body is ignored: reload the review. */
  setRowPlannedEntry: async (batchId: string, rowId: string, plannedEntryId: string | null): Promise<void> => {
    await apiClient.put(`/imports/${batchId}/rows/${rowId}/planned-entry`, { plannedEntryId });
  },

  increaseImportPlannedEntry: async (
    batchId: string,
    rowId: string,
    plannedEntryId: string,
    reason: string,
  ): Promise<void> => {
    await apiClient.post(`/imports/${batchId}/rows/${rowId}/planned-entry/increase`, { plannedEntryId, reason });
  },

  setRowObligation: async (
    batchId: string,
    rowId: string,
    input: { reminderId?: string | null; reminderDueDate?: string | null; settlementId?: string | null },
  ): Promise<void> => {
    await apiClient.put(`/imports/${batchId}/rows/${rowId}/obligation`, input);
  },

  setRowPlannedAllocations: async (
    batchId: string,
    rowId: string,
    allocations: ImportPlannedAllocation[],
    options?: PlannedAllocationSaveOptions,
  ): Promise<void> => {
    await apiClient.put(`/imports/${batchId}/rows/${rowId}/planned-allocations`, {
      allocations,
      increasePlannedEntryId: options?.increase?.plannedEntryId,
      increaseReason: options?.increase?.reason,
      refundCounterpartyId: options?.refundCounterpartyId,
    });
  },

  chatImport: async (
    batchId: string,
    message: string,
    history: ImportChatMessage[],
  ): Promise<ImportChatResponse> => {
    const { data } = await apiClient.post<ImportChatResponse>(`/imports/${batchId}/chat`, {
      message,
      history,
    });
    return data;
  },

  shareImportRow: async (batchId: string, rowId: string, input: ShareImportRowInput): Promise<void> => {
    await apiClient.put(`/imports/${batchId}/rows/${rowId}/shared-expense`, input);
  },

  unshareImportRow: async (batchId: string, rowId: string): Promise<void> => {
    await apiClient.delete(`/imports/${batchId}/rows/${rowId}/shared-expense`);
  },

  setImportRowPasanacoQuota: async (
    batchId: string,
    rowId: string,
    input: { participantId: string; month: string },
  ): Promise<void> => {
    await apiClient.put(`/imports/${batchId}/rows/${rowId}/pasanaco-quota`, input);
  },

  clearImportRowPasanacoQuota: async (batchId: string, rowId: string): Promise<void> => {
    await apiClient.delete(`/imports/${batchId}/rows/${rowId}/pasanaco-quota`);
  },

  setImportRowPayroll: async (batchId: string, rowId: string, year: number, month: number): Promise<void> => {
    await apiClient.put(`/imports/${batchId}/rows/${rowId}/payroll`, { year, month });
  },

  clearImportRowPayroll: async (batchId: string, rowId: string): Promise<void> => {
    await apiClient.delete(`/imports/${batchId}/rows/${rowId}/payroll`);
  },

  setImportRowPayrollOrder: async (batchId: string, rowId: string, after: boolean | null): Promise<void> => {
    await apiClient.put(`/imports/${batchId}/rows/${rowId}/payroll-order`, { after });
  },

  getPayrollBoundaries: async (): Promise<PayrollBoundary[]> => {
    const { data } = await apiClient.get<PayrollBoundary[]>("/payroll-boundaries");
    return data;
  },

  markPayroll: async (entryId: string, year: number, month: number): Promise<PayrollBoundary> => {
    const { data } = await apiClient.post<PayrollBoundary>(`/ledger-entries/${entryId}/payroll`, { year, month });
    return data;
  },

  removePayroll: async (boundaryId: string): Promise<void> => {
    await apiClient.delete(`/payroll-boundaries/${boundaryId}`);
  },

  getPayrollReview: async (boundaryId: string): Promise<PayrollReview> => {
    const { data } = await apiClient.get<PayrollReview>(`/payroll-boundaries/${boundaryId}/review`);
    return data;
  },

  movePayrollEntries: async (boundaryId: string, entryIds: string[]): Promise<number> => {
    const { data } = await apiClient.post<{ moved: number }>(`/payroll-boundaries/${boundaryId}/move-entries`, { entryIds });
    return data.moved;
  },

  movePayrollForecasts: async (boundaryId: string, entryIds: string[]): Promise<number> => {
    const { data } = await apiClient.post<{ moved: number }>(`/payroll-boundaries/${boundaryId}/move-forecasts`, { entryIds });
    return data.moved;
  },
};

/** Saca el mensaje que manda el middleware del backend, sin filtrar ruido técnico. */
export function ledgerErrorMessage(error: unknown, fallback = "Ha ocurrido un error."): string {
  const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
  return message ?? fallback;
}
