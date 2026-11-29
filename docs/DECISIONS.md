# Decisions log (why we chose what we chose)

| # | Decision | Why | Rejected alternative |
|---|---|---|---|
| D1 | **Monolith**: one Next.js 16 app (pages + Route Handlers). The brief allowed Next.js *or* React + Express; I chose Next.js | It's my strongest stack, it's one deployable, and every access check lives server-side in one codebase. 2.5 h, 4 users: one auth path, one place for permission logic | Microservices (service-to-service auth, partial failures, more Docker for no gain); React + Express (two apps to build, run and secure) |
| D1b | Uploads go through a Route Handler with `request.formData()`, not a Server Action | Server Actions default to a 1 MB body limit; files go up to 5 MB | Server Actions |
| D1c | No auth in `proxy.ts`/middleware; every handler wrapped in `withAuth` | Middleware may run where Mongoose can't; one wrapper loads session + role + groups fresh from the DB | Middleware-based auth |
| D2 | Layered inside the monolith: route → service → authz → model/storage | Keeps the split-later option; routes stay thin and testable | Logic inside route handlers |
| D3 | MongoDB + Mongoose | Required; embedded ACL fits "load doc with its grants" | Raw driver (more boilerplate) |
| D4 | Server-side sessions (random token, hashed, in Mongo) | Role/group changes take effect on the next request; logout is real | JWT with role inside (stale role until expiry — breaks 5.3) |
| D5 | Role re-read from DB on every request | Requirement 5.3/5.4; cost is 2 indexed queries | Caching role in session |
| D6 | One `authz.ts` with pure `effective()` / `can()` / `visibleFilter()` | Single source of truth; easy to unit-test; list/search/count can't drift | Checks scattered across routes |
| D7 | Effective level = `min(max(all grants), roleCap)` computed at read time | "More generous grant wins, still within role"; role changes need no data migration | Storing a precomputed level per user |
| D8 | Invisible → 404, not 403 | 403 leaks existence (brief: "invisible in every way") | 403 everywhere |
| D9 | ACL embedded in `documents.acl[]` with multikey index | Fast visibility query; restore keeps shares untouched | Separate `shares` collection (extra lookup per list) |
| D10 | Versions in their own collection, unique `(docId, versionNo)` | Unbounded growth; unique index is the concurrency guard | Versions array inside the document (16 MB doc limit, harder concurrency) |
| D11 | **Atomic counter** for new versions: write file to UUID path → `findOneAndUpdate({_id}, {$inc: {versionCount: 1}})` hands out the number → insert version (unique `docId+versionNo` as safety net) → delete the file if the insert fails | `$inc` is atomic in Mongo, so two uploads can never get the same number: no conflict, no retry loop, nothing blocks during a slow upload, works across app copies. A failed upload leaves a gap in numbering (accepted, documented) | I first planned **optimistic** (read latest, insert N+1, retry on duplicate key): correct only with a retry loop, more code paths to test. **Pessimistic** lock: Mongo has no row locks, so it'd be a lock doc with expiry; blocks others for the whole upload. Transactions: need a replica set |
| D12 | Write file first, DB second; delete DB rows first, files last; orphan sweeper | A DB record never points at a missing file; leftovers are only orphan files we can clean | Opposite order (dangling references) |
| D13 | Soft delete = 3 fields on the doc; nothing else changes | Restore is exact for free | Moving docs to a `trash` collection |
| D14 | Own purge job instead of Mongo TTL index | TTL would delete the row but leave versions + files | TTL index on `deletedAt` |
| D15 | Share link token: 32 random bytes, store SHA-256 only | DB leak doesn't leak working links | Storing raw tokens; signed JWT links (can't revoke early) |
| D16 | Expired-while-viewing: client timer to server `expiresAt` + 15 s re-check; server refuses after expiry | Meets "loses access mid-view" without WebSockets | WebSocket push (more moving parts) |
| D17 | "View only" = inline, no download button, no-store, no other routes; screenshots/saving accepted | Honest about web limits | Claiming DRM-level protection |
| D18 | Only owner/admin can delete, restore, purge, share, create links; edit grant = new versions only | Brief: "editors manage documents they own"; least privilege | Edit grant = full manage |
| D19 | Only admins can grant `edit`; editors share `view` only | Brief 4.2 | Owner editors granting edit |
| D20 | Edit grants to a group are allowed; viewers in it are capped to view at read time | Groups are mixed; capping at read time is always correct | Rejecting edit grants to any group containing a viewer (breaks when membership changes) |
| D21 | Trashed doc links are suspended, not deleted; purge deletes them | Restore "exactly as they were" | Revoking links on delete |
| D22 | File type = extension whitelist + magic bytes; serve with our MIME + nosniff | Renamed HTML can't execute | Trusting the browser's MIME |
| D23 | Tests call the real Route Handlers against a real Mongo test DB | Tests the exact path users hit, including `withAuth` | Mocking Mongo (would hide query bugs in `visibleFilter`) |
| D24 | Tailwind + hand-written components, client-side fetch to our API | No downloads mid-round; UI uses the same API the tests cover | Server Actions (second code path to secure); component library |
| D25 | Local disk behind a `Storage` interface | Required local now; S3/MinIO later without touching callers | Calling `fs` everywhere |
| D26 | Compound indexes = filter + sort + `_id` tie-breaker in the same direction (`{ownerId, deletedAt, updatedAt, _id}`, `{acl.principalId, …}`, `{deletedAt, …}`) | List pages become SORT_MERGE over index scans: no in-memory sort, about 20 keys examined per page at any size (proved with `npm run explain`) | 2-field indexes (Mongo would sort the user's whole visible set in memory) |
| D27 | Load the user and their groups **in parallel** after the session lookup; **never cache** them | 2 DB round trips per request instead of 3. Caching would break "role/group changes apply on the next action" (5.3/5.4) | Caching the role in the session or a JWT |
| D28 | Orphan sweep: batched `distinct(docId)` check + one indexed `Version.exists({storageKey})` per file (`storageKey` unique) | Memory stays bounded; the old version loaded every Version and every Document id | Full-collection scans in memory |
| D29 | ShareLink index `{docId, createdAt}` | "Active links for this doc, newest first" is one index range | Single `docId` index plus an in-memory sort |
| D30 | Search, pagination and counts kept simple (regex, skip, countDocuments) and written up as trade-offs | Correct and fast at this size; the scale path is documented in ARCHITECTURE §2 | Building Atlas Search or cursor pagination inside the time-box |
| D31 | DB connection cache keyed by `MONGODB_URI`; reconnect when it changes | Bug: after switching `.env.local` to Atlas, the dev server kept using the old local DB while seed wrote to Atlas, so the admin login failed | One global connection that never changes |
| D32 | Login email is trimmed + lowercased before validation | Pasted emails with spaces or capitals should still work; stored emails are lowercase | Rejecting them as invalid |
| D33 | Audit writes after the action, never throw; every content read audited (`download` / `preview`) | Audit must not take the app down, and must not have silent gaps | Auditing in a transaction (needs a replica set); skipping preview reads |
| D34 | CSV inspector is a separate HTTP service with a 2 s timeout and an `{available:false}` response | Shows how a dependency failure degrades one panel, not the whole page; the permission check happens in the app before any bytes are sent | Parsing inside the monolith (no "unavailable" case to handle) |
| D35 | S3/MinIO behind the existing `Storage` interface, chosen with `STORAGE_DRIVER`; local disk stays the default | The brief requires local storage; the S3 path is the AWS story (ARCHITECTURE §8) with no caller changes | Making MinIO the default (heavier one-command start) |

## AI-code corrections
Every AI suggestion I corrected or rejected (with the reason and how it was caught) is logged in [AI-WORKFLOW.md](AI-WORKFLOW.md#ai-output-i-corrected-or-rejected). That includes guidance from my second Claude chat: switching from optimistic locking to an atomic counter, cutting the planning time, and not deploying to Vercel because its disk is ephemeral and the brief keeps files on local disk.
