import Groq from "groq-sdk";
import { INVOICE_CATEGORIES } from "@/lib/constants";
import { extractedInvoiceSchema } from "@/lib/validation";
import {
  getActiveAiProvider,
  getGeminiModel,
  getOpenAiModel,
  type TokenUsage,
} from "@/lib/ai/client";
import { toIsoDate } from "@/lib/utils";
import type { ExtractedInvoiceData, InvoiceCategory } from "@/types/database";

const EXTRACTION_SYSTEM_PROMPT = `You are a precision financial document parser for Folio, an AI invoice & receipt archival workspace.
Carefully inspect the provided invoice, bill, or messy WhatsApp forwarded receipt screenshot and return STRICT JSON matching this exact schema:
{
  "vendor_name": string (clean merchant or business name),
  "invoice_number": string | null,
  "invoice_date": "YYYY-MM-DD" (ISO date on receipt; default to today if genuinely absent),
  "currency": string (3-letter ISO code; default "INR" for ₹ / Indian receipts, auto-detect USD/EUR/GBP/etc.),
  "subtotal": number,
  "tax_amount": number (sum of GST/CGST/SGST/VAT/tax),
  "total_amount": number (final payable amount),
  "category": MUST be one of EXACTLY: ${INVOICE_CATEGORIES.map((c) => `"${c}"`).join(", ")},
  "line_items": [
    { "description": string, "qty": number, "unit_price": number, "total": number }
  ],
  "executive_summary": string (detailed, item-by-item summary: first state whether it was bought or sold and to whom/from whom, invoice #, date, and category; then list EVERY SINGLE item/product on the invoice one by one with its exact product name, quantity, and price/amount — e.g. "Items (3): 1) Pen Pack — Qty: 2, Amount: ₹120.00; 2) A4 Paper — Qty: 1, Amount: ₹250.00; 3) Folder — Qty: 4, Amount: ₹80.00"; finally state subtotal, tax/GST, and total amount paid),
  "transaction_type": "bought" or "sold" ("sold" if it is an outgoing sales invoice issued by the company, "bought" if it is a purchase/expense bill),
  "counterparty_name": string | null (if "sold", the buyer/Bill-To customer name; if "bought", the seller/vendor name),
  "confidence_score": number between 0.0 and 1.0
}
Rules:
- Never output markdown fences or commentary—only valid JSON.
- NEVER collapse line items into a single fake item like "Vendor Name (Category)". Always extract EVERY actual product/service row from the invoice table with its exact description, qty, unit_price, and total.
- Ensure subtotal + tax_amount roughly matches total_amount; if only total is shown, set subtotal = total_amount and tax_amount = 0.
- For Indian receipts mentioning Swiggy, Zomato, Zepto, Blinkit, cafe, restaurant -> "Food & Dining".
- For notebooks, pens, printing, paper, office supplies -> "Stationery & Office".
- For Uber, Ola, Rapido, petrol, diesel, IRCTC, flights, tolls -> "Travel & Fuel".`;

function inferCategoryFromText(text: string): InvoiceCategory {
  const t = text.toLowerCase();
  if (/\b(swiggy|zomato|restaurant|cafe|coffee|biryani|pizza|food|dining|blinkit|zepto|bakery)\b/.test(t)) {
    return "Food & Dining";
  }
  if (/\b(stationery|pen|paper|notebook|print|xerox|stapler|office|toner|ink)\b/.test(t)) {
    return "Stationery & Office";
  }
  if (/\b(uber|ola|rapido|fuel|petrol|diesel|flight|indigo|airlines|train|irctc|metro)\b/.test(t)) {
    return "Travel & Fuel";
  }
  if (/\b(electricity|water|broadband|jio|airtel|internet|gas|utility|recharge)\b/.test(t)) {
    return "Utilities & Bills";
  }
  if (/\b(apple|amazon aws|google cloud|software|saas|laptop|mouse|keyboard|electronics|github|openai|vercel)\b/.test(t)) {
    return "Electronics & Software";
  }
  if (/\b(pharmacy|apollo|hospital|clinic|medicine|doctor|lab|diagnostic|health)\b/.test(t)) {
    return "Healthcare";
  }
  if (/\b(amazon|flipkart|myntra|ajio|mall|apparel|shoes|shopping)\b/.test(t)) {
    return "Shopping";
  }
  return "Other";
}

