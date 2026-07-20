<div align="center">

# DevSignal

### The verification and memory layer for agentic GTM

DevSignal finds the companies already engaging with your open-source developer tool, verifies which of them are real buyers, tells you the one move to make, and remembers what actually converted.

**[Live product →](https://devsignal-rho.vercel.app)**

![DevSignal landing](docs/screenshots/landing.png)

</div>

---

## The problem

Every go-to-market tool today competes on the same thing: surfacing and scoring signal. None of them close the loop on whether that signal is *real*.

An AI agent with web search and a data connector will happily tell you "Georgia Tech just raised a Series A, great prospect" (a university, no round) because language models hallucinate most on the obscure and private companies that GTM actually cares about. Scraped databases go stale the day the data is wrong. And every one of these tools is stateless, so nothing learns from what you won or lost.

DevSignal is built on the opposite bet: **be right, be honest, and remember.** Every claim is grounded in real public signal, dated, and cited, or it is honestly marked absent. Never fabricated.

## What it does

Paste a GitHub repository and DevSignal produces **the read**: who is actually behind your stars (resolved to real companies), how your package adoption is trending, which companies run your tool in their own stack, who is hiring in your space, what is being said about you, where your category is looking for you and coming up empty, and the single highest-leverage move this week.

![The read](docs/screenshots/the-read.png)

Sign in and it becomes a full GTM cockpit that tracks those accounts over time, remembers every change, and gets sharper each visit.

![The cockpit](docs/screenshots/cockpit.png)

### Core capabilities

- **The read** &mdash; a repo becomes a grounded go-to-market diagnosis in seconds. Public, no signup.
- **Import and verify** &mdash; paste a scraped list or a CRM export; DevSignal filters out what is not a real buyer (universities, OSS libraries, generic terms), grades genuine fit on real need, and shows the waste you would have avoided.
- **The GTM agent** &mdash; describe a job in plain words ("vet these 40 companies", "research Ramp"); it plans the exact verified checks, shows you the plan to confirm, then runs them and returns a receipted result. The model only plans; a deterministic engine of verified tools does the work.
- **The outcome loop** &mdash; mark an account won or lost and DevSignal learns which signal shapes convert, pooled anonymously across the whole user base. No public source and no stateless agent session has this.
- **Community pulse** &mdash; a public, honest community-health dashboard for any repo, built from real GitHub data.
- **An MCP server** &mdash; the same verification engine, exposed as tools an AI agent can call while it works, so it stops guessing and starts checking.

## How it works

DevSignal is roughly 85% a pure, deterministic engine that runs from plain inputs, which is why the same core powers both the app and the MCP server.

```
  repo / company / list
          |
          v
  [ gather ]  GitHub GraphQL + REST, Serper (SERP), Jina Reader (web),
          |   npm / PyPI / Libraries.io, Hacker News, ATS boards
          v
  [ resolve ] stargazers, contributors and code-search hits -> real companies
          |   (deterministic junk / academic / URL filters, owner exclusion)
          v
  [ verify ]  is this a real, operating business?  (LLM judged, grounded)
          |
          v
  [ qualify ] does it actually NEED the product?  fit graded on real evidence
          |
          v
  [ detect ]  the one dated, sourced timing signal (funding, launch, hiring)
          |
          v
  [ synthesize ] the read + the one move, every claim cited or honestly absent
          |
          v
  [ remember ]  outcomes pooled -> conversion likelihood learned over time
```

Honesty is enforced structurally, not per prompt:

- A central data-honesty guardrail is injected into every reasoning-tier LLM call at the router, so no prompt can forget to date a claim or invent a number.
- Deterministic backstops (junk / academic / URL filters, recency gates) keep the output clean even when a best-effort LLM verification step is rate-limited.
- All external text is fenced against prompt injection before it reaches a model.
- Every surface degrades to an honest empty state ("needs a GitHub token", "no search key") rather than fabricating data.

## Tech stack

- **Next.js 16** (App Router) + **React 19** + **TypeScript**
- **Supabase** (Postgres with row-level security) for persistence, with an optimistic-locking memory layer
- **Upstash Redis** for rate limiting
- **LLM router** &mdash; Groq for fast extraction / classification, Gemini for reasoning, pluggable to DeepSeek / Anthropic / OpenAI, with automatic key rotation and graceful fallback
- **Signal sources** &mdash; GitHub (GraphQL + REST), Serper, Jina Reader, npm / PyPI / Libraries.io, Hacker News (Algolia), Greenhouse / Lever / Ashby job boards
- **Jina embeddings** (`jina-embeddings-v3`) for semantic case-study retrieval
- **Model Context Protocol** SDK for the standalone MCP server
- Streaming pipelines over Server-Sent Events; a daily cron rescan
- UI in inline styles + CSS custom properties (no Tailwind in the app), Phosphor icons, calm monochrome with a single accent

The product works with zero paid keys and degrades gracefully; adding keys unlocks more signal sources.

## The MCP server

`mcp/devsignal` is a standalone Model Context Protocol server that exposes the verification engine as six tools any MCP client (Claude, Cursor, Windsurf) can call:

`verify_companies` · `qualify_fit` · `detect_signal` · `find_buyers` · `read_repo` · `conversion_likelihood`

It is a thin client that calls the hosted engine, so provider keys stay server-side. See [`mcp/devsignal/README.md`](mcp/devsignal/README.md).

## Project structure

```
app/            Next.js routes: the landing, /analyze (the public read),
                the /signal cockpit, /community, and the API routes
components/      React UI: the read, the cockpit surfaces, brand
lib/             The engine: read pipeline, signal sources, scoring,
                fit grading, the LLM router, outcomes, MCP auth
mcp/devsignal/   The standalone MCP server
supabase/        SQL migrations (RLS-sealed tables)
worker/          An optional off-Vercel worker for social listening
scripts/         Local jobs (community scan + analysis)
```

## Running locally

```bash
git clone https://github.com/RahulUpadhyay3432/devsignal-app.git
cd devsignal-app
npm install
cp .env.example .env.local    # add keys (see the comments in the file)
npm run dev                   # http://localhost:3000
```

You need a Supabase project and a GitHub token for the full experience; most signal sources are optional and the app degrades honestly without them. The `.env.example` file documents every key and what it unlocks.

## Design

The interface is deliberately calm and developer-grade: a warm monochrome base with a single burnt-clay accent, borders over shadows, mono type for anything technical, and motion that conveys information rather than decorates. The full system is documented in [`DESIGN.md`](DESIGN.md).

## Licence

[MIT](LICENSE)

<div align="center">
<sub>Built by Rahul Upadhyay.</sub>
</div>
