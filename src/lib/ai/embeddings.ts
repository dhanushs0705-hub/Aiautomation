import { getActiveAiProvider } from "@/lib/ai/client";

const TARGET_DIM = 1536;

/**
 * Ensures any embedding vector matches pgvector `vector(1536)` dimension
 * by zero-padding shorter vectors (e.g., Gemini text-embedding-004 768-dim)
 * and re-normalizing for cosine similarity accuracy.
 */
function normalizeToTargetDimension(vec: number[]): number[] {
  const out = new Array<number>(TARGET_DIM).fill(0);
  const limit = Math.min(vec.length, TARGET_DIM);
  let sumSq = 0;
  for (let i = 0; i < limit; i++) {
    const val = Number.isFinite(vec[i]) ? vec[i] : 0;
    out[i] = val;
    sumSq += val * val;
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 0) {
    for (let i = 0; i < limit; i++) {
      out[i] = out[i] / norm;
    }
  }
  return out;
}

export async function generateEmbedding(
  text: string
): Promise<{ vector: number[] | null; tokens: number; provider: string; model: string }> {
  const cleaned = text.trim().slice(0, 8000);
  if (!cleaned) {
    return { vector: null, tokens: 0, provider: "none", model: "none" };
  }

  // Prefer OpenAI text-embedding-3-small (native 1536-dim) if available
  if (process.env.OPENAI_API_KEY) {
    try {
      const model = process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small";
      const res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({ model, input: cleaned }),
      });
      if (res.ok) {
        const json = await res.json();
        const raw: number[] | undefined = json?.data?.[0]?.embedding;
        if (Array.isArray(raw) && raw.length > 0) {
          return {
            vector: normalizeToTargetDimension(raw),
            tokens: json?.usage?.total_tokens ?? 0,
            provider: "openai",
            model,
          };
        }
      }
    } catch (err) {
      console.warn("[generateEmbedding] OpenAI embedding failed:", err);
    }
  }

  // Gemini text-embedding-004 (768-dim -> padded & normalized to 1536-dim)
  if (process.env.GEMINI_API_KEY && getActiveAiProvider()) {
    try {
      const model = process.env.GEMINI_EMBEDDING_MODEL || "text-embedding-004";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: `models/${model}`,
            content: { parts: [{ text: cleaned }] },
          }),
        }
      );
      if (res.ok) {
        const json = await res.json();
        const raw: number[] | undefined = json?.embedding?.values;
        if (Array.isArray(raw) && raw.length > 0) {
          return {
            vector: normalizeToTargetDimension(raw),
            tokens: Math.ceil(cleaned.length / 4),
            provider: "gemini",
            model,
          };
        }
      }
    } catch (err) {
      console.warn("[generateEmbedding] Gemini embedding failed:", err);
    }
  }

  return { vector: null, tokens: 0, provider: "none", model: "none" };
}

export function buildInvoiceEmbeddingText(inv: {
  vendor_name: string;
  invoice_number?: string | null;
  invoice_date: string;
  category: string;
  currency: string;
  total_amount: number;
  executive_summary: string;
  line_items?: Array<{ description: string }>;
}): string {
  const items = (inv.line_items ?? []).map((i) => i.description).join(", ");
  return [
    `Vendor: ${inv.vendor_name}`,
    inv.invoice_number ? `Invoice #: ${inv.invoice_number}` : "",
    `Date: ${inv.invoice_date}`,
    `Category: ${inv.category}`,
    `Total: ${inv.currency} ${inv.total_amount}`,
    `Summary: ${inv.executive_summary}`,
    items ? `Items: ${items}` : "",
  ]
    .filter(Boolean)
    .join(" | ");
}
