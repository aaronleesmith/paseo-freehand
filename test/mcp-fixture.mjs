import { createInterface } from "node:readline";

export function mcpResult(method, label) {
  if (method === "initialize") return { protocolVersion: "2025-03-26", capabilities: { tools: {} } };
  if (method === "tools/call") return { content: [{ type: "text", text: label }] };
  throw new Error(`Unexpected MCP request: ${method}`);
}

if (process.argv[2] === "stdio") {
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method } = JSON.parse(line);
    if (id === undefined) continue;
    const result = mcpResult(method, process.env.TEST_MCP_LABEL);
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
  }
}
