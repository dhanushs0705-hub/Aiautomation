import crypto from "node:crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { computeMd5 } from "@/lib/crypto";
import {
  MAX_UPLOAD_SIZE_BYTES,
  STORAGE_BUCKET,
  SUPPORTED_EXTENSIONS,
} from "@/lib/constants";
import { extractTextFromDocument } from "@/lib/pdf/extract-text";
import { normalizeToArchivalPdf } from "@/lib/pdf/normalize";
import { extractInvoiceStructured } from "@/lib/ai/extract-invoice";
import {
  buildInvoiceEmbeddingText,
  generateEmbedding,
} from "@/lib/ai/embeddings";
import { formatCurrency } from "@/lib/utils";
import type { Invoice, InvoiceSource } from "@/types/database";

export interface IngestFileParams {
  userId: string;
  buffer: Buffer;
  filename: string;
  mimeType: string;
  source: InvoiceSource;
}

export type IngestResult =
  | { status: "success"; invoice: Invoice; duplicate: false }
  | { status: "duplicate"; invoice: Invoice; duplicate: true }
  | { status: "error"; error: string; httpStatus: number };

function inferMimeType(filename: string, providedMime: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".docx"))
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (lower.endsWith(".xlsx"))
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (lower.endsWith(".txt")) return "text/plain";
  return providedMime || "application/octet-stream";
}

function isSupportedFile(filename: string, mimeType: string): boolean {
  const lower = filename.toLowerCase();
  if (SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) return true;
  if (
    mimeType.startsWith("image/jpeg") ||
    mimeType.startsWith("image/png") ||
    mimeType.startsWith("image/webp") ||
    mimeType === "application/pdf" ||
    mimeType === "text/plain" ||
    mimeType.includes("wordprocessingml") ||
    mimeType.includes("spreadsheetml")
  ) {
    return true;
  }
  return false;
}

