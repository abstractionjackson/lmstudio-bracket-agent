import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SAMPLE_BRACKET_PATH = fileURLToPath(new URL("../sample-bracket.json", import.meta.url));
const SAMPLE_BRACKET = JSON.parse(readFileSync(SAMPLE_BRACKET_PATH, "utf-8"));

export const BRACKET_ENDPOINT =
  process.env.BRACKET_ENDPOINT ?? "https://www.bracketmadness.ai/api/bracket";
export const SUBMIT_ENDPOINT =
  process.env.SUBMIT_ENDPOINT ?? "https://www.bracketmadness.ai/api/submit-bracket";
export const BRACKET_API_KEY = process.env.BRACKET_API_KEY ?? "";
export const LM_STUDIO_CHAT_URL =
  process.env.LM_STUDIO_CHAT_URL ?? "http://127.0.0.1:1234/api/v1/chat";
export const LM_STUDIO_MODEL = process.env.LM_STUDIO_MODEL ?? "qwen/qwen3.5-9b";
export const LM_STUDIO_TIMEOUT_MS = Number(process.env.LM_STUDIO_TIMEOUT_MS ?? 4000);
export const BALANCED_TOTAL_BUDGET_MS = Number(process.env.BALANCED_TOTAL_BUDGET_MS ?? 15000);
export const BRACKET_OUTPUT_DIR = resolve(process.env.BRACKET_OUTPUT_DIR ?? "./output");
export const MCP_SERVER_NAME = process.env.BRACKET_MCP_NAME ?? "lmstudio-bracket-agent";

mkdirSync(BRACKET_OUTPUT_DIR, { recursive: true });

export const SERVER_INSTRUCTIONS = [
  "Use this MCP server to generate NCAA tournament brackets for BracketMadness.",
  "The generate_bracket tool persists API-compatible JSON, Mermaid, and markdown artifacts to disk.",
  "The submit_bracket tool submits a saved bracket artifact using BRACKET_API_KEY from the MCP server environment.",
  "The one_and_done tool generates, persists, charts, and submits a bracket in one step.",
].join(" ");

export const getSampleBracket = (): Record<string, any> =>
  JSON.parse(JSON.stringify(SAMPLE_BRACKET));
