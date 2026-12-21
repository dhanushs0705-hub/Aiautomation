import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { format, isValid, parseISO } from "date-fns";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: "₹",
  USD: "$",
  EUR: "€",
  GBP: "£",
  AED: "AED ",
  SGD: "S$",
  JPY: "¥",
  CAD: "CA$",
  AUD: "A$",
};

export function getCurrencySymbol(currency?: string | null): string {
  const code = (currency || "INR").toUpperCase().trim();
  return CURRENCY_SYMBOLS[code] ?? `${code} `;
}

export function formatCurrency(amount: number, currency = "INR"): string {
  const code = (currency || "INR").toUpperCase().trim();
  const numeric = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  try {
    return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: code === "JPY" ? 0 : 2,
      maximumFractionDigits: code === "JPY" ? 0 : 2,
    }).format(numeric);
  } catch {
    return `${getCurrencySymbol(code)}${numeric.toFixed(2)}`;
  }
}

export function formatBytes(bytes: number, decimals = 2): string {
  const val = Math.max(0, Number(bytes) || 0);
  if (val === 0) return "0 B";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(val) / Math.log(k)), sizes.length - 1);
  return `${parseFloat((val / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export function formatShortDate(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const parsed = parseISO(dateStr);
  if (!isValid(parsed)) return dateStr;
  return format(parsed, "dd MMM yyyy");
}

export function formatDateTime(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const parsed = parseISO(dateStr);
  if (!isValid(parsed)) return dateStr;
  return format(parsed, "dd MMM yyyy, hh:mm a");
}

export function normalizePhoneNumber(raw?: string | null): string | null {
  if (!raw) return null;
  const stripped = raw.replace(/^whatsapp:/i, "").replace(/[^\d+]/g, "");
  if (!stripped) return null;
  return stripped.startsWith("+") ? stripped : `+${stripped}`;
}

export function safeNumber(val: unknown, fallback = 0): number {
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function toIsoDate(val?: string | null): string {
  if (val && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    return val.trim();
  }
  const parsed = val ? new Date(val) : new Date();
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return parsed.toISOString().slice(0, 10);
}
