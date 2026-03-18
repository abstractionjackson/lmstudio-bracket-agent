import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TextContent } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { submitSavedBracket } from "../service.js";

export const name = "submit_bracket";

const schema = z.object({
  bracket_id: z.string().optional().describe("Saved bracket ID returned by generate_bracket; defaults to latest"),
  bracket_path: z.string().optional().describe("Absolute path to a saved JSON bracket artifact inside BRACKET_OUTPUT_DIR"),
});

export type SubmitToolParams = z.infer<typeof schema>;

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

export const executeSubmit = async (params: SubmitToolParams): Promise<Result> => {
  const response: Result = { content: [], isError: false };
  try {
    const result = await submitSavedBracket({
      bracketId: params.bracket_id,
      bracketPath: params.bracket_path,
    });
    response.content.push({
      type: "text",
      text: [`Submitted bracket from \`${result.sourcePath}\`.`, formatSubmissionSummary(result.payload)].join("\n"),
    });
  } catch (error) {
    response.isError = true;
    response.content.push({ type: "text", text: `Failed to submit bracket: ${(error as Error).message}` });
  }
  return response;
};

export const registerSubmitTool = (server: McpServer) => {
  server.registerTool(
    name,
    {
      title: "Submit Saved Bracket",
      description:
        "Submit an existing saved bracket artifact to BracketMadness using BRACKET_API_KEY from the MCP server environment. Identify the bracket by bracket_id or bracket_path.",
      inputSchema: schema.shape,
    },
    executeSubmit
  );
};
