import { NextResponse, type NextRequest } from "next/server";
import Groq from "groq-sdk";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkVoiceRateLimit } from "@/lib/voice-invoice-calc";
import { voiceLedgerExtractionSchema } from "@/lib/ledger-calc";
import { transcribeVoiceAudio } from "@/lib/groq/voice-invoice";

export const runtime = "nodejs";
export const maxDuration = 60;

const LEDGER_VOICE_PROMPT = `You extract a single khata/ledger payment or credit entry from English, Hindi, Kannada, or mixed speech.
Return STRICT JSON:
{
  "party_name": string | null,
  "direction": "you_gave" | "you_got" | null,
  "amount_rupees": number | null,
  "payment_mode": "cash" | "upi" | "bank" | "credit" | null,
  "note": string | null
}
Rules:
- "Ramesh paid 500 by UPI" / "got 500 from Ramesh" / "Ramesh gave 500" -> direction: "you_got"
- "Gave 500 to Suresh" / "Paid Suresh 500" / "Ramesh took 500 on credit" -> direction: "you_gave"
- Use null for anything not mentioned. Never guess.`;

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const rate = checkVoiceRateLimit(context.userId, 12, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached. Wait ${rate.retryAfterSeconds}s.` },
      { status: 429 }
    );
  }

  try {
    const contentType = request.headers.get("content-type") || "";
    let transcript = "";

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const audio = form.get("audio");
      if (!audio || !(audio instanceof File) || audio.size === 0) {
        return NextResponse.json({ error: "Recorded audio is empty." }, { status: 400 });
      }
      const buffer = Buffer.from(await audio.arrayBuffer());
      transcript = await transcribeVoiceAudio(
        buffer,
        audio.name || "ledger.webm",
        audio.type || "audio/webm"
      );
    } else {
      const body = await request.json();
      transcript = typeof body?.text === "string" ? body.text.trim() : "";
      if (!transcript) {
        return NextResponse.json({ error: "Please speak or type an entry." }, { status: 400 });
      }
    }

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "GROQ_API_KEY is missing on server." }, { status: 500 });
    }

    const groq = new Groq({ apiKey });
    const completion = await groq.chat.completions.create({
      model: "openai/gpt-oss-20b",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: LEDGER_VOICE_PROMPT },
        { role: "user", content: `Transcript: "${transcript}"` },
      ],
    });

    const raw = completion.choices?.[0]?.message?.content ?? "{}";
    const parsed = voiceLedgerExtractionSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Could not validate extracted ledger entry." },
        { status: 400 }
      );
    }

    // Match existing party by name if possible
    let matchedPartyId: string | null = null;
    if (parsed.data.party_name) {
      const supabase = await createServerSupabaseClient();
      const { data: match } = await supabase
        .from("ledger_parties")
        .select("id, name")
        .eq("user_id", context.userId)
        .eq("is_archived", false)
        .ilike("name", `%${parsed.data.party_name}%`)
        .limit(1)
        .maybeSingle();
      if (match) matchedPartyId = match.id;
    }

    return NextResponse.json({
      transcript,
      extracted: parsed.data,
      matchedPartyId,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Voice ledger parse failed." },
      { status: 500 }
    );
  }
}
