import apiClient from "../lib/apiClient";
import type {
  ContractDetail, ContractNotice, ContractPayload, ContractSummary, ContractVersion, GmailState, MoneyImpact,
} from "../types/contracts";
import { money } from "../utils/civilDate";

export const CONTRACTS_CHANGED_EVENT = "contracts:changed";

export function notifyContractsChanged() {
  window.dispatchEvent(new Event(CONTRACTS_CHANGED_EVENT));
}

export function moneyImpactLabel(impact: MoneyImpact, amount: number | null) {
  const value = amount != null ? ` (${money(amount)})` : "";
  switch (impact) {
    case "increase": return `Te cobrarán más${value}`;
    case "decrease": return `Te cobrarán menos${value}`;
    case "none": return "No cambia lo que pagas";
    default: return "No está claro si cambia lo que pagas";
  }
}

export const ContractsService = {
  list: async () => (await apiClient.get<ContractSummary[]>("/contracts")).data,
  get: async (id: string) => (await apiClient.get<ContractDetail>(`/contracts/${id}`)).data,
  create: async (payload: ContractPayload) => (await apiClient.post<ContractDetail>("/contracts", payload)).data,
  update: async (id: string, payload: ContractPayload) =>
    (await apiClient.put<ContractDetail>(`/contracts/${id}`, payload)).data,
  remove: async (id: string) => { await apiClient.delete(`/contracts/${id}`); },
  upload: async (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return (await apiClient.post<ContractDetail>(`/contracts/${id}/documents`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    })).data;
  },
  download: async (documentId: string, fileName: string) => {
    const { data } = await apiClient.get<Blob>(`/contracts/documents/${documentId}`, { responseType: "blob" });
    const url = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  pending: async () => (await apiClient.get<ContractVersion[]>("/contracts/pending")).data,
  assign: async (versionId: string, contractId: string) => {
    await apiClient.post(`/contracts/pending/${versionId}/assign`, { contractId });
  },
  createFromPending: async (versionId: string, company: string, service: string | null) =>
    (await apiClient.post<ContractDetail>(`/contracts/pending/${versionId}/create`, { company, service })).data,
  dismiss: async (versionId: string) => { await apiClient.delete(`/contracts/pending/${versionId}`); },
  explain: async (versionId: string) => { await apiClient.post(`/contracts/versions/${versionId}/explain`); },
  markRead: async (versionId: string) => { await apiClient.post(`/contracts/versions/${versionId}/read`); },
  notices: async () => (await apiClient.get<ContractNotice[]>("/contracts/notices")).data,
  gmail: async () => (await apiClient.get<GmailState>("/contracts/gmail")).data,
  connectGmail: async () =>
    (await apiClient.post<{ authorizationUrl: string }>("/contracts/gmail/connect")).data.authorizationUrl,
  setGmailLabel: async (label: string) => (await apiClient.put<GmailState>("/contracts/gmail/label", { label })).data,
  syncGmail: async () => (await apiClient.post<GmailState>("/contracts/gmail/sync")).data,
  disconnectGmail: async () => (await apiClient.delete<GmailState>("/contracts/gmail")).data,
};
