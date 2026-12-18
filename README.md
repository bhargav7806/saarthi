# Project Saarthi

Multi-role emergency response system featuring **Call Center**, **Hospital Portal**, and **Ambulance Mobile Web App**.

## Quick Start (Localhost)

```bash
npm install
npm run dev
```

Open `http://localhost:3000/login` (you can open `/call-center`, `/hospital`, and `/ambulance` in 3 separate browser tabs for your demo video).

## Demo Credentials
- **Call Center:** `callcenter` / `saarthi123`
- **Hospital Portal:** select any `AMD-HOSP-*` / `hospital123`
- **Ambulance Crew App:** select any `AMD-AMB-*` / `ambulance123`

## Where to Put API Keys (`.env`)
All keys live in the single `.env` file at project root:
1. `DATABASE_URL` — PostgreSQL connection string (then run `npm run db:init`)
2. `OPENAI_API_KEY` — OpenAI API key for Whisper transcription + live GPT triage & traffic agent
3. `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` — Amazon Location Service v2 Routes & Places
4. `NEXT_PUBLIC_AWS_REGION`, `NEXT_PUBLIC_AWS_LOCATION_API_KEY` — Amazon Location Service v2 Map tiles
