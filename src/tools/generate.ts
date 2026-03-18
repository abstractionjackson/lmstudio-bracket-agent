import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TextContent } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { generateAndPersistBracket } from "../service.js";
import type { Strategy } from "../bracket.js";
import type { ApiPicks } from "../picks.js";

export const name = "generate_bracket";

const schema = z.object({
  strategy: z.enum(["seed_order", "balanced", "chaos"]).default("seed_order"),
  source: z.enum(["live", "sample"]).default("live"),
  seed: z.number().int().min(-2147483648).max(2147483647).optional(),
});

export type GenerateToolParams = z.infer<typeof schema>;

type Result = {
  content: TextContent[];
  isError: boolean;
  metadata?: {
    bracketId: string;
    artifactPaths: { json: string; mermaid: string; report: string };
    strategy: Strategy;
    source: "live" | "sample";
    picks: ApiPicks;
  };
};

export const executeGenerate = async (params: GenerateToolParams): Promise<Result> => {
  const response: Result = { content: [], isError: false };
  try {
    const result = await generateAndPersistBracket(params);
    response.metadata = {
      bracketId: result.artifact.bracketId,
      artifactPaths: {
        json: result.artifact.bracketJsonPath,
        mermaid: result.artifact.mermaidPath,
        report: result.artifact.reportPath,
      },
      strategy: params.strategy,
      source: params.source,
      picks: result.picks,
    };
    response.content.push({
      type: "text",
      text: [
        `Generated bracket \`${result.artifact.bracketId}\`.`,
        `JSON: \`${result.artifact.bracketJsonPath}\``,
        `Mermaid: \`${result.artifact.mermaidPath}\``,
        `Report: \`${result.artifact.reportPath}\``,
      ].join("\n"),
    });
    response.content.push({ type: "text", text: result.report });
    response.content.push({
      type: "text",
      text: ["```mermaid", result.mermaid, "```"].join("\n"),
    });
    response.content.push({
      type: "text",
      text: `Picks JSON:\n${JSON.stringify({ picks: result.picks }, null, 2)}`,
    });
  } catch (error) {
    response.isError = true;
    response.content.push({ type: "text", text: `Failed to generate bracket: ${(error as Error).message}` });
  }
  return response;
};

export const registerGenerateTool = (server: McpServer) => {
  server.registerTool(
    name,
    {
      title: "Generate Bracket",
      description:
        "Generate a BracketMadness bracket using seed_order, balanced, or chaos; persist API-compatible JSON, Mermaid, and markdown artifacts to disk; and return the bracket ID and artifact paths.",
      inputSchema: schema.shape,
    },
    executeGenerate
  );
};
