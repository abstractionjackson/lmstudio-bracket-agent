import { BRACKET_API_KEY, BRACKET_ENDPOINT, SUBMIT_ENDPOINT, getSampleBracket } from "./config.js";
import { buildBracketPicks, summarizePicks, type Strategy } from "./bracket.js";
import { renderMermaidBracket } from "./mermaid.js";
import { validateApiPicks, type ApiPicks } from "./picks.js";
import { createRng } from "./rng.js";
import { createBracketId, loadArtifact, saveArtifacts, type BracketArtifact } from "./storage.js";

export interface GenerateParams {
  strategy: Strategy;
  source: "live" | "sample";
  seed?: number;
}

export interface GenerateResult {
  artifact: BracketArtifact;
  picks: ApiPicks;
  mermaid: string;
  report: string;
  summary: ReturnType<typeof summarizePicks>;
}

type SanitizedSubmissionPayload = Record<string, unknown> | null;
export interface SubmissionResult {
  payload: SanitizedSubmissionPayload;
  sourcePath: string;
  manifest?: BracketArtifact;
}

const fetchLiveBracket = async (): Promise<Record<string, any>> => {
  const response = await fetch(BRACKET_ENDPOINT);
  if (!response.ok) {
    throw new Error(`Unable to retrieve live bracket (status ${response.status}).`);
  }
  return response.json();
};

const loadBracket = async (source: "live" | "sample") =>
  source === "sample" ? getSampleBracket() : fetchLiveBracket();

const sanitizeForOutput = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeForOutput(entry));
  }
  if (!value || typeof value !== "object") return value;
  const redacted: Record<string, unknown> = {};
  for (const [key, nestedValue] of Object.entries(value as Record<string, unknown>)) {
    if (/key|token|secret|password/i.test(key)) continue;
    redacted[key] = sanitizeForOutput(nestedValue);
  }
  return redacted;
};

const sanitizeSubmissionPayload = (payload: unknown): SanitizedSubmissionPayload => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  return sanitizeForOutput(payload) as Record<string, unknown>;
};

const buildProcessReport = (input: {
  artifactId: string;
  strategy: Strategy;
  source: "live" | "sample";
  seed?: number;
  summary: ReturnType<typeof summarizePicks>;
  diagnostics: { llmConsulted: number; llmOverrides: number; llmFallbacks: number; notes: string[] };
}) => {
  const lines = [
    `# Bracket ${input.artifactId}`,
    "",
    "## Process",
    `- Strategy: ${input.strategy}`,
    `- Source: ${input.source}`,
    `- Seed: ${input.seed ?? "not set"}`,
  ];
  if (input.strategy === "seed_order") {
    lines.push("- LLM usage: none. Winners follow NCAA seeds, then record, then alphabetical order.");
  } else if (input.strategy === "balanced") {
    lines.push(
      `- LLM usage: consulted on ${input.diagnostics.llmConsulted} matchups; overrides applied on ${input.diagnostics.llmOverrides}; fallbacks to seeded baseline on ${input.diagnostics.llmFallbacks}.`
    );
  } else {
    lines.push("- LLM usage: none. Winners are chosen randomly for each matchup.");
  }
  lines.push("", "## Outcome", `- Final Four: ${JSON.stringify(input.summary.final_four)}`, `- Champion: ${input.summary.champion}`);
  if (input.diagnostics.notes.length) {
    lines.push("", "## LLM override notes", ...input.diagnostics.notes.slice(0, 12).map((note) => `- ${note}`));
  }
  return lines.join("\n");
};

export const generateAndPersistBracket = async (params: GenerateParams): Promise<GenerateResult> => {
  const bracket = await loadBracket(params.source);
  const rng = createRng(params.seed);
  const { picks: apiPicks, diagnostics } = await buildBracketPicks(bracket, params.strategy, rng);
  validateApiPicks(apiPicks);
  const summary = summarizePicks(apiPicks);
  const mermaid = renderMermaidBracket(bracket, apiPicks);
  const bracketId = createBracketId(params.strategy);
  const report = buildProcessReport({
    artifactId: bracketId,
    strategy: params.strategy,
    source: params.source,
    seed: params.seed,
    summary,
    diagnostics,
  });
  const artifact = saveArtifacts({
    bracketId,
    strategy: params.strategy,
    source: params.source,
    picks: apiPicks,
    mermaid,
    report,
  });
  return { artifact, picks: apiPicks, mermaid, report, summary };
};

export const submitSavedBracket = async (input: { bracketId?: string; bracketPath?: string }) => {
  const apiKey = BRACKET_API_KEY;
  if (!apiKey) {
    throw new Error("API key missing from the MCP server environment. Set BRACKET_API_KEY in LM Studio mcp.json.");
  }
  const loaded = loadArtifact(input);
  validateApiPicks(loaded.picks);
  const response = await fetch(SUBMIT_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({ picks: loaded.picks }),
  });
  const payload = await response.json().catch(() => null);
  const sanitizedPayload = sanitizeSubmissionPayload(payload);
  if (!response.ok) {
    const upstreamMessage =
      sanitizedPayload && typeof sanitizedPayload.message === "string" ? sanitizedPayload.message : "Request rejected by BracketMadness.";
    throw new Error(`Submission failed with status ${response.status}: ${upstreamMessage}`);
  }
  return { payload: sanitizedPayload, sourcePath: loaded.sourcePath, manifest: loaded.manifest } satisfies SubmissionResult;
};
