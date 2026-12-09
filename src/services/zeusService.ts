import apiClient from "../lib/apiClient";
import { EntryStatus, type ConfirmLedgerEntryPayload } from "../types/ledger";

export interface ZeusExpense {
  id: string;
  date: string;
  description: string;
  conceptName: string;
  accountName: string;
  amount: number;
  allocatedAmount?: number;
  status?: EntryStatus;
}

export interface ZeusPass {
  id: string;
  purchasedOn: string;
  minutes: number;
  usedMinutes: number;
  remainingMinutes: number;
  plannedMinutes?: number;
  expense: ZeusExpense;
}

export interface ZeusUsage {
  id: string;
  date: string;
  minutes: number;
  startTime?: string | null;
  endTime?: string | null;
  note?: string | null;
  isPlanned?: boolean;
  allocations: { passId: string; purchasedOn: string; minutes: number }[];
}

export interface ZeusSummary {
  purchasedMinutes: number;
  usedMinutes: number;
  availableMinutes: number;
  totalSpent: number;
  passes: ZeusPass[];
  usages: ZeusUsage[];
  careStays: ZeusCareStay[];
  plannedMinutes?: number;
}

export type ZeusCareProvider = "daycare" | "alessia";
export type ZeusCareKind = "day" | "night" | "cancellation";

export interface ZeusCareStay {
  id: string;
  provider: ZeusCareProvider;
  kind: ZeusCareKind;
  date: string;
  startTime: string | null;
  endTime: string | null;
  nights: number;
  amount: number;
  note: string | null;
  expense: ZeusExpense | null;
}

export type SaveZeusCareStay = Omit<ZeusCareStay, "expense">;

export interface PayZeusCare {
  stayIds: string[];
  ledgerEntryId?: string;
  newExpense?: BuyZeusPass["newExpense"];
  newForecast?: BuyZeusPass["newExpense"];
}

export function isCarePaid(stay: ZeusCareStay) {
  return !!stay.expense && (stay.expense.status ?? EntryStatus.Paid) === EntryStatus.Paid;
}

export function isCareForecast(stay: ZeusCareStay) {
  return stay.expense?.status === EntryStatus.Planned || stay.expense?.status === EntryStatus.Pending;
}

export function careStayDescription(stay: ZeusCareStay) {
  if (stay.kind === "cancellation") return "Cancelación sin previo aviso";
  if (stay.kind === "night") {
    const nights = `${stay.nights} ${stay.nights === 1 ? "noche" : "noches"}`;
    if (!stay.startTime) return nights;
    return `${nights} · entra ${stay.startTime.slice(0, 5)}${stay.endTime ? ` · recoge ${stay.endTime.slice(0, 5)}` : ""}`;
  }
  return `${stay.startTime?.slice(0, 5)}–${stay.endTime?.slice(0, 5)}`;
}

export const zeusDaycarePackages = [
  { id: "6-1", days: 1, dailyHours: 6, price: 13 },
  { id: "6-5", days: 5, dailyHours: 6, price: 55 },
  { id: "6-10", days: 10, dailyHours: 6, price: 100 },
  { id: "6-20", days: 20, dailyHours: 6, price: 160 },
  { id: "12-1", days: 1, dailyHours: 12, price: 21 },
  { id: "12-5", days: 5, dailyHours: 12, price: 95 },
  { id: "12-10", days: 10, dailyHours: 12, price: 180 },
  { id: "12-20", days: 20, dailyHours: 12, price: 320 },
];

export function daycareNightPrice(nights: number) {
  return nights >= 6 ? nights * 21 : [0, 28, 52, 75, 96, 115][nights];
}

export function careProviderName(provider: ZeusCareProvider) {
  return provider === "alessia" ? "Alessia · Niñera" : "Guardería";
}

export function timeRangeMinutes(startTime: string, endTime: string) {
  if (!startTime || !endTime) return 0;
  const [startHour, startMinute] = startTime.split(":").map(Number);
  const [endHour, endMinute] = endTime.split(":").map(Number);
  return (endHour - startHour) * 60 + endMinute - startMinute;
}

export interface BuyZeusPass {
  id: string;
  minutes: number;
  ledgerEntryId?: string;
  newExpense?: { conceptId: string; accountId: string; date: string; amount: number };
  newForecast?: BuyZeusPass["newExpense"];
}

export function isPassForecast(pass: ZeusPass) {
  return pass.expense.status === EntryStatus.Planned || pass.expense.status === EntryStatus.Pending;
}

export interface SaveZeusUsage {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  note: string;
}

export function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return [hours > 0 || remainder === 0 ? `${hours} h` : "", remainder > 0 ? `${remainder} min` : ""]
    .filter(Boolean).join(" ");
}

export const ZeusService = {
  get: async () => (await apiClient.get<ZeusSummary>("/zeus")).data,
  expenses: async (month: string, provider?: ZeusCareProvider, forecasts = false) => (await apiClient.get<ZeusExpense[]>("/zeus/expenses", {
    params: { year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)), provider, forecasts: forecasts || undefined },
  })).data,
  buy: async (payload: BuyZeusPass) => (await apiClient.post<ZeusSummary>("/zeus/passes", payload)).data,
  removePass: async (id: string) => (await apiClient.delete<ZeusSummary>(`/zeus/passes/${id}`)).data,
  confirmPassPayment: async (id: string, payload: ConfirmLedgerEntryPayload) =>
    (await apiClient.post<ZeusSummary>(`/zeus/passes/${id}/confirm`, payload)).data,
  saveUsage: async (payload: SaveZeusUsage, editing: boolean) => editing
    ? (await apiClient.put<ZeusSummary>(`/zeus/usage/${payload.id}`, payload)).data
    : (await apiClient.post<ZeusSummary>("/zeus/usage", payload)).data,
  removeUsage: async (id: string) => (await apiClient.delete<ZeusSummary>(`/zeus/usage/${id}`)).data,
  saveCare: async (payload: SaveZeusCareStay, editing: boolean) => editing
    ? (await apiClient.put<ZeusSummary>(`/zeus/care/${payload.id}`, payload)).data
    : (await apiClient.post<ZeusSummary>("/zeus/care", payload)).data,
  removeCare: async (id: string) => (await apiClient.delete<ZeusSummary>(`/zeus/care/${id}`)).data,
  payCare: async (payload: PayZeusCare) => (await apiClient.post<ZeusSummary>("/zeus/care/payments", payload)).data,
  unlinkCarePayment: async (id: string) => (await apiClient.delete<ZeusSummary>(`/zeus/care/${id}/payment`)).data,
  confirmCarePayment: async (id: string, payload: ConfirmLedgerEntryPayload) =>
    (await apiClient.post<ZeusSummary>(`/zeus/care/payments/${id}/confirm`, payload)).data,
};
