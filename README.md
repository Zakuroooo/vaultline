# Vaultline

## Overview
**Vaultline** is a secure document workspace: a web app where people upload, version and share **PDF / CSV / TXT** documents. Every access decision is made on the
server, based on the user's **role** (Admin / Editor / Viewer) and the **per-document grants** given to people or groups.
It includes trash with restore, temporary view-only links, role and group changes that apply immediately, safe
simultaneous version uploads, an admin audit log, and a one-command automated authorization test suite.

**Stack:** Next.js 16 (one monolith: pages + API route handlers) · TypeScript · MongoDB 7 + Mongoose · local-disk file
storage (optional S3/MinIO) · Vitest · Docker Compose.

## Core guarantees
1. **One decision point.** Every permission check goes through `src/server/authz.ts`. A test fails if any API route is
   not wrapped by `withAuth` or `publicRoute`.
2. **Invisible means invisible.** Documents you may not see are absent from lists, search and counts, and direct requests
   get **404**, the same as a non-existent id.
3. **A grant never beats a role.** Effective access is the most generous grant (direct or via a group), **capped by role**.
   Viewers can never create, change or delete anything.
4. **Changes apply on the next request.** Role, group membership and grants are re-read from the database on every
   request. Nothing is cached in the cookie.
5. **Nothing is lost.** Simultaneous new versions each get their own number (atomic `$inc`), files are written before DB
   rows, and deletion is a soft delete with an exact restore.

## Personas
| Role | Can do |
|---|---|
| **Admin** (Alice) | Everything: all documents, sharing (view or edit), trash and purge, links, users' roles, groups, audit log |
| **Editor** (Bob, Charlie) | Upload; manage **own** documents (versions, delete/restore, share **view only**, temporary links); upload new versions of documents shared with them as *Can edit* |
| **Viewer** (David) | View and download what is shared with them. Never create, change or remove anything |

## Key features
- **Documents:**
  - Upload with server-side type checks (extension + magic bytes) and a 5 MB limit.
  - Search by filename, type chips, *All / My documents / Shared with me* views, pagination.
- **Versions:** full history (who, when, size), download any version, safe under concurrent uploads.
- **Sharing:** with users or groups, *Can view* / *Can edit*, with role caps enforced when access is granted and every
  time it is read.
- **Trash:**
  - Soft delete. People who had access see the name, who deleted it and when; never the content.
  - The owner or an admin can view the content, restore it (versions and shares come back exactly) or delete it forever.
  - Automatic purge after 7 days.
- **Temporary links:**
  - 15 min / 1 h / 24 h, view-only, latest version only, no account needed.
  - The owner can see active links and end them early.
  - On expiry the open page hides the document and shows "Link expired", and the server refuses every further request.
