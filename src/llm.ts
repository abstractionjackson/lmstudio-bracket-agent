import { LM_STUDIO_CHAT_URL, LM_STUDIO_MODEL, LM_STUDIO_TIMEOUT_MS } from "./config.js";

export interface LlmDecision {
  roundName: string;
  gameId: string;
  selected_winner: string;
  should_change_seeded_pick?: boolean;
  reasoning?: string;
}

export interface LlmDecisionContext {
  roundName: string;
  gameId: string;
  teamA: string;
  teamB: string;
  baselineWinner: string;
  strategy: "balanced";
}

const fetchWithTimeout = async (url: string, init: RequestInit, timeoutMs: number) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
};

const extractText = async (response: Response): Promise<string> => {
  const raw = await response.text();
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw) as any;
    if (typeof parsed.output === "string") return parsed.output;
    if (typeof parsed.response === "string") return parsed.response;
    if (typeof parsed.content === "string") return parsed.content;
    if (Array.isArray(parsed.choices)) {
      const first = parsed.choices[0];
      if (typeof first?.message?.content === "string") return first.message.content;
      if (typeof first?.text === "string") return first.text;
    }
  } catch {
    return raw;
  }
  return raw;
};

const extractJson = (text: string): string | null => {
  const fenced = text.match(/```json\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1).trim();
  }
  return null;
};

const normalizeDecisionArray = (value: unknown): Partial<LlmDecision>[] => {
  if (Array.isArray(value)) return value as Partial<LlmDecision>[];
  if (value && typeof value === "object" && Array.isArray((value as any).decisions)) {
    return (value as any).decisions as Partial<LlmDecision>[];
  }
  return [];
};

export const requestBalancedDecisions = async (
  contexts: LlmDecisionContext[],
  timeoutMs = LM_STUDIO_TIMEOUT_MS
): Promise<Record<string, LlmDecision> | null> => {
  if (!contexts.length) return {};

  const systemPrompt = [
    "You are helping build a March Madness bracket.",
    "If web-search capability exists in your environment, use it to look for expert opinions, injury news, and upset indicators.",
    "If you cannot search, rely on your existing knowledge and the matchup details provided.",
    "Return only JSON in this shape: {\"decisions\":[{\"roundName\":\"round_1\",\"gameId\":\"S1\",\"selected_winner\":\"Team Name\",\"should_change_seeded_pick\":true,\"reasoning\":\"short reason\"}]}",
    "Each decision must preserve the provided roundName and gameId exactly.",
    "selected_winner must be exactly one of the two team names for that matchup.",
    "Keep reasoning concise.",
  ].join(" ");

  try {
    const response = await fetchWithTimeout(
      LM_STUDIO_CHAT_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: LM_STUDIO_MODEL,
          system_prompt: systemPrompt,
          input: JSON.stringify({ matchups: contexts }, null, 2),
        }),
      },
      timeoutMs
    );
    if (!response.ok) return null;
    const text = await extractText(response);
    const json = extractJson(text) ?? text;
    const parsed = JSON.parse(json) as unknown;
    const decisions = normalizeDecisionArray(parsed);
    const byId: Record<string, LlmDecision> = {};
    for (const item of decisions) {
      if (
        typeof item.roundName === "string" &&
        typeof item.gameId === "string" &&
        typeof item.selected_winner === "string"
      ) {
        byId[`${item.roundName}.${item.gameId}`] = {
          roundName: item.roundName,
          gameId: item.gameId,
          selected_winner: item.selected_winner,
          should_change_seeded_pick:
            typeof item.should_change_seeded_pick === "boolean" ? item.should_change_seeded_pick : undefined,
          reasoning: typeof item.reasoning === "string" ? item.reasoning : undefined,
        };
      }
    }
    return byId;
  } catch {
    return null;
  }
};