export async function runInvoiceIngestionPipeline(
  params: IngestFileParams
): Promise<IngestResult> {
  const { userId, buffer, filename, source } = params;
  const mimeType = inferMimeType(filename, params.mimeType);

  if (!buffer || buffer.byteLength === 0) {
    return { status: "error", error: "Uploaded file is empty.", httpStatus: 400 };
  }

  if (buffer.byteLength > MAX_UPLOAD_SIZE_BYTES) {
    return {
      status: "error",
      error: "File exceeds maximum upload limit of 20 MB.",
      httpStatus: 413,
    };
  }

  if (!isSupportedFile(filename, mimeType)) {
    return {
      status: "error",
      error:
        "Unsupported format. Please upload .jpg, .jpeg, .png, .webp, .pdf, .docx, .xlsx, or .txt files.",
      httpStatus: 415,
    };
  }

  const admin = createAdminSupabaseClient();

  // 1. Verify profile exists, is allowed, and check credits + storage quota
  const { data: profile } = await admin
    .from("profiles")
    .select("role, is_allowed, storage_quota_bytes, credits_remaining")
    .eq("id", userId)
    .maybeSingle();

  if (!profile || !profile.is_allowed) {
    return {
      status: "error",
      error: "Account is suspended or unavailable.",
      httpStatus: 403,
    };
  }

  if (
    profile.role !== "owner" &&
    typeof profile.credits_remaining === "number" &&
    profile.credits_remaining <= 0
  ) {
    return {
      status: "error",
      error:
        "You have 0 AI credits remaining on your current plan. Please upgrade your plan to process more invoices.",
      httpStatus: 402,
    };
  }

  // 2. MD5 Deduplication per user
  const md5Hash = computeMd5(buffer);
  const { data: existing } = await admin
    .from("invoices")
    .select("*")
    .eq("user_id", userId)
    .eq("md5_hash", md5Hash)
    .maybeSingle<Invoice>();

  if (existing) {
    return { status: "duplicate", invoice: existing, duplicate: true };
  }

  // 3. Enforce per-user storage quota
  const { data: usageRows } = await admin
    .from("invoices")
    .select("file_size_bytes")
    .eq("user_id", userId);

  const usedBytes = (usageRows ?? []).reduce(
    (sum, r) => sum + Number(r.file_size_bytes || 0),
    0
  );
  if (usedBytes + buffer.byteLength > Number(profile.storage_quota_bytes)) {
    return {
      status: "error",
      error:
        "Storage quota exceeded. Please delete older invoices or request a higher quota from the workspace owner.",
      httpStatus: 413,
    };
  }

  // 4. Extract text content for non-image documents
  const extractedText = await extractTextFromDocument(buffer, mimeType, filename);

  // 5. Run Multimodal Vision LLM Structured Extraction
  const { data: extracted, usage: aiUsage } = await extractInvoiceStructured({
    buffer,
    mimeType,
    filename,
    extractedText,
  });

  // 6. Normalize every upload into a standardized archival A4 PDF
  const pdfBuffer = await normalizeToArchivalPdf({
    buffer,
    mimeType,
    filename,
    extractedText,
    metadata: {
      vendor: extracted.vendor_name,
      invoiceNumber: extracted.invoice_number,
      date: extracted.invoice_date,
      total: formatCurrency(extracted.total_amount, extracted.currency),
      category: extracted.category,
      summary: extracted.executive_summary,
      source,
    },
  });

  const invoiceId = crypto.randomUUID();
  const storagePath = `${userId}/${invoiceId}.pdf`;

  // 7. Upload standardized PDF to private Supabase Storage bucket
  const { error: uploadError } = await admin.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, pdfBuffer, {
      contentType: "application/pdf",
      upsert: false,
    });

  if (uploadError) {
    console.error("[ingest] Storage upload failed:", uploadError);
    return {
      status: "error",
      error: `Failed to archive PDF in storage: ${uploadError.message}`,
      httpStatus: 500,
    };
  }

  // 8. Generate 1536-dim semantic embedding for pgvector search
  const embeddingText = buildInvoiceEmbeddingText(extracted);
  const emb = await generateEmbedding(embeddingText);

  const detectedTxType: "bought" | "sold" =
    extracted.transaction_type === "sold" ||
    /^sale[_\-\s]/i.test(filename) ||
    /\bsale[_\-\s]?inv/i.test(filename) ||
    /\b(sold\s*by|sales\s*invoice)\b/i.test(extractedText)
      ? "sold"
      : "bought";
  const counterpartyName =
    extracted.counterparty_name ||
    (detectedTxType === "bought" ? extracted.vendor_name : null);

  // 9. Insert structured invoice record into PostgreSQL
  const insertPayload: Record<string, unknown> = {
    id: invoiceId,
    user_id: userId,
    md5_hash: md5Hash,
    original_filename: filename,
    original_mime_type: mimeType,
    vendor_name: extracted.vendor_name,
    invoice_number: extracted.invoice_number ?? null,
    invoice_date: extracted.invoice_date,
    currency: extracted.currency || "INR",
    subtotal: Number(extracted.subtotal || 0),
    tax_amount: Number(extracted.tax_amount || 0),
    total_amount: Number(extracted.total_amount || 0),
    category: extracted.category,
    line_items: extracted.line_items ?? [],
    executive_summary: extracted.executive_summary,
    confidence_score: Number(extracted.confidence_score ?? 0.9),
    raw_extracted_text: extractedText ? extractedText.slice(0, 20000) : null,
    pdf_storage_path: storagePath,
    file_size_bytes: pdfBuffer.byteLength,
    source,
    transaction_type: detectedTxType,
    counterparty_name: counterpartyName,
  };

  if (emb.vector) {
    insertPayload.embedding = `[${emb.vector.join(",")}]`;
  }

  let { data: savedInvoice, error: dbError } = await admin
    .from("invoices")
    .insert(insertPayload)
    .select("*")
    .single<Invoice>();

  // Graceful fallback if migration 0003 hasn't been executed yet
  if (
    dbError &&
    (dbError.message.includes("transaction_type") ||
      dbError.message.includes("counterparty_name"))
  ) {
    delete insertPayload.transaction_type;
    delete insertPayload.counterparty_name;
    const retry = await admin
      .from("invoices")
      .insert(insertPayload)
      .select("*")
      .single<Invoice>();
    savedInvoice = retry.data;
    dbError = retry.error;
  }

  if (dbError || !savedInvoice) {
    // Cleanup orphaned PDF object on DB failure
    await admin.storage.from(STORAGE_BUCKET).remove([storagePath]);
    console.error("[ingest] DB insert failed:", dbError);
    return {
      status: "error",
      error: `Failed to save invoice metadata: ${dbError?.message || "Unknown error"}`,
      httpStatus: 500,
    };
  }

  // 10. Log AI token usage for Owner Portal telemetry
  const logsToInsert: Array<Record<string, unknown>> = [
    {
      user_id: userId,
      operation: "invoice_extract",
      provider: aiUsage.provider,
      model: aiUsage.model,
      prompt_tokens: aiUsage.promptTokens,
      completion_tokens: aiUsage.completionTokens,
      total_tokens: aiUsage.totalTokens,
    },
  ];
  if (emb.tokens > 0) {
    logsToInsert.push({
      user_id: userId,
      operation: "embedding",
      provider: emb.provider,
      model: emb.model,
      prompt_tokens: emb.tokens,
      completion_tokens: 0,
      total_tokens: emb.tokens,
    });
  }
  await admin.from("ai_usage_logs").insert(logsToInsert);

  // Decrement 1 AI credit for non-owners
  if (
    profile.role !== "owner" &&
    typeof profile.credits_remaining === "number"
  ) {
    await admin
      .from("profiles")
      .update({
        credits_remaining: Math.max(0, profile.credits_remaining - 1),
        last_active_at: new Date().toISOString(),
      })
      .eq("id", userId);
  }

  return { status: "success", invoice: savedInvoice, duplicate: false };
}
