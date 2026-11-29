# ARCHITECTURE — Secure Document Workspace

Written before and during the build (see git history). Answers the 10 questions from the brief, then the threat model.

## Why a monolith
One Next.js app serves the pages **and** the API (Route Handlers). For 4 users, one team and 2.5 hours, a monolith means one auth
path, one deploy, one place for the permission check, and no network calls between services that could fail halfway. The
parts are still separated *inside* the code (routes → services → authz → repositories → storage), so a piece can be split out
later (e.g. a CSV-inspector or a file service) without rewriting the rest. Microservices would add service-to-service auth,
distributed failures and more Docker setup, and would buy nothing at this scale.

---

## 1. Main parts and request flow

```mermaid
flowchart LR
  B[Browser<br/>React pages] -->|fetch /api/* + session cookie| RH[Next.js Route Handler]
  G[Link guest browser] -->|/s/token| PUB[Public link handler]
  subgraph Next.js monolith
    RH --> WA[withAuth wrapper<br/>load session → user → groups FRESH]
    WA --> SVC[Services<br/>documents, versions, sharing, trash, links, groups, users]
    PUB --> LS[linkService.resolve token]
    SVC --> AZ[authz.ts<br/>effective permission + can action]
    LS --> AZ
    SVC --> REPO[Mongoose models]
    SVC --> ST[Storage interface<br/>LocalDiskStorage]
    JOB[Purge + orphan sweep job<br/>every 10 min] --> SVC
  end
  REPO --> M[(MongoDB)]
  ST --> D[(Local disk<br/>STORAGE_DIR/docId/uuid)]
```

**Download request, end to end**

```mermaid
sequenceDiagram
  participant U as Browser (Bob)
  participant H as GET /api/documents/:id/download
  participant W as withAuth
  participant S as documentService
  participant A as authz
  participant DB as MongoDB
  participant FS as Disk
  U->>H: GET ?version=2 (cookie sid)
  H->>W: wrap
  W->>DB: sessions.findOne(hash(sid)) → users.findById → groups.find({memberIds:user})
  W-->>H: ctx {user (current role), groupIds}
  H->>S: download(ctx, id, 2)
  S->>DB: documents.findById(id)
  S->>A: effective(ctx, doc)
  alt none, or trashed and not manager
    A-->>S: none → NotFound
    S-->>U: 404 (same as "doesn't exist")
  else ≥ view
    S->>DB: versions.findOne({docId, versionNo:2})
    S->>FS: createReadStream(storageKey)
    S-->>U: 200 stream, our MIME, nosniff, no-store, attachment
  end
```

## 2. Data model

```mermaid
erDiagram
  USER ||--o{ SESSION : has
  USER ||--o{ DOCUMENT : owns
  USER }o--o{ GROUP : "member of (Group.memberIds)"
  DOCUMENT ||--|{ VERSION : "has 1..n"
  DOCUMENT ||--o{ SHARELINK : has
  DOCUMENT ||--o{ ACL_ENTRY : "embedded acl[]"
  ACL_ENTRY }o--|| USER : "principalType=user"
  ACL_ENTRY }o--|| GROUP : "principalType=group"
  USER { ObjectId _id; string email; string role; string passwordHash }
  GROUP { ObjectId _id; string name; ObjectId[] memberIds }
  DOCUMENT { ObjectId _id; string filename; string type; ObjectId ownerId; int latestVersionNo; int size; date deletedAt; ObjectId deletedBy; date purgeAt; int rev }
  VERSION { ObjectId _id; ObjectId docId; int versionNo; string storageKey; int size; ObjectId uploadedBy; date createdAt }
  SHARELINK { ObjectId _id; ObjectId docId; string tokenHash; date expiresAt; date revokedAt }
```

