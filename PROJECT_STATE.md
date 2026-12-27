# Project state (26 Dec 2026, evening)
## Done, tested against MOCK TMS
V3 backend; desk address-hiding fix; `/healthz`; 400 on bad JSON; five-screen frontend; `render.yaml`.
- `npm test` 30/30. Browser: 26 checks pass, no console errors (headless Chromium, desktop and 390px).
- Clean production install of the demo rehearsed locally (health, auth, static files). Docker image NOT built, nothing hosted.
## Real sandbox
See docs/integration-audit.md. Node has not completed any successful real call. Probe output not reviewed.
## Pending
Deploy (developer), tenant attempt (needs approval), real reads then writes (needs approval), conversation-quality review, native Hindi/Tamil review.
