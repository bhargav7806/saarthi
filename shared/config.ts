import type { LatLng } from "./types";

export const SAARTHI_CONFIG = {
  /** 1-minute (60s) crew response window before auto-forward + escalation */
  DISPATCH_TIMEOUT_SECONDS: 60,
  /** Live GPS simulation tick interval in milliseconds */
  GPS_TICK_MS: 1000,
  /** Default map center: Ahmedabad */
  DEFAULT_CENTER: { lat: 23.0338, lng: 72.567 } as LatLng,
  DEFAULT_ZOOM: 12.4,
  /** Internal ranking weights (used for backend ordering; no % displayed in UI) */
  SCORE_WEIGHTS: {
    eta: 0.72,
    equipmentFit: 0.28,
  },
} as const;
