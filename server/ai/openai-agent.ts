import OpenAI from "openai";
import { toFile } from "openai/uploads";
import type {
  AmbulanceType,
  EmergencyCategory,
  SeverityLevel,
  TrafficSignalZone,
} from "../../shared/types";
import { ensureEnvLoaded } from "../env";

export interface ExtractedTriage {
  locationText: string;
  category: EmergencyCategory;
  severity: SeverityLevel;
  requiredAmbulanceType: AmbulanceType;
  patientCount: number;
  situationSummary: string;
  languageDetected: string;
  source: "openai" | "fallback";
}

function getOpenAiClient(): OpenAI | null {
  ensureEnvLoaded();
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;
  return new OpenAI({ apiKey });
}

const TRIAGE_SYSTEM_PROMPT = `You are Saarthi, an ultra-fast emergency dispatch AI agent in Ahmedabad, India.
Extract structured triage from a live emergency call transcript in ANY language (English, Hindi, Gujarati, Hinglish, etc.) and output ONLY valid JSON:
{
  "locationText": "exact Ahmedabad area, circle, landmark, or road mentioned",
  "category": "pediatric_neonatal | maternity | cardiac | trauma | first_aid | transfer | general",
  "severity": "critical | moderate | minor",
  "requiredAmbulanceType": "NICU/Pediatric | ALS | BLS | MFR | PTV",
  "patientCount": number,
  "situationSummary": "concise clinical summary for dispatch & hospital",
  "languageDetected": "detected language"
}
Strict Ambulance Type Rules:
- Newborn / Infant / Pediatric / Maternity-neonatal -> "NICU/Pediatric"
- Critical / Cardiac / Unconscious / Severe Trauma / ICU needed -> "ALS"
- Standard Emergency (fracture, moderate bleeding, breathing discomfort, stable emergency) -> "BLS"
- First-aid / Rapid Stabilization needed -> "MFR"
- Non-emergency Transfer between hospitals/home -> "PTV"`;

/** Transcribes spoken audio buffer using OpenAI Whisper (supports all languages). */
export async function transcribeAudioBufferWithOpenAI(
  buffer: Buffer,
  mimeType = "audio/webm"
): Promise<{ text: string; language?: string } | null> {
  const client = getOpenAiClient();
  if (!client || buffer.length < 400) return null;

  try {
    const ext = mimeType.includes("wav")
      ? "wav"
      : mimeType.includes("mp4")
      ? "m4a"
      : "webm";
    const file = await toFile(buffer, `call.${ext}`, { type: mimeType });
    const res = await client.audio.transcriptions.create({
      file,
      model: "whisper-1",
      response_format: "verbose_json",
    });
    return {
      text: res.text?.trim() || "",
      language: (res as { language?: string }).language,
    };
  } catch (err) {
    console.warn("[OpenAI Whisper] Fallback:", (err as Error).message);
    return null;
  }
}

/**
 * Continuously analyzes live caller transcript during the call so ambulance & hospital
 * rankings update in real time and are ready with zero delay at hang-up.
 */
export async function analyzeLiveSpeechWithAgent(
  transcript: string
): Promise<ExtractedTriage> {
  const client = getOpenAiClient();
  const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";

  if (client && transcript.trim().length > 3) {
    try {
      const completion = await client.chat.completions.create({
        model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: TRIAGE_SYSTEM_PROMPT },
          { role: "user", content: `Live transcript:\n"${transcript}"` },
        ],
      });

      const content = completion.choices[0]?.message?.content || "{}";
      const parsed = JSON.parse(content) as Partial<ExtractedTriage>;
      return {
        locationText: parsed.locationText || "Navrangpura, Ahmedabad",
        category: parsed.category || "general",
        severity: parsed.severity || "moderate",
        requiredAmbulanceType: parsed.requiredAmbulanceType || "BLS",
        patientCount: Math.max(1, Number(parsed.patientCount) || 1),
        situationSummary:
          parsed.situationSummary || "Emergency assistance requested",
        languageDetected: parsed.languageDetected || "Auto-Detected",
        source: "openai",
      };
    } catch (err) {
      console.warn("[OpenAI Triage] Fallback parser used:", (err as Error).message);
    }
  }

  return fallbackExtractTriage(transcript);
}

/** Uses OpenAI (or static analyzer fallback) to generate traffic & alternative route advice. */
export async function generateTrafficAdviceWithAgent(params: {
  ambulanceId: string;
  zone: TrafficSignalZone | null;
  primaryEtaMin: number;
  alternativeEtaMin: number;
}): Promise<{ advisoryMessage: string; alternativeSummary: string }> {
  if (!params.zone) {
    return {
      advisoryMessage: "Route is clear — no heavy traffic signals detected ahead.",
      alternativeSummary: "Proceed on primary fastest route.",
    };
  }

  const client = getOpenAiClient();
  const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";

  if (client) {
    try {
      const completion = await client.chat.completions.create({
        model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'You are Saarthi Traffic AI. Output JSON {"advisoryMessage":"short alert for driver","alternativeSummary":"short action"}. Keep each under 16 words.',
          },
          {
            role: "user",
            content: JSON.stringify(params),
          },
        ],
      });
      const parsed = JSON.parse(
        completion.choices[0]?.message?.content || "{}"
      ) as { advisoryMessage?: string; alternativeSummary?: string };
      if (parsed.advisoryMessage && parsed.alternativeSummary) {
        return {
          advisoryMessage: parsed.advisoryMessage,
          alternativeSummary: parsed.alternativeSummary,
        };
      }
    } catch {
      // Fall back to deterministic message
    }
  }

  if (params.zone.alternativeAvailable) {
    return {
      advisoryMessage: `${params.zone.congestionLevel.toUpperCase()} traffic & ${params.zone.signalCount} signals at ${params.zone.junctionName} (+${params.zone.delayMinutes}m delay).`,
      alternativeSummary: `Faster alternative available via ${params.zone.alternativeRoadName} (saves ~${params.zone.timeSavedMinutes} min).`,
    };
  }

  return {
    advisoryMessage: `${params.zone.congestionLevel.toUpperCase()} traffic at ${params.zone.junctionName} (+${params.zone.delayMinutes}m delay).`,
    alternativeSummary:
      "No faster alternative route available — traffic control notified to clear signals.",
  };
}

