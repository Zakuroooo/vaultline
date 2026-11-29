# Requirements check: every item in the brief, with evidence

Evidence: **T** = automated test (`npm test`, 155 tests) · **S** = screenshot in `docs/screenshots/` · **M** = manually checked in the browser.

| Brief | Requirement | Status | Evidence |
|---|---|---|---|
| 2 | TypeScript, MongoDB, server-side APIs; Next.js full-stack; all access decisions on the server | ✅ | `src/server/authz.ts` is the only decision point; T `routes-wrapped.test.ts` (every route wrapped) |
| 2 | Files on local server storage | ✅ | `LocalDiskStorage` (default). Optional MinIO via `docker-compose.s3.yml` |
| 3 | Login, 4 seeded accounts, credentials in README | ✅ | T "README demo credentials" (all 4 log in); README table |
| 3 | Admin everything; editors manage own; viewers never create/change/remove; grants never exceed role | ✅ | T `matrix.test.ts` (4 roles × 11 actions + upload), T `authz.test.ts` role caps |
| 4.1 | PDF/CSV/TXT ≤ 5 MB; others rejected with a clear message | ✅ | T "rejects other types, fake PDFs, binary .txt, empty and >5 MB files"; magic-byte check |
| 4.1 | Filename, owner, type, size, created, updated stored | ✅ | `Document` model; S 02 header line |
| 4.1 | Searchable (filename), filterable by type, role-matching actions | ✅ | T "search and type filter"; S 01, 07 (viewer: no upload/delete) |
| 4.1 | Authorized delete | ✅ | T matrix "move to trash" |
| 4.2 | Owners/admins grant & revoke to users | ✅ | T "sharing rules", "revoking access makes the doc invisible again" |
| 4.2 | View/edit levels; viewers never edit; editors give view only | ✅ | T "editor cannot give edit access", "nobody can give a viewer edit", group cap |
| 4.2 | Invisible in lists, search, counts, direct requests | ✅ | T "Charlie and David cannot see Bob's private doc anywhere" (list, q, total, GET, download, versions); T id-guessing sweep; S 06 |
| 4.3 | New version keeps old ones | ✅ | T "history keeps every version…" |
| 4.3 | History: who, when, size; download earlier versions | ✅ | Same test (download `?version=1`); S 02 |
| 4.3 | Same rules for every version | ✅ | All version reads go through `loadForContent` → `assertCan` |
| 4.4 | Clean responsive UI: login, list, upload, download, sharing | ✅ | S 01–07, 10–12. Tables scroll horizontally, toolbars wrap |
| 4.4 | Loading, empty, validation, error states; persists across refresh | ✅ | `Spinner`, `Empty`, `Alert` on every page; data lives in Mongo, session cookie |
| 5.1 | Delete → trash | ✅ | T trash test; S 05 |
| 5.1 | Grantees see name + who deleted + when (in their list) | ✅ | T tombstone fields and no size/content; S 07 |
| 5.1 | Owner/admin view content, restore, purge | ✅ | T matrix "download trashed", "restore", "delete permanently" |
| 5.1 | Auto-purge after 7 days | ✅ | T "auto-purge after 7 days" (files removed too); job every 10 min |
| 5.1 | Restore brings back versions + sharing exactly | ✅ | T compares `acl` before/after, version count, link works again |
| 5.2 | Owner/admin creates link; chooses 15 min / 1 h / 24 h | ✅ | T "temporary links" (400 for other TTLs, 403/404 for non-owners); S 02 |
| 5.2 | View only: nothing else | ✅ | T guest gets 401 on every other API; inline-only content; README "View only" |
| 5.2 | Expiry ends access, even while viewing, with "Link expired" | ✅ | T expired → 410 "Link expired"; M forced expiry, open page switched; S 03→04 |
| 5.2 | Creator ends link early; sees active links | ✅ | T revoke → 410; active list contains link |
| 5.2 | Decide and state how strict "view only" is | ✅ | README "View only…"; ARCHITECTURE §4 |
| 5.3 | Role change applies on the very next action, even signed in | ✅ | T same session demoted → upload 403, `/me` shows viewer; S 10 |
| 5.3 | Simple admin way to change roles | ✅ | `/admin/users`; S 10 |
| 5.4 | Admin creates groups; share with groups | ✅ | T "access via group"; S 11 |
| 5.4 | Access = union of grants, most generous wins, within role | ✅ | T direct view + group edit → edit; viewer in edit group = view |
| 5.4 | Removing from a group removes access immediately | ✅ | T same session → 403/404 on next request |
| 5.5 | Simultaneous new versions handled; consistent history; no lost/unreferenced files | ✅ | T 8 parallel uploads → v2..v9, all files exist and are referenced; sweeper test |
| 5.6 | Tests by one command, every role × every action, id guessing, trash, links, groups, roles | ✅ | `npm test` (155) |
| 6 | ARCHITECTURE (10 questions, ≥1 diagram), written before/while building | ✅ | `docs/ARCHITECTURE.md` (7 Mermaid diagrams); first commit = docs before code |
| 7 | Threat-model note (5–10 lines) | ✅ | End of ARCHITECTURE.md |
| 8 | Optional: audit log with admin view | ✅ | T "audit log (admin only)"; S 12 |
| 8 | Optional: CSV inspector as a separate service, incl. unavailable | ✅ | `services/csv-inspector`; T up/down/404; S 08, 09 |
| 8 | Optional: S3-compatible storage locally, no app changes | ✅ | `S3Storage` + `docker-compose.s3.yml`; checked end to end with MinIO |
| 8/10 | Docker: whole app incl. DB + seeded users, one command, clean checkout | ✅ | Fresh `git clone` → `docker compose up --build` → healthy, login, upload (AI-WORKFLOW "How I verified") |
| 9 | Env template without secrets | ✅ | `.env.example` |
| 9 | Complete AI history, decision notes, demo, known limitations | ✅ / ⏳ | DECISIONS, AI-WORKFLOW, screenshots, README limits; transcript export added in `ai-logs/` at the end |
