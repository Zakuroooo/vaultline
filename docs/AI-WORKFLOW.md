# AI workflow, corrections and verification

Tool: Claude Code (desktop app), one session. Full exported transcript: `ai-logs/` (added at the end, reviewed for secrets).
Pre-round: the night before, I used the same tool to set up Docker and prepare a generic Next.js + Docker starter (no task-specific code).

## How I directed the AI
- Made it explain the whole brief first, then plan (PRD, TRD, ARCHITECTURE, DECISIONS, EDGE-CASES) before any code.
- Chose the stack myself (Next.js monolith, MongoDB) and **optimistic concurrency** for simultaneous version uploads.

## AI output I corrected or rejected
| # | What the AI proposed | What I did and why |
|---|---|---|
| 1 | (fill in during build) | |

## How I verified
- `npm test` (authz matrix + feature tests) — result: …
- Manual checks in the browser as each seeded user — screenshots in `docs/screenshots/`.
- Fresh clone + `docker compose up --build` — result: …
