# Handoff
Read this, PROJECT_STATE.md, docs/api.md, ARCHITECTURE.md. Run `git status`, `npm test`. Do not rebuild.
`public/` was rebuilt (public/js): ask before replacing developer edits.
Do not edit `.env`, `data/`, `scripts/probe.py`, `.gitignore`. No tenant creation or real write without the developer's approval. No automatic POST retry.

## Next
1. Developer applies both zips, deploys the mock (docs/deploy.md).
2. Review conversation quality (ambiguity, language consistency).
3. With approval: one tenant attempt, then read-only checks (docs/integration-audit.md).
4. With approval: one real write of each type.
