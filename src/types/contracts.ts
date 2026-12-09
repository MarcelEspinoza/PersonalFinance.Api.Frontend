import type { CivilDate } from "./ledger";

export type ContractVersionStatus = "pending_match" | "stored" | "pending_explanation" | "explained" | "failed";
export type MoneyImpact = "none" | "increase" | "decrease" | "unknown";
export type BillingFrequency = "monthly" | "yearly" | "other";
export type RenewalType = "automatic" | "manual";

export interface ContractChange {
  title: string;
  detail: string;
  impact: "money" | "rights" | "info";
}

export interface ContractDocument {
  id: string;
  kind: "email" | "attachment" | "upload";
  fileName: string;
  contentType: string;
  size: number;
}

export interface ContractVersion {
  id: string;
  contractId: string | null;
  source: "email" | "manual";
  subject: string | null;
  sender: string | null;
  suggestedCompany: string | null;
  receivedAt: string;
  status: ContractVersionStatus;
  lastError: string | null;
  documentType: string | null;
  summary: string | null;
  changes: ContractChange[];
  effectiveDate: CivilDate | null;
  moneyImpact: MoneyImpact;
  impactAmount: number | null;
  actionType: string | null;
  actionDescription: string | null;
  actionDeadline: CivilDate | null;
  explainedAt: string | null;
  readAt: string | null;
  reminderId: string | null;
  documents: ContractDocument[];
}

export interface ContractSummary {
  id: string;
  company: string;
  service: string | null;
  isActive: boolean;
  price: number | null;
  billingFrequency: BillingFrequency | null;
  commitmentEndDate: CivilDate | null;
  conceptId: string | null;
  conceptName: string | null;
  versionCount: number;
  unreadCount: number;
  lastUpdateAt: string | null;
}

export interface ContractBilling {
  ruleAmount: number | null;
  ruleFrequency: string | null;
  nextDueDate: CivilDate | null;
  nextAmount: number | null;
}

export interface ContractPayload {
  company: string;
  service: string | null;
  senderDomains: string | null;
  isActive: boolean;
  startDate: CivilDate | null;
  endDate: CivilDate | null;
  price: number | null;
  billingFrequency: BillingFrequency | null;
  commitmentEndDate: CivilDate | null;
  renewalType: RenewalType | null;
  cancellationMethod: string | null;
  cancellationNoticeDays: number | null;
  conceptId: string | null;
  notes: string | null;
}

export interface ContractDetail extends ContractPayload {
  id: string;
  conceptName: string | null;
  billing: ContractBilling | null;
  versions: ContractVersion[];
}

export interface ContractNotice {
  versionId: string;
  contractId: string;
  company: string;
  status: "stored" | "explained";
  subject: string | null;
  severity: "money" | "info";
  summary: string | null;
  moneyImpact: MoneyImpact;
  impactAmount: number | null;
  actionDescription: string | null;
  actionDeadline: CivilDate | null;
  effectiveDate: CivilDate | null;
  receivedAt: string;
}

export interface GmailState {
  configured: boolean;
  connected: boolean;
  needsReconnect: boolean;
  email: string | null;
  label: string;
  lastSyncedAt: string | null;
  error: string | null;
}
