# Real TMS integration audit (code only, no live calls)
Source of real behaviour: the developer's report of the Python probe. `probe_output.txt` itself has not been reviewed.

| Area | Code | Real status |
|---|---|---|
| Tenant: POST, body `{name}`, no auth | `src/cli/tenant.ts` | Python got 201. Node never succeeded |
| Key from `api_key` | `findKey` | Field name reported. Key FORMAT assumed: `[A-Za-z0-9._~+/=-]{8,512}`; another format would be rejected and lost |
| Bearer authentication | `TmsClient` | Used by the probe |
| NDR paging, `per_page=50`, `next_page` | `ingest.ts`, `page.ts` | Verified behaviour; list field name detected by content |
| Shipment `status,address,next_attempt,opted_out,timeline` | `actions.ts` | Top level verified; inner fields assumed |
| Reattempt body and key | `actions.ts` | Verified, one replay |
| Pincode | `conversations.ts` | 200 verified; names `valid`,`serviceable` assumed |
| Address, payment-mode, rto, opt-out | `actions.ts` | Request fields from docs; never sent for real |
| 429 Retry-After, 5xx | `client.ts` | Documented; mock-tested |

## Tenant 500
Both failures used the earlier script (name `ndr-rescue`, no `ndr-probe` User-Agent). The current request has never been tried.
The changes align name and User-Agent and improve what happens AFTER a response. Nothing shows they prevent a 500.
Remaining differences from Python: Node adds `accept`, `accept-language`, `sec-fetch-mode`, `accept-encoding`.
Also possible: a 30 s client timeout if tenant seeding is slow (would show status 0, not 500).

## Check first once reads work
1. `next_attempt` on an NDR shipment with no booking. If it is already filled with a future date, every reattempt will be blocked.
2. Field names inside `next_attempt`, `address` and the pincode response.
