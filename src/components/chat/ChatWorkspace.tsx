"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Send,
  Sparkles,
  FileText,
  Database,
  Loader2,
  CalendarSearch,
} from "lucide-react";
import { useArtifactViewer } from "@/components/layout/ArtifactContext";
import { formatCurrency, formatShortDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ChatMessage, Invoice } from "@/types/database";

interface ChatWorkspaceProps {
  initialSessionId: string | null;
  initialMessages: ChatMessage[];
  initialInvoices: Partial<Invoice>[];
}

const SUGGESTED_PROMPTS = [
  "Find all my Food invoices from last week",
  "How much did I spend on Stationery this month?",
  "Pull up my highest invoice from last month",
  "Summarize my total spend by category",
];

/**
 * Renders assistant text with inline clickable citation pills for
 * [[invoice:UUID|Vendor|Date|Amount]] tokens.
 */
function MessageContent({
  content,
  invoiceLookup,
  onOpenInvoice,
}: {
  content: string;
  invoiceLookup: Map<string, Partial<Invoice>>;
  onOpenInvoice: (id: string, meta?: Partial<Invoice>) => void;
}) {
  const tokenRegex = /\[\[invoice:([^|\]]+)\|([^|\]]+)\|([^|\]]+)\|([^\]]+)\]\]/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <span key={`txt-${lastIndex}`}>
          {content.slice(lastIndex, match.index)}
        </span>
      );
    }

    const [, id, vendor, date, amount] = match;
    const meta = invoiceLookup.get(id) ?? {
      id,
      vendor_name: vendor,
      invoice_date: date,
    };

    parts.push(
      <button
        key={`cit-${id}-${match.index}`}
        type="button"
        onClick={() => onOpenInvoice(id, meta)}
        className="mx-0.5 inline-flex items-center gap-1.5 rounded-full border border-[#F0D1C5] bg-[#FFF1E7] px-2.5 py-0.5 text-xs font-medium text-[#993B08] transition-colors hover:bg-[#F5E0D7] cursor-pointer align-baseline"
      >
        <FileText className="h-3 w-3 shrink-0" />
        <span>{vendor}</span>
        <span className="text-[#8C6A5D]">•</span>
        <span className="font-mono-num text-[11px]">{date}</span>
        <span className="font-mono-num font-semibold">{amount}</span>
      </button>
    );

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < content.length) {
    parts.push(<span key={`txt-end`}>{content.slice(lastIndex)}</span>);
  }

  return <div className="whitespace-pre-wrap leading-relaxed">{parts}</div>;
}

