# DevSignal MCP server

**Verifiable buyer intelligence your agent can trust.** Fit-graded on real need, every claim
cited and dated, the junk rejected.

Agents are great at *generating* GTM work and bad at being *right* — they will happily tell you
"Georgia Tech is a hot prospect" with a fabricated funding round. DevSignal is the layer that is
actually right, and proves it. This MCP server exposes that engine as tools your agent calls.

## The tools

| Tool | What it does |
| --- | --- |
| **`verify_companies`** | Filter a scraped/agent-generated company list down to real, fitting B2B prospects. Drops universities, OSS projects, people, generic words; with `requireFit`, wrong-market companies too. Each verdict has a reason. |
| **`qualify_fit`** | Grade whether ONE company actually NEEDS your product (strong/weak/none) from free public evidence, with cited reasons. Judges real need, not just engagement. |
| **`detect_signal`** | The ONE real, dated, source-linked timing signal for a company (funding/hiring/launch/engineering), or an honest "none". Never invents a date. |
| **`find_buyers`** | Discover, verify, and fit-grade real buyer accounts from public signals (repo engagers, competitor-OSS adopters, ICP-fit lookalikes, hiring). Junk already removed. |
| **`read_repo`** | The real companies behind a repo's stars (resolved, not handles), its category, an honest diagnosis, and a first move. |
| **`conversion_likelihood`** | How likely an account of this shape is to convert, learned from real won/lost outcomes pooled across DevSignal customers. Always returns the sample size; thin data gives a labelled heuristic, never a fabricated rate. |

Every result carries its receipts (reasons, dates, sources) so your agent can show its work, and
degrades to an honest "unknown"/empty rather than fabricating.

## How it works

Thin client by design. The engine and the provider API keys (GitHub, Serper, Gemini/Groq) stay
server-side behind DevSignal's `/api/mcp/*` endpoints. This process holds only your `DEVSIGNAL_URL`
and `MCP_API_KEY` and forwards calls. So you install a tiny client, not the engine.

```
your agent (Claude / Cursor)  ──stdio──►  devsignal-mcp  ──HTTPS + MCP_API_KEY──►  DevSignal engine
```

## Setup

1. On your DevSignal app, set `MCP_API_KEY` to a long random value (Vercel env or `.env.local`).
2. Install deps here: `npm install`.
3. Point this server at your app:

```bash
export DEVSIGNAL_URL="https://your-devsignal.vercel.app"   # or http://localhost:3000
export MCP_API_KEY="<the same value you set on the app>"
```

4. Smoke-test end to end (app must be running):

```bash
npm run smoke   # lists tools + runs verify_companies(["Georgia Tech","Coinbase","lodash"])
```

## Register it with an agent

**Claude Code / Claude Desktop / Cursor** — add to the MCP config (see `.mcp.json.example`):

```json
{
  "mcpServers": {
    "devsignal": {
      "command": "node",
      "args": ["/absolute/path/to/mcp/devsignal/index.js"],
      "env": {
        "DEVSIGNAL_URL": "https://your-devsignal.vercel.app",
        "MCP_API_KEY": "your-key"
      }
    }
  }
}
```

Then ask your agent things like: *"verify these 50 companies I scraped and drop the ones that
aren't real buyers"*, *"does Nubank actually need olake?"*, *"what's the timing signal on Vercel?"*

## Note

`find_buyers` and `read_repo` run the full pipeline and can take 30-120s. `verify_companies`,
`qualify_fit`, and `detect_signal` are fast. Reading Twitter/Reddit/LinkedIn is a separate concern
(see `worker/agent-reach-bridge`); this server is the verification + buyer-intelligence engine.
