# Discovery note: Dellivery NDR Rescue (24 Dec 2026, condensed 27 Dec)

Sources: client brief, kick-off transcript, both JSONL files, TMS docs page (summary only).

## Problem
About 18% of cash-on-delivery shipments fail on the first attempt. A 40-person desk in Gurugram calls from a spreadsheet and reaches about 35%, usually after the return is already marked. Each return (RTO) costs the brand INR 150-200. The problem is speed and reach.

## Users
| User | Needs |
|---|---|
| Ritu (Ops head) | rescued count, cost per rescue (above INR 10 needs justification), takeover |
| Fatima (desk lead) | every conversation, languages, polite exit on abuse |
| Karan (TMS owner) | no double booking, polite API use |
| Customer | own language, short exchange, STOP respected |
| Brand | no promises of refunds, discounts or free delivery |

## Today's process and where it fails
Failed attempt -> NDR in TMS -> spreadsheet -> phone call -> (sometimes) TMS update -> next run or RTO. Calls land late, reach few people and may be in the wrong language. Retried writes have double-booked a courier, customers give wrong pincodes, and there is no audit trail.

## Success metrics (4 weeks, from the brief)
| Metric and target | What this build can show |
|---|---|
| Contact within 30 minutes | time from NDR ingested to first message |
| RTO rate 31% -> below 24% | not measurable without delivery outcomes |
| Re-attempt success above 70% | needs delivery results from the TMS |
| Median resolve under 2 hours | measured from the timeline |
| Cost per rescue about INR 10 or less | not yet measured; WhatsApp cost would be an assumption |

## Data findings
- 2,000 events: not reachable 757, address 462, future delivery 270, refused 266, cash not ready 245. All cash on delivery.
- Preferred language: Hindi 675, English 452, Tamil 260, **missing 613 (31%)**.
- 300 sample conversations: English 94, Hinglish 88, Hindi 69, Tamil 49.
- They are **heavily templated** (140 distinct customer messages), with no mind-changes, mixed intents or Sunday requests. A high score on them does not prove real-language accuracy, so a separate small stress set is reported.

## Scope
**In:** polling ingest, simulated WhatsApp chat, English/Hindi/Hinglish/Tamil, explicit confirmation, re-attempt, address with pincode check, pay online, return, opt-out, one reminder, timeline, desk takeover, metrics, evaluation, deployment.

**Not in scope:** real WhatsApp, voice calls, payment processing, per-user logins, per-brand configuration, custom-trained models.

## Key decisions
- Rules decide every action; an LLM is an optional, redacted fallback for reading messages. Replies are fixed templates.
- A write is saved with an idempotency key first and sent once. A lost response is "uncertain" and goes to a person, not retried.
- A missing language is asked for, never guessed from location.

## Risks
| Risk | Handling |
|---|---|
| TMS response schemas unverified | real mode is marked not ready |
| Double-booked re-attempt | unique constraint per AWB and attempt; no automatic POST retry |
| 30 requests/minute; 2,000 events | rate limiter; writes take priority over polling |
| Personal data in free text | address-like text never sent to an LLM; desk views mask it |
| Dates such as Sunday or a passed slot | validated at confirmation time |
| Hindi and Tamil wording | needs native-speaker review |
| Free hosting sleeps and wipes memory | stated in README; unsuitable for production |