export function ChatWorkspace({
  initialSessionId,
  initialMessages,
  initialInvoices,
}: ChatWorkspaceProps) {
  const router = useRouter();
  const { openArtifact } = useArtifactViewer();
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const [sessionId, setSessionId] = useState<string | null>(initialSessionId);
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [invoiceMap, setInvoiceMap] = useState<Map<string, Partial<Invoice>>>(
    () => new Map(initialInvoices.map((inv) => [inv.id!, inv]))
  );
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setInput("");
    setSending(true);

    const optimisticUserMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      session_id: sessionId || "pending",
      user_id: "",
      role: "user",
      content: trimmed,
      invoice_ids: [],
      tool_calls: [],
      tokens_used: 0,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, message: trimmed }),
      });
      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || "Failed to query invoices.");
        setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
        return;
      }

      if (Array.isArray(data.invoices)) {
        setInvoiceMap((prev) => {
          const next = new Map(prev);
          for (const inv of data.invoices as Partial<Invoice>[]) {
            if (inv.id) next.set(inv.id, inv);
          }
          return next;
        });
      }

      if (data.message) {
        setMessages((prev) => [...prev, data.message as ChatMessage]);
      }

      if (!sessionId && data.sessionId) {
        setSessionId(data.sessionId);
        router.replace(`/chat/${data.sessionId}`);
        router.refresh();
      }
    } catch {
      toast.error("Network error while querying AI assistant.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto flex h-screen w-full max-w-4xl flex-col px-4 pt-6 pb-4">
      {/* Header */}
      <header className="mb-4 flex items-center justify-between border-b border-[#E1E4E8] pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FFF1E7] text-[#B54708]">
            <CalendarSearch className="h-4 w-4" />
          </div>
          <div>
            <h1 className="font-display text-base font-semibold text-[#19212D]">
              AI Invoice Finder
            </h1>
            <p className="text-[11px] text-[#596270]">
              Tool-augmented date, category &amp; semantic search across your
              archived PDFs
            </p>
          </div>
        </div>
      </header>

      {/* Messages Canvas */}
      <div className="flex-1 space-y-5 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-10 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-[#E1E4E8] bg-white text-[#B54708] shadow-2xs">
              <Sparkles className="h-5 w-5" />
            </div>
            <h2 className="font-display text-xl font-semibold text-[#19212D]">
              Ask anything about your invoices
            </h2>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#596270]">
              Folio executes exact SQL date-range queries, category
              aggregations, and pgvector semantic search—and cites clickable PDF
              artifacts.
            </p>
            <div className="mt-6 grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="rounded-xl border border-[#E1E4E8] bg-white px-4 py-3 text-left text-xs font-medium text-[#19212D] transition-all hover:border-[#B54708]/60 hover:bg-[#FFF1E7]/40 cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            const citedIds = Array.isArray(msg.invoice_ids)
              ? msg.invoice_ids
              : [];
            const tools = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  isUser ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                    isUser
                      ? "bg-[#19212D] text-[#FFFFFF]"
                      : "border border-[#E1E4E8] bg-white text-[#19212D] shadow-2xs"
                  }`}
                >
                  {/* Tool Call Transparency Pills */}
                  {!isUser && tools.length > 0 && (
                    <div className="mb-2.5 flex flex-wrap gap-1.5 border-b border-[#F0EFEA] pb-2">
                      {tools.map((t, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 rounded-md bg-[#F7F8FA] px-2 py-0.5 font-mono-num text-[10px] text-[#495567]"
                        >
                          <Database className="h-2.5 w-2.5 text-[#B54708]" />
                          {t.tool}
                          {t.result_count !== undefined &&
                            ` (${t.result_count})`}
                        </span>
                      ))}
                    </div>
                  )}

                  <MessageContent
                    content={msg.content}
                    invoiceLookup={invoiceMap}
                    onOpenInvoice={openArtifact}
                  />

                  {/* Clickable Citation Cards Footer */}
                  {!isUser && citedIds.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-[#F0EFEA] pt-2.5">
                      {citedIds.slice(0, 6).map((id) => {
                        const meta = invoiceMap.get(id);
                        if (!meta) return null;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => openArtifact(id, meta)}
                            className="flex items-center gap-2 rounded-xl border border-[#E1E4E8] bg-[#FFFFFF] px-3 py-1.5 text-left text-xs transition-all hover:border-[#B54708] hover:bg-[#FFF1E7]/60 cursor-pointer"
                          >
                            <FileText className="h-3.5 w-3.5 shrink-0 text-[#B54708]" />
                            <div>
                              <p className="font-medium text-[#19212D]">
                                {meta.vendor_name}
                              </p>
                              <p className="font-mono-num text-[10px] text-[#596270]">
                                {formatShortDate(meta.invoice_date)} •{" "}
                                {formatCurrency(
                                  Number(meta.total_amount || 0),
                                  meta.currency || "INR"
                                )}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex items-center gap-2 text-xs text-[#596270]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B54708]" />
            Querying your invoice vault...
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="mt-3 rounded-2xl border border-[#E1E4E8] bg-white p-2.5 shadow-sm focus-within:border-[#B54708]"
      >
        <div className="flex items-end gap-2">
          <Textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder="Ask: 'Find all my Food invoices from last week' or 'How much did I spend on Stationery in Nov?'..."
            className="min-h-[44px] resize-none border-0 bg-transparent p-1.5 shadow-none focus-visible:ring-0"
          />
          <Button
            type="submit"
            size="icon"
            disabled={sending || !input.trim()}
            className="shrink-0 rounded-xl"
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}