function fallbackExtractTriage(transcript: string): ExtractedTriage {
  const text = transcript.toLowerCase();

  let category: EmergencyCategory = "general";
  let severity: SeverityLevel = "moderate";
  let requiredAmbulanceType: AmbulanceType = "BLS";

  if (
    /newborn|infant|baby|child|pediatric|nicu|maternity|pregnant|delivery|labor|labour|prasuti|bacha|shishu/.test(
      text
    )
  ) {
    category = /maternity|pregnant|delivery|labor|labour|prasuti/.test(text)
      ? "maternity"
      : "pediatric_neonatal";
    severity = "critical";
    requiredAmbulanceType = "NICU/Pediatric";
  } else if (
    /cardiac|heart|chest pain|attack|unconscious|behosh|dil|chhati|severe trauma|head injury|icu|critical|ventilator/.test(
      text
    )
  ) {
    category = /trauma|accident|head/.test(text) ? "trauma" : "cardiac";
    severity = "critical";
    requiredAmbulanceType = "ALS";
  } else if (
    /first aid|first-aid|stabiliz|dizzy|faint|minor cut|mfr/.test(text)
  ) {
    category = "first_aid";
    severity = "minor";
    requiredAmbulanceType = "MFR";
  } else if (/transfer|shift|discharge|home to hospital|ptv|checkup/.test(text)) {
    category = "transfer";
    severity = "minor";
    requiredAmbulanceType = "PTV";
  } else if (
    /accident|fracture|bleeding|chot|takkar|fall|injury|bls|emergency/.test(text)
  ) {
    category = "trauma";
    severity = "moderate";
    requiredAmbulanceType = "BLS";
  }

  const countMatch = text.match(/(\d+)\s*(people|person|patient|log|jan|vyakti)/);
  const patientCount = countMatch ? Math.max(1, Number(countMatch[1])) : 1;

  // Extract any spoken place phrase first (works for ANY neighborhood, not just hardcoded ones)
  const phraseMatch = transcript.match(
    /(?:near|at|in|on|opposite|opp\.?|paase|ke paas|mein)\s+([A-Za-z0-9\s,'-]{3,45}?)(?=\s+(?:and|with|where|there|\d+|patient|people|please|is|has|are)\b|[,.!?]|$)/i
  );

  const landmarks: Array<{ keys: string[]; label: string }> = [
    { keys: ["kalupur railway", "kalupur station", "kalupur"], label: "Kalupur Railway Station, Ahmedabad" },
    { keys: ["sabarmati railway", "sabarmati station", "sabarmati"], label: "Sabarmati Railway Station, Ahmedabad" },
    { keys: ["navrangpura", "stadium circle", "cg road"], label: "Navrangpura, Ahmedabad" },
    { keys: ["vastrapur"], label: "Vastrapur Lake, Ahmedabad" },
    { keys: ["thaltej", "zydus"], label: "Thaltej, Ahmedabad" },
    { keys: ["ashram", "income tax", "ellis bridge", "ellisbridge"], label: "Ashram Road / Ellisbridge, Ahmedabad" },
    { keys: ["satellite", "shivranjani", "jodhpur"], label: "Satellite, Ahmedabad" },
    { keys: ["maninagar", "kankaria"], label: "Maninagar, Ahmedabad" },
    { keys: ["bopal", "south bopal"], label: "Bopal, Ahmedabad" },
    { keys: ["naroda", "bapunagar"], label: "Naroda / Bapunagar, Ahmedabad" },
    { keys: ["asarwa", "civil", "shahibaug"], label: "Asarwa / Shahibaug, Ahmedabad" },
    { keys: ["paldi", "vasna"], label: "Paldi / Vasna, Ahmedabad" },
    { keys: ["gota", "sola", "science city"], label: "Sola / Science City, Ahmedabad" },
    { keys: ["chandkheda", "motera"], label: "Motera / Chandkheda, Ahmedabad" },
  ];

  const found = landmarks.find((l) => l.keys.some((k) => text.includes(k)));
  const locationText = found
    ? found.label
    : phraseMatch?.[1]?.trim()
    ? `${phraseMatch[1].trim()}, Ahmedabad`
    : "Navrangpura, Ahmedabad";

  let languageDetected = "English";
  if (/paase|chalu|moklo|che\b|tamne/.test(text)) languageDetected = "Gujarati";
  else if (/ke paas|hua hai|bhejiye|chot|jaldi/.test(text)) languageDetected = "Hindi";

  return {
    locationText,
    category,
    severity,
    requiredAmbulanceType,
    patientCount,
    situationSummary: `${patientCount} patient(s) — ${severity} ${category.replace("_", " ")} case near ${locationText}`,
    languageDetected,
    source: "fallback",
  };
}
