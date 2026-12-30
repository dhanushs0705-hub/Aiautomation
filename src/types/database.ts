export type UserRole = "user" | "owner";
export type PlanTier = "lite" | "pro" | "max";
export type InvoiceSource = "web_upload" | "whatsapp";
export type TransactionType = "bought" | "sold";
export type ChatRole = "user" | "assistant" | "system";

export type InvoiceCategory =
  | "Food & Dining"
  | "Stationery & Office"
  | "Travel & Fuel"
  | "Utilities & Bills"
  | "Electronics & Software"
  | "Healthcare"
  | "Shopping"
  | "Other";

export interface Profile {
  id: string;
  email: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  whatsapp_number: string | null;
  role: UserRole;
  is_allowed: boolean;
  onboarding_completed: boolean;
  plan_tier?: PlanTier;
  plan_selected?: boolean;
  credits_limit?: number;
  credits_remaining?: number;
  business_name?: string | null;
  business_address?: string | null;
  business_phone?: string | null;
  business_gstin?: string | null;
  business_upi_id?: string | null;
  storage_quota_bytes: number;
  last_active_at: string;
  created_at: string;
  updated_at: string;
}

export interface LineItem {
  description: string;
  qty: number;
  unit_price: number;
  total: number;
}

export interface Invoice {
  id: string;
  user_id: string;
  md5_hash: string;
  original_filename: string;
  original_mime_type: string;
  vendor_name: string;
  invoice_number: string | null;
  invoice_date: string; // YYYY-MM-DD
  currency: string;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  category: InvoiceCategory;
  line_items: LineItem[];
  executive_summary: string;
  confidence_score: number;
  raw_extracted_text: string | null;
  pdf_storage_path: string;
  file_size_bytes: number;
  source: InvoiceSource;
  transaction_type?: TransactionType;
  counterparty_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatSession {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ToolCallRecord {
  tool: string;
  args: Record<string, unknown>;
  result_count?: number;
  summary?: string;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  user_id: string;
  role: ChatRole;
  content: string;
  invoice_ids: string[];
  tool_calls: ToolCallRecord[];
  tokens_used: number;
  created_at: string;
}

export interface AdminUserMetric {
  id: string;
  email: string;
  username: string | null;
  full_name: string | null;
  whatsapp_number: string | null;
  role: UserRole;
  is_allowed: boolean;
  onboarding_completed: boolean;
  plan_tier: PlanTier;
  plan_selected: boolean;
  credits_limit: number;
  credits_remaining: number;
  storage_quota_bytes: number;
  created_at: string;
  last_active_at: string;
  is_online: boolean;
  invoice_count: number;
  storage_used_bytes: number;
  ai_calls_count: number;
  ai_tokens_used: number;
}

export interface PlatformTelemetry {
  total_users: number;
  active_now_users: number;
  active_users_7d: number;
  total_invoices: number;
  total_storage_bytes: number;
  total_ai_tokens: number;
  total_ai_calls: number;
  total_credits_remaining: number;
}

export interface AdminAuditLog {
  id: string;
  actor_id: string;
  target_user_id: string | null;
  action: string;
  previous_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  note: string | null;
  created_at: string;
  actor_email?: string;
  target_email?: string;
}

export interface ExtractedInvoiceData {
  vendor_name: string;
  invoice_number: string | null;
  invoice_date: string;
  currency: string;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  category: InvoiceCategory;
  line_items: LineItem[];
  executive_summary: string;
  confidence_score: number;
  transaction_type?: TransactionType;
  counterparty_name?: string | null;
}

export type CreatedInvoiceStatus = "unpaid" | "paid";

export interface VoiceDraftItem {
  name: string;
  qty: number | null;
  unit_price: number | null;
}

export interface VoiceInvoiceDraft {
  customer: string | null;
  customer_phone: string | null;
  items: VoiceDraftItem[];
  gst_percent: number | null;
  notes: string | null;
}

export interface BusinessSnapshot {
  business_name: string;
  business_address: string;
  business_phone: string;
  business_gstin: string | null;
}

export interface CreatedInvoice {
  id: string;
  user_id: string;
  invoice_number: string;
  invoice_date: string;
  customer: string;
  customer_phone: string | null;
  items: Array<{
    name: string;
    qty: number;
    unit_price: number;
    line_total: number;
    cost_price_paise?: number | null;
  }>;
  subtotal: number;
  gst_percent: number;
  gst_amount: number;
  total_amount: number;
  notes: string | null;
  status: CreatedInvoiceStatus;
  transcript: string | null;
  business_snapshot: BusinessSnapshot;
  created_at: string;
  updated_at: string;
}

export type LedgerPartyType = "customer" | "supplier";
export type LedgerDirection = "you_gave" | "you_got";
export type LedgerPaymentMode = "cash" | "upi" | "bank" | "credit";
export type LedgerEntryStatus = "active" | "cancelled";
export type LedgerEntryKind = "manual" | "invoice_charge" | "invoice_payment";

export interface LedgerParty {
  id: string;
  user_id: string;
  type: LedgerPartyType;
  name: string;
  phone: string | null;
  address: string | null;
  gstin: string | null;
  opening_balance_paise: number;
  opening_direction: LedgerDirection;
  due_date: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface LedgerEntry {
  id: string;
  user_id: string;
  party_id: string;
  direction: LedgerDirection;
  amount_paise: number;
  entry_date: string;
  payment_mode: LedgerPaymentMode;
  note: string | null;
  attachment_url: string | null;
  status: LedgerEntryStatus;
  linked_created_invoice_id: string | null;
  linked_uploaded_invoice_id: string | null;
  entry_kind: LedgerEntryKind;
  created_at: string;
  updated_at: string;
}

export interface LedgerEntryAudit {
  id: string;
  user_id: string;
  entry_id: string;
  action: "edited" | "cancelled";
  previous_state: Record<string, unknown>;
  new_state: Record<string, unknown>;
  reason: string | null;
  created_at: string;
}

// =============================================================================
// Profit & Investment Types
// =============================================================================

export type CapitalTxType = "investment" | "withdrawal" | "loan_repayment";
export type CapitalSourceType = "own_money" | "loan" | "partner";

export interface CapitalTransaction {
  id: string;
  user_id: string;
  tx_type: CapitalTxType;
  source: CapitalSourceType;
  amount_paise: number;
  entry_date: string;
  purpose: string | null;
  attachment_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface BusinessExpense {
  id: string;
  user_id: string;
  category: string;
  amount_paise: number;
  entry_date: string;
  note: string | null;
  attachment_url: string | null;
  linked_uploaded_invoice_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductCatalogItem {
  id: string;
  user_id: string;
  name: string;
  sku: string | null;
  cost_price_paise: number;
  selling_price_paise: number;
  stock_qty: number;
  created_at: string;
  updated_at: string;
}

export type EstimateStatus = "draft" | "sent" | "accepted" | "rejected" | "converted";

export interface Estimate {
  id: string;
  user_id: string;
  estimate_number: string;
  estimate_date: string;
  valid_until: string | null;
  customer: string;
  customer_phone: string | null;
  items: Array<{ name: string; qty: number; unit_price: number; line_total: number }>;
  subtotal: number;
  gst_percent: number;
  gst_amount: number;
  total_amount: number;
  notes: string | null;
  status: EstimateStatus;
  converted_invoice_id: string | null;
  business_snapshot: BusinessSnapshot;
  created_at: string;
  updated_at: string;
}
