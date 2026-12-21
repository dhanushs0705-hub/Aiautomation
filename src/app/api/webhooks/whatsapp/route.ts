import { NextResponse, type NextRequest } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { verifyMetaSignature } from "@/lib/crypto";
import { runInvoiceIngestionPipeline } from "@/lib/ingest-pipeline";
import { formatCurrency, normalizePhoneNumber } from "@/lib/utils";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET /api/webhooks/whatsapp
 * Meta WhatsApp Cloud API verification challenge handshake.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const mode = sp.get("hub.mode");
  const token = sp.get("hub.verify_token");
  const challenge = sp.get("hub.challenge");

  const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN;
  if (mode === "subscribe" && expectedToken && token === expectedToken) {
    return new NextResponse(challenge ?? "", { status: 200 });
  }

  return NextResponse.json({ error: "Verification failed" }, { status: 403 });
}

async function sendWhatsAppReply(to: string, text: string) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) return;

  try {
    await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: to.replace(/^\+/, ""),
        type: "text",
        text: { body: text },
      }),
    });
  } catch (err) {
    console.warn("[whatsapp reply] Failed:", err);
  }
}

async function downloadMetaMedia(mediaId: string): Promise<{
  buffer: Buffer;
  mimeType: string;
  filename: string;
} | null> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!token) return null;

  const metaRes = await fetch(`https://graph.facebook.com/v20.0/${mediaId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!metaRes.ok) return null;
  const metaJson = await metaRes.json();
  const downloadUrl = metaJson?.url as string | undefined;
  const mimeType = (metaJson?.mime_type as string | undefined) || "application/octet-stream";
  if (!downloadUrl) return null;

  const fileRes = await fetch(downloadUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!fileRes.ok) return null;

  const arrayBuffer = await fileRes.arrayBuffer();
  const ext = mimeType.includes("pdf")
    ? "pdf"
    : mimeType.includes("png")
      ? "png"
      : mimeType.includes("webp")
        ? "webp"
        : mimeType.includes("word")
          ? "docx"
          : mimeType.includes("sheet")
            ? "xlsx"
            : mimeType.includes("text")
              ? "txt"
              : "jpg";

  return {
    buffer: Buffer.from(arrayBuffer),
    mimeType,
    filename: `whatsapp_${mediaId}.${ext}`,
  };
}

/**
 * POST /api/webhooks/whatsapp
 * Accepts BOTH Meta WhatsApp Cloud API JSON payloads and Twilio form-encoded webhooks.
 * Matches sender phone number -> registered profile -> runs identical ingestion pipeline.
 */
export async function POST(request: NextRequest) {
  const contentType = request.headers.get("content-type") || "";
  const admin = createAdminSupabaseClient();

  try {
    // --- Branch A: Twilio WhatsApp Webhook (application/x-www-form-urlencoded) ---
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const form = await request.formData();
      const from = normalizePhoneNumber(String(form.get("From") || ""));
      const numMedia = Number(form.get("NumMedia") || 0);
      const bodyText = String(form.get("Body") || "").trim();

      if (!from) {
        return NextResponse.json({ error: "Missing sender phone" }, { status: 400 });
      }

      const { data: userProfile } = await admin
        .from("profiles")
        .select("id, is_allowed")
        .eq("whatsapp_number", from)
        .maybeSingle();

      if (!userProfile || !userProfile.is_allowed) {
        return new NextResponse(
          "<Response><Message>Your WhatsApp number is not linked to an active Folio account.</Message></Response>",
          { headers: { "Content-Type": "text/xml" } }
        );
      }

      let buffer: Buffer;
      let mimeType = "text/plain";
      let filename = `whatsapp_note_${Date.now()}.txt`;

      if (numMedia > 0) {
        const mediaUrl = String(form.get("MediaUrl0") || "");
        mimeType = String(form.get("MediaContentType0") || "image/jpeg");
        const headers: Record<string, string> = {};
        if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
          headers.Authorization =
            "Basic " +
            Buffer.from(
              `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`
            ).toString("base64");
        }
        const mediaRes = await fetch(mediaUrl, { headers });
        buffer = Buffer.from(await mediaRes.arrayBuffer());
        const ext = mimeType.includes("pdf") ? "pdf" : mimeType.includes("png") ? "png" : "jpg";
        filename = `whatsapp_receipt_${Date.now()}.${ext}`;
      } else if (bodyText) {
        buffer = Buffer.from(bodyText, "utf8");
      } else {
        return new NextResponse("<Response></Response>", {
          headers: { "Content-Type": "text/xml" },
        });
      }

      const result = await runInvoiceIngestionPipeline({
        userId: userProfile.id,
        buffer,
        filename,
        mimeType,
        source: "whatsapp",
      });

      const msg =
        result.status === "success"
          ? `Archived in Folio: ${result.invoice.vendor_name} (${formatCurrency(result.invoice.total_amount, result.invoice.currency)}) under ${result.invoice.category}.`
          : result.status === "duplicate"
            ? `Duplicate detected — already archived as ${result.invoice.vendor_name} (${result.invoice.invoice_date}).`
            : `Could not process receipt: ${result.error}`;

      return new NextResponse(`<Response><Message>${msg}</Message></Response>`, {
        headers: { "Content-Type": "text/xml" },
      });
    }

    // --- Branch B: Meta WhatsApp Cloud API JSON ---
    const rawBody = await request.text();
    const appSecret = process.env.WHATSAPP_APP_SECRET;
    if (appSecret) {
      const sig = request.headers.get("x-hub-signature-256");
      if (!verifyMetaSignature(rawBody, sig, appSecret)) {
        return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
      }
    }

    const payload = JSON.parse(rawBody || "{}");
    const entries = Array.isArray(payload?.entry) ? payload.entry : [];
    const results: Array<Record<string, unknown>> = [];

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const messages = Array.isArray(change?.value?.messages)
          ? change.value.messages
          : [];
        for (const message of messages) {
          const sender = normalizePhoneNumber(message.from);
          if (!sender) continue;

          const { data: userProfile } = await admin
            .from("profiles")
            .select("id, is_allowed")
            .eq("whatsapp_number", sender)
            .maybeSingle();

          if (!userProfile || !userProfile.is_allowed) {
            await sendWhatsAppReply(
              sender,
              "This WhatsApp number is not linked to an active Folio account. Add your number inside Folio settings first."
            );
            continue;
          }

          let fileData: { buffer: Buffer; mimeType: string; filename: string } | null =
            null;

          if (message.type === "image" && message.image?.id) {
            fileData = await downloadMetaMedia(message.image.id);
          } else if (message.type === "document" && message.document?.id) {
            fileData = await downloadMetaMedia(message.document.id);
            if (fileData && message.document.filename) {
              fileData.filename = message.document.filename;
            }
          } else if (message.type === "text" && message.text?.body) {
            fileData = {
              buffer: Buffer.from(String(message.text.body), "utf8"),
              mimeType: "text/plain",
              filename: `whatsapp_text_${message.id || Date.now()}.txt`,
            };
          }

          if (!fileData) continue;

          const result = await runInvoiceIngestionPipeline({
            userId: userProfile.id,
            buffer: fileData.buffer,
            filename: fileData.filename,
            mimeType: fileData.mimeType,
            source: "whatsapp",
          });

          if (result.status === "success") {
            await sendWhatsAppReply(
              sender,
              `✅ Archived in Folio!\n• Vendor: ${result.invoice.vendor_name}\n• Date: ${result.invoice.invoice_date}\n• Total: ${formatCurrency(result.invoice.total_amount, result.invoice.currency)}\n• Category: ${result.invoice.category}`
            );
            results.push({ id: result.invoice.id, status: "success" });
          } else if (result.status === "duplicate") {
            await sendWhatsAppReply(
              sender,
              `⚠️ Duplicate receipt detected. Already stored for ${result.invoice.vendor_name} (${result.invoice.invoice_date}).`
            );
            results.push({ id: result.invoice.id, status: "duplicate" });
          } else {
            await sendWhatsAppReply(sender, `❌ Could not process receipt: ${result.error}`);
            results.push({ error: result.error, status: "error" });
          }
        }
      }
    }

    return NextResponse.json({ received: true, processed: results });
  } catch (err) {
    console.error("[POST /api/webhooks/whatsapp] Error:", err);
    return NextResponse.json(
      { error: "Webhook processing failed" },
      { status: 500 }
    );
  }
}
