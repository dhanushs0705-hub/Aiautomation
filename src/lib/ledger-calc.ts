import { z } from "zod";
import type { LedgerDirection, LedgerEntry, LedgerParty } from "@/types/database";

// =============================================================================
// Integer Paise Helpers (1 INR = 100 paise) — NO floating-point drift
// =============================================================================

export function rupeesToPaise(rupees: number | string): number {
  const num = typeof rupees === "string" ? parseFloat(rupees) : rupees;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function paiseToRupees(paise: number): number {
  return Math.trunc(paise) / 100;
}

export function formatPaise(paise: number): string {
  const absRupees = Math.abs(Math.trunc(paise)) / 100;
  const formatted = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(absRupees);
  return paise < 0 ? `-${formatted}` : formatted;
}

/**
 * Signed balance convention:
 *   +positive paise = Customer/Party owes YOU (Receivable / "You will get")
 *   -negative paise = YOU owe Party (Payable / "You will give")
 *
 *   you_gave -> +amount_paise
 *   you_got  -> -amount_paise
 */
export function signedEntryDeltaPaise(
  direction: LedgerDirection,
  amountPaise: number
): number {
  const amt = Math.trunc(Math.abs(amountPaise));
  return direction === "you_gave" ? amt : -amt;
}

export function computePartyBalancePaise(
  party: Pick<LedgerParty, "opening_balance_paise" | "opening_direction">,
  entries: Array<Pick<LedgerEntry, "direction" | "amount_paise" | "status">>
): {
  balancePaise: number;
  totalGavePaise: number;
  totalGotPaise: number;
} {
  let totalGavePaise =
    party.opening_direction === "you_gave"
      ? Math.trunc(Number(party.opening_balance_paise || 0))
      : 0;
  let totalGotPaise =
    party.opening_direction === "you_got"
      ? Math.trunc(Number(party.opening_balance_paise || 0))
      : 0;

  for (const e of entries) {
    if (e.status === "cancelled") continue;
    const amt = Math.trunc(Number(e.amount_paise || 0));
    if (e.direction === "you_gave") totalGavePaise += amt;
    else totalGotPaise += amt;
  }

  return {
    balancePaise: totalGavePaise - totalGotPaise,
    totalGavePaise,
    totalGotPaise,
  };
}

export interface RunningLedgerRow<T extends LedgerEntry = LedgerEntry> {
  entry: T;
  runningBalancePaise: number;
}

export function computeRunningLedger<T extends LedgerEntry>(
  party: Pick<LedgerParty, "opening_balance_paise" | "opening_direction">,
  entries: T[]
): RunningLedgerRow<T>[] {
  let running =
    party.opening_direction === "you_gave"
      ? Math.trunc(Number(party.opening_balance_paise || 0))
      : -Math.trunc(Number(party.opening_balance_paise || 0));

  const sorted = [...entries].sort((a, b) => {
    const cmp = a.entry_date.localeCompare(b.entry_date);
    return cmp !== 0 ? cmp : a.created_at.localeCompare(b.created_at);
  });

  return sorted.map((entry) => {
    if (entry.status !== "cancelled") {
      running += signedEntryDeltaPaise(
        entry.direction,
        Number(entry.amount_paise || 0)
      );
    }
    return { entry, runningBalancePaise: running };
  });
}

export function getOverdueDays(
  dueDate: string | null,
  balancePaise: number,
  todayIso = new Date().toISOString().slice(0, 10)
): number {
  if (!dueDate || balancePaise === 0) return 0;
  const dueMs = Date.parse(`${dueDate}T00:00:00Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  if (Number.isNaN(dueMs) || Number.isNaN(todayMs) || todayMs <= dueMs) return 0;
  return Math.floor((todayMs - dueMs) / 86_400_000);
}

// =============================================================================
// Zod Validation Schemas
// =============================================================================

export const createPartySchema = z.object({
  type: z.enum(["customer", "supplier"]).default("customer"),
  name: z.string().trim().min(1, "Party name is required").max(160),
  phone: z.string().trim().max(30).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  gstin: z.string().trim().max(25).nullable().optional(),
  opening_balance_rupees: z.coerce.number().finite().min(0).default(0),
  opening_direction: z.enum(["you_gave", "you_got"]).default("you_gave"),
  due_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
});

export const updatePartySchema = createPartySchema.partial().extend({
  is_archived: z.boolean().optional(),
});

export const createLedgerEntrySchema = z.object({
  party_id: z.string().uuid(),
  direction: z.enum(["you_gave", "you_got"]),
  amount_rupees: z.coerce
    .number()
    .finite()
    .positive("Amount must be greater than 0"),
  entry_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .default(() => new Date().toISOString().slice(0, 10)),
  payment_mode: z.enum(["cash", "upi", "bank", "credit"]).default("cash"),
  note: z.string().trim().max(500).nullable().optional(),
  attachment_url: z.string().trim().max(500).nullable().optional(),
  linked_created_invoice_id: z.string().uuid().nullable().optional(),
  linked_uploaded_invoice_id: z.string().uuid().nullable().optional(),
  entry_kind: z
    .enum(["manual", "invoice_charge", "invoice_payment"])
    .default("manual"),
});

export const updateLedgerEntrySchema = z.object({
  action: z.enum(["edit", "cancel"]),
  direction: z.enum(["you_gave", "you_got"]).optional(),
  amount_rupees: z.coerce.number().finite().positive().optional(),
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  payment_mode: z.enum(["cash", "upi", "bank", "credit"]).optional(),
  note: z.string().trim().max(500).nullable().optional(),
  reason: z.string().trim().max(300).optional(),
});

export const voiceLedgerExtractionSchema = z.object({
  party_name: z.string().trim().max(160).nullable().default(null),
  direction: z.enum(["you_gave", "you_got"]).nullable().default(null),
  amount_rupees: z.number().finite().positive().nullable().default(null),
  payment_mode: z.enum(["cash", "upi", "bank", "credit"]).nullable().default(null),
  note: z.string().trim().max(400).nullable().default(null),
});
