import { NextResponse, type NextRequest } from "next/server";
import { subDays, startOfMonth, endOfMonth, startOfWeek, endOfWeek, format } from "date-fns";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { chatRequestSchema } from "@/lib/validation";
import {
  getActiveAiProvider,
  getGeminiModel,
  getOpenAiModel,
} from "@/lib/ai/client";
import {
  CHAT_TOOL_DEFINITIONS,
  executeChatTool,
  type ToolExecutionContext,
} from "@/lib/ai/chat-tools";
import { INVOICE_CATEGORIES } from "@/lib/constants";
import { formatCurrency } from "@/lib/utils";
import type { Invoice, ToolCallRecord } from "@/types/database";

export const runtime = "nodejs";
export const maxDuration = 60;

function buildSystemPrompt(todayIso: string): string {
  return `You are Folio, a sharp, concise AI invoice assistant inside a minimalist workspace.
Today's date is ${todayIso}.
ALWAYS call your database tools BEFORE answering any question about invoices, totals, dates, vendors, or categories. NEVER invent or hallucinate invoice numbers, dates, or amounts.

Available categories: ${INVOICE_CATEGORIES.join(", ")}.

When citing specific invoices returned by tools, include inline clickable citation tokens using this exact syntax:
[[invoice:<UUID>|<Vendor Name>|<YYYY-MM-DD>|<Formatted Amount>]]
Example: "You spent ₹640.00 at Swiggy [[invoice:abc-123|Swiggy|2026-12-12|₹640.00]]."

Format currency accurately (default INR ₹ unless the invoice specifies another currency). Keep answers clear, well-structured, and concise with bullet lists or brief summaries when returning multiple invoices.`;
}

/**
 * Deterministic SQL tool-calling fallback if GEMINI_API_KEY/OPENAI_API_KEY is not set.
 * Parses natural date windows & categories and executes the exact same SQL tools.
 */
