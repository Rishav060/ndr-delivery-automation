# Architecture

```mermaid
flowchart LR
  TMS[Dellivery TMS] -- poll every 10 min --> ING[Ingest]
  ING --> DB[(Postgres / PGlite)]
  CUST[Customer chat, simulated] <--> ENG[Conversation engine]
  LLM[Optional LLM, redacted text only] -.-> ENG
  ENG --> DB
  ENG -- after YES --> OUT[Outbox: save intent and key] --> CLI[TMS client: 28/min, safe retries] --> TMS
  OPS[Ops desk] <--> API[Console API] <--> DB
```

## Data model
```mermaid
erDiagram
  ndrs ||--o| conversations : has
  ndrs ||--o{ timeline_events : logs
  ndrs ||--o{ actions : writes
  conversations ||--o{ messages : contains
```
| Table | Holds | Key rule |
|---|---|---|
| ndrs | one failed delivery: shipment, reason, attempt, customer details, TMS status | `ndr_id` is the primary key, so re-syncs do not duplicate |
| conversations | state, status, language per NDR | one per NDR |
| messages | customer, agent and desk messages | address-like text is flagged sensitive |
| actions | every TMS write: intent, idempotency key, outcome | one live resolution per (AWB, attempt); one opt-out per AWB |
| timeline_events | audit trail | one row per event |
| optouts | hashed phone numbers that said STOP | never contacted again |

## Flow
NDR received -> chat opened -> intent and details collected -> customer says yes -> intent saved -> one POST -> confirmed / rejected / uncertain -> timeline.

## Decisions and trade-offs
| Decision | Why | Cost |
|---|---|---|
| Rules first, LLM optional | predictable, testable, no PII leaves | narrower phrasing coverage |
| Fixed reply templates | cannot promise discounts or delivery | less natural |
| Poll, no webhook | TMS engineer says the webhook drops events | up to one interval of delay |
| Outbox with unique (awb, attempt) | prevents double booking | a second change needs a person |
| POST never auto-retried | a lost response may mean it worked | operator resolves uncertain writes |
| One process, in-memory limiter and locks | simple | cannot run two instances |

## Language
A valid TMS `preferred_language` is used; otherwise the first message is a numbered four-language menu. Location is never used. Replies never switch silently: writing in another language only triggers a one-time offer.

## Write guard
Before reattempt, address, prepaid or RTO the shipment is read. Nothing is sent if it shows an opt-out, an upcoming attempt (reattempt only) or cannot be read. A small race with the desk remains between the read and the write.

## Privacy
- Names, phones, addresses stay in our database; console masks them. The simulator view is unmasked, since it plays the customer's phone.
- LLM (off by default): address-like text is never sent; digits and the customer name are masked.
- Logs carry ids, statuses and counts only.

## Not verified against the real TMS
Field names inside `next_attempt`, `address` (shipment) and the pincode response; the NDR list field name; address, payment-mode, RTO and opt-out writes; dedup for anything but reattempt. See docs/api.md.

## Production next steps
Real WhatsApp Business API and templates, delivery-outcome feed (to measure RTO), per-user logins, encryption and retention for PII, queue workers for more than one instance, native-speaker review of Hindi and Tamil.
