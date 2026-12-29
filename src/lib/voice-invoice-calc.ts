import { z } from "zod";

// 1. Strict Zod schema for Groq LLM JSON output (never trust unvalidated LLM JSON)
export const voiceLlmItemSchema = z.object({
  name: z.string().trim().min(1, "Item name cannot be empty").max(200),
  qty: z.number().finite().positive().nullable().default(null),
  unit_price: z.number().finite().nonnegative().nullable().default(null),
});

export const voiceLlmExtractionSchema = z.object({
  customer: z.string().trim().max(160).nullable().default(null),
  customer_phone: z.string().trim().max(30).nullable().default(null),
  items: z.array(voiceLlmItemSchema).max(100).default([]),
  gst_percent: z.number().finite().min(0).max(100).nullable().default(null),
  notes: z.string().trim().max(1000).nullable().default(null),
});

export type ValidatedVoiceLlmOutput = z.infer<typeof voiceLlmExtractionSchema>;

// 2. Strict Zod schema for saving a confirmed invoice
export const saveCreatedInvoiceItemSchema = z.object({
  name: z.string().trim().min(1, "Item name is required").max(200),
  qty: z.coerce.number().finite().positive("Quantity must be greater than 0"),
  unit_price: z.coerce
    .number()
    .finite()
    .nonnegative("Unit price cannot be negative"),
});

export const saveCreatedInvoiceSchema = z.object({
  invoice_number: z.string().trim().min(1).max(40).optional(),
  invoice_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  customer: z.string().trim().min(1, "Customer name is required").max(160),
  customer_phone: z.string().trim().max(30).nullable().optional(),
  items: z
    .array(saveCreatedInvoiceItemSchema)
    .min(1, "At least one line item is required"),
  gst_percent: z.coerce.number().finite().min(0).max(100).default(0),
  notes: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(["unpaid", "paid"]).default("unpaid"),
  transcript: z.string().max(4000).nullable().optional(),
});

export const updateCreatedInvoiceSchema = saveCreatedInvoiceSchema.partial().extend({
  status: z.enum(["unpaid", "paid"]).optional(),
});

export const businessProfileSchema = z.object({
  business_name: z.string().trim().min(1, "Business name is required").max(160),
  business_address: z.string().trim().max(300).default(""),
  business_phone: z.string().trim().max(30).default(""),
  business_gstin: z.string().trim().max(25).nullable().optional(),
});

// 3. Pure TypeScript Totals Calculation (never computed by LLM)
export interface ComputedInvoiceLine {
  name: string;
  qty: number;
  unit_price: number;
  line_total: number;
}

export interface ComputedInvoiceTotals {
  items: ComputedInvoiceLine[];
  subtotal: number;
  gst_percent: number;
  gst_amount: number;
  total_amount: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function calculateInvoiceTotals(
  items: Array<{ name: string; qty: number | null; unit_price: number | null }>,
  gstPercent: number | null | undefined
): ComputedInvoiceTotals {
  const computedItems: ComputedInvoiceLine[] = items.map((item) => {
    const qty = item.qty !== null && Number.isFinite(item.qty) ? item.qty : 0;
    const unitPrice =
      item.unit_price !== null && Number.isFinite(item.unit_price)
        ? item.unit_price
        : 0;
    return {
      name: item.name.trim(),
      qty,
      unit_price: round2(unitPrice),
      line_total: round2(qty * unitPrice),
    };
  });

  const subtotal = round2(
    computedItems.reduce((sum, item) => sum + item.line_total, 0)
  );
  const safeGstPct =
    gstPercent !== null &&
    gstPercent !== undefined &&
    Number.isFinite(gstPercent) &&
    gstPercent >= 0
      ? round2(gstPercent)
      : 0;
  const gstAmount = round2(subtotal * (safeGstPct / 100));
  const totalAmount = round2(subtotal + gstAmount);

  return {
    items: computedItems,
    subtotal,
    gst_percent: safeGstPct,
    gst_amount: gstAmount,
    total_amount: totalAmount,
  };
}

// 4. Per-User Sliding-Window Rate Limiter for Voice Endpoint
const voiceRateMap = new Map<string, number[]>();

export function checkVoiceRateLimit(
  userId: string,
  maxRequests = 12,
  windowMs = 60_000
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const timestamps = (voiceRateMap.get(userId) ?? []).filter(
    (ts) => now - ts < windowMs
  );

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((windowMs - (now - oldest)) / 1000)
    );
    voiceRateMap.set(userId, timestamps);
    return { allowed: false, retryAfterSeconds };
  }

  timestamps.push(now);
  voiceRateMap.set(userId, timestamps);
  return { allowed: true, retryAfterSeconds: 0 };
}
