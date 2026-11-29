# Build plan (time-boxed; stop exactly at the given time and submit)

Priorities follow the grading weights: authorization & API (30) → challenge features (20) → architecture/threat model (15,
done first) → UI (10) → data design (10) → AI history (10) → code quality (5) → Docker bonus (+5).

## Folder structure (LLD)
```
src/
  app/
    login/page.tsx
    documents/page.tsx              # list + search + filter + upload
    documents/[id]/page.tsx         # preview, versions, sharing, links, delete
    trash/page.tsx
    admin/users/page.tsx
    admin/groups/page.tsx
    s/[token]/page.tsx              # public link viewer
    api/...                         # Route Handlers (thin: parse → service → JSON)
  server/
    db.ts                           # mongoose connect (cached)
    models/{User,Session,Group,Document,Version,ShareLink}.ts
    auth.ts                         # login, logout, withAuth, publicRoute, getContext
    authz.ts                        # effective, can, visibleFilter, assertGrantAllowed  ← the heart
    errors.ts                       # HttpError(NotFound, Forbidden, BadRequest, Conflict, Gone) + toResponse
    validate.ts                     # zod schemas + file type/size checks
    storage.ts                      # Storage interface + LocalDiskStorage
    services/{documents,versions,sharing,trash,links,groups,users}.ts
    jobs.ts                         # purgeExpiredTrash, sweepOrphans
  instrumentation.ts                # starts jobs every 10 min
  components/                       # Button, Table, Modal, FileUpload, Toast, EmptyState, Spinner
scripts/seed.ts                     # 4 users + 1 group + a few docs
test/                               # vitest: authz unit + route matrix + features
```

## Order of work (each step = commit + push)
| # | Clock (target) | Step | Done when |
|---|---|---|---|
| 0 | 9:30–9:45 | Docs: PRD, TRD, ARCHITECTURE, DECISIONS, EDGE-CASES, PLAN | committed (proves written first) |
| 1 | 9:45–9:55 | Scaffold from `starter-next`, mongo compose, env example, mongoose connect | `/api/health` ok |
| 2 | 9:55–10:05 | Models + seed (Alice/Bob/Charlie/David, group "Finance") | `npm run seed` prints users |
| 3 | 10:05–10:15 | Auth: login/logout/me, sessions, `withAuth`, login page | log in as each user |
| 4 | 10:15–10:30 | `authz.ts` + unit tests for the role × level matrix | tests green |
| 5 | 10:30–10:50 | Documents: upload (validation), list (q, type, scope, status, page), get, download; list page + upload | upload/list/download in UI |
| 6 | 10:50–11:00 | Versions with atomic $inc counter + history UI | concurrent test green |
| 7 | 11:00–11:10 | Sharing (users + groups) + share panel | David sees shared doc |
| 8 | 11:10–11:20 | Trash: soft delete, tombstones, restore, purge, job | trash test green |
| 9 | 11:20–11:30 | Temp links: create/list/revoke + `/s/[token]` viewer with expiry | expiry test green |
| 10 | 11:30–11:40 | Admin: users/roles page, groups page | role-change + group tests green |
| 11 | 11:40–11:50 | Route matrix test (every role × every route, ID guessing, wrapped-route check) | `npm test` green |
| 12 | 11:50–12:00 | Docker (app + mongo + seed), README (credentials, assumptions, limits), screenshots, AI export, push | fresh clone starts |

If behind at 10:50: drop UI polish, keep API + tests. If behind at 11:30: skip Docker, finish tests + README honestly.

## Test plan (one command: `npm test`)
- `authz.test.ts` — pure: every role × level × action, role caps, group max, trashed tombstone.
- `routes.matrix.test.ts` — for each user (Alice/Bob/Charlie/David/anon) × each endpoint: expected status (200/201/403/404/401).
  Includes Charlie → Bob's doc id = 404; random ObjectId = 404; invalid id = 404.
- `versions.concurrency.test.ts` — `Promise.all` of 5 uploads → versions 2..6 all present, latest = 6, every file on disk referenced, no extra files.
- `trash.test.ts` — delete → grantee tombstone; restore → same versions + ACL; purge → rows + files gone; job purges > 7 days.
- `links.test.ts` — create → works; revoke → 410; expired (`expiresAt` in past) → 410; trashed doc → 410; no other routes.
- `groups-roles.test.ts` — remove from group → 404 next request; demote editor → upload 403 next request with same session.
- `routes-wrapped.test.ts` — every `route.ts` export is wrapped by `withAuth` / `publicRoute`.