async function runHeuristicToolChat(
  message: string,
  ctx: ToolExecutionContext
): Promise<{ reply: string; totalTokens: number }> {
  const lower = message.toLowerCase();
  const now = new Date();
  let startDate: string | undefined;
  let endDate: string | undefined;

  if (lower.includes("last week")) {
    const prev = subDays(now, 7);
    startDate = format(startOfWeek(prev, { weekStartsOn: 1 }), "yyyy-MM-dd");
    endDate = format(endOfWeek(prev, { weekStartsOn: 1 }), "yyyy-MM-dd");
  } else if (lower.includes("this week")) {
    startDate = format(startOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd");
    endDate = format(now, "yyyy-MM-dd");
  } else if (lower.includes("last month")) {
    const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    startDate = format(startOfMonth(prevMonth), "yyyy-MM-dd");
    endDate = format(endOfMonth(prevMonth), "yyyy-MM-dd");
  } else if (lower.includes("this month")) {
    startDate = format(startOfMonth(now), "yyyy-MM-dd");
    endDate = format(now, "yyyy-MM-dd");
  } else if (lower.includes("yesterday")) {
    const y = format(subDays(now, 1), "yyyy-MM-dd");
    startDate = y;
    endDate = y;
  } else if (lower.includes("today")) {
    const t = format(now, "yyyy-MM-dd");
    startDate = t;
    endDate = t;
  }

  let category: string | undefined;
  if (/food|dining|swiggy|zomato|lunch|dinner|coffee|cafe/.test(lower)) {
    category = "Food & Dining";
  } else if (/stationery|office|pen|paper|notebook|print/.test(lower)) {
    category = "Stationery & Office";
  } else if (/travel|fuel|petrol|uber|ola|flight|train/.test(lower)) {
    category = "Travel & Fuel";
  } else if (/utility|utilities|bill|internet|electric|broadband/.test(lower)) {
    category = "Utilities & Bills";
  } else if (/software|electronics|aws|apple|saas/.test(lower)) {
    category = "Electronics & Software";
  } else if (/health|medical|pharmacy|hospital|doctor/.test(lower)) {
    category = "Healthcare";
  } else if (/shopping|amazon|flipkart|myntra/.test(lower)) {
    category = "Shopping";
  }

  if (/how much|total|spend|spent|sum|breakdown|summary/.test(lower)) {
    const agg = (await executeChatTool(
      "aggregate_spend_by_category",
      { start_date: startDate, end_date: endDate, category },
      ctx
    )) as {
      total_invoices: number;
      grand_total: number;
      breakdown: Array<{ category: string; invoice_count: number; total_amount: number; share_pct: number }>;
    };

    const list = (await executeChatTool(
      "search_invoices_by_date_range",
      { start_date: startDate, end_date: endDate, category, limit: 10 },
      ctx
    )) as { invoices: Partial<Invoice>[] };

    if (!agg.total_invoices) {
      return {
        reply: `I couldn't find any matching invoices${category ? ` in **${category}**` : ""}${startDate ? ` between ${startDate} and ${endDate}` : ""}.`,
        totalTokens: 0,
      };
    }

    const lines = [
      `Total spend${category ? ` on **${category}**` : ""}${startDate ? ` (${startDate} to ${endDate})` : ""}: **${formatCurrency(agg.grand_total)}** across **${agg.total_invoices}** invoice(s).`,
      "",
      ...agg.breakdown.map(
        (b) =>
          `- **${b.category}**: ${formatCurrency(b.total_amount)} (${b.invoice_count} bill${b.invoice_count === 1 ? "" : "s"}, ${b.share_pct}%)`
      ),
    ];

    if (list.invoices.length > 0) {
      lines.push("", "**Referenced invoices:**");
      for (const inv of list.invoices.slice(0, 8)) {
        if (!inv.id || !inv.vendor_name || !inv.invoice_date) continue;
        lines.push(
          `- [[invoice:${inv.id}|${inv.vendor_name}|${inv.invoice_date}|${formatCurrency(Number(inv.total_amount || 0), inv.currency)}]] — ${inv.category}`
        );
      }
    }

    return { reply: lines.join("\n"), totalTokens: 0 };
  }

  const vendorMatch = message.match(/\b(swiggy|zomato|uber|ola|amazon|flipkart|apollo|airtel|jio|apple)\b/i);
  const res = (await executeChatTool(
    "search_invoices_by_date_range",
    {
      start_date: startDate,
      end_date: endDate,
      category,
      vendor_query: vendorMatch ? vendorMatch[1] : undefined,
      limit: 15,
    },
    ctx
  )) as { count: number; combined_total: number; invoices: Partial<Invoice>[] };

  if (res.count === 0) {
    return {
      reply: `No invoices matched your query${startDate ? ` between ${startDate} and ${endDate}` : ""}. Try broadening the date range or uploading the receipt.`,
      totalTokens: 0,
    };
  }

  const lines = [
    `Found **${res.count}** matching invoice(s) totaling **${formatCurrency(res.combined_total)}**:`,
    "",
    ...res.invoices.map(
      (inv) =>
        `- [[invoice:${inv.id}|${inv.vendor_name}|${inv.invoice_date}|${formatCurrency(Number(inv.total_amount || 0), inv.currency)}]] — *${inv.category}*`
    ),
  ];

  return { reply: lines.join("\n"), totalTokens: 0 };
}

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = chatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid chat message." },
        { status: 400 }
      );
    }

    const { message } = parsed.data;
    let sessionId = parsed.data.sessionId || null;

    const supabase = await createServerSupabaseClient();
    const admin = createAdminSupabaseClient();

    // Enforce AI credit allowance for non-owners
    if (
      context.profile.role !== "owner" &&
      typeof context.profile.credits_remaining === "number" &&
      context.profile.credits_remaining <= 0
    ) {
      return NextResponse.json(
        {
          error:
            "You have 0 AI credits remaining on your current plan. Upgrade your plan in the sidebar to continue.",
        },
        { status: 402 }
      );
    }

    // Ensure session exists
    if (!sessionId) {
      const title =
        message.length > 52 ? `${message.slice(0, 49).trim()}...` : message;
      const { data: newSession, error: sErr } = await supabase
        .from("chat_sessions")
        .insert({ user_id: context.userId, title })
        .select("*")
        .single();
      if (sErr || !newSession) {
        return NextResponse.json(
          { error: sErr?.message || "Failed to create chat session." },
          { status: 500 }
        );
      }
      sessionId = newSession.id;
    }

    // Load recent conversation history and save user message in parallel
    const [{ data: historyRows }] = await Promise.all([
      supabase
        .from("chat_messages")
        .select("role, content")
        .eq("session_id", sessionId)
        .eq("user_id", context.userId)
        .order("created_at", { ascending: true })
        .limit(12),
      supabase.from("chat_messages").insert({
        session_id: sessionId,
        user_id: context.userId,
        role: "user",
        content: message,
        invoice_ids: [],
        tool_calls: [],
        tokens_used: 0,
      }),
    ]);

    const todayIso = new Date().toISOString().slice(0, 10);
    const systemPrompt = buildSystemPrompt(todayIso);

    const collectedInvoiceIds = new Set<string>();
    const toolRecords: ToolCallRecord[] = [];
    const ctx: ToolExecutionContext = {
      supabase,
      userId: context.userId,
      collectedInvoiceIds,
      toolRecords,
    };

    const provider = getActiveAiProvider();
    let assistantReply = "";
    let totalTokens = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    let usedModel = "heuristic-sql-router";

    if (provider === "gemini") {
      try {
        const primaryModel = getGeminiModel();
        const candidateModels =
          primaryModel === "gemini-2.5-flash"
            ? [primaryModel]
            : [primaryModel, "gemini-2.5-flash"];
        const apiKey = process.env.GEMINI_API_KEY!;
        const contents: Array<Record<string, unknown>> = [
          ...(historyRows ?? []).map((h) => ({
            role: h.role === "assistant" ? "model" : "user",
            parts: [{ text: h.content }],
          })),
          { role: "user", parts: [{ text: message }] },
        ];

        // Up to 4 tool-calling rounds
        for (let round = 0; round < 4; round++) {
          let json: Record<string, unknown> | null = null;
          let lastStatus = 0;

          for (const modelName of candidateModels) {
            const res = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal: AbortSignal.timeout(12_000),
                body: JSON.stringify({
                  systemInstruction: { parts: [{ text: systemPrompt }] },
                  contents,
                  tools: [{ functionDeclarations: CHAT_TOOL_DEFINITIONS }],
                  generationConfig: { temperature: 0.2 },
                }),
              }
            );

            if (res.ok) {
              usedModel = modelName;
              json = await res.json();
              break;
            }
            lastStatus = res.status;
          }

          if (!json) {
            throw new Error(`Gemini chat error: ${lastStatus}`);
          }

          const usageMeta = json.usageMetadata as
            | {
                promptTokenCount?: number;
                candidatesTokenCount?: number;
                totalTokenCount?: number;
              }
            | undefined;
          promptTokens += usageMeta?.promptTokenCount ?? 0;
          completionTokens += usageMeta?.candidatesTokenCount ?? 0;
          totalTokens += usageMeta?.totalTokenCount ?? 0;

          const candidates = json.candidates as
            | Array<{ content?: { parts?: Array<Record<string, unknown>> } }>
            | undefined;
          const parts = candidates?.[0]?.content?.parts ?? [];
          const fnCalls = parts.filter((p) => p.functionCall);

          if (fnCalls.length === 0) {
            assistantReply = parts
              .map((p) => (typeof p.text === "string" ? p.text : ""))
              .join("")
              .trim();
            break;
          }

          contents.push({ role: "model", parts });
          const fnResponses = await Promise.all(
            fnCalls.map(async (callPart) => {
              const fc = callPart.functionCall as {
                name: string;
                args?: Record<string, unknown>;
              };
              const toolResult = await executeChatTool(fc.name, fc.args ?? {}, ctx);
              return {
                functionResponse: {
                  name: fc.name,
                  response: { result: toolResult },
                },
              };
            })
          );
          contents.push({ role: "user", parts: fnResponses });
        }
      } catch (geminiErr) {
        console.warn(
          "[POST /api/chat] Gemini unavailable, falling back to SQL router:",
          geminiErr
        );
        assistantReply = "";
      }
    } else if (provider === "openai") {
      try {
        const model = getOpenAiModel();
        usedModel = model;
        const apiKey = process.env.OPENAI_API_KEY!;
        const messages: Array<Record<string, unknown>> = [
          { role: "system", content: systemPrompt },
          ...(historyRows ?? []).map((h) => ({ role: h.role, content: h.content })),
          { role: "user", content: message },
        ];

        const openaiTools = CHAT_TOOL_DEFINITIONS.map((t) => ({
          type: "function",
          function: t,
        }));

        for (let round = 0; round < 4; round++) {
          const res = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              temperature: 0.2,
              messages,
              tools: openaiTools,
              tool_choice: "auto",
            }),
          });

          if (!res.ok) {
            throw new Error(`OpenAI chat error: ${res.status}`);
          }

          const json = await res.json();
          promptTokens += json?.usage?.prompt_tokens ?? 0;
          completionTokens += json?.usage?.completion_tokens ?? 0;
          totalTokens += json?.usage?.total_tokens ?? 0;

          const choiceMsg = json?.choices?.[0]?.message;
          const toolCalls = choiceMsg?.tool_calls;

          if (!toolCalls || toolCalls.length === 0) {
            assistantReply = (choiceMsg?.content ?? "").trim();
            break;
          }

          messages.push(choiceMsg);
          for (const tc of toolCalls) {
            const fnName = tc.function.name;
            let fnArgs: Record<string, unknown> = {};
            try {
              fnArgs = JSON.parse(tc.function.arguments || "{}");
            } catch {
              fnArgs = {};
            }
            const result = await executeChatTool(fnName, fnArgs, ctx);
            messages.push({
              role: "tool",
              tool_call_id: tc.id,
              content: JSON.stringify(result),
            });
          }
        }
      } catch (openAiErr) {
        console.warn(
          "[POST /api/chat] OpenAI unavailable, falling back to SQL router:",
          openAiErr
        );
        assistantReply = "";
      }
    }

    if (!assistantReply) {
      const fb = await runHeuristicToolChat(message, ctx);
      assistantReply = fb.reply;
      totalTokens = fb.totalTokens;
    }

    const invoiceIdsArray = Array.from(collectedInvoiceIds);

    // Save assistant message
    const { data: savedMsg, error: msgErr } = await supabase
      .from("chat_messages")
      .insert({
        session_id: sessionId,
        user_id: context.userId,
        role: "assistant",
        content: assistantReply,
        invoice_ids: invoiceIdsArray,
        tool_calls: toolRecords,
        tokens_used: totalTokens,
      })
      .select("*")
      .single();

    if (msgErr) {
      console.error("[chat] Failed to save assistant message:", msgErr);
    }

    // Touch session updated_at
    await supabase
      .from("chat_sessions")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", sessionId);

    // Log AI usage
    await admin.from("ai_usage_logs").insert({
      user_id: context.userId,
      operation: "chat_query",
      provider: provider ?? "heuristic",
      model: usedModel,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: totalTokens,
    });

    // Decrement 1 AI credit for non-owners
    if (
      context.profile.role !== "owner" &&
      typeof context.profile.credits_remaining === "number"
    ) {
      await admin
        .from("profiles")
        .update({
          credits_remaining: Math.max(0, context.profile.credits_remaining - 1),
          last_active_at: new Date().toISOString(),
        })
        .eq("id", context.userId);
    }

    // Hydrate referenced invoice metadata for interactive citation cards
    let citedInvoices: Partial<Invoice>[] = [];
    if (invoiceIdsArray.length > 0) {
      const { data: invRows } = await supabase
        .from("invoices")
        .select(
          "id, vendor_name, invoice_number, invoice_date, currency, total_amount, category, executive_summary"
        )
        .eq("user_id", context.userId)
        .in("id", invoiceIdsArray);
      citedInvoices = (invRows ?? []) as Partial<Invoice>[];
    }

    return NextResponse.json({
      sessionId,
      message: savedMsg ?? {
        id: crypto.randomUUID(),
        session_id: sessionId,
        user_id: context.userId,
        role: "assistant",
        content: assistantReply,
        invoice_ids: invoiceIdsArray,
        tool_calls: toolRecords,
        tokens_used: totalTokens,
        created_at: new Date().toISOString(),
      },
      invoices: citedInvoices,
    });
  } catch (err) {
    console.error("[POST /api/chat] Error:", err);
    return NextResponse.json(
      { error: "Unable to process your invoice query right now." },
      { status: 500 }
    );
  }
}
