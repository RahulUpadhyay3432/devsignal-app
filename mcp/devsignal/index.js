#!/usr/bin/env node
// DevSignal MCP server — verifiable buyer intelligence your agent can trust.
//
// Agents are great at generating GTM work and bad at being right: they will happily tell
// you "Georgia Tech is a hot prospect" with a fabricated funding round. DevSignal is the
// layer that is actually right, and proves it. This server exposes that engine as tools
// any Claude / Cursor / agent can call: verify a scraped list, qualify fit on real need,
// detect a dated signal, find buyers, read a repo. Every result carries its receipts.
//
// Thin client by design: the engine + the provider API keys stay server-side behind the
// /api/mcp/* endpoints. This process holds only your DEVSIGNAL_URL + MCP_API_KEY and
// forwards calls. Plain Node 18+ (global fetch), low-level MCP SDK (no extra deps).

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const DEVSIGNAL_URL = (process.env.DEVSIGNAL_URL || "http://localhost:3000").replace(/\/$/, "");
const MCP_API_KEY = process.env.MCP_API_KEY || "";

// ── Tool definitions (name, description, JSON-Schema input, target endpoint) ──────
const TOOLS = [
  {
    name: "verify_companies",
    description:
      "Filter a list of company names down to real, fitting B2B prospects. Drops universities, open-source projects, people, and generic words, and (with require_fit) wrong-market companies. Each verdict has a reason. Call this on any scraped/agent-generated company list so you never surface a non-buyer.",
    endpoint: "/api/mcp/verify",
    inputSchema: {
      type: "object",
      properties: {
        companies: { type: "array", items: { type: "string" }, description: "1-40 company names to verify." },
        product: { type: "string", description: "Your product, one line (sharpens the fit judgement)." },
        icp: { type: "string", description: "Who your ideal customer is, one line." },
        requireFit: { type: "boolean", description: "Also reject real companies that do not fit the ICP. Default false." },
      },
      required: ["companies"],
    },
  },
  {
    name: "qualify_fit",
    description:
      "Grade whether ONE company actually NEEDS your product (strong/weak/none), from free public evidence, with cited reasons. This judges real need, not just engagement. Use it before spending effort on a prospect.",
    endpoint: "/api/mcp/qualify-fit",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string", description: "The company to grade." },
        product: { type: "string", description: "Your product name." },
        description: { type: "string", description: "What your product does (the need it serves)." },
        category: { type: "string", description: "Your product category." },
        customers: { type: "array", items: { type: "string" }, description: "Names of customers you already won (anchors the fit definition)." },
        competitors: { type: "array", items: { type: "string" }, description: "Competitor names." },
      },
      required: ["company"],
    },
  },
  {
    name: "detect_signal",
    description:
      "Find the ONE real, dated, source-linked timing signal for a company (funding, hiring, launch, or engineering), or return found:false honestly. Never invents a date or a 'just raised'. Use it to time outreach.",
    endpoint: "/api/mcp/detect-signal",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string", description: "The company to check." },
        product: { type: "string", description: "Your product (focuses the signal search)." },
      },
      required: ["company"],
    },
  },
  {
    name: "find_buyers",
    description:
      "Discover, verify, and fit-grade real buyer accounts for your product from public signals (repo engagers, competitor-OSS adopters, ICP-fit lookalikes, hiring). Returns only verified companies, each with a fit band and reasons. Junk already removed.",
    endpoint: "/api/mcp/find-buyers",
    inputSchema: {
      type: "object",
      properties: {
        repo: { type: "string", description: "Your GitHub repo (owner/name) - the strongest source." },
        product: { type: "string", description: "Your product, one line." },
        description: { type: "string", description: "What your product does." },
        keywords: { type: "array", items: { type: "string" }, description: "ICP keywords." },
        customers: { type: "array", items: { type: "string" }, description: "Customers you already won." },
        competitorRepos: { type: "array", items: { type: "string" }, description: "Competitor repos (owner/name) to scan for adopters." },
      },
      required: [],
    },
  },
  {
    name: "read_repo",
    description:
      "Read a GitHub repo's public GTM signal: the real companies behind its stars (resolved, not handles), its category, an honest diagnosis, and a first move. See what a repo's dashboard cannot show you.",
    endpoint: "/api/mcp/read-repo",
    inputSchema: {
      type: "object",
      properties: { repo: { type: "string", description: "owner/name or a GitHub URL." } },
      required: ["repo"],
    },
  },
  {
    name: "conversion_likelihood",
    description:
      "How likely an account like this is to CONVERT, learned from real won/lost outcomes pooled across DevSignal customers (data no public source has). Pass the shape you already got from qualify_fit + find_buyers. Always returns the sample size and what it matched on; on thin data it says so and gives a labelled heuristic, never a fabricated rate.",
    endpoint: "/api/mcp/conversion-likelihood",
    inputSchema: {
      type: "object",
      properties: {
        fitBand: { type: "string", description: "strong | weak | none (from qualify_fit)." },
        signals: { type: "array", items: { type: "string" }, description: "The signals the account carries: engagement, hiring, competitor, trigger, fit." },
        conviction: { type: "number", description: "0-100 conviction/why-now score, if you have it." },
        segment: { type: "string", description: "Your product category (makes the prediction segment-aware)." },
      },
      required: [],
    },
  },
];

const ENDPOINT = Object.fromEntries(TOOLS.map((t) => [t.name, t.endpoint]));

const server = new Server({ name: "devsignal", version: "0.1.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const endpoint = ENDPOINT[req.params.name];
  if (!endpoint) {
    return { content: [{ type: "text", text: `Unknown tool: ${req.params.name}` }], isError: true };
  }
  if (!MCP_API_KEY) {
    return { content: [{ type: "text", text: "MCP_API_KEY is not set. Set it (and DEVSIGNAL_URL) in the server env." }], isError: true };
  }
  try {
    const res = await fetch(`${DEVSIGNAL_URL}${endpoint}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${MCP_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(req.params.arguments ?? {}),
    });
    const text = await res.text();
    // Return the engine's JSON verbatim (it already carries the receipts: reasons, dates,
    // sources). Mark isError on a non-2xx so the agent knows it failed honestly.
    return { content: [{ type: "text", text }], isError: !res.ok };
  } catch (e) {
    return { content: [{ type: "text", text: `Request to DevSignal failed: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
// stderr only — stdout is the MCP transport.
console.error(`DevSignal MCP server ready -> ${DEVSIGNAL_URL} (${TOOLS.length} tools)`);