function heuristicFallbackExtract(
  rawText: string,
  filename: string
): { data: ExtractedInvoiceData; usage: TokenUsage } {
  const cleanName = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();

  // Prefer currency-prefixed amounts (₹, Rs., INR, $, €, £) so quantities like "73" are never mistaken for totals
  const currencyAmountRegex =
    /(?:₹|Rs\.?|INR|\$|€|£)\s*([\d,]+(?:\.\d{1,2})?)/gi;

  const lines = rawText.split("\n").map((l) => l.trim()).filter(Boolean);
  let totalAmount = 0;
  let taxAmount = 0;

  // 1. Check lines containing "total" / "grand total" / "amount payable" for currency amounts
  const totalLines = lines.filter((l) =>
    /\b(grand\s*total|total\s*payable|amount\s*paid|net\s*amount|total)\b/i.test(l)
  );
  for (let i = totalLines.length - 1; i >= 0; i--) {
    const matches = Array.from(totalLines[i].matchAll(currencyAmountRegex))
      .map((m) => parseFloat(m[1].replace(/,/g, "")))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (matches.length > 0) {
      totalAmount = Math.max(...matches);
      if (matches.length >= 2) {
        const sorted = [...matches].sort((a, b) => a - b);
        taxAmount = sorted[sorted.length - 2];
      }
      break;
    }
  }

  // 2. Fallback: scan entire document for currency-prefixed amounts
  if (totalAmount === 0) {
    const allCurrencyMatches = Array.from(rawText.matchAll(currencyAmountRegex))
      .map((m) => parseFloat(m[1].replace(/,/g, "")))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (allCurrencyMatches.length > 0) {
      totalAmount = Math.max(...allCurrencyMatches);
    }
  }

  // 3. Last resort: explicit labeled decimal amount (must have decimal or colon/currency label)
  if (totalAmount === 0) {
    const amountMatch = rawText.match(
      /(?:grand\s*total|total\s*payable|amount\s*paid)\s*[:=\-]*\s*([\d,]+\.\d{1,2})/i
    );
    totalAmount = amountMatch
      ? parseFloat(amountMatch[1].replace(/,/g, "")) || 0
      : 0;
  }

  const subtotalAmount =
    taxAmount > 0 && totalAmount > taxAmount
      ? Number((totalAmount - taxAmount).toFixed(2))
      : totalAmount;

  const invMatch = rawText.match(
    /(?:invoice\s*(?:no|number|#)?\.?|inv\s*(?:no|#)?)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-\/]{2,30})/i
  );

  const dateMatch = rawText.match(
    /\b(\d{4}-\d{2}-\d{2}|\d{2}[\/\-]\d{2}[\/\-]\d{4})\b/
  );
  let isoDate = new Date().toISOString().slice(0, 10);
  if (dateMatch) {
    const raw = dateMatch[1];
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      isoDate = raw;
    } else {
      const parts = raw.split(/[\/\-]/);
      if (parts.length === 3) {
        isoDate = `${parts[2]}-${parts[1]}-${parts[0]}`;
      }
    }
  }

  const currency = /₹|Rs\.?|INR/i.test(rawText)
    ? "INR"
    : /\$|USD/i.test(rawText)
      ? "USD"
      : /€|EUR/i.test(rawText)
        ? "EUR"
        : /£|GBP/i.test(rawText)
          ? "GBP"
          : "INR";

  const category = inferCategoryFromText(`${filename} ${rawText}`);
  const vendorName = (
    lines.find(
      (l) =>
        l.length > 2 &&
        l.length < 60 &&
        !/^(tax\s*invoice|invoice|bill\s*to|receipt|gstin|date|page\s*\d)/i.test(l)
    ) ||
    cleanName ||
    "Uploaded Receipt"
  ).slice(0, 80);

  // Detect numbered line items from table text (e.g. "1 Taski R6 - 5 ltr ...")
  const detectedItems: Array<{
    description: string;
    qty: number;
    unit_price: number;
    total: number;
  }> = [];
  for (const line of lines) {
    const m = line.match(
      /^(\d{1,3})\s+([A-Za-z][A-Za-z0-9\s\-_./&()]{2,55}?)(?:\s+\d{4,8})?\s+(\d+(?:\.\d+)?)\s+(?:[A-Za-z]+)?\s*(?:₹|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)/
    );
    if (m) {
      const desc = m[2].trim();
      const qty = parseFloat(m[3]) || 1;
      const amtMatches = Array.from(line.matchAll(currencyAmountRegex)).map((x) =>
        parseFloat(x[1].replace(/,/g, ""))
      );
      const lineTotal =
        amtMatches.length > 0 ? amtMatches[amtMatches.length - 1] : 0;
      const unitPrice =
        amtMatches.length > 0
          ? amtMatches[0]
          : qty > 0 && lineTotal > 0
            ? Number((lineTotal / qty).toFixed(2))
            : 0;
      if (!/^(total|subtotal|gst|tax|amount|item)/i.test(desc)) {
        detectedItems.push({
          description: desc,
          qty,
          unit_price: unitPrice,
          total: lineTotal,
        });
      }
    }
  }

  const itemCount = detectedItems.length;
  const totalUnits = detectedItems.reduce((s, it) => s + it.qty, 0);

  const gstinMatch = rawText.match(/\b(\d{2}[A-Z]{5}\d{4}[A-Z]\d[A-Z\d]Z[A-Z\d])\b/);
  const sym =
    currency === "INR"
      ? "₹"
      : currency === "USD"
        ? "$"
        : currency === "EUR"
          ? "€"
          : currency === "GBP"
            ? "£"
            : `${currency} `;

  const summaryParts: string[] = [
    `Invoice${invMatch ? ` #${invMatch[1]}` : ""} from ${vendorName} dated ${toIsoDate(isoDate)} (${category}).`,
  ];
  if (itemCount > 0) {
    const detailedList = detectedItems
      .map(
        (it, idx) =>
          `${idx + 1}) ${it.description} — Qty: ${it.qty}, Amount: ${sym}${it.total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      )
      .join("; ");
    summaryParts.push(
      `Items (${itemCount} item${itemCount === 1 ? "" : "s"}, ${totalUnits} total units): ${detailedList}.`
    );
  }
  if (totalAmount > 0) {
    const taxNote =
      taxAmount > 0
        ? ` (Subtotal ${sym}${subtotalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} + Tax ${sym}${taxAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`
        : "";
    summaryParts.push(
      `Total amount paid is ${sym}${totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${taxNote}.`
    );
  }
  if (gstinMatch) {
    summaryParts.push(`Vendor/Buyer GSTIN: ${gstinMatch[1]}.`);
  }

  const isSold =
    /^sale[_\-\s]/i.test(filename) ||
    /\bsale[_\-\s]?inv/i.test(filename) ||
    /\b(sold\s*by|sales\s*invoice)\b/i.test(rawText);
  const txType: "bought" | "sold" = isSold ? "sold" : "bought";

  // Extract "Bill To" / "Sold To" counterparty if present
  let billToName: string | null = null;
  const billToIdx = lines.findIndex((l) => /^(bill\s*to|sold\s*to|buyer|customer)\s*[:\-]?$/i.test(l));
  if (billToIdx !== -1 && lines[billToIdx + 1]) {
    billToName = lines[billToIdx + 1].slice(0, 100);
  } else {
    const inlineBillTo = rawText.match(/(?:bill\s*to|sold\s*to)\s*[:\-]\s*([^\n]{2,80})/i);
    if (inlineBillTo) billToName = inlineBillTo[1].trim();
  }
  const counterpartyName = isSold ? (billToName || "Customer") : vendorName;

  return {
    data: {
      vendor_name: vendorName,
      invoice_number: invMatch ? invMatch[1] : null,
      invoice_date: toIsoDate(isoDate),
      currency,
      subtotal: subtotalAmount,
      tax_amount: taxAmount,
      total_amount: totalAmount,
      category,
      transaction_type: txType,
      counterparty_name: counterpartyName,
      line_items:
        detectedItems.length > 0
          ? detectedItems
          : totalAmount > 0
            ? [
                {
                  description: `${vendorName} (${category})`,
                  qty: 1,
                  unit_price: totalAmount,
                  total: totalAmount,
                },
              ]
            : [],
      executive_summary: summaryParts.join(" "),
      confidence_score: rawText.length > 30 ? 0.72 : 0.45,
    },
    usage: {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      provider: "heuristic",
      model: "regex-fallback",
    },
  };
}

function parseJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("LLM did not return valid JSON.");
  }
}

export interface ExtractInvoiceInput {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  extractedText: string;
}

/**
 * Guarantees that `executive_summary` always lists every extracted item
 * (product name, quantity, and amount) along with vendor, date, tax, and total.
 */
function ensureDetailedItemSummary(
  data: ExtractedInvoiceData
): ExtractedInvoiceData {
  const sym =
    data.currency === "INR"
      ? "₹"
      : data.currency === "USD"
        ? "$"
        : data.currency === "EUR"
          ? "€"
          : data.currency === "GBP"
            ? "£"
            : `${data.currency} `;

  const items = Array.isArray(data.line_items) ? data.line_items : [];
  const totalUnits = items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  const txType = data.transaction_type === "sold" ? "sold" : "bought";
  const party = data.counterparty_name || data.vendor_name;
  const directionLine =
    txType === "sold"
      ? `Sold by Company to ${party}`
      : `Bought by Company from ${party}`;

  const lines: string[] = [
    `${directionLine} — Invoice${data.invoice_number ? ` #${data.invoice_number}` : ""} dated ${data.invoice_date} (${data.category}).`,
  ];

  if (items.length > 0) {
    lines.push(
      `Items (${items.length} item${items.length === 1 ? "" : "s"}, ${totalUnits} total unit${totalUnits === 1 ? "" : "s"}):`
    );
    items.forEach((it, idx) => {
      lines.push(
        `${idx + 1}. ${it.description} — Qty: ${it.qty}, Amount: ${sym}${Number(it.total || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      );
    });
  }

  const taxNote =
    Number(data.tax_amount) > 0
      ? ` (Subtotal: ${sym}${Number(data.subtotal || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, Tax: ${sym}${Number(data.tax_amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`
      : "";
  lines.push(
    `Total Paid: ${sym}${Number(data.total_amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${taxNote}.`
  );

  return {
    ...data,
    executive_summary: lines.join("\n"),
  };
}

async function tryGroqTextExtraction(
  userPrompt: string
): Promise<{ data: ExtractedInvoiceData; usage: TokenUsage } | null> {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) return null;

  const groq = new Groq({ apiKey: groqKey });
  for (const model of ["llama-3.3-70b-versatile", "openai/gpt-oss-20b"]) {
    try {
      const completion = await groq.chat.completions.create({
        model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
      });
      const textOut = completion.choices?.[0]?.message?.content ?? "{}";
      const parsedRaw = parseJsonObject(textOut);
      const validated = extractedInvoiceSchema.parse(
        parsedRaw
      ) as ExtractedInvoiceData;

      return {
        data: ensureDetailedItemSummary(validated),
        usage: {
          promptTokens: completion.usage?.prompt_tokens ?? 0,
          completionTokens: completion.usage?.completion_tokens ?? 0,
          totalTokens: completion.usage?.total_tokens ?? 0,
          provider: "openai",
          model: `groq:${model}`,
        },
      };
    } catch (err) {
      console.warn(`[extractInvoiceStructured] Groq ${model} failed:`, err);
    }
  }
  return null;
}

export async function extractInvoiceStructured(
  input: ExtractInvoiceInput
): Promise<{ data: ExtractedInvoiceData; usage: TokenUsage }> {
  const today = new Date().toISOString().slice(0, 10);
  const isImage = input.mimeType.startsWith("image/");
  const isPdf = input.mimeType === "application/pdf";

  const userPrompt = [
    `Today's date: ${today}`,
    `Filename: ${input.filename}`,
    `MIME type: ${input.mimeType}`,
    input.extractedText
      ? `\nExtracted raw text from document:\n${input.extractedText.slice(0, 14000)}`
      : "",
    "\nExtract all invoice fields and EVERY line item into strict JSON.",
  ]
    .filter(Boolean)
    .join("\n");

  const provider = getActiveAiProvider();
  if (!provider) {
    if (input.extractedText.trim().length > 20) {
      const groqRes = await tryGroqTextExtraction(userPrompt);
      if (groqRes) return groqRes;
    }
    const fb = heuristicFallbackExtract(input.extractedText, input.filename);
    return { ...fb, data: ensureDetailedItemSummary(fb.data) };
  }

  try {
    if (provider === "gemini") {
      const primaryModel = getGeminiModel();
      const candidateModels =
        primaryModel === "gemini-2.5-flash"
          ? [primaryModel]
          : [primaryModel, "gemini-2.5-flash"];
      const apiKey = process.env.GEMINI_API_KEY!;
      const parts: Array<Record<string, unknown>> = [
        { text: `${EXTRACTION_SYSTEM_PROMPT}\n\n${userPrompt}` },
      ];

      if (isImage || isPdf) {
        parts.push({
          inline_data: {
            mime_type: input.mimeType,
            data: input.buffer.toString("base64"),
          },
        });
      }

      let json: Record<string, unknown> | null = null;
      let usedModel = primaryModel;
      let lastErr = "";

      for (const modelName of candidateModels) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig: {
                temperature: 0.1,
                responseMimeType: "application/json",
              },
            }),
          }
        );

        if (res.ok) {
          usedModel = modelName;
          json = await res.json();
          break;
        }
        lastErr = `Gemini API ${res.status}: ${(await res.text()).slice(0, 300)}`;
      }

      if (!json) {
        throw new Error(lastErr || "Gemini extraction failed");
      }

      const candidates = json.candidates as
        | Array<{ content?: { parts?: Array<{ text?: string }> } }>
        | undefined;
      const textOut = candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
      const parsedRaw = parseJsonObject(textOut);
      const validated = extractedInvoiceSchema.parse(parsedRaw) as ExtractedInvoiceData;

      const usageMeta = json.usageMetadata as
        | {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
          }
        | undefined;

      return {
        data: ensureDetailedItemSummary(validated),
        usage: {
          promptTokens: usageMeta?.promptTokenCount ?? 0,
          completionTokens: usageMeta?.candidatesTokenCount ?? 0,
          totalTokens: usageMeta?.totalTokenCount ?? 0,
          provider: "gemini",
          model: usedModel,
        },
      };
    }

    // OpenAI multimodal extraction
    const model = getOpenAiModel();
    const apiKey = process.env.OPENAI_API_KEY!;
    const content: Array<Record<string, unknown>> = [
      { type: "text", text: userPrompt },
    ];

    if (isImage) {
      content.push({
        type: "image_url",
        image_url: {
          url: `data:${input.mimeType};base64,${input.buffer.toString("base64")}`,
          detail: "high",
        },
      });
    }

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
          { role: "user", content },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI API ${res.status}: ${errText.slice(0, 300)}`);
    }

    const json = await res.json();
    const textOut = json?.choices?.[0]?.message?.content ?? "{}";
    const parsedRaw = parseJsonObject(textOut);
    const validated = extractedInvoiceSchema.parse(parsedRaw);

    return {
      data: ensureDetailedItemSummary(validated as ExtractedInvoiceData),
      usage: {
        promptTokens: json?.usage?.prompt_tokens ?? 0,
        completionTokens: json?.usage?.completion_tokens ?? 0,
        totalTokens: json?.usage?.total_tokens ?? 0,
        provider: "openai",
        model,
      },
    };
  } catch (err) {
    console.error("[extractInvoiceStructured] Primary LLM failed, trying Groq fallback:", err);
    if (input.extractedText.trim().length > 20) {
      const groqRes = await tryGroqTextExtraction(userPrompt);
      if (groqRes) return groqRes;
    }
    const fb = heuristicFallbackExtract(input.extractedText, input.filename);
    return { ...fb, data: ensureDetailedItemSummary(fb.data) };
  }
}
