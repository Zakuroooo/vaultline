# AI workflow, corrections and verification

Tool: Claude Code (desktop app), one session. Full exported transcript: `ai-logs/` (added at the end, reviewed for secrets).
Pre-round: the night before, I used the same tool to set up Docker and prepare a generic Next.js + Docker starter (no task-specific code).

## How I directed the AI
- Made it explain the whole brief first, then plan (PRD, TRD, ARCHITECTURE, DECISIONS, EDGE-CASES) before any code.
- Chose the stack myself (Next.js monolith, MongoDB) and first chose optimistic concurrency for simultaneous version uploads (later switched to an atomic counter, see #1).

## AI output I corrected or rejected
| # | What the AI proposed | What I did and why |
|---|---|---|
| 1 | Planning: optimistic locking (read latest, insert N+1, retry on duplicate) for simultaneous versions | A second Claude chat (my guidance session) pointed out it only works with a retry loop; switched to an atomic `$inc` counter + unique index. That chat is part of my AI history too. |
| 2 | Planning: PRD/TRD/edge-case docs and class diagrams up front | Guidance chat flagged that they cost time and aren't graded; I kept the ones already written but capped further planning |
| 3 | `getAccess()` for owners: `min("manage", roleCap)` | My unit test "owner editor manages own doc" failed: it returned `edit`, so Bob couldn't delete/share his own doc. Fixed: owner → `manage`, or `view` if demoted to viewer |
| 4 | | |

## How I verified
- `npm test` (authz matrix + feature tests) — result: …
- Manual checks in the browser as each seeded user — screenshots in `docs/screenshots/`.
- Fresh clone + `docker compose up --build` — result: …
