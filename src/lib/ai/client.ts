export type AiProvider = "gemini" | "openai";

export function getActiveAiProvider(): AiProvider | null {
  const preferred = (process.env.AI_PROVIDER || "").toLowerCase().trim();
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY);

  if (preferred === "openai" && hasOpenAi) return "openai";
  if (preferred === "gemini" && hasGemini) return "gemini";
  if (hasGemini) return "gemini";
  if (hasOpenAi) return "openai";
  return null;
}

export function getGeminiModel(): string {
  const configured = (process.env.GEMINI_MODEL || "").trim();
  if (
    !configured ||
    configured === "gemini-2.0-flash" ||
    configured === "gemini-3.8-flash"
  ) {
    return "gemini-2.5-flash";
  }
  return configured;
}

export function getOpenAiModel(): string {
  return process.env.OPENAI_MODEL || "gpt-4o-mini";
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  provider: AiProvider | "heuristic";
  model: string;
}
