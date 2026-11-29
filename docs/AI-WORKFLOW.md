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
| 4 | `assertCan` returned 404 for every action on a trashed doc a user could see as a tombstone | Integration test (David tries to restore) expected 403: he can see the row, so "forbidden" is honest; content reads stay 404 |
| 5 | Upload size check trusted `Content-Length` only, and the orphan sweep read documents before versions | Automated security review flagged both. Now uploads without Content-Length get 411, the permission check runs before the body is read, and the sweep reads versions first and only removes rows older than 1 h |
| 6 | Kept the starter's Next 16 `cacheComponents`/partial prefetching | Dev server errored ("could not validate instant navigation", `useParams` outside Suspense). These per-user pages don't need prerendering, so I turned both off |
| 7 | Compose published Mongo on 27017 | Would fail `docker compose up` on a reviewer machine already running Mongo, so I moved the port to a dev-only `docker-compose.dev.yml` |
| 8 | Test helper sent FormData without Content-Length | After fix #5, every upload test returned 411. Browsers always send the header, so I made the helper serialise the body like a browser |
| 9 | DB pass from my guidance chat: compound indexes, parallel auth lookups, a scalable orphan sweep, explain evidence | Applied each one as a separate commit, with tests after each. My first compound indexes still caused an in-memory sort, because the list sorted by `_id` ascending as a tie-breaker. I fixed it by putting `_id` in the index and sorting it in the same direction. The `explain` output proved it (SORT_MERGE, 20 keys per page) |
| 10 | My `explain` seed script marked every 20th doc as deleted, which happened to be **all** of Bob's docs, so the "editor list" showed 0 rows | Noticed the 0 in the table, changed the deletion pattern, and reran |
| 11 | Guidance chat: don't deploy to Vercel | Agreed: its disk is wiped between requests and the brief wants files on local disk. I run it locally and with Docker instead |
| 12 | (my report) "Alice can't log in with password123" | Root cause: `.env.local` was switched to my Atlas URI while `next dev` was running. `npm run seed` wrote the users to Atlas, but the dev server kept its **cached connection to the local Mongo**, which had been recreated empty. So the two were reading different databases. Fix: the connection cache is now keyed by URI and reconnects when it changes. The login also trims and lowercases the email. New tests check that all 4 README credentials log in. Verified in the browser as Alice |
| 13 | Guidance chat: rename the folder to match the repo, add a password show/hide toggle | Done. The toggle is a real `<button>` with `aria-label` and `aria-pressed`, checked in the browser |
| 14 | Audit log, first version: every inline preview and CSV-inspector read was logged as "download" | Seen in the browser (8 "downloads" from 2 page views). The first fix skipped those reads entirely. The automated security review then flagged that as an audit bypass, so now every content read is logged (fail closed), with previews under their own `preview` action |
| 15 | Share audit entries showed only a name | Security review: keep the immutable principal type and id, and add the name as context |
| 16 | Guidance chat: build the optional extras in order (audit log → CSV service → MinIO), check every requirement with evidence | Done; `docs/REQUIREMENTS-CHECK.md` |
| 17 | Guidance chat: UI polish pass (sidebar, chips, drag-drop upload, tabs, skeletons), reusing my FollowUp app's design tokens | Done without new UI libraries; Stitch skipped (time). Problems I caught in the browser: new colour tokens didn't apply until the dev server restarted with a clean `.next`; at 1024 px the size column wrapped and row actions were clipped. I turned the actions into labelled icon buttons and hid lower-priority columns on narrow screens. Checked as Alice and David, at desktop and mobile width |
| 18 | Guidance chat: rename the product to **Vaultline** (repo, folder, UI, docs) | Done: `gh repo rename` (GitHub redirects the old URL), titles, sidebar and login, README, DB names; the brief's term "secure document workspace" is kept as a description |

## How I verified
- `npm test`: 93 tests pass (authz unit matrix, integration tests on real routes plus Mongo, route-wrapping guard).
- Manual checks in the browser as Bob and David: list, detail, versions, sharing, link creation, the guest view, expiry while viewing (forced `expiresAt` into the past in Mongo; the open page switched to "Link expired" within 10 s), trash and tombstone, and the 404 for a private doc. Screenshots are in `docs/screenshots/`.
- Fresh `git clone` of the public repo, then `docker compose up --build`: Mongo healthy, web healthy, demo users seeded, Alice can log in (repeated after the last commit).
- `npm run explain`: every hot query is an index scan (table in ARCHITECTURE §2).
