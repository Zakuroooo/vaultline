# Secure Document Workspace

Upload, version and share PDF / CSV / TXT documents, with every access decision made on the server by role
(Admin / Editor / Viewer) and per-document grants to people or groups. Includes trash with restore, temporary view-only
links, immediate role/group changes, safe simultaneous version uploads, and an automated authorization test suite.

Built for the Datastride Analytics AI-assisted assessment (29 Nov 2026). **Stack:** Next.js 16 (App Router, one monolith:
pages + API route handlers) · TypeScript · MongoDB 7 + Mongoose · local disk file storage · Vitest · Docker.

## Run it (one command)

```bash
docker compose up --build
```

Open http://localhost:3000. Compose starts MongoDB, the CSV-inspector service and the app; the app seeds the demo users on first start.

Optional: store files in S3-compatible **MinIO** instead of the local disk (no code changes, same `Storage` interface):

```bash
docker compose -f docker-compose.yml -f docker-compose.s3.yml up --build
```
Stop with `docker compose down` (add `-v` to wipe the database and stored files).

### Demo accounts (password for all: `password123`)

| User | Email | Role |
|---|---|---|
| Alice | alice@demo.test | Admin |
| Bob | bob@demo.test | Editor |
| Charlie | charlie@demo.test | Editor |
| David | david@demo.test | Viewer |

Seed data: group **Finance** (Charlie, David); `bob-project-notes.txt` (Bob, shared view with David);
`charlie-budget.csv` (Charlie, shared view with Finance). The demo password can be changed with `SEED_PASSWORD`.

## Run without Docker (dev)

```bash
cp .env.example .env.local          # no secrets in it; put an Atlas URI here if you prefer
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d mongo   # Mongo on 127.0.0.1:27017
npm install
npm run seed                        # creates the 4 demo users
npm run dev                         # http://localhost:3000
```

