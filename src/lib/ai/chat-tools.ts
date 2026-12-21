import type { SupabaseClient } from "@supabase/supabase-js";
import { INVOICE_CATEGORIES } from "@/lib/constants";
import { generateEmbedding } from "@/lib/ai/embeddings";
import { formatCurrency } from "@/lib/utils";
import type { Invoice, ToolCallRecord } from "@/types/database";

export interface ToolExecutionContext {
  supabase: SupabaseClient;
  userId: string;
  collectedInvoiceIds: Set<string>;
  toolRecords: ToolCallRecord[];
}

export const CHAT_TOOL_DEFINITIONS = [
  {
    name: "search_invoices_by_date_range",
    description:
      "Retrieve exact invoice records for a user within a date range (inclusive YYYY-MM-DD), optionally filtered by category and/or vendor name substring.",
    parameters: {
      type: "object",
      properties: {
        start_date: {
          type: "string",
          description: "Start date in YYYY-MM-DD format (inclusive).",
        },
        end_date: {
          type: "string",
          description: "End date in YYYY-MM-DD format (inclusive).",
        },
        category: {
          type: "string",
          enum: [...INVOICE_CATEGORIES],
          description: "Optional exact invoice category.",
        },
        vendor_query: {
          type: "string",
          description: "Optional vendor name substring (case-insensitive).",
        },
        limit: {
          type: "number",
          description: "Maximum invoices to return (default 25, max 50).",
        },
      },
      required: [],
    },
  },
  {
    name: "aggregate_spend_by_category",
    description:
      "Compute exact SQL spend totals, invoice counts, and percentage share grouped by category for an optional date range.",
    parameters: {
      type: "object",
      properties: {
        start_date: {
          type: "string",
          description: "Optional start date YYYY-MM-DD.",
        },
        end_date: {
          type: "string",
          description: "Optional end date YYYY-MM-DD.",
        },
        category: {
          type: "string",
          enum: [...INVOICE_CATEGORIES],
          description: "Optional specific category to summarize.",
        },
      },
      required: [],
    },
  },
  {
    name: "semantic_search_invoices",
    description:
      "Perform semantic vector + full-text search across invoices (line items, summaries, vendors, numbers) for natural-language queries like 'coffee meeting' or 'office notebooks'.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Natural-language search query.",
        },
        start_date: { type: "string", description: "Optional YYYY-MM-DD start." },
        end_date: { type: "string", description: "Optional YYYY-MM-DD end." },
        category: {
          type: "string",
          enum: [...INVOICE_CATEGORIES],
        },
        limit: { type: "number", description: "Max results (default 10)." },
      },
      required: ["query"],
    },
  },
] as const;

export function formatInvoiceCitationToken(inv: {
  id: string;
  vendor_name: string;
  invoice_date: string;
  total_amount: number;
  currency: string;
}): string {
  return `[[invoice:${inv.id}|${inv.vendor_name}|${inv.invoice_date}|${formatCurrency(inv.total_amount, inv.currency)}]]`;
}

