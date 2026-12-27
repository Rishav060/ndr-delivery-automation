# Delivery NDR Rescue

Turns a failed delivery into a confirmed next step over chat (simulated WhatsApp), written back to the TMS, with an operations console. English, Hindi, Hinglish, Tamil.

**Status: tested against a mock TMS only.** Needs Node 20.12+.

## Live demo
**https://ndr-rescue-demo.onrender.com** (mock TMS, 60 synthetic shipments, simulated WhatsApp)

| Test login | |
|---|---|
| Username | anything, for example `judge` |
| Password | `ndr-judge-demo-2026-rescue` |

This password is published on purpose: the demo holds synthetic data only and has no TMS key. The free host sleeps when idle, so the first load can take about a minute. Demo data resets after a sleep or redeploy.

**Try it:** Overview -> Priority queue -> Customer chat (send `tomorrow evening`, then `yes`) -> send `agent please` in another chat -> Operations desk -> Root causes.

## Feature status
| Feature | Status |
|---|---|
| NDR ingest, priority queue, first message | Working on the mock TMS |
| Chat in English, Hindi, Hinglish, Tamil | Working, rule-based; Hindi and Tamil not reviewed by a native speaker |
| Re-attempt, address correction, pay online, return, opt-out | Working on the mock TMS |
| Explicit yes before any write, no automatic POST retry, duplicate guard | Working, covered by tests |
| Operations desk (takeover, uncertain writes), root-cause view, audit timeline | Working |
| Real TMS sandbox writes | **Not verified** (see below) |
| Real WhatsApp | **Not built**, the chat is a simulator |
| RTO rate, re-attempt success, cost per rescue | **Not measured** |
| Address correction also books a new slot | **Not built** |
| Telling the customer after the desk resolves an uncertain write | **Not built** |
| Per-user logins, limit on password attempts | **Not built** |
| 30-minute reach at full volume | **Not shown**: each sync opens at most 100 chats by default |

## Run (Windows PowerShell)
    npm.cmd ci
    # the demo needs no settings; .env.example lists the ones real mode uses
    npm.cmd test
    npm.cmd run eval       # needs data\pilot\sample_conversations.jsonl (not in git)
    npm.cmd run demo       # full product on a mock TMS: http://localhost:3000

## Real TMS mode: not ready for production
**Use `npm.cmd run demo`.** Real mode has never completed a successful call from this application.

> **Warning:** `npm run tenant` sends a request that creates a **real sandbox tenant**. Do not run it casually, to "try it out", or again after a failure. Run it only when the project owner has explicitly approved that one attempt.

Why real mode is not ready:
- Some TMS response fields are assumed, and several write types were never tried against the sandbox.
- The customer chat is a simulator. No customer is messaged, and anyone with console access can reply as the customer and confirm, which would send a real write to the TMS.

With an approved key already in `.env`, real mode starts with `npm.cmd start`. It syncs from the TMS and opens simulated chats by itself.

Stop with Ctrl+C. One server at a time (the local database allows one process).

## Settings (.env)
`CONSOLE_PASSWORD` (required if `HOST` is not local), `DATABASE_URL`, `POLL_MINUTES` (10; 0 off), `REMINDER_MINUTES` (30), `AUTO_START` (chats opened after each sync, 100), `LLM_URL`, `LLM_API_KEY`, `LLM_MODEL` (all three or none).

## Deploy
Mock demo: see `docs/deploy.md`. API: `docs/api.md`. Real TMS status: `docs/integration-audit.md`.

## Evaluation
| Set | Result |
|---|---|
| 300 supplied conversations | 300/300. The set is templated and the rules were written against it, so this is not a measure of real-world accuracy |
| 20 phrasings written by us, first run | 11/20 (that harness also miscounted unconfirmed replies as writes) |
| Same 20 after fixes (now tuned to) | 19/20, no write where none was expected |

## AI usage log
| Tool | Used for |
|---|---|
| Claude (Anthropic) | Wrote most of the code: discovery notes, backend, conversation rules, frontend, tests, safety audit, deployment fixes and these documents |
| ChatGPT | Reviewing Claude's work |

I (Rishav) set the product direction, reviewed the frontend, tested the app and deployed it. The running app sends nothing to an LLM unless `LLM_URL` is configured; it is off by default and in the live demo.
