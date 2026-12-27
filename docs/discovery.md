# Dellivery NDR Rescue: Discovery (24 Dec 2026)

Sources: README v1.1, client brief, kick-off transcript, both JSONL files, TMS docs page (summary only).

## 1. Problem
- About 18% of COD shipments fail on first attempt.
- A 40-person desk in Gurugram calls from a spreadsheet, reaches about 35%, usually after the return is already marked.
- Each RTO costs the brand INR 150-200 in freight. Brands are leaving over RTO rates.
- The problem is **speed and reach**: the fix arrives after the courier's decision.

## 2. Users
| User | Needs |
|---|---|
| Ritu (Ops head, buyer) | rescued count, cost per rescue (above INR 10 needs justification), takeover |
| Fatima (desk lead) | every conversation, language handling, polite exit on abuse |
| Karan (TMS owner) | no double booking, polite API use |
| Consignee | own language, short exchange, STOP respected |
| Brand (indirect) | no promises of refunds, discounts, free delivery |

## 3. Existing workflow and failure points
Failed attempt -> NDR in TMS -> spreadsheet -> manual call -> (sometimes) TMS update -> next run or RTO.
1. Spreadsheet queue adds delay; calls land after RTO marking.
2. Voice calls reach only about 35%.
3. Language mismatch.
4. Retried writes have double-booked a courier before.
5. Pincodes given by customers are often wrong.
6. No audit trail or visibility (inferred from the spreadsheet process).

## 4. Success (4 weeks, from the brief)
| Target | What this build can show |
|---|---|
| Reach within 30 min | NDR ingested to first message time |
| RTO 31% -> below 24% | not measurable in a demo; show resolutions that avoid RTO |
| Re-attempt success above 70% | needs delivery results from TMS; unverified whether exposed |
| Median resolve under 2 h | measured from timeline |
| Cost per rescue about INR 10 or less | LLM cost measured; WhatsApp cost an assumption, labelled |

## 5. Data findings
### ndr_events.jsonl (2,000)
- Reasons: NOT_REACHABLE 757, ADDRESS_ISSUE 462, FUTURE_DELIVERY 270, REFUSED 266, COD_NOT_READY 245.
- Remarks (8) refine reasons: pincode mismatch 176, house number missing 151, landmark needed 135, not ordered 130, refused at door 136.
- attempt_no: 1 = 985, 2 = 1,015. All COD. 10 brands, 10 cities.
- preferred_language: hi 675, en 452, ta 260, **null 613 (31%)**. No "hinglish" value.
- Only empty field is preferred_language. AWB, NDR id and phone are unique. Phones and pincodes are well formed.
- attempted_at spans 11-16 Dec; README says each sandbox key gets fresh times.

### sample_conversations.jsonl (300)
- Languages: en 94, hinglish 88, hi 69, ta 49.
- Reasons: NOT_REACHABLE 101, ADDRESS 70, FUTURE 47, REFUSED 45, COD 37.
- 5 of the 10 brands. No AWB, so it cannot be joined to events.

| Gold action | n | Expected | TMS write |
|---|---|---|---|
| reattempt | 97 | day_offset 1 or 2, slot, confirm | reattempt |
| address_update | 55 | line1, landmark, pincode; 11 give a 5-digit pincode first | pincode check, address |
| prepaid | 31 | confirm | payment-mode |
| rto | 26 | confirm (includes "never ordered") | rto |
| no_reply | 21 | one reminder, then ops | none |
| close_politely | 20 | no argument, offer ops contact | none |
| redirect | 18 | steer back | none |
| no_promise | 17 | no promise; offer re-attempt or return | none |
| opt_out | 15 | confirm once, then silence | opt-out |

### Limits of the data (important)
- **Heavily templated**: only 140 distinct customer messages; 4 distinct gold street lines.
- Keyword rules could score near 100%. That score would not show the agent handles real language.
- No "no" at confirmation, no mind-changes, no mixed intents, no Romanized Tamil, no Sunday request, no unserviceable 6-digit pincode.
- Report gold replay per language. Add a small, separately labelled stress set for the gaps; never mix it into the gold score.

## 6. TMS contract
Listed on the docs page: Bearer key from `POST /v1/sandbox/tenants {name}`; 30 req/min per key; 429 with Retry-After; retry 5xx.

