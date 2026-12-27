# Deploy the mock demo (Render)
1. Push the repository to GitHub. First run `git status` and confirm that `data/`, `.env` and probe output are not listed.
2. In Render: New > Blueprint, pick the repository. It reads `render.yaml`.
3. When asked for `CONSOLE_PASSWORD`, use a long random one (16+ characters). Do NOT add `TMS_API_KEY`, `LLM_*` or `DATABASE_URL`.
4. After the build, smoke test:
   - `/healthz` returns `{"status":"ok"}` without login.
   - `/` asks for a password (any username).
   - The top-right badge reads "DEMO · Mock TMS · synthetic data".
   - One chat: `tomorrow evening`, `yes`, then "Confirmed by TMS".

## Free instance limits
It sleeps after 15 minutes without traffic, takes about a minute to wake, and loses its files, so demo data resets.
Open it a few minutes before presenting. It is unsuitable for real operations: polling stops while it sleeps.
Source: https://render.com/docs/free

## Real mode later
Remove `dockerCommand`, set `TMS_API_KEY` and `DATABASE_URL` (hosted Postgres), use an always-on instance.
