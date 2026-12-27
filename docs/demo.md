# Demo walkthrough (about 6 minutes, mock mode)
1. Problem: 18% of COD orders fail first time; the desk reaches 35%, often too late.
2. Overview: metrics and funnel. Point at the DEMO badge.
3. Priority queue: urgent and last-attempt cases first. Open one shipment.
4. Customer chat: send the first message. "kal shaam ko bhej do", then "haan". On a Saturday it offers Monday.
5. Address case: "Address galat hai. 12, Test Road, Blue Gate ke paas, pincode 41102", then "411021", then "haan".
6. A customer with no stored language gets the menu. Another chat: "STOP".
7. Operations desk: take over, send a message, release. Show write history and audit timeline.
8. Root causes: patterns, recommendations, estimate versus "not measured".
9. Say plainly: WhatsApp is simulated, this is a mock TMS, the agent is rule-based, what is verified and what is not.

## Likely questions
- Timeout on a write? Marked uncertain, no success message. Check the shipment before anything else.
- Double booking? Unique index on (awb, attempt), per-chat lock, shipment read before writing, idempotency key.
- Why rules and not an LLM? Predictable actions, and no addresses leave the system.
