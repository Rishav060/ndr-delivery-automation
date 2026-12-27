# Delivery NDR Rescue

When a delivery fails (an NDR, non-delivery report), the customer gets a chat in their language, picks what to do, confirms it, and the outcome is written back to the TMS. The operations desk sees every conversation and can take over.

Built for India AI Open, Round 2 (Forward Deployed Engineer): the Dellivery NDR rescue pilot.

> **Status:** the console works end to end against a **mock TMS with synthetic data**. WhatsApp is simulated. The [test hooks](#test-hooks) talk to the TMS sandbox with the caller's key, and that path is tested only against the mock.

## Live demo

**https://ndr-rescue-demo.onrender.com**

### Test login

| Username | Password |
|---|---|
| anything, for example `judge` | `ndr-judge-demo-2026-rescue` |

This password is public on purpose: the demo holds synthetic data only and has no TMS key. The free host sleeps when idle, so the first load can take about a minute. Demo data resets after a sleep or redeploy.

### Two-minute tour
1. **Overview**: the rescue funnel for 60 failed deliveries.
2. **Priority queue**: search and filter.
3. **Customer chat**: open a "Waiting for customer" shipment, send `tomorrow evening`, then `yes`. The panel shows the TMS write and the timeline.
4. In another chat send `agent please`, then open **Operations desk** and take it over.
5. **Root causes**: why deliveries fail.

## Test hooks

On when `EVAL_HOOKS=1` (set in the live demo). No console login: the caller's own TMS sandbox key is used, held in memory only and never logged.

```bash
curl -X POST https://ndr-rescue-demo.onrender.com/api/eval/conversations \
  -H "Content-Type: application/json" -d '{"awb":"<AWB>","tms_api_key":"<your key>"}'
# -> {"conversation_id":"...","messages":[{"text":"..."}]}

curl -X POST https://ndr-rescue-demo.onrender.com/api/eval/conversations/<conversation_id>/messages \
  -H "Content-Type: application/json" -d '{"text":"tomorrow evening"}'
# -> {"messages":[{"text":"..."}]}   (returns after any TMS write-back)
```

The first call for a key reads NDR pages until it finds the AWB, so under the 30 requests/minute limit it can take over a minute. A restart or sleep forgets conversations. Errors: 400 bad input, 401 key refused, 404 unknown AWB or conversation, 502 TMS not answering.

## Setup

Needs [Node.js](https://nodejs.org) 22 (20.12 or newer works) and Git.

```bash
git clone https://github.com/Rishav060/ndr-delivery-automation.git
cd ndr-delivery-automation
npm ci
npm run demo
```

Open http://localhost:3000. No `.env` file, API key or database server is needed for the demo, and no password is asked on localhost. On Windows PowerShell use `npm.cmd` in place of `npm`. Stop with Ctrl+C. Run one server at a time.

### Checks

```bash
npm run typecheck
npm test            # 55 tests
npm run eval        # needs data/pilot/sample_conversations.jsonl from the pilot pack (not in Git)
```

## Environment variables

[`.env.example`](.env.example) lists them. **The demo needs none.** To change one, copy the file to `.env` (never commit `.env`).

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Web port |
| `HOST` | `127.0.0.1` | Set `0.0.0.0` to expose the console |
| `CONSOLE_PASSWORD` | empty | Required when `HOST` is not local |
| `EVAL_HOOKS` | off | `1` turns on the test hooks |
| `REMINDER_MINUTES` | `30` | Silence before one reminder |
| `POLL_MINUTES` | `10` | How often NDRs are fetched; `0` turns it off |
| `AUTO_START` | `100` | Chats opened after each sync |
| `DATABASE_URL` | empty | Postgres URL; empty uses the embedded PGlite database |
| `TMS_BASE_URL` | sandbox URL | Real mode and test hooks |
| `TMS_API_KEY` | empty | Real mode only. Secret |
| `LLM_URL`, `LLM_API_KEY`, `LLM_MODEL` | empty | Optional fallback for phrasing the rules miss; set all three or none |

## Feature status

| Feature | Status |
|---|---|
| NDR ingest with duplicate protection, priority queue, first message | Working on the mock TMS |
| Chat in English, Hindi, Hinglish, Tamil | Working, rule-based; Hindi and Tamil not reviewed by a native speaker |
| Re-attempt, address correction, pay online, return, opt-out | Working on the mock TMS |
| Explicit yes before a booking, no automatic POST retry, double-booking guard | Working, covered by tests |
| Operations desk (takeover, uncertain writes), root causes, audit timeline | Working |
| Test hooks `/api/eval/conversations` | Built; tested against the mock only |
| Real TMS sandbox writes | **Not verified** |
| Real WhatsApp | **Not built** (simulator) |
| RTO rate, re-attempt success, cost per rescue | **Not measured** |
| Address correction also booking a new slot | **Not built** |
| Telling the customer after the desk resolves an uncertain write | **Not built** |
| Per-user logins, limit on password attempts | **Not built** |
| Reaching every customer within 30 minutes at full volume | **Not shown**: each sync opens at most 100 chats by default |

## Real TMS mode: not ready for production

Use the demo. Real mode has never completed a successful call from this application.

> **Warning:** `npm run tenant` creates a **real sandbox tenant**. Run it only with the project owner's approval, and never retry it after a failure.

With an approved key in `.env`, `npm start` syncs from the TMS and opens simulated chats. Anyone with console access can reply as the customer and confirm, which would send a real write. Some TMS fields are assumed and several write types were never tried. See [docs/integration-audit.md](docs/integration-audit.md).

## Evaluation

| Set | Result |
|---|---|
| 300 supplied conversations | 300/300. The set is templated and the rules were written against it, so this is not a measure of real-world accuracy |
| 20 phrasings written by us, first run | 11/20 |
| Same 20 after fixes (now tuned to them) | 19/20, no write where none was expected |

## AI usage log

| Tool | Used for |
|---|---|
| Claude (Anthropic) | Wrote most of the code: discovery notes, backend, conversation rules, frontend, tests, safety audit, deployment fixes and these documents |
| ChatGPT | Reviewing Claude's work |

I (Rishav) set the product direction, reviewed the frontend, tested the app and deployed it. The app sends nothing to an LLM unless the three `LLM_*` variables are set; they are not set in the live demo.

## More documents
[Discovery](docs/discovery.md) · [Architecture](ARCHITECTURE.md) · [API](docs/api.md) · [Deployment](docs/deploy.md) · [Demo script](docs/demo.md)
