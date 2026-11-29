import type { CivilDate, EntryStatus } from "./ledger";

export interface TripEntry {
  id: string;
  dueDate: CivilDate;
  description: string;
  conceptName: string;
  amount: number;
  status: EntryStatus;
}

export interface Trip {
  id: string;
  name: string;
  destination?: string | null;
  startDate: CivilDate;
  endDate: CivilDate;
  notes?: string | null;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  entryCount: number;
  entries: TripEntry[];
}

export interface TripCandidateEntry extends TripEntry {
  tripId?: string | null;
  tripName?: string | null;
}

export interface SaveTripPayload {
  name: string;
  destination: string | null;
  startDate: CivilDate;
  endDate: CivilDate;
  notes: string | null;
}

export interface CreateTripPayload extends SaveTripPayload {
  entryIds?: string[];
}
