#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import pkg from "../package.json" with { type: "json" };
import { MCP_SERVER_NAME, SERVER_INSTRUCTIONS } from "./config.js";
import { registerGenerateTool } from "./tools/generate.js";
import { registerSubmitTool } from "./tools/submit.js";
import { registerOneAndDoneTool } from "./tools/one-and-done.js";

async function main() {
  const server = new McpServer(
    {
      name: MCP_SERVER_NAME,
      title: "BracketMadness MCP Server",
      version: pkg.version,
    },
    {
      capabilities: {
        logging: {},
        tools: { listChanged: false },
      },
      instructions: SERVER_INSTRUCTIONS,
    }
  );

  registerGenerateTool(server);
  registerSubmitTool(server);
  registerOneAndDoneTool(server);

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("Failed to start MCP server:", error);
  process.exit(1);
});
