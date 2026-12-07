import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method } = JSON.parse(line);
  if (id === undefined) continue;

  let result;
  if (method === "initialize") {
    result = { protocolVersion: 1, agentCapabilities: { loadSession: true } };
  } else if (method === "session/new") {
    appendFileSync(process.env.FREEHAND_TEST_SESSIONS, "native-session\n");
    result = { sessionId: "native-session" };
  }

  const response = result
    ? { jsonrpc: "2.0", id, result }
    : { jsonrpc: "2.0", id, error: { code: -32601, message: `Unexpected ${method}` } };
  process.stdout.write(`${JSON.stringify(response)}\n`);
}
