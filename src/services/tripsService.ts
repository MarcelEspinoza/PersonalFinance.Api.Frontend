import apiClient from "../lib/apiClient";
import type { CivilDate } from "../types/ledger";
import type { CreateTripPayload, SaveTripPayload, Trip, TripCandidateEntry } from "../types/trips";

export function tripDate(value: CivilDate) {
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

function dayNumber(value: CivilDate) {
  return Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10))) / 86_400_000;
}

export function tripNights(trip: Pick<Trip, "startDate" | "endDate">) {
  return Math.max(0, dayNumber(trip.endDate) - dayNumber(trip.startDate));
}

export function nightsLabel(nights: number) {
  return nights === 0 ? "Sin noches" : `${nights} ${nights === 1 ? "noche" : "noches"}`;
}

export function shiftMonths(value: CivilDate, months: number): CivilDate {
  const date = new Date(Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1 + months, 1));
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(Number(value.slice(8, 10)), lastDay);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isUpcomingTrip(trip: Trip, todayDate: CivilDate) {
  return trip.endDate >= todayDate;
}

export const TripsService = {
  list: async (params?: { from?: CivilDate; to?: CivilDate }) =>
    (await apiClient.get<Trip[]>("/trips", { params })).data,
  get: async (id: string) => (await apiClient.get<Trip>(`/trips/${id}`)).data,
  create: async (payload: CreateTripPayload) => (await apiClient.post<Trip>("/trips", payload)).data,
  update: async (id: string, payload: SaveTripPayload) => (await apiClient.put<Trip>(`/trips/${id}`, payload)).data,
  remove: async (id: string) => { await apiClient.delete(`/trips/${id}`); },
  linkEntries: async (id: string, entryIds: string[]) =>
    (await apiClient.post<Trip>(`/trips/${id}/entries`, { entryIds })).data,
  unlinkEntry: async (id: string, entryId: string) =>
    (await apiClient.delete<Trip>(`/trips/${id}/entries/${entryId}`)).data,
  candidates: async (params: { from: CivilDate; to: CivilDate; search?: string }) =>
    (await apiClient.get<TripCandidateEntry[]>("/trips/candidate-entries", { params })).data,
};
