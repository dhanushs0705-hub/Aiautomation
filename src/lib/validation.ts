import { z } from "zod";
import { INVOICE_CATEGORIES } from "@/lib/constants";

export const lineItemSchema = z.object({
  description: z.string().min(1).max(300),
  qty: z.coerce.number().finite().min(0).default(1),
  unit_price: z.coerce.number().finite().min(0).default(0),
  total: z.coerce.number().finite().min(0).default(0),
});

export const extractedInvoiceSchema = z.object({
  vendor_name: z.string().min(1).max(200),
  invoice_number: z.string().max(120).nullable().optional().default(null),
  invoice_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  currency: z.string().min(2).max(6).default("INR"),
  subtotal: z.coerce.number().finite().min(0).default(0),
  tax_amount: z.coerce.number().finite().min(0).default(0),
  total_amount: z.coerce.number().finite().min(0).default(0),
  category: z.enum(INVOICE_CATEGORIES as unknown as [string, ...string[]]),
  line_items: z.array(lineItemSchema).default([]),
  executive_summary: z.string().min(5).max(5000),
  confidence_score: z.coerce.number().finite().min(0).max(1).default(0.9),
  transaction_type: z.enum(["bought", "sold"]).optional(),
  counterparty_name: z.string().max(200).nullable().optional(),
});

export const invoiceUpdateSchema = z.object({
  vendor_name: z.string().min(1).max(200).optional(),
  invoice_number: z.string().max(120).nullable().optional(),
  invoice_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .optional(),
  currency: z.string().min(2).max(6).optional(),
  subtotal: z.coerce.number().finite().min(0).optional(),
  tax_amount: z.coerce.number().finite().min(0).optional(),
  total_amount: z.coerce.number().finite().min(0).optional(),
  category: z
    .enum(INVOICE_CATEGORIES as unknown as [string, ...string[]])
    .optional(),
  line_items: z.array(lineItemSchema).optional(),
  executive_summary: z.string().min(1).max(5000).optional(),
  transaction_type: z.enum(["bought", "sold"]).optional(),
  counterparty_name: z.string().max(200).nullable().optional(),
});

export const onboardingSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9_.-]{3,30}$/,
      "Username must be 3-30 characters using lowercase letters, numbers, '.', '_' or '-'."
    ),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password is too long."),
  confirmPassword: z.string(),
  fullName: z.string().trim().min(1).max(120).optional(),
  whatsappNumber: z
    .string()
    .trim()
    .max(24)
    .optional()
    .or(z.literal("")),
}).refine((d) => d.password === d.confirmPassword, {
  message: "Passwords do not match.",
  path: ["confirmPassword"],
});

export const usernameLoginSchema = z.object({
  username: z.string().trim().min(2).max(120),
  password: z.string().min(1).max(128),
});

export const chatRequestSchema = z.object({
  sessionId: z.string().uuid().optional().nullable(),
  message: z.string().trim().min(1).max(2000),
});

export const adminUpdateUserSchema = z.object({
  is_allowed: z.boolean().optional(),
  storage_quota_bytes: z.coerce
    .number()
    .int()
    .min(10 * 1024 * 1024, "Minimum quota is 10 MB")
    .max(100 * 1024 * 1024 * 1024, "Maximum quota is 100 GB")
    .optional(),
  plan_tier: z.enum(["lite", "pro", "max"]).optional(),
  credits_remaining: z.coerce.number().int().min(0).max(100000).optional(),
  reset_to_google: z.boolean().optional(),
  note: z.string().max(400).optional(),
});

export const planSelectionSchema = z.object({
  plan_tier: z.enum(["lite", "pro", "max"]),
});

export const profileUpdateSchema = z.object({
  full_name: z.string().trim().min(1).max(120).optional(),
  whatsapp_number: z.string().trim().max(24).nullable().optional(),
});