- **What lives where:** metadata, grants, versions, sessions, links → MongoDB. File bytes → disk, one file per version, named
  by a random UUID (never by the user's filename, so no path traversal and no overwrites).
- **Why the ACL is embedded in the document:** we always need the grants when we load a document, it's a small bounded list,
  and Mongo can index inside arrays (multikey index on `acl.principalId`). Restore is trivial because grants never move.
- **Why versions are a separate collection:** they grow without bound, and the unique index `(docId, versionNo)` is what keeps
  concurrent uploads consistent (section 7 / LLD).
- **"Which documents may this person see?"** One query, built once by `visibleFilter(ctx)` and reused by list, search and count:
  ```js
  admin:   {}
  others:  { $or: [ { ownerId: me }, { 'acl.principalId': { $in: [me, ...myGroupIds] } } ] }
  + status filter (deletedAt null / not null), + filenameLower regex for q, + type $in
  ```
  It stays fast because both branches hit an index (`ownerId`, multikey `acl.principalId`); Mongo merges them (index union for
  `$or`). Pagination is `skip/limit` now; at large scale switch to a keyset cursor on `(updatedAt,_id)`. Filename search uses a
  prefix/contains regex on a lowercased field; at scale use a text or Atlas Search index.

**Evidence: `npm run explain`** (2,000 docs, 20 owners, 10 groups, MongoDB 7, `explain("executionStats")`):

| Query | Plan (winning) | Keys examined | Docs examined | Returned | ms |
|---|---|---|---|---|---|
| Editor list (own + shared), page 1 | LIMIT → SORT_MERGE → FETCH → IXSCAN(acl.principalId_1_deletedAt_1_updatedAt_-1__id_-1) → FETCH → IXSCAN(ownerId_1_deletedAt_1_updatedAt_-1__id_-1) | 20 | 20 | 20 | 0 |
| Viewer list via ACL + 2 groups, page 1 | LIMIT → SORT_MERGE → FETCH → IXSCAN(acl.principalId_1_deletedAt_1_updatedAt_-1__id_-1) → FETCH → IXSCAN(acl.principalId_1_deletedAt_1_updatedAt_-1__id_-1) → FETCH → IXSCAN(acl.principalId_1_deletedAt_1_updatedAt_-1__id_-1) → FETCH → IXSCAN(ownerId_1_deletedAt_1_updatedAt_-1__id_-1) | 23 | 23 | 20 | 0 |
| Viewer count (same filter) | PROJECTION_DEFAULT → OR → IXSCAN(acl.principalId_1_deletedAt_1_updatedAt_-1__id_-1) → IXSCAN(ownerId_1_deletedAt_1_updatedAt_-1__id_-1) | 185 | 0 | 173 | 1 |
| Admin list (all active), page 1 | LIMIT → FETCH → IXSCAN(deletedAt_1_updatedAt_-1__id_-1) | 20 | 20 | 20 | 0 |
| Temp link lookup by token hash | EXPRESS_IXSCAN(tokenHash_1) | 1 | 1 | 1 | 0 |
| Active links for one document | FETCH → IXSCAN(docId_1_createdAt_-1) | 4 | 4 | 4 | 0 |
| Version history (50 versions) | FETCH → IXSCAN(docId_1_versionNo_1) | 50 | 50 | 50 | 0 |

How to read it:
- Every query is an **IXSCAN** (index scan); none is a COLLSCAN.
- The list pages use **SORT_MERGE**: each `$or` branch is read from its own compound index, already in
  `(updatedAt desc, _id desc)` order, and Mongo merges them. There is no in-memory sort, and it stops after 20 rows,
  so keys examined ≈ rows returned (20–23) whether there are 2,000 documents or 2 million.
- The indexes are `{ownerId, deletedAt, updatedAt, _id}`, `{acl.principalId, deletedAt, updatedAt, _id}`
  (multikey) and `{deletedAt, updatedAt, _id}` for the admin's empty filter.

**Trade-offs, written down rather than built:**
- *Filename search* uses an unanchored, case-insensitive regex on `filenameLower`. That means scanning index entries,
  not seeking one, which is fine at this size. At scale: Atlas Search or a text index, or prefix-only search (anchored
  regex → index seek).
- *Pagination* uses `skip/limit`, and deep pages get slower because skipped rows are still walked. Next step: cursor
  pagination on `(updatedAt, _id)`, which the same indexes already support.
- *Counts* (`countDocuments`) run on every page. The count is index-only (0 docs examined above) but grows with the
  user's visible set. At scale: cache per user for a few seconds, or show "100+".

## 3. How every request is authorized (and how no route can forget)

- **Authentication:** `withAuth(handler)` wraps every Route Handler. It reads the `sid` cookie, hashes it, finds the session,
  then loads the **current** user and group ids from the DB. No role is trusted from the cookie.
- **Authorization:** one module, `authz.ts`, with pure functions: `effective(ctx, doc)` and `can(ctx, doc, action)`. Services
  call `requireDoc(ctx, id, action)`, which loads the doc and throws `NotFound` (invisible) or `Forbidden` (visible, not
  allowed). Route Handlers contain no permission logic.
- **"No route can forget":** (1) handlers are created only through `withAuth(...)` or the explicit `publicRoute(...)`;
  (2) a test walks `src/app/api/**/route.ts` and fails if any exported handler is not wrapped; (3) services take `ctx` as a
  required first argument, so you can't call them without a user; (4) lists use only `visibleFilter(ctx)`.

```mermaid
classDiagram
  class AuthContext { +User user; +ObjectId[] groupIds }
  class Authz {
    +effective(ctx, doc) Level
    +can(ctx, doc, action) boolean
    +visibleFilter(ctx) MongoFilter
    +assertGrantAllowed(ctx, target, level)
  }
  class Level { <<enum>> none view edit manage }
  class DocumentService { +list(ctx, query) +create(ctx, file) +get(ctx,id) +download(ctx,id,v) +softDelete(ctx,id) +restore(ctx,id) +purge(ctx,id) }
  class VersionService { +list(ctx,id) +addVersion(ctx,id,file) }
  class SharingService { +list(ctx,id) +grant(ctx,id,principal,level) +revoke(ctx,id,principal) }
  class LinkService { +create(ctx,id,ttl) +list(ctx,id) +revoke(ctx,id,linkId) +resolve(token) }
  class GroupService { +create(ctx,name) +addMember(ctx,g,u) +removeMember(ctx,g,u) +delete(ctx,g) }
  class UserService { +list(ctx) +changeRole(ctx,id,role) }
  class Storage { <<interface>> +put(stream) key +get(key) stream +delete(key) +exists(key) }
  class LocalDiskStorage
  Storage <|.. LocalDiskStorage
  DocumentService --> Authz
  VersionService --> Authz
  SharingService --> Authz
  LinkService --> Authz
  DocumentService --> Storage
  VersionService --> Storage
  DocumentService ..> AuthContext
```

Permission table (after role cap):

| Action | Admin | Owner (editor) | Grantee edit (editor) | Grantee view / any viewer |
|---|---|---|---|---|
| see in list, view, download any version | ✓ | ✓ | ✓ | ✓ |
| upload new version | ✓ | ✓ | ✓ | ✗ |
| delete / restore / purge / see trashed content | ✓ | ✓ | ✗ (tombstone) | ✗ (tombstone) |
| share (grant/revoke) | view+edit | view only | ✗ | ✗ |
| create/revoke/list temp links | ✓ | ✓ | ✗ | ✗ |

## 4. Life of a temporary link

```mermaid
stateDiagram-v2
  [*] --> Active: owner/admin POST /links {ttl}
  Active --> Expired: now ≥ expiresAt
  Active --> Revoked: DELETE /links/:id
  Active --> Suspended: document moved to trash
  Suspended --> Active: restored (and not yet expired)
  Suspended --> [*]: purged (link rows deleted)
  Expired --> [*]
  Revoked --> [*]
```

- **Creation:** 32 random bytes → base64url token. We store only `sha256(token)`, `expiresAt = now + ttl` (15 min / 1 h / 24 h),
  `createdBy`. The raw URL `/s/<token>` is shown once to the creator.
- **Use:** `/s/<token>` page calls `GET /api/public/links/:token` → filename, type, `expiresAt` (server time). Content comes from
  `/api/public/links/:token/content` (inline, `no-store`). Every request re-checks: exists, not revoked, `now < expiresAt`,
  document not trashed. Failure → **410 "Link expired"**.
- **The guest can:** view this one document's latest version. **Cannot:** list, search, see other docs or versions, edit,
  share, or call any `/api/*` route (no session → 401 everywhere else).
- **Expiry while viewing:** the page sets a timer to `expiresAt` (using server time offset) and also re-checks the server every
  15 s (catches early revoke). On expiry it unmounts the viewer and shows "Link expired". Any later fetch is refused by the server.
- **Early end:** owner/admin revoke → `revokedAt` set → next check fails (≤ 15 s for an open viewer).
- **"View only" — what we enforce:** no download button, `Content-Disposition: inline`, `no-store`, no other routes reachable.
  **What we accept:** bytes already shown in a browser can be saved, printed or screenshotted; that cannot be prevented on the
  web without DRM. We say this honestly instead of pretending.
- **What could go wrong:** link forwarded to others (accepted: bearer link by design; short TTL limits it), token brute force
  (2^256 space, hashed at rest), clock skew (server time is the source of truth).

## 5. Life of a deleted document

```mermaid
stateDiagram-v2
  [*] --> Active: upload
  Active --> Trashed: owner/admin DELETE (deletedAt, deletedBy, purgeAt = +7 days)
  Trashed --> Active: restore (clear the 3 fields)
  Trashed --> Purged: owner/admin permanent delete
  Trashed --> Purged: purge job when purgeAt ≤ now
  Purged --> [*]
```

- **Soft delete** touches only `deletedAt/deletedBy/purgeAt`. Versions, files, ACL and links are **not touched**, so restore
  brings them back exactly. While trashed: grantees see a tombstone row (name, deleted by, when); content, versions, download
  and links are refused; only owner/admin can open it.
- **Permanent delete (manual or job):** (1) delete `ShareLink` rows, (2) delete `Version` rows, (3) delete the `Document`,
  (4) delete files on disk. DB first, files last: if we crash after step 3, the files are orphans the sweeper removes; we never
  have a DB record pointing at a missing file.
- Why not a Mongo TTL index for the 7 days? It would delete the document row but leave versions and files behind.

## 6. Role and group changes for people already signed in
Nothing about permissions is cached in the session or cookie. `withAuth` reloads `user.role` and `groups where memberIds
contains user` on **every request**. So a role change, a group removal or a revoked share is felt on the very next click.
Cost: 2 small indexed queries per request, which is fine here; at scale cache for a few seconds with explicit invalidation.

## 7. Failures halfway through

| Operation | What can fail | How the design copes |
|---|---|---|
| Upload (new doc) | file written, DB insert fails | file is deleted in `catch`; if the process dies, the orphan sweeper deletes files older than 1 h with no `Version` row |
| New version | two uploads at once | **atomic `$inc` counter** (below): each gets its own number; nothing blocks, nothing is lost |
| New version | version row inserted, doc pointer update fails | latest is defined as max `versionNo` in `versions`; the pointer update is conditional (`latestVersionNo < n`) and re-applied on next read/upload |
| Permanent delete | crash between steps | DB rows first, files last → only orphan files, which the sweeper removes |
| Share grant | two admins edit ACL at once | `$pull`/`$push` are atomic per document; upsert uses `rev` compare-and-set |

### Concurrency: atomic counter (no lock, no retry loop)
**Choice:** each upload writes its file to a new UUID path first, then asks Mongo for the next number with one atomic
`findOneAndUpdate({_id, deletedAt: null}, {$inc: {versionCount: 1}}, {new: true})`. Mongo applies `$inc` atomically on one
document, so two uploads always get different numbers (4 and 5). Then each inserts its `Version` row; a unique index on
`(docId, versionNo)` is a safety net. If the insert fails, the file is deleted. Latest version = the highest `versionNo`
that exists; the doc's `latestVersionNo/size/updatedAt` are updated with a condition `latestVersionNo < n`, so an out-of-order
write can never move "latest" backwards.

*Why not optimistic (read N, insert N+1, retry on duplicate)?* It works only with a retry loop and has more paths to test.
*Why not pessimistic?* Mongo has no row locks; we'd need a lock document with expiry, and it would block others for a whole
5 MB upload. *Transactions?* Need a replica set. Trade-off accepted: a failed upload leaves a gap in numbering (v4 missing).

```mermaid
sequenceDiagram
  participant A as Upload A (Bob)
  participant B as Upload B (Alice)
  participant FS as Disk
  participant D as documents
  participant V as versions (unique docId+versionNo)
  par both start before either finishes
    A->>FS: put → uuid-a
    B->>FS: put → uuid-b
  end
  A->>D: findOneAndUpdate $inc versionCount → 4
  B->>D: findOneAndUpdate $inc versionCount → 5
  A->>V: insert {versionNo: 4, key: uuid-a}
  B->>V: insert {versionNo: 5, key: uuid-b}
  A->>D: updateOne({_id, latestVersionNo: {$lt: 4}}, latest = 4)
  B->>D: updateOne({_id, latestVersionNo: {$lt: 5}}, latest = 5)
  Note over FS,V: History 3, 4, 5. Both files referenced, nothing lost.<br/>If A's pointer write lands after B's, its condition fails, so latest stays 5.
```

## 8. Running on AWS for real
- **Files:** S3 bucket (private, SSE-KMS, versioning on, block public access). The `Storage` interface gets an `S3Storage`.
- **Downloads private:** the API checks permission, then returns a **pre-signed GET URL valid ~60 s** (or streams via the app).
  Temp links still go through our API so expiry/revoke is enforced by us, not by a long-lived S3 URL.
- **Data:** MongoDB Atlas (or DocumentDB) in a private VPC, backups on.
- **Secrets:** AWS Secrets Manager / SSM Parameter Store, injected as env vars into tasks; nothing in images or git.
- **Deploy:** Docker image → ECR → ECS Fargate behind an ALB with HTTPS (ACM). GitHub Actions: lint, test, build, push, deploy.
  Purge job as an EventBridge-scheduled task. CloudWatch logs + alarms.

## 9. Several copies behind a load balancer — what breaks
| Problem | Fix |
|---|---|
| Files on each copy's local disk | Shared object storage (S3) — already behind the `Storage` interface |
| Purge/sweep `setInterval` runs on every copy | Run it as one scheduled job, or take a Mongo lock doc (`findOneAndUpdate` with lease) |
| In-memory rate limits / caches | Move to Redis |
| Sessions | Already in Mongo → work on any copy, no sticky sessions needed |
| Concurrent versions | Already safe: decided by the DB unique index, not by app memory |

## 10. Left out deliberately, and next
Left out: registration/SSO (out of scope), virus scanning, full-text search inside files, rate limiting on login, CSRF tokens
(SameSite=Lax cookie + JSON-only mutations instead), CSV inspector service, S3/MinIO, real-time push of expiry (polling instead).
Next: audit log UI, login rate limit, keyset pagination, MinIO storage, ClamAV scan, WebSocket/SSE for instant revoke.

---

## Implementation notes added during the build
- Uploads: `Content-Length` is required (411 otherwise) and capped before the body is read. For new versions, the permission
  check runs **before** the body is parsed, so people without rights can't make the server read 5 MB.
- Docker: the app seeds the demo users on start (`SEED_ON_START=true`, idempotent) via `instrumentation.ts`, which also
  starts the purge/sweep timer. The default compose publishes no Mongo port; `docker-compose.dev.yml` adds it for local dev and tests.
- The orphan sweep reads versions before documents and only touches rows and files older than 1 h, so in-flight uploads are safe.

## Threat model (short)
1. **Guessing document IDs** (Charlie tries Bob's ObjectId) → every route resolves through `requireDoc`; invisible = 404. Tested.
2. **Privilege escalation via sharing** (editor gives edit; edit to a viewer; viewer uploads) → role cap applied at read time and at
   grant time. Tested.
3. **Stale privileges** after demotion or group removal → no role in cookie; reloaded each request. Tested.
4. **Malicious upload** (HTML/JS renamed `.txt`, huge file, path in filename) → extension + magic-byte check, 5 MB limit, files
   stored under UUIDs, served with our MIME + `nosniff`, text shown as text, never as HTML. Defended.
5. **Link abuse** (forwarding, brute force, use after expiry/revoke) → short TTL, 256-bit token hashed at rest, checked on every
   request. Forwarding accepted by design.
6. **Session theft** → httpOnly + SameSite=Lax cookie, hashed token in DB, logout deletes it. XSS reduced by React escaping.
7. **Not handled (and why):** login brute-force rate limit, malware scanning, CSRF tokens beyond SameSite, screenshots of
   viewed docs — out of time for a 2.5 h exercise / impossible on the web; listed in Known limitations.