- **Admin:**
  - Change roles (effective on the user's next action).
  - Groups (create, delete, add or remove members).
  - **Audit log:** login, upload, new version, download, preview, delete, restore, purge, auto-purge, share
    grant/revoke, link create/revoke/guest view, role and group changes.
- **CSV inspector:** a separate small service returning row count, column count and column names. The app shows
  "unavailable" if the service is down.

## Run it
```bash
docker compose up --build        # MongoDB + CSV inspector + app; seeds the demo users on first start
```
Open http://localhost:3000. **Demo password for all accounts: `password123`.**

| User | Email | Role |
|---|---|---|
| Alice | alice@demo.test | Admin |
| Bob | bob@demo.test | Editor |
| Charlie | charlie@demo.test | Editor |
| David | david@demo.test | Viewer |

Seed data: group **Finance** (Charlie, David), `bob-project-notes.txt` (shared view with David), `charlie-budget.csv`
(shared view with Finance).

**Tests (155, one command):**
```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d mongo   # tests need a Mongo
npm install && npm test
```
They call the real API route handlers against a separate test database:
- every role × every action (4 roles × 11 actions + upload)
- guessing ids
- file validation
- 8 simultaneous version uploads
- trash, restore and 7-day purge
- link expiry and revoke
- group removal and role changes, both in an already signed-in session
- the audit log, the CSV service up and down, crash-recovery sweeping

**Without Docker (dev):** `cp .env.example .env.local`, start Mongo as above, then `npm install && npm run seed && npm run dev`.

**Optional S3 storage:** `docker compose -f docker-compose.yml -f docker-compose.s3.yml up --build` stores files in MinIO,
with no code changes.

**Query-plan evidence:** `npm run explain` (2,000 docs; every hot query is an index scan, table in ARCHITECTURE §2).

## Design at a glance

All diagrams are Mermaid (GitHub renders them). More detail, plus the 10 architecture answers, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**1. System and request flow.** One Next.js app serves the pages and the API. Every API route goes through `withAuth`
(or `publicRoute` for login and link guests), then a service, which calls `authz` before touching MongoDB or file storage.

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

**2. Data model.** Grants are embedded in each document (`acl`, multikey-indexed) so one query finds everything a person
may see. Versions, links, sessions and audit entries are separate collections.

```mermaid
erDiagram
  USER ||--o{ SESSION : "signs in with"
  USER ||--o{ DOCUMENT : owns
  USER }o--o{ GROUP : "member of"
  DOCUMENT ||--|{ VERSION : "has 1..n"
  DOCUMENT ||--o{ SHARE_LINK : "has"
  DOCUMENT ||--o{ ACL_ENTRY : "embeds acl"
  USER ||--o{ AUDIT_LOG : "actor of"
  USER {
    ObjectId _id
    string name
    string email "unique"
    string passwordHash "bcrypt"
    string role "admin, editor, viewer"
  }
  SESSION {
    string tokenHash "sha256, unique"
    ObjectId userId
    date expiresAt "TTL index"
  }
  GROUP {
    string name "unique"
    ObjectIdList memberIds "indexed"
  }
  DOCUMENT {
    string filename
    string type "pdf, csv, txt"
    ObjectId ownerId
    int versionCount "atomic inc counter"
    int latestVersionNo
    int size
    date deletedAt "null unless in trash"
    ObjectId deletedBy
    date purgeAt "deletedAt plus 7 days"
  }
  ACL_ENTRY {
    string principalType "user or group"
    ObjectId principalId "multikey index"
    string level "view or edit"
  }
  VERSION {
    ObjectId docId
    int versionNo "unique with docId"
    string storageKey "UUID, unique"
    int size
    ObjectId uploadedBy
    date createdAt
  }
  SHARE_LINK {
    ObjectId docId
    string tokenHash "sha256, unique"
    date expiresAt
    date revokedAt
  }
  AUDIT_LOG {
    date at
    string actorName
    string action
    ObjectId docId
    string detail
  }
```

**3. Authorization decision for every request.** Hidden documents return 404 (never revealing they exist), visible
but forbidden actions return 403, and role caps always win over grants.

```mermaid
flowchart TD
  R[Request to /api/...] --> W{withAuth: session cookie valid?}
  W -- no --> E401[401 Please sign in]
  W -- yes --> L[Load user role and group ids FRESH from DB]
  L --> S[Service loads document by id]
  S --> F{Document exists?}
  F -- no --> E404[404 Not found]
  F -- yes --> A["getAccess(user, doc)<br/>admin = manage<br/>owner = manage, viewer-owner = view<br/>else max of direct and group grants"]
  A --> C["Cap by role<br/>viewer max view, editor max edit"]
  C --> V{Level none?}
  V -- yes --> E404
  V -- no --> T{In trash and not owner or admin?}
  T -- "yes, content read" --> E404
  T -- no --> K{"can(action)?<br/>view, newVersion needs edit,<br/>delete, share, links need manage"}
  K -- no --> E403[403 Forbidden]
  K -- yes --> OK[Run the action, write audit entry]
```

**4. New version upload with simultaneous uploads.** The file is written first under a UUID, then `$inc` hands out
the version number atomically, so two uploads always get different numbers and no file is lost.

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

**5. Temporary link lifecycle.** States, then the request flow for a guest. Expiry is checked by the server on every
request, and the open page also counts down and re-checks.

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

```mermaid
sequenceDiagram
  participant O as Owner or admin
  participant API as Vaultline API
  participant DB as MongoDB
  participant G as Guest browser
  O->>API: POST /documents/:id/links ttlMinutes 15, 60 or 1440
  API->>DB: insert sha256 token hash and expiresAt
  API-->>O: URL /s/token, shown once
  O-->>G: shares the URL
  G->>API: GET /api/public/links/token
  API->>DB: link exists, not revoked, not expired, doc not trashed?
  API-->>G: filename, type, expiresAt, server time
  G->>API: GET /api/public/links/token/content
  API-->>G: latest version inline, no-store
  loop every second and every 10 s
    G->>G: countdown to server expiresAt
    G->>API: re-check link
  end
  alt time is up or owner revoked
    API-->>G: 410 Link expired
    G->>G: hide document, show Link expired
  end
```

**6. Server modules.** Route handlers stay thin; all decisions live in `authz`; storage is an interface (local disk or S3/MinIO).

```mermaid
classDiagram
  class RouteHandlers {
    <<Next.js route.ts>>
    parse input with Zod
    call one service
  }
  class auth {
    +withAuth(handler)
    +publicRoute(handler)
    +getAuthContext(req) AuthContext
    +login(email, password)
    +logout(req)
  }
  class authz {
    +getAccess(ctx, doc) Level
    +can(ctx, doc, action) bool
    +assertCan(ctx, doc, action)
    +visibleFilter(ctx) filter
    +assertGrantAllowed(ctx, target, level)
  }
  class DocumentsService {
    +listDocuments(ctx, query)
    +createDocument(ctx, file)
    +readVersion(ctx, id, v)
    +addVersion(ctx, id, file)
    +softDelete(ctx, id)
    +restore(ctx, id)
    +purge(ctx, id)
  }
  class SharingService {
    +grant(ctx, id, body)
    +revokeShare(ctx, id, type, pid)
    +createLink(ctx, id, ttl)
    +resolveLink(token)
    +groups and roles admin ops
  }
  class CsvInspectorClient {
    +inspectCsv(ctx, id)
  }
  class audit {
    +audit(actor, action, doc, detail)
    +listAudit(ctx, query)
  }
  class Storage {
    <<interface>>
    +put(data) key
    +get(key) bytes
    +delete(key)
    +listKeys()
  }
  class LocalDiskStorage
  class S3Storage
  class jobs {
    +purgeExpiredTrash(now)
    +sweepOrphans(olderThanMs)
  }
  RouteHandlers --> auth
  RouteHandlers --> DocumentsService
  RouteHandlers --> SharingService
  RouteHandlers --> CsvInspectorClient
  DocumentsService --> authz
  SharingService --> authz
  DocumentsService --> Storage
  DocumentsService --> audit
  SharingService --> audit
  CsvInspectorClient --> DocumentsService
  jobs --> DocumentsService
  jobs --> Storage
  Storage <|.. LocalDiskStorage
  Storage <|.. S3Storage
```

## Architecture and decisions
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the 10 questions, 7 diagrams, explain results, threat model.
- [docs/DECISIONS.md](docs/DECISIONS.md): 35 decisions, each with the alternative rejected.
- [docs/REQUIREMENTS-CHECK.md](docs/REQUIREMENTS-CHECK.md): every brief requirement with its evidence.
- Written before the code (see git history): [PRD](docs/PRD.md), [TRD](docs/TRD.md) (endpoint × role table),
  [EDGE-CASES](docs/EDGE-CASES.md), [PLAN](docs/PLAN.md).

### Assumptions (where the brief was silent)
1. Only the **owner or an admin** can delete, restore, purge, share or create links. *Can edit* means view plus new versions.
2. Only **admins** can grant *Can edit*. Nobody can give a viewer edit access. Group grants may say *edit*, but viewers in
   the group stay view-only.
3. Hidden document → **404**. A visible document with a forbidden action → **403**.
4. While a document is in the trash its links stop working. They work again after a restore if they haven't expired.
5. A new version must have the same file type. An owner demoted to viewer keeps view-only access to their own docs.
   The last admin cannot be demoted.

## Security: handled vs. not handled
**Handled (and tested where marked T):**
- Guessing ids gives 404 everywhere (T).
- Privilege escalation through sharing or groups is blocked by role caps (T).
- Stale privileges: role and groups are re-read on every request (T).
- Malicious uploads: extension + magic-byte check, 5 MB limit, files stored under random UUIDs, served with our MIME type
  and `nosniff`, text never rendered as HTML (T).
- Temporary links: 256-bit token, only its hash stored, checked on every request, revocable (T).
- Sessions: random token, hashed in the DB, httpOnly + SameSite=Lax cookie; logout deletes the session.
- Uploads must send `Content-Length`, which is capped before the body is read. The permission check runs before a
  new-version upload is parsed.
- Headers: `Referrer-Policy: no-referrer` (so link tokens never leak through the Referer header), `X-Frame-Options:
  SAMEORIGIN`, `nosniff`.

**Not handled (deliberately, for the time-box):**
- No rate limit on login and no lockout.
- No malware scanning.
- No CSRF token. The SameSite=Lax session cookie is not sent on cross-site POST/PUT/PATCH/DELETE requests, which covers the common cases.
- The `Secure` cookie flag is only set when `COOKIE_SECURE=true`, because the demo runs on plain http.
- Screenshots, printing or saving of a viewed document cannot be prevented. The guest page only blocks the right-click
  menu, which is a convenience, not a control.
- Bearer links can be forwarded. Short expiry and revoke are the controls.

## How AI was used
The whole build was done in **Claude Code** sessions that I directed. A second Claude chat (my guidance session) reviewed
the plan and sent corrections, which I applied. **Full transcripts of both are in [`ai-logs/`](ai-logs/)**, with unrelated
parts removed. A generic Next.js + Docker starter and the Docker setup were prepared with Claude Code the night before. All
task-specific code was written during the round.

**My decisions:**
- **Next.js monolith** over microservices or React + Express: one deployable, all checks server-side in one codebase.
- **MongoDB** with the ACL embedded in each document.
- **Concurrency:** I asked for optimistic locking. After review we chose an **atomic `$inc` counter + unique index**,
  because optimistic locking needs a retry loop and Mongo has no row locks.
- **Database cost:** I asked for an index and `explain` pass. Compound indexes now match filter + sort, proven on 2,000 docs.
- **UI last:** correctness and tests first, polish after.
- **No Vercel:** its disk is temporary and the brief requires local file storage.

**Questioned, corrected or rejected:** 17 entries in [docs/AI-WORKFLOW.md](docs/AI-WORKFLOW.md). Examples:
- Owners only got `edit` access (caught by a unit test).
- A failed login was really two databases (a stale connection after `.env.local` changed).
- Previews were logged as downloads, then not logged at all (a security review flagged the audit gap).
- An index that still sorted in memory (caught by `explain`).

The reasons behind each choice are in [docs/DECISIONS.md](docs/DECISIONS.md).

**How it was verified:**
- **155 automated tests** (`npm test`).
- **`npm run explain`** on 2,000 docs.
- **A fresh `git clone` + `docker compose up --build`** after the final changes: healthy, all 4 logins work. The MinIO
  setup was checked the same way.
- **Browser checks as Alice, Bob and David**, including a link expiring while the page was open, trash/restore, a 404 on a
  private doc, and desktop and mobile widths.

## Demo screenshots

**Admin's document list (sidebar, search, type chips, file icons)**

<img src="docs/screenshots/01-admin-documents-list.jpg" alt="Admin's document list (sidebar, search, type chips, file icons)" width="720">

**Detail: preview, versions, sharing, temporary links**

<img src="docs/screenshots/02-document-detail-versions-sharing-links.jpg" alt="Detail: preview, versions, sharing, temporary links" width="720">

**Guest view through a temporary link (countdown)**

<img src="docs/screenshots/03-temp-link-guest-view.jpg" alt="Guest view through a temporary link (countdown)" width="720">

**Same page after the link expired while open**

<img src="docs/screenshots/04-temp-link-expired-while-viewing.jpg" alt="Same page after the link expired while open" width="720">

**Trash with restore / delete forever (owner)**

<img src="docs/screenshots/05-trash-owner-restore.jpg" alt="Trash with restore / delete forever (owner)" width="720">

**Viewer opens a private doc's URL → not found**

<img src="docs/screenshots/06-viewer-blocked-from-private-doc-404.jpg" alt="Viewer opens a private doc's URL → not found" width="720">

**Viewer: view-only list, no upload, deleted shared doc as tombstone**

<img src="docs/screenshots/07-viewer-list-with-deleted-tombstone.jpg" alt="Viewer: view-only list, no upload, deleted shared doc as tombstone" width="720">

**CSV inspector (separate service)**

<img src="docs/screenshots/08-csv-inspector-available.jpg" alt="CSV inspector (separate service)" width="720">

**CSV inspector when the service is down**

<img src="docs/screenshots/09-csv-inspector-unavailable.png" alt="CSV inspector when the service is down" width="720">

**Admin: change roles**

<img src="docs/screenshots/10-admin-users-roles.jpg" alt="Admin: change roles" width="720">

**Admin: groups**

<img src="docs/screenshots/11-admin-groups.jpg" alt="Admin: groups" width="720">

**Admin: audit log**

<img src="docs/screenshots/12-admin-audit-log.jpg" alt="Admin: audit log" width="720">

**Detail page with tabs (Preview / Versions / CSV stats / Sharing / Links)**

<img src="docs/screenshots/13-detail-tabs-preview.jpg" alt="Detail page with tabs (Preview / Versions / CSV stats / Sharing / Links)" width="720">
<img src="docs/screenshots/15-detail-sharing-tab.jpg" alt="Detail page with tabs (Preview / Versions / CSV stats / Sharing / Links)" width="720">

**Upload dialog with drag-and-drop and live validation**

<img src="docs/screenshots/14-upload-dropzone.jpg" alt="Upload dialog with drag-and-drop and live validation" width="720">

**Viewer: no upload, no admin, download only**

<img src="docs/screenshots/16-viewer-download-only.jpg" alt="Viewer: no upload, no admin, download only" width="720">

**Empty state**

<img src="docs/screenshots/17-empty-state.jpg" alt="Empty state" width="720">

**Mobile: list and slide-in menu**

<img src="docs/screenshots/18-mobile-list.jpg" alt="Mobile: list and slide-in menu" width="720">
<img src="docs/screenshots/19-mobile-menu.jpg" alt="Mobile: list and slide-in menu" width="720">

Screenshots 02–07 were taken before the final UI polish; the flows they show are unchanged.

## Known limitations
- The purge and orphan-sweep job runs inside the app process every 10 min. With several app copies it would run on each
  one (fix in ARCHITECTURE §9).
- A revoked link disappears from an already-open viewer within 10 s (polling); expiry is on time.
- Filename search uses a regex, `skip` pagination and per-page counts. Fine at this size; the scale path is in ARCHITECTURE §2.
- The in-page CSV *preview* table splits on commas. The CSV inspector service handles quoted fields (RFC 4180).
- Versions don't keep their own original filename. The document keeps one filename, and downloads of old versions are
  named `v<n>-<filename>`.
- Logout is not written to the audit log (login is). Audit entries are written right after each action, not in the same
  transaction.
- MinIO storage was checked end to end with Docker. The automated tests run on local disk.
- `eslint` reports React-hooks style warnings (setState in data-loading effects). They are not bugs, and the build passes.
