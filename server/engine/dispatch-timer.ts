import { SAARTHI_CONFIG } from "../../shared/config";
import type {
  Ambulance,
  DispatchState,
  RankedAmbulance,
} from "../../shared/types";

export function createInitialDispatchState(): DispatchState {
  return {
    activeIncidentId: null,
    pendingAmbulanceId: null,
    secondsRemaining: 0,
    attemptedAmbulanceIds: [],
    declinedAmbulanceIds: [],
    timedOutAmbulanceIds: [],
    assignedAmbulanceId: null,
    requestedHospitalId: null,
    acceptedHospitalId: null,
    declinedHospitalIds: [],
    revokedHospitalNotices: {},
    escalationAlert: null,
  };
}

export function findNextDispatchCandidate(
  ranked: RankedAmbulance[],
  dispatch: DispatchState
): RankedAmbulance | null {
  return (
    ranked.find(
      (r) =>
        r.ambulance.status === "Available" &&
        !dispatch.declinedAmbulanceIds.includes(r.ambulance.id) &&
        !dispatch.timedOutAmbulanceIds.includes(r.ambulance.id)
    ) ?? null
  );
}

export function startPendingRequest(
  ambulanceId: string,
  ambulances: Ambulance[],
  dispatch: DispatchState
): boolean {
  const target = ambulances.find((a) => a.id === ambulanceId);
  if (!target || target.status !== "Available") return false;

  if (dispatch.pendingAmbulanceId && dispatch.pendingAmbulanceId !== ambulanceId) {
    const prev = ambulances.find((a) => a.id === dispatch.pendingAmbulanceId);
    if (prev && prev.status === "Pending") prev.status = "Available";
  }

  target.status = "Pending";
  dispatch.pendingAmbulanceId = ambulanceId;
  dispatch.secondsRemaining = SAARTHI_CONFIG.DISPATCH_TIMEOUT_SECONDS;
  if (!dispatch.attemptedAmbulanceIds.includes(ambulanceId)) {
    dispatch.attemptedAmbulanceIds.push(ambulanceId);
  }
  return true;
}

export function tickDispatchTimer(
  ambulances: Ambulance[],
  ranked: RankedAmbulance[],
  dispatch: DispatchState
): { timedOutAmbulanceId?: string; forwardedToId?: string } {
  if (!dispatch.pendingAmbulanceId || dispatch.secondsRemaining <= 0) {
    return {};
  }

  dispatch.secondsRemaining -= 1;
  if (dispatch.secondsRemaining > 0) return {};

  const timedOutId = dispatch.pendingAmbulanceId;
  const timedOutAmb = ambulances.find((a) => a.id === timedOutId);
  if (timedOutAmb && timedOutAmb.status === "Pending") {
    timedOutAmb.status = "Available";
  }

  if (!dispatch.timedOutAmbulanceIds.includes(timedOutId)) {
    dispatch.timedOutAmbulanceIds.push(timedOutId);
  }
  dispatch.pendingAmbulanceId = null;
  dispatch.escalationAlert = {
    active: true,
    message: `No reply from ${timedOutId} after ${SAARTHI_CONFIG.DISPATCH_TIMEOUT_SECONDS}s — auto-forwarded to next fastest unit.`,
    triggeredAt: new Date().toISOString(),
  };

  const next = findNextDispatchCandidate(ranked, dispatch);
  if (next && startPendingRequest(next.ambulance.id, ambulances, dispatch)) {
    return { timedOutAmbulanceId: timedOutId, forwardedToId: next.ambulance.id };
  }

  return { timedOutAmbulanceId: timedOutId };
}
