import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TextContent } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { generateAndPersistBracket, submitSavedBracket } from "../service.js";

export const name = "one_and_done";

const schema = z.object({
  strategy: z.enum(["seed_order", "balanced", "chaos"]).default("seed_order"),
  source: z.enum(["live", "sample"]).default("live"),
  seed: z.number().int().min(-2147483648).max(2147483647).optional(),
});

export type OneAndDoneParams = z.infer<typeof schema>;

type Result = { content: TextContent[]; isError: boolean };

const formatSubmissionSummary = (payload: Record<string, unknown> | null): string => {
  if (!payload) return "Submission succeeded.";
  const lines = ["Submission succeeded."];
  if (typeof payload.message === "string") lines.push(payload.message);
  if (typeof payload.bracket_id === "string") lines.push(`Bracket ID: ${payload.bracket_id}`);
  if (typeof payload.view_url === "string") lines.push(`View URL: ${payload.view_url}`);
  if (typeof payload.champion_pick === "string") lines.push(`Champion: ${payload.champion_pick}`);
  if (typeof payload.total_picks === "number") lines.push(`Total picks: ${payload.total_picks}`);
  return lines.join("\n");
};

export const executeOneAndDone = async (params: OneAndDoneParams): Promise<Result> => {
  const response: Result = { content: [], isError: false };
  try {
    const generated = await generateAndPersistBracket(params);
    const submitted = await submitSavedBracket({ bracketId: generated.artifact.bracketId });
    response.content.push({
      type: "text",
      text: [
        `Generated and submitted bracket \`${generated.artifact.bracketId}\`.`,
        `JSON: \`${generated.artifact.bracketJsonPath}\``,
        `Mermaid: \`${generated.artifact.mermaidPath}\``,
        `Report: \`${generated.artifact.reportPath}\``,
      ].join("\n"),
    });
    response.content.push({ type: "text", text: generated.report });
    response.content.push({ type: "text", text: ["```mermaid", generated.mermaid, "```"].join("\n") });
    response.content.push({ type: "text", text: formatSubmissionSummary(submitted.payload) });
  } catch (error) {
    response.isError = true;
    response.content.push({ type: "text", text: `One and done failed: ${(error as Error).message}` });
  }
  return response;
};

export const registerOneAndDoneTool = (server: McpServer) => {
  server.registerTool(
    name,
    {
      title: "One and Done",
      description:
        "Generate a bracket, persist API-compatible JSON plus Mermaid and markdown artifacts, and immediately submit that saved bracket to BracketMadness.",
      inputSchema: schema.shape,
    },
    executeOneAndDone
  );
};