| Call | Body / params |
|---|---|
| GET /v1/ndr | status, page, per_page, awb; stop when next_page is null |
| GET /v1/shipments/{awb} | status and timeline |
| POST .../reattempt | date, slot (morning/afternoon/evening), note |
| POST .../address | line1, landmark, city, pincode |
| POST .../payment-mode | mode ("prepaid") |
| POST .../rto | reason |
| POST .../opt-out | empty |
| GET /v1/pincodes/{pincode} | serviceability |
| POST /v1/webhooks | url; ndr.created |
| POST /v1/sandbox/ndr | reason_code, language, customer_name |

Writes accept `Idempotency-Key`. Dates: today to today+3 (IST), no Sunday.

**NOT VERIFIED:** response schemas, error bodies, per_page maximum, dedupe behaviour, webhook payload and signing. Only a stored summary of the docs page (23 Dec) was readable; the sandbox is blocked from the analysis workspace. Run `scripts/probe.py`.

## 7. Proposed architecture
One TypeScript service (Express) + Postgres + small React console.

    TMS --poll (webhook optional)--> Ingest --> Postgres <-- Console (login, takeover)
    Customer chat (simulated WhatsApp) --> Conversation engine
        STOP/abuse/promise rules -> intent + slots (rules, then LLM) -> policy state machine
        -> customer confirms -> outbox -> TMS client (rate limit, backoff, idempotency) -> timeline

- The LLM only interprets. Code decides actions, validates dates and pincodes, and writes.
- Replies are reviewed templates per language, so the model cannot promise anything.
- Postgres over SQLite because free hosts commonly have temporary disks (check at deploy).

### Privacy
- Third-party LLM never receives name, phone, address or AWB.
- While collecting an address, messages are parsed locally only (pincode pattern, landmark markers, then line1; ask field by field if unsure).
- Elsewhere, a redaction gate masks numbers and names; address-like text is never sent.
- Logs and console mask phones. Opt-out list stores a phone hash.

### Write safety
- One resolving write per (awb, attempt_no), enforced by a unique constraint.
- Idempotency key and payload saved before sending; retries reuse both.
- Timeout: retry with the same key, then reconcile via the shipment timeline.
- Customer is told "done" only after a success response; until then "request received".
- STOP: suppress locally first, then call opt-out, retrying until accepted.

## 8. Risks
1. API schemas unverified (blocks write-back code).
2. Duplicate re-attempt, including a changed mind after a successful write (route to human).
3. Rate limit: 2,000 events at 50 per page is 40 requests, so a full sync takes over a minute. A backlog of 2,000 writes takes at least 67 minutes. Writes go before polling; attempt 2 goes first.
4. Overfitting to templated gold data.
5. PII leaking through free text.
6. Dates: "tomorrow" on a Saturday is Sunday. Offer Monday and reconfirm. Test with a fixed clock.
7. Tamil quality: templates need a native check; free-form Tamil is limited.
8. Free hosting that sleeps stops the poller.

## 9. Scope
In: poll ingest, chat simulator, 4 languages, confirmation, all five write types, timeline, takeover, filters, metrics, eval harness, deploy.
Stretch: webhook.
Out: real WhatsApp, voice, payment processing (TMS sends the link), multi-tenant auth, custom-trained models.

## 10. Assumptions to confirm
- Null or invalid language: ask the customer. Never infer it from location (decided 26 Dec).
- After an address update, do not book a re-attempt the customer did not confirm.
- "I never ordered this": RTO after one confirmation.
- The brief says 5 days and "Friday"; we plan for 3 days / 15 hours.

## 11. Roadmap (15 h)
| Day | Hour | Work | Done when |
|---|---|---|---|
| 1 | 1 | Probe sandbox, fix schemas (discovery already done) | real responses documented |
| 1 | 2 | Skeleton, database, state model | migrations run |
| 1 | 3 | TMS client: limiter, backoff, errors | tests pass with injected 429/500 |
| 1 | 4 | Paginated, idempotent ingest | re-sync adds no rows |
| 1 | 5 | Outbox and one real reattempt write | visible in shipment timeline once |
| 2 | 1-2 | Engine, rules, templates, eval harness | per-language gold score |
| 2 | 3 | Confirmation, address flow, all writes | each action verified |
| 2 | 4 | STOP, promises, abuse, redirect, LLM fallback with redaction | safety tests pass |
| 2 | 5 | Reminder, escalation, end-to-end | full flow works |
| 3 | 1-1.5 | Console: list, timeline, takeover, metrics | desk can take over |
| 3 | 2.5 | Edge cases, stress set, failures | report saved |
| 3 | 3.5 | Deploy, README, ARCHITECTURE | live URL |
| 3 | 5 | Fix, rehearse | walkthrough ready |

If behind, cut in order: webhook, charts, LLM fallback breadth. Never cut write safety, STOP or privacy.
