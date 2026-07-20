// Smoke test: spawn the DevSignal MCP server over stdio (as a real MCP client would),
// list its tools, and call verify_companies end to end. Proves client -> stdio -> server
// -> /api/mcp engine -> back. Needs the DevSignal app running + DEVSIGNAL_URL/MCP_API_KEY.
//
//   DEVSIGNAL_URL=http://localhost:3000 MCP_API_KEY=... node smoke.js

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["index.js"],
  env: { ...process.env },
});

const client = new Client({ name: "smoke", version: "0.0.0" }, { capabilities: {} });
await client.connect(transport);

const { tools } = await client.listTools();
console.log("tools:", tools.map((t) => t.name).join(", "));

const res = await client.callTool({
  name: "verify_companies",
  arguments: {
    companies: ["Georgia Tech", "Coinbase", "lodash"],
    product: "olake data replication into Apache Iceberg",
    icp: "data-intensive companies moving operational data into a lakehouse",
  },
});
console.log("verify_companies ->", res.isError ? "(error)" : "ok");
console.log(res.content?.[0]?.text);

await client.close();
process.exit(0);