## Tests (one command)

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d mongo   # tests need a Mongo
npm test
```

**155 tests**, using a separate `securedocs_test` database. They call the real API route handlers, so they test the same
code path the browser uses:
- `test/authz.test.ts`: the permission rules (role × grant × action, role caps, groups, trash, 404 vs 403, sharing rules).
- `test/api.test.ts`: real routes plus a real DB:
  - every role against upload, view, download, versions, delete, restore, purge, share and links
  - guessing another person's ID (gets 404) and malformed IDs
  - file type and size rejection
  - 8 simultaneous version uploads
  - trash with restore that keeps versions and sharing, then purge and 7-day auto-purge
  - link create, revoke and expiry
  - group-based access and removal
  - role demotion taking effect in an already signed-in session
- `test/matrix.test.ts`: **every role × every action** through the real routes (4 roles × 11 actions + upload), and an
  ID-guessing sweep on a private document (all 404).
- `test/csv-inspector.test.ts`: the separate CSV service: parsing, the service being up, being down ("unavailable"), and access rules.
- `test/routes-wrapped.test.ts`: fails if any API route is not wrapped in `withAuth` or `publicRoute`.

A requirement-by-requirement checklist with evidence is in [docs/REQUIREMENTS-CHECK.md](docs/REQUIREMENTS-CHECK.md).

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the 10 questions, with diagrams, and the **threat-model note** at the end.
- [docs/DECISIONS.md](docs/DECISIONS.md): key technical decisions and the alternatives rejected.
- [docs/AI-WORKFLOW.md](docs/AI-WORKFLOW.md): AI history links, AI output I corrected or rejected, and how I verified.
- Also [PRD](docs/PRD.md), [TRD](docs/TRD.md) (full endpoint × role table), [EDGE-CASES](docs/EDGE-CASES.md) and [PLAN](docs/PLAN.md), all written before the code.

## Assumptions (where the brief was silent)

1. **Only the owner or an admin** can delete, restore, permanently delete, share, or create links. A "Can edit" grant lets
   someone view and **upload new versions** only.
2. **Only admins can grant "Can edit"**, because editors may only give view access. Nobody can give a viewer edit access.
3. **Group grants may say "edit".** Viewers in that group are still capped to view when access is computed.
4. **Invisible means 404.** A visible document with a forbidden action returns 403.
5. **People who had access to a deleted document** see its name, who deleted it and when: in their documents list ("Deleted
   documents that were shared with you") and in Trash. They never see its content.
6. **While a document is in the trash**, its links stop working. They work again after a restore if they haven't expired.
   A permanent delete removes them.
7. **A new version must have the same file type** as the document.
8. **An owner demoted to viewer** keeps view access to their own documents but can no longer change them.
9. **The last admin cannot be demoted.**
10. **Editors can share with groups they belong to.** Admins see and manage all groups.

## "View only" for temporary links: what I enforce and what I don't

The guest page shows only that one document (latest version). It has no download button, no navigation, and no session.
Every other API returns 401. Content is served `inline` with `Cache-Control: no-store`. The server re-checks the link on
every request. An open page also runs a timer to the server's expiry time and polls every 10 s, then replaces the document
with a "Link expired" message.

I **do not** claim to prevent copying. Anything a browser can show can be saved, printed or screenshotted, and blocking
that would need DRM. Short expiry times and revocation are the real controls.

## Known limitations

- The purge and orphan-sweep job runs inside the app process (every 10 min). With several app copies it would run on
  each one; see ARCHITECTURE §9.
- Login has no rate limit, and there is no malware scanning of uploads.
- The in-page CSV *preview* table splits on commas and does not handle quoted commas. The separate CSV inspector does
  handle them (RFC 4180).
- A revoked link disappears from an already-open viewer within 10 s (polling). An expired link disappears on time.
- Filename search uses a regex: fine for this size, but it needs a text or search index at scale.
- The audit log is written right after each action, not in the same transaction. A crash in between can lose an entry.
  It never blocks the action.
- MinIO storage was checked end to end with Docker. The automated tests run against local disk.
- `eslint` reports React-hooks style warnings (setState inside effects for data loading). They are not bugs, and the build passes.

## Demo screenshots

| | |
|---|---|
| Admin's document list (sidebar, search, type chips, file icons) | `docs/screenshots/01-admin-documents-list.jpg` |
| Detail: preview, versions, sharing, temporary links | `docs/screenshots/02-document-detail-versions-sharing-links.jpg` |
| Guest view through a temporary link (countdown) | `docs/screenshots/03-temp-link-guest-view.jpg` |
| Same page after the link expired while open | `docs/screenshots/04-temp-link-expired-while-viewing.jpg` |
| Trash with restore / delete forever (owner) | `docs/screenshots/05-trash-owner-restore.jpg` |
| Viewer opens a private doc's URL → not found | `docs/screenshots/06-viewer-blocked-from-private-doc-404.jpg` |
| Viewer: view-only list, no upload, deleted shared doc as tombstone | `docs/screenshots/07-viewer-list-with-deleted-tombstone.jpg` |
| CSV inspector (separate service) | `docs/screenshots/08-csv-inspector-available.jpg` |
| CSV inspector when the service is down | `docs/screenshots/09-csv-inspector-unavailable.png` |
| Admin: change roles | `docs/screenshots/10-admin-users-roles.jpg` |
| Admin: groups | `docs/screenshots/11-admin-groups.jpg` |
| Admin: audit log | `docs/screenshots/12-admin-audit-log.jpg` |
| Detail page with tabs (Preview / Versions / CSV stats / Sharing / Links) | `docs/screenshots/13-detail-tabs-preview.jpg`, `15-detail-sharing-tab.jpg` |
| Upload dialog with drag-and-drop and live validation | `docs/screenshots/14-upload-dropzone.jpg` |
| Viewer: no upload, no admin, download only | `docs/screenshots/16-viewer-download-only.jpg` |
| Empty state | `docs/screenshots/17-empty-state.jpg` |
| Mobile: list and slide-in menu | `docs/screenshots/18-mobile-list.jpg`, `19-mobile-menu.jpg` |

Screenshots 02–07 were taken before the final UI polish; the flows they show are unchanged.

## Optional extras built

- **Audit log** (admin only, `/admin/audit`): logins, uploads, new versions, downloads and previews, delete/restore/purge,
  auto-purge, share grant/revoke, link create/revoke/guest views, role and group changes.
- **CSV inspector**: a separate dependency-free Node service (`services/csv-inspector`). It returns row count, column
  count and column names, and the app shows "unavailable" when the service is down.
- **S3-compatible storage**: `S3Storage` (MinIO locally) behind the same `Storage` interface, enabled with `STORAGE_DRIVER=s3`.

## AI usage

I used Claude Code throughout (planning, code, tests) and a second Claude chat for guidance on the plan. The full
transcripts and every correction I made are in [docs/AI-WORKFLOW.md](docs/AI-WORKFLOW.md) and `ai-logs/`. A generic
Next.js + Docker starter and Docker setup were prepared with Claude Code the night before. The task-specific code was all
written during the round.
