import Groq, { toFile } from "groq-sdk";
import {
  voiceLlmExtractionSchema,
  type ValidatedVoiceLlmOutput,
} from "@/lib/voice-invoice-calc";

function getGroqClient(): Groq {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured on the server.");
  }
  return new Groq({ apiKey });
}

export async function transcribeVoiceAudio(
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<string> {
  if (!buffer || buffer.byteLength === 0) {
    throw new Error("Recorded audio is empty.");
  }

  const groq = getGroqClient();
  const file = await toFile(buffer, filename || "recording.webm", {
    type: mimeType || "audio/webm",
  });

  const transcription = await groq.audio.transcriptions.create({
    file,
    model: "whisper-large-v3",
    response_format: "json",
    temperature: 0,
  });

  const text = (transcription.text ?? "").trim();
  if (!text) {
    throw new Error("No speech detected in the recording. Please try speaking again.");
  }
  return text;
}

const EXTRACTION_PROMPT = `You are a multilingual invoice draft extractor for an Indian billing app.
Speech transcripts may be in English, Hindi, Kannada, or a mix (code-switched Hinglish/Kanglish).
Extract ONLY what is explicitly stated into STRICT JSON with this exact shape:
{
  "customer": string | null,
  "customer_phone": string | null,
  "items": [
    { "name": string, "qty": number | null, "unit_price": number | null }
  ],
  "gst_percent": number | null,
  "notes": string | null
}

Strict Rules:
1. Use null for ANY field not explicitly mentioned. NEVER guess or invent prices, quantities, GST, or customer names.
2. NEVER calculate totals or add a total field.
3. If a CURRENT DRAFT JSON is provided, treat the new transcript as an edit/update to that draft:
   - Keep existing customer, customer_phone, gst_percent, notes, and items UNLESS the user explicitly changes or removes them.
   - If the user says "add 5 markers at 20 each", append/merge that item while preserving all existing items.
4. Keep item names clean and readable in their original language (English, Devanagari, or Kannada).
5. Output ONLY valid JSON.`;

export async function extractVoiceInvoiceDraft(params: {
  transcript: string;
  currentDraft?: ValidatedVoiceLlmOutput | null;
}): Promise<ValidatedVoiceLlmOutput> {
  const groq = getGroqClient();

  const userContent = params.currentDraft
    ? `CURRENT DRAFT JSON:\n${JSON.stringify(params.currentDraft, null, 2)}\n\nNEW TRANSCRIPT:\n"${params.transcript}"\n\nReturn the updated draft JSON.`
    : `TRANSCRIPT:\n"${params.transcript}"\n\nExtract the draft JSON.`;

  const completion = await groq.chat.completions.create({
    model: "openai/gpt-oss-20b",
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: EXTRACTION_PROMPT },
      { role: "user", content: userContent },
    ],
  });

  const rawText = completion.choices?.[0]?.message?.content ?? "{}";
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error("AI returned invalid JSON while extracting invoice fields.");
  }

  // Strict Zod validation before any downstream use
  const validated = voiceLlmExtractionSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error(
      `Invalid extracted invoice structure: ${validated.error.issues[0]?.message || "schema mismatch"}`
    );
  }

  return validated.data;
}
