# Architecture

## Diagram
```mermaid
flowchart LR
  TMS[Dellivery TMS<br/>mock in the demo] -- poll every 10 min --> ING[Ingest]
  ING --> DB[(Postgres / PGlite)]
  CUST[Customer chat<br/>simulated WhatsApp] <--> API[Express API]
  OPS[Operations console] <--> API
  API <--> ENG[Conversation engine]
  LLM[Optional LLM<br/>redacted text only] -.-> ENG
  ENG <--> DB
  ENG -- after an explicit yes --> OUT[Outbox<br/>intent + idempotency key]
  OUT --> CLI[TMS client<br/>28 requests/min]
  CLI --> TMS
```

## Flow
NDR received -> chat opened -> intent and details collected -> customer says yes -> intent saved -> one POST -> confirmed / rejected / uncertain -> timeline.

## Data model
```mermaid
erDiagram
  ndrs ||--o| conversations : has
  ndrs ||--o{ timeline_events : logs
  ndrs ||--o{ actions : writes
  conversations ||--o{ messages : contains
```
`optouts` stands alone, keyed by a hash of the phone number.

| Table | Main columns | Key rule |
|---|---|---|
| `ndrs` | `ndr_id`, `awb`, reason, attempt number, customer details, `tms_status` | `ndr_id` is the primary key, so a re-sync does not duplicate |
| `conversations` | `ndr_id`, `state`, `status`, `lang` | one per NDR |
| `messages` | `ndr_id`, `sender`, `body`, `sensitive` | address text is flagged |
| `actions` | `awb`, `attempt_no`, `type`, `payload`, `idem_key`, `status` | one live resolution per (AWB, attempt); one opt-out per AWB |
| `timeline_events` | `ndr_id`, `kind`, `detail`, `at` | audit trail |
| `optouts` | `phone_hash` | these numbers are not contacted again |

## Modules
| Path | Job |
|---|---|
| `src/agent/` | read the message, decide the next step, fixed reply templates |
| `src/conversations.ts` | chat lifecycle, reminders, desk actions |
| `src/actions.ts` | TMS writes and uncertain-write handling |
| `src/tms/` | HTTP client and rate limiter |
| `src/app.ts` | API, login, static console in `public/` |
| `src/evalHooks.ts` | the problem statement's test hooks; one TMS client per caller key |
| `src/mock/` | mock TMS and demo startup |

## Trade-offs
| Decision | Why | Cost |
|---|---|---|
| Rules first, LLM optional | predictable and testable; no personal data leaves by default | narrower phrasing coverage |
| Fixed reply templates | cannot promise discounts, refunds or delivery | less natural |
| Poll, not webhook | the TMS engineer says the webhook drops events | up to one interval of delay |
| Outbox with unique (AWB, attempt) | prevents double booking | a second change needs a person |
| POST never retried automatically | a lost response may mean it worked | the desk resolves uncertain writes |
| One process, in-memory limiter and locks | simple | cannot run two instances |
| In-memory database on the free host | fits in 512 MB | demo data resets on restart |

## Language
A valid TMS `preferred_language` is used; otherwise the first message is a numbered four-language menu. Location is never used. Replies never switch language silently.

## Write guard
Before a re-attempt, address, prepaid or return write, the shipment is read. Nothing is sent if it shows an opt-out, a closed shipment, an upcoming attempt (re-attempt only) or cannot be read. A small race with the desk remains between the read and the write.

## Privacy
- Names, phones and addresses stay in the app database; desk views mask them. The simulator view is unmasked because it plays the customer's phone.
- LLM (off by default): address-like text is never sent; digits and the customer's name are masked.
- Logs carry ids, statuses and counts only.

## Not verified against the real TMS
Field names inside `next_attempt`, shipment `address` and the pincode response; the NDR list field name; address, payment-mode, return and opt-out writes; duplicate protection for anything but re-attempt.

## Next steps
Real WhatsApp Business API, delivery-outcome feed to measure RTO, per-user logins, encryption and retention for personal data, queue workers for more than one instance, native-speaker review of Hindi and Tamil.
