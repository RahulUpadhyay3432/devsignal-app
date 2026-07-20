# agent-reach bridge

A standalone worker that gives DevSignal **Twitter/X + richer Reddit + LinkedIn** signal
without changing the app's serverless model.

## Why a worker (the constraint)

[`agent-reach`](https://github.com/Panniantong/agent-reach) reads Twitter/Reddit/LinkedIn
via local CLIs that need **browser-login cookies stored on disk**. DevSignal runs on
**Vercel serverless** (ephemeral functions, no shell, no persistent cookies), so it cannot
run agent-reach itself. This worker runs on a box you control, holds the cookies locally,
and feeds DevSignal over a trusted HTTP bridge.

```
this box (agent-reach + cookies)  ──GET /api/signal/ingest/targets──►  DevSignal (Vercel)
                                  ──POST /api/signal/ingest──────────►  signal memory
```

## What it does

1. `GET /api/signal/ingest/targets` (Bearer `INGEST_SECRET`) to learn, per user, the
   product name, competitors, category phrases, and accounts to look up.
2. Runs agent-reach for each term (Twitter + Reddit search; optional LinkedIn lookup).
3. Normalises results to **pointer-only** mentions (title + permalink + date + author,
   never a reproduced body) and `POST`s them to `/api/signal/ingest`.

The app re-validates everything server-side (host allowlist, dated-only, dedupe, cap), so
the worker can be sloppy and the data stays honest.

## Honesty + ToS — read this

Reading Twitter/Reddit/LinkedIn through logged-in cookies is **against those platforms'
terms** and can get the account rate-limited or banned. Use an account you are willing to
risk, keep the per-term delay sane, and remember the cookies never leave this box. If a
platform breaks the CLI, that source just returns nothing (it never fabricates).

## Setup

```bash
# 1. Install agent-reach + its CLIs (Python 3.10+, Node, gh) and log in the platforms.
pip install agent-reach
agent-reach install
agent-reach doctor            # confirm Twitter + Reddit are green

# 2. Point the worker at your DevSignal deployment.
export DEVSIGNAL_URL="https://your-devsignal.vercel.app"
export INGEST_SECRET="<the same value you set in Vercel>"

# 3. Test the round trip WITHOUT the real CLIs (synthesizes items):
node index.js --mock --dry-run     # gather + print, no POST
node index.js --mock               # POST synthesized items (proves the bridge end to end)

# 4. Real run:
node index.js --dry-run            # gather from agent-reach, print, no POST
node index.js                      # gather + POST for real
```

## Scheduling

Run it on a cron (it is a single pass, not a daemon):

```
*/30 * * * *  cd /path/to/worker/agent-reach-bridge && /usr/bin/node index.js >> bridge.log 2>&1
```

## Config (env)

| Var | Default | Notes |
| --- | --- | --- |
| `DEVSIGNAL_URL` | `http://localhost:3000` | Your app's base URL. |
| `INGEST_SECRET` | — | **Required.** Must match the app's `INGEST_SECRET`. |
| `TWITTER_BIN` | `twitter` | Called as `<bin> search "<query>"`. |
| `REDDIT_BIN` | `opencli` | Called as `<bin> reddit search "<query>"`. |
| `LINKEDIN_BIN` | _(unset)_ | Optional. `<bin> search "<person> <company>"` must print JSON with name/company/url; unset skips LinkedIn. |
| `MAX_TERMS_PER_USER` | `4` | Cap on competitors and on phrases searched per user. |
| `PER_TERM_DELAY_MS` | `1500` | Delay between terms (rate-limit safety). |
| `SOCIAL_CAP_PER_USER` | `40` | Items sent per user per run. |
| `CLI_TIMEOUT_MS` | `25000` | Per-CLI timeout. |

The CLI command shapes (`twitter search`, `opencli reddit search`) follow the agent-reach
README. If your agent-reach install exposes them differently, set the `*_BIN` vars (and
adjust the arg arrays in `index.js` if a tool needs different subcommands). The normaliser
already tolerates varied JSON field names (title/text/content, url/link/permalink,
date/created_at, author/user/handle) and NDJSON.

## Flags

- `--dry-run` / `--safe` — gather and print, never POST.
- `--mock` — synthesize items instead of calling the CLIs (round-trip test of the bridge).
