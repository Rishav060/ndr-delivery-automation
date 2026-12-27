# Frontend API contract

Base URL: the app's own origin. JSON everywhere.
- Every non-GET needs headers `x-console: 1` and `Content-Type: application/json`, otherwise 403.
- With `CONSOLE_PASSWORD` set: HTTP Basic (any username), else 401. Without it only `localhost` is accepted.
- No CORS headers: serve the frontend from `public/`, or proxy `/api` to this server from your dev server (keep the Host as localhost).
- A Content-Security-Policy `default-src 'self'` applies to served pages: no inline scripts or CDN assets.
- Errors: `{ "error": string }` with 400, 401, 403, 404, 409, 500 or 502.

## Values
| Name | Values |
|---|---|
| chat status | `active`, `confirming`, `resolved`, `handoff`, `closed`, `opted_out`, `human`, or null (not contacted) |
| lang | `en`, `hi`, `hinglish`, `ta`, `unset` (customer has not chosen) |
| write type | `reattempt`, `address`, `prepaid`, `rto`, `opt_out` |
| write status | `pending`, `confirmed`, `rejected` (refused by TMS or blocked before sending), `uncertain` |

Show success only for `confirmed`.

## Test hooks (only with `EVAL_HOOKS=1`; no login or `x-console` header)
| Method, path | Request | Response |
|---|---|---|
| POST `/api/eval/conversations` | `{awb, tms_api_key}` | `{conversation_id, messages:[{text}]}` |
| POST `/api/eval/conversations/:id/messages` | `{text}` | `{messages:[{text}]}` |

## Endpoints
| Method, path | Request | Response |
|---|---|---|
| GET `/api/summary` | | `{total, reasons:[{key,n}], statuses:[{key,n}], sync:{running,result,error,finishedAt}, mock}` |
| POST `/api/sync` | `{}` | 202, the `sync` object. Poll summary until `running` is false |
| GET `/api/ndrs` | `q, reason, status(open/closed), chat(<status>/none/uncertain), page` | `{total, page, rows:[{ndr_id,awb,brand,reason_code,attempt_no,attempted_at,city,tms_status,cod_amount,chat,priority}]}` (50 per page) |
| GET `/api/ndrs/:id` | | `{ndr:{ndr_id,awb,brand,reason_code,courier_remark,attempt_no,attempted_at,payment_mode,cod_amount,preferred_language,city,tms_status,first_seen_at,last_seen_at,customer,phone}, events:[{kind,detail,at}]}`; customer and phone are masked |
| GET `/api/ndrs/:id/tms` | | `{shipment}` live, unknown values as `"[hidden]"`; 502 if the TMS does not answer |
| POST `/api/conversations/start` | `{}` | `{started:n}` (up to 100) |
| POST `/api/conversations/:id/start` | `{}` | `{result: started/exists/opted_out/closed/not_found}` |
| GET `/api/conversations/:id` | `?view=customer` for the simulator | `{conversation:{status,lang,note}/null, messages:[{sender:customer/agent/ops,body,at}], actions:[{id,type,status,http_status,updated_at}]}` |
| POST `/api/conversations/:id/customer` | `{text}` | `{result: ok/not_found}`, then re-read the conversation |
| POST `/api/conversations/:id/ops` | `{action: takeover/release/close/message, text?}` | `{result: ok/not_found/opted_out/take_over_first}` |
| POST `/api/conversations/:id/nudge` | `{}` | `{reminded, escalated}` (demo: simulate no reply) |
| POST `/api/actions/:id` | `{how: check/resend/mark_applied/mark_failed}` | `{status}`; 409 if not uncertain, or if `resend` is for a type other than reattempt/opt_out, a passed slot or a closed shipment |
| GET `/api/analytics` | | `{funnel:{ndrs,contacted,engaged,confirmed,rescueBooked,returnsRecorded}, writes, conversations, reasons, remarks, cities:[{key,n,address,unreachable}], pincodes, insights:[string], medianMinutesToBooking, estimate:{note,lowInr,highInr}}` |

`?view=customer` returns unmasked message text, because it stands in for the customer's phone. Never use it in a desk screen.
Messages can contain newlines (the language menu): render with `white-space: pre-wrap`, as text, never as HTML.
