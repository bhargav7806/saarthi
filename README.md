Project Saarthi — Intelligent Emergency Response & Dispatch System

Saarthi is a real-time, multi-role emergency response platform designed to reduce ambulance dispatch delays, match emergencies to the right medical units and hospitals, coordinate traffic corridors, and keep hospitals and crews synchronized live.

Demo & Live Links

Replace the blank placeholders below with your links before publishing.

Demo Video (How It Works): Watch Demo Video
Live Deployed App: Open Live Demo
Architecture / Feature File Map: FILE_MAP.md
Problem & Solution

Traditional emergency desks manually transcribe calls, search spreadsheets for nearby ambulances, call drivers one by one, and notify hospitals without live arrival visibility or traffic coordination.

Saarthi automates the entire pipeline end-to-end:

Live Voice Triage During Call: While the caller speaks into the microphone, OpenAI (gpt-4o-mini / Whisper) extracts location, severity, patient count, and required ambulance tier (NICU/Pediatric, ALS, BLS, MFR, or PTV) in any language and re-ranks available ambulances in real time—so Rank #1 is ready instantaneously when the call hangs up.
15-Second Fastest-Path Dispatch: Sending a request starts a 15-second countdown on the ambulance crew's mobile interface. Declining forwards immediately (0s) to the next ranked unit; no reply after 15s auto-forwards and raises an operator escalation alert.
Capability-Matched Hospital Selection & Privacy: Matches the patient to capable Ahmedabad hospitals, unlocks Blinkit-style live GPS arrival tracking only after acceptance, and immediately revokes GPS tracking if the patient's family switches to another hospital.
Traffic Control AI Popups: Checks active ambulance routes against monitored signal intersections and alerts crews when a faster bypass route is available.
System Architecture
Screenshots

Add your screenshot image files inside a screenshots/ folder (or replace the paths with image URLs).

1. Role-Based Login (/login)

Saarthi Login Page

2. Call Center — Live Map, Mic Triage & Real-Time Ranking (/call-center)

Call Center Live Map and Ranking

3. Call Center — Fullscreen Collapsible Map View

Call Center Fullscreen Map

4. Call Center — Ambulance Fleet & Excel Export

Ambulance Fleet Management

5. Call Center — Hospital Fleet & Call Logs (With Audio Playback)

Call Logs and Audio Player

6. Call Center — Traffic Alerts & Alternative Route Advisory

Traffic Alerts

7. Hospital Portal — Incoming Request & Blinkit-Style Live GPS Tracking (/hospital)

Hospital Portal Live Arrival

8. Ambulance Crew Mobile App — Request, GPS Route & Traffic Popup (/ambulance)

Ambulance Mobile App

Three Role-Based Interfaces
Portal	Route	Key Capabilities
Login	/login	Role-based authentication with signed HTTP-only session cookies for Call Center, Hospital, and Ambulance accounts
Call Center	/call-center	Caller mic recording, upper-right Call Status (Standby / In Call / Hung Up), live ranking without %, Sort By (Best Match, Fastest ETA, Shortest Distance, Type), collapsible sidebar & fullscreen map, Add/Remove ambulances, .xlsx Excel export, Call Logs with audio playback, Traffic Alerts
Hospital Portal	/hospital	Incoming patient request (Accept / Decline), Blinkit-style live GPS arrival tracking & ETA countdown after acceptance, instant family-override alert & GPS tracking revocation
Ambulance Mobile App	/ambulance	Mobile-responsive crew app showing 15s incoming request (Accept / Decline), live GPS navigation (Source -> Incident -> Hospital), and Traffic AI popups with 1-tap alternative route switching
Ambulance Matching Rules (5 Tiers)
Newborn / Infant / Pediatric / Maternity-neonatal: NICU/Pediatric (with ALS backup)
Critical / Cardiac / Severe Trauma: ALS
Standard Emergency: BLS (includes nearby ALS / MFR if closer)
First-aid / Rapid Stabilization: MFR (includes nearby BLS / ALS backup)
Non-emergency Transfer: PTV (with BLS backup)

Only Available ambulances enter dispatch ranking. Units marked On Duty, Maintenance, Pending, En Route, or Transporting are automatically excluded.

Tech Stack
Frontend: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, MapLibre GL JS, Lucide Icons
Backend: Node.js, TypeScript (tsx), WebSockets (ws), SheetJS (xlsx)
AI & Voice: OpenAI (gpt-4o-mini + whisper-1) with built-in multilingual fallback
Maps & Routing: Amazon Location Service (@aws-sdk/client-geo-routes, @aws-sdk/client-geo-places, Maps v2 & classic v1 support) with local fallback
Database: PostgreSQL (pg) storing ambulances, hospitals, call logs, and recorded call audio (BYTEA), with automatic local file fallback
Datasets Included (data/)
data/ambulances.json — 125 Ahmedabad ambulances (AMD-AMB-001 to AMD-AMB-125) across ALS, BLS, MFR, PTV, and NICU/Pediatric
data/hospitals.json — 30 Ahmedabad hospitals (AMD-HOSP-001 to AMD-HOSP-030) with clinical capabilities & coordinates
data/traffic-zones.json — Monitored Ahmedabad signal junctions & faster bypass corridors
Local Setup & Installation
1. Install Dependencies
bash
npm install
2. Configure Environment Variables (.env)

Copy .env.example to .env and fill in your credentials (leave any key blank to test with built-in local fallbacks):

env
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

Note: On Windows PowerShell, use npm.cmd if script execution policy blocks npm.

3. Initialize PostgreSQL Tables (Optional if using local fallback)
bash
npm run db:init
4. Start the Development Server
bash
npm run dev

Open http://localhost:3000/login in your browser.

Demo Login Credentials
Role	Username / ID	Password
Call Center	callcenter (or admin)	saarthi123
Hospital Portal	Any AMD-HOSP-* (e.g. AMD-HOSP-001)	hospital123
Ambulance Crew App	Any AMD-AMB-* (e.g. AMD-AMB-001)	ambulance123
Project File Guide

See FILE_MAP.md for a complete module-by-module breakdown showing which file controls each feature.