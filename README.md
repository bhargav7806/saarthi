<div align="center">

# Project Saarthi

### Intelligent Emergency Response & Dispatch System

A real-time, multi-role emergency response platform designed to eliminate ambulance dispatch delays, match patients to the right medical units and hospitals, coordinate traffic corridors, and keep crews and hospitals synchronized live.

[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-149ECA?logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Database-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![OpenAI](https://img.shields.io/badge/OpenAI-Whisper%20%26%20GPT--4o--mini-412991?logo=openai)](https://openai.com/)
[![AWS Location](https://img.shields.io/badge/Amazon-Location%20Service-FF9900?logo=amazonaws)](https://aws.amazon.com/location/)

[Live Demo](#) · [Demo Video](#) · [Architecture & File Map](FILE_MAP.md)

</div>

---

## Overview

Traditional emergency desks rely on manual call transcription, static spreadsheets, sequential phone calls to drivers, and blind hospital handoffs with no live arrival visibility or traffic coordination.

**Saarthi** automates the entire emergency pipeline end-to-end:

1. **Live Multilingual Voice Triage** — While the caller speaks, OpenAI (`whisper-1` + `gpt-4o-mini`) extracts the incident location, severity, patient count, and required ambulance tier in real time across languages, continuously re-ranking available units so the top match is ready the moment the call ends.
2. **15-Second Fastest-Path Dispatch** — Dispatching triggers a 15-second response timer on the crew's mobile interface. A decline forwards immediately (`0s`) to the next ranked unit; a timeout auto-forwards and raises an operator escalation alert.
3. **Capability-Matched Hospital Selection & Privacy** — Matches patients to clinically capable hospitals, enables live GPS arrival tracking and ETA countdowns only after hospital acceptance, and immediately revokes GPS access if the patient's family overrides and switches hospitals.
4. **Traffic Corridor Advisory** — Evaluates active ambulance routes against monitored signal junctions and pushes one-tap bypass advisories to crews whenever a faster corridor is available.

---

## System Workflow

```mermaid
flowchart LR
    A[Emergency Call] --> B[Live Voice Triage<br/>Whisper + GPT-4o-mini]
    B --> C[Real-Time Unit Ranking<br/>5 Medical Tiers]
    C --> D[15s Crew Dispatch<br/>Auto-Forward on Timeout]
    D --> E[Hospital Capability Match<br/>Accept / Privacy-Gated GPS]
    D --> F[Traffic AI Advisory<br/>1-Tap Bypass Routing]
    E --> G[Live Synchronized Arrival]
    F --> G
```

---

## Role-Based Portals

| Portal | Route | Key Capabilities |
| :--- | :--- | :--- |
| **Authentication** | `/login` | Role-based login with signed HTTP-only session cookies for Call Center, Hospital, and Ambulance accounts. |
| **Call Center** | `/call-center` | Live caller mic triage, real-time ambulance ranking and sorting (Best Match, Fastest ETA, Shortest Distance, Type), fullscreen map view, fleet management, `.xlsx` export, call logs with audio playback, and traffic alerts. |
| **Hospital Portal** | `/hospital` | Incoming patient requests (Accept / Decline), privacy-gated live GPS arrival tracking and ETA countdown, and instant family-override alerts with automatic GPS revocation. |
| **Ambulance Crew App** | `/ambulance` | Mobile-responsive interface featuring 15-second dispatch requests, live turn-by-turn GPS navigation (`Source → Incident → Hospital`), and traffic AI popups with one-tap rerouting. |

---

## Ambulance Matching Rules

Only units marked **`Available`** enter the dispatch ranking pool. Units marked `On Duty`, `Maintenance`, `Pending`, `En Route`, or `Transporting` are automatically excluded.

| Clinical Scenario | Primary Tier | Fallback / Backup |
| :--- | :--- | :--- |
| Newborn, Infant, Pediatric, or Maternity-Neonatal | **NICU / Pediatric** | ALS |
| Critical, Cardiac, or Severe Trauma | **ALS** | — |
| Standard Emergency | **BLS** | Nearby ALS / MFR if closer |
| First-Aid / Rapid Stabilization | **MFR** | Nearby BLS / ALS |
| Non-Emergency Patient Transfer | **PTV** | BLS |

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, MapLibre GL JS, Lucide Icons |
| **Backend** | Node.js, TypeScript (`tsx`), WebSockets (`ws`), SheetJS (`xlsx`) |
| **AI & Voice** | OpenAI (`gpt-4o-mini`, `whisper-1`) with built-in multilingual fallback |
| **Maps & Routing** | Amazon Location Service (`@aws-sdk/client-geo-routes`, `@aws-sdk/client-geo-places`, Maps v2 & v1) with local fallback |
| **Database** | PostgreSQL (`pg`) storing fleets, hospitals, call logs, and recorded call audio (`BYTEA`), with automatic local file fallback |

---

## Included Datasets

Pre-configured Ahmedabad operational datasets live in `data/`:

- `data/ambulances.json` — **125** ambulances (`AMD-AMB-001` to `AMD-AMB-125`) across all 5 medical tiers.
- `data/hospitals.json` — **30** hospitals (`AMD-HOSP-001` to `AMD-HOSP-030`) with clinical capabilities and coordinates.
- `data/traffic-zones.json` — Monitored Ahmedabad signal junctions and bypass corridors.

---

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and populate your credentials. Any blank keys automatically fall back to built-in local modes for testing.

```env
DATABASE_URL=postgresql://postgres:yourpassword@localhost:5432/saarthi
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini
AWS_REGION=ap-south-1
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
NEXT_PUBLIC_AWS_REGION=ap-south-1
NEXT_PUBLIC_AWS_LOCATION_API_KEY=
NEXT_PUBLIC_AWS_LOCATION_MAP_STYLE=Standard
NEXT_PUBLIC_AWS_LOCATION_SATELLITE_STYLE=Satellite
PORT=3000
SESSION_SECRET=change-this-secret
```

### 3. Initialize Database *(Optional)*

Skip this step if running with the local file fallback.

```bash
npm run db:init
```

### 4. Run the Development Server

```bash
npm run dev
```

Navigate to `http://localhost:3000/login` to access the platform.

---

## Demo Credentials

| Role | Username / ID | Password |
| :--- | :--- | :--- |
| **Call Center** | `callcenter` (or `admin`) | `saarthi123` |
| **Hospital Portal** | Any `AMD-HOSP-*` (e.g., `AMD-HOSP-001`) | `hospital123` |
| **Ambulance Crew App** | Any `AMD-AMB-*` (e.g., `AMD-AMB-001`) | `ambulance123` |

---

## Documentation

For a module-by-module breakdown of the codebase and feature ownership, see [`FILE_MAP.md`](FILE_MAP.md).