export async function executeChatTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<unknown> {
  const { supabase, userId, collectedInvoiceIds, toolRecords } = ctx;

  if (name === "search_invoices_by_date_range") {
    const startDate = typeof args.start_date === "string" ? args.start_date : undefined;
    const endDate = typeof args.end_date === "string" ? args.end_date : undefined;
    const category = typeof args.category === "string" ? args.category : undefined;
    const vendorQuery =
      typeof args.vendor_query === "string" ? args.vendor_query.trim() : undefined;
    const limit = Math.min(Math.max(Number(args.limit) || 25, 1), 50);

    let query = supabase
      .from("invoices")
      .select(
        "id, vendor_name, invoice_number, invoice_date, currency, subtotal, tax_amount, total_amount, category, executive_summary, source, line_items"
      )
      .eq("user_id", userId)
      .order("invoice_date", { ascending: false })
      .limit(limit);

    if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      query = query.gte("invoice_date", startDate);
    }
    if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      query = query.lte("invoice_date", endDate);
    }
    if (category && (INVOICE_CATEGORIES as readonly string[]).includes(category)) {
      query = query.eq("category", category);
    }
    if (vendorQuery) {
      query = query.ilike("vendor_name", `%${vendorQuery}%`);
    }

    const { data, error } = await query;
    if (error) return { error: error.message };

    const rows = (data ?? []) as Partial<Invoice>[];
    rows.forEach((r) => r.id && collectedInvoiceIds.add(r.id));

    const total = rows.reduce((sum, r) => sum + Number(r.total_amount || 0), 0);
    toolRecords.push({
      tool: name,
      args,
      result_count: rows.length,
      summary: `Found ${rows.length} invoice(s) totaling ${formatCurrency(total)}`,
    });

    return {
      count: rows.length,
      combined_total: Number(total.toFixed(2)),
      invoices: rows,
    };
  }

  if (name === "aggregate_spend_by_category") {
    const startDate = typeof args.start_date === "string" ? args.start_date : undefined;
    const endDate = typeof args.end_date === "string" ? args.end_date : undefined;
    const category = typeof args.category === "string" ? args.category : undefined;

    let query = supabase
      .from("invoices")
      .select("id, category, currency, total_amount, tax_amount, vendor_name, invoice_date")
      .eq("user_id", userId);

    if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      query = query.gte("invoice_date", startDate);
    }
    if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      query = query.lte("invoice_date", endDate);
    }
    if (category && (INVOICE_CATEGORIES as readonly string[]).includes(category)) {
      query = query.eq("category", category);
    }

    const { data, error } = await query;
    if (error) return { error: error.message };

    const rows = data ?? [];
    const byCategory = new Map<string, { count: number; total: number; tax: number }>();
    let grandTotal = 0;

    for (const row of rows) {
      const amt = Number(row.total_amount || 0);
      const tax = Number(row.tax_amount || 0);
      grandTotal += amt;
      const cur = byCategory.get(row.category) ?? { count: 0, total: 0, tax: 0 };
      cur.count += 1;
      cur.total += amt;
      cur.tax += tax;
      byCategory.set(row.category, cur);
      if (row.id) collectedInvoiceIds.add(row.id);
    }

    const breakdown = Array.from(byCategory.entries())
      .map(([cat, stats]) => ({
        category: cat,
        invoice_count: stats.count,
        total_amount: Number(stats.total.toFixed(2)),
        tax_amount: Number(stats.tax.toFixed(2)),
        share_pct:
          grandTotal > 0 ? Number(((stats.total / grandTotal) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.total_amount - a.total_amount);

    toolRecords.push({
      tool: name,
      args,
      result_count: rows.length,
      summary: `Aggregated ${rows.length} invoice(s): ${formatCurrency(grandTotal)}`,
    });

    return {
      total_invoices: rows.length,
      grand_total: Number(grandTotal.toFixed(2)),
      breakdown,
      sample_invoice_ids: rows.slice(0, 10).map((r) => ({
        id: r.id,
        vendor_name: r.vendor_name,
        invoice_date: r.invoice_date,
        total_amount: r.total_amount,
        currency: r.currency,
      })),
    };
  }

  if (name === "semantic_search_invoices") {
    const searchQuery = String(args.query || "").trim();
    const startDate = typeof args.start_date === "string" ? args.start_date : null;
    const endDate = typeof args.end_date === "string" ? args.end_date : null;
    const category = typeof args.category === "string" ? args.category : null;
    const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 30);

    let results: Array<Record<string, unknown>> = [];

    // 1. Try pgvector RPC first
    const { vector } = await generateEmbedding(searchQuery);
    if (vector) {
      const { data: vecRows, error: vecError } = await supabase.rpc(
        "match_invoices_semantic",
        {
          p_user_id: userId,
          p_query_embedding: `[${vector.join(",")}]`,
          p_match_count: limit,
          p_start_date: startDate,
          p_end_date: endDate,
          p_category: category,
          p_min_similarity: 0.2,
        }
      );
      if (!vecError && Array.isArray(vecRows) && vecRows.length > 0) {
        results = vecRows;
      }
    }

    // 2. Fallback / supplement with PostgreSQL ilike + full-text search
    if (results.length === 0) {
      let fbQuery = supabase
        .from("invoices")
        .select(
          "id, vendor_name, invoice_number, invoice_date, currency, subtotal, tax_amount, total_amount, category, executive_summary"
        )
        .eq("user_id", userId)
        .order("invoice_date", { ascending: false })
        .limit(limit);

      if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
        fbQuery = fbQuery.gte("invoice_date", startDate);
      }
      if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
        fbQuery = fbQuery.lte("invoice_date", endDate);
      }
      if (category && (INVOICE_CATEGORIES as readonly string[]).includes(category)) {
        fbQuery = fbQuery.eq("category", category);
      }
      if (searchQuery) {
        const sanitized = searchQuery.replace(/[,%()]/g, " ").trim();
        fbQuery = fbQuery.or(
          `vendor_name.ilike.%${sanitized}%,executive_summary.ilike.%${sanitized}%,invoice_number.ilike.%${sanitized}%,category.ilike.%${sanitized}%`
        );
      }

      const { data: fbRows } = await fbQuery;
      results = (fbRows ?? []) as Array<Record<string, unknown>>;
    }

    results.forEach((r) => {
      if (typeof r.id === "string") collectedInvoiceIds.add(r.id);
    });

    toolRecords.push({
      tool: name,
      args,
      result_count: results.length,
      summary: `Semantic search matched ${results.length} invoice(s)`,
    });

    return { count: results.length, invoices: results };
  }

  return { error: `Unknown tool: ${name}` };
}
