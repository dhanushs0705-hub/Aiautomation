import type { InvoiceCategory, PlanTier } from "@/types/database";

export const INVOICE_CATEGORIES: readonly InvoiceCategory[] = [
  "Food & Dining",
  "Stationery & Office",
  "Travel & Fuel",
  "Utilities & Bills",
  "Electronics & Software",
  "Healthcare",
  "Shopping",
  "Other",
] as const;

export const CATEGORY_COLORS: Record<InvoiceCategory, string> = {
  "Food & Dining": "#D97757",
  "Stationery & Office": "#5B7C99",
  "Travel & Fuel": "#7A9E7E",
  "Utilities & Bills": "#B8864E",
  "Electronics & Software": "#6B679E",
  Healthcare: "#C46D6D",
  Shopping: "#9B7B5B",
  Other: "#8C8A83",
};

export const CATEGORY_BG_CLASSES: Record<InvoiceCategory, string> = {
  "Food & Dining": "bg-[#FBF0EC] text-[#B85738] border-[#F0D1C5]",
  "Stationery & Office": "bg-[#EEF3F7] text-[#3F5D78] border-[#CFDCE6]",
  "Travel & Fuel": "bg-[#EFF5EF] text-[#4C7050] border-[#CEE0CF]",
  "Utilities & Bills": "bg-[#F8F2EA] text-[#8E6131] border-[#E7D6BF]",
  "Electronics & Software": "bg-[#F2F1F8] text-[#4E4A7D] border-[#D8D6E8]",
  Healthcare: "bg-[#F9EFEF] text-[#9A4949] border-[#E8CECE]",
  Shopping: "bg-[#F5F1EC] text-[#73563B] border-[#DFD5C9]",
  Other: "bg-[#F3F2EE] text-[#5F5D57] border-[#E0DFD8]",
};

export const DEFAULT_STORAGE_QUOTA_BYTES = 524_288_000; // 500 MB
export const MAX_UPLOAD_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

export const SUPPORTED_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".pdf",
  ".docx",
  ".xlsx",
  ".txt",
] as const;

export const SUPPORTED_MIME_TYPES: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.ms-excel": ".xlsx",
  "text/plain": ".txt",
};

export const STORAGE_BUCKET = "invoices";
export const APP_NAME = "Folio";

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  tagline: string;
  priceLabel: string;
  storageLabel: string;
  storageQuotaBytes: number;
  creditsLimit: number;
  badge?: string;
  features: string[];
}

export const PLAN_TIERS: Record<PlanTier, PlanDefinition> = {
  lite: {
    id: "lite",
    name: "Negociu Lite",
    tagline: "Essential receipt archival for personal use",
    priceLabel: "Free",
    storageLabel: "500 MB",
    storageQuotaBytes: 500 * 1024 * 1024, // 500 MB
    creditsLimit: 50,
    features: [
      "500 MB encrypted PDF storage",
      "50 AI credits / month (extraction & chat)",
      "Universal image, PDF, DOCX & XLSX archival",
      "CSV & Excel vault exports",
    ],
  },
  pro: {
    id: "pro",
    name: "Negociu Pro",
    tagline: "Built for freelancers & active expense tracking",
    priceLabel: "₹499 / mo",
    storageLabel: "5 GB",
    storageQuotaBytes: 5 * 1024 * 1024 * 1024, // 5 GB
    creditsLimit: 500,
    badge: "Most Popular",
    features: [
      "5 GB encrypted PDF storage",
      "500 AI credits / month",
      "Priority Vision AI line-item extraction",
      "Semantic pgvector AI Invoice Finder",
      "WhatsApp receipt forwarding",
    ],
  },
  max: {
    id: "max",
    name: "Negociu Max",
    tagline: "High-volume archival & unlimited insights",
    priceLabel: "₹1,499 / mo",
    storageLabel: "25 GB",
    storageQuotaBytes: 25 * 1024 * 1024 * 1024, // 25 GB
    creditsLimit: 2500,
    badge: "Maximum Power",
    features: [
      "25 GB encrypted PDF storage",
      "2,500 AI credits / month",
      "High-volume WhatsApp & batch ingestion",
      "Priority AI processing & full audit history",
      "Dedicated archival retention",
    ],
  },
};
