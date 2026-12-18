# Saarthi — Feature-to-File Map

## Single Environment & Datasets
- `.env` / `.env.example` — **Single `.env` file** for `DATABASE_URL` (PostgreSQL), `OPENAI_API_KEY`, and `AWS_*` / `NEXT_PUBLIC_AWS_LOCATION_*` keys.
- `.gitignore` — Excludes `.env`, `node_modules/`, `.next/`, and `uploads/recordings/` for clean GitHub commits.
- `data/ambulances.json` — Your **125 Ahmedabad Ambulances** (`AMD-AMB-001`..`AMD-AMB-125`).
- `data/hospitals.json` — Your **30 Ahmedabad Hospitals** (`AMD-HOSP-001`..`AMD-HOSP-030`).
- `data/traffic-zones.json` — Static Ahmedabad traffic signal & bypass dataset.

## Shared Contracts (`shared/`)
- `shared/types.ts` — Types for 5 ambulance types (`MFR`, `ALS`, `BLS`, `PTV`, `NICU/Pediatric`), hospitals, call status, traffic alerts, and auth roles.
- `shared/config.ts` — 15s dispatch timeout, GPS tick interval, default map center.

## Backend (`server/`)
- `server/index.ts` — HTTP + Next.js + WebSocket server (`/ws`), Auth endpoints, `.xlsx` export endpoints, `/api/recordings/:id` audio streaming.
- `server/env.ts` — Loads the single `.env` file and detects configured services.
- `server/db/postgres.ts` & `server/db/init-schema.ts` — PostgreSQL schema & persistence for call logs, recorded audio bytes, ambulances, and hospitals (with automatic local fallback when `DATABASE_URL` is blank).
- `server/auth/accounts.ts` — Role-based login & signed session cookie for Call Center, Hospital, and Ambulance.
- `server/ai/openai-agent.ts` — OpenAI Whisper (audio) + GPT-4o-mini live speech triage & traffic alternative-route agent.
- `server/aws/location.ts` — Amazon Location Service v2 (`GeoRoutesClient` + `GeoPlacesClient`) for real road routes, ETAs, and bypass routes.
- `server/engine/ambulance-ranker.ts` — 5-type eligibility filtering, fixed `Sort By`, zero `%` display.
- `server/engine/hospital-selector.ts` — Capability-based hospital ranking.
- `server/engine/dispatch-timer.ts` — 15s countdown + instant decline forward.
- `server/engine/traffic-alerts.ts` — Signal congestion check & alternative route generator.
- `server/engine/gps-simulator.ts` — Live GPS route simulation.

## Frontend (`src/`)
- `src/app/login/page.tsx` — Login page for all 3 user roles.
- `src/app/call-center/page.tsx` — Call Center portal (Mic recording, upper-right Call Status, collapsible sidebar + fullscreen map, ranking, fleet, call logs, traffic, hospitals).
- `src/app/hospital/page.tsx` — Hospital portal (Incoming request Accept/Decline, Blinkit-style live GPS arrival tracking, family override GPS revocation).
- `src/app/ambulance/page.tsx` — Ambulance mobile app interface (Request Accept/Decline, GPS route navigation, Traffic AI alternative route popups).
- `src/hooks/useSaarthiSocket.ts` — WebSocket client + browser `MediaRecorder` + live speech capture.
