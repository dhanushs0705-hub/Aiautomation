import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import {
  calculateInvoiceTotals,
  checkVoiceRateLimit,
  voiceLlmExtractionSchema,
  type ValidatedVoiceLlmOutput,
} from "@/lib/voice-invoice-calc";
import {
  extractVoiceInvoiceDraft,
  transcribeVoiceAudio,
} from "@/lib/groq/voice-invoice";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  // Per-user rate limiting
  const rate = checkVoiceRateLimit(context.userId, 12, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many voice requests. Please wait ${rate.retryAfterSeconds}s before trying again.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  try {
    const contentType = request.headers.get("content-type") || "";
    let transcript = "";
    let currentDraft: ValidatedVoiceLlmOutput | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const audio = form.get("audio");
      const rawDraft = form.get("currentDraft");

      if (typeof rawDraft === "string" && rawDraft.trim()) {
        const parsedDraft = voiceLlmExtractionSchema.safeParse(
          JSON.parse(rawDraft)
        );
        if (parsedDraft.success) {
          currentDraft = parsedDraft.data;
        }
      }

      if (!audio || !(audio instanceof File)) {
        return NextResponse.json(
          { error: "No audio recording was received." },
          { status: 400 }
        );
      }

      if (audio.size === 0) {
        return NextResponse.json(
          { error: "Recorded audio is empty. Please speak and try again." },
          { status: 400 }
        );
      }

      if (audio.size > MAX_AUDIO_BYTES) {
        return NextResponse.json(
          { error: "Audio file is too large (max 60 seconds / 15 MB)." },
          { status: 413 }
        );
      }

      const buffer = Buffer.from(await audio.arrayBuffer());
      transcript = await transcribeVoiceAudio(
        buffer,
        audio.name || "recording.webm",
        audio.type || "audio/webm"
      );
    } else {
      const body = await request.json();
      transcript = typeof body?.text === "string" ? body.text.trim() : "";
      if (!transcript) {
        return NextResponse.json(
          { error: "Please enter text or record voice to create an invoice." },
          { status: 400 }
        );
      }
      if (body?.currentDraft) {
        const parsedDraft = voiceLlmExtractionSchema.safeParse(
          body.currentDraft
        );
        if (parsedDraft.success) {
          currentDraft = parsedDraft.data;
        }
      }
    }

    const draft = await extractVoiceInvoiceDraft({
      transcript,
      currentDraft,
    });

    // Always calculate totals in code, never by the LLM
    const totals = calculateInvoiceTotals(draft.items, draft.gst_percent);

    return NextResponse.json({
      transcript,
      draft,
      totals,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to process voice invoice.";
    const status =
      typeof (err as { status?: number })?.status === "number"
        ? (err as { status: number }).status
        : 500;

    if (status === 429) {
      return NextResponse.json(
        { error: "Groq API rate limit reached. Please wait a few seconds and retry." },
        { status: 429 }
      );
    }

    return NextResponse.json({ error: message }, { status: status >= 400 ? status : 500 });
  }
}
