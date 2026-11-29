# PRD — Secure Document Workspace

## Problem
A team needs one place to upload, find, version and share documents, where **who can see and do what** is always correct:
by role (Admin / Editor / Viewer) and by per-document grants (to people or groups). Mistakes here leak documents, so
correctness and provable safety matter more than visual polish.

## Users (seeded; no registration)
| User | Role | Intent |
|---|---|---|
| Alice | Admin | Full oversight of all documents, users, groups |
| Bob | Editor | Adds and manages own documents |
| Charlie | Editor | Same as Bob; proves separation between editors |
| David | Viewer | Sees only what is shared with him; can never change anything |
| (anyone with a link) | Link guest | Views one document, for a limited time, nothing else |

## Goals
1. Every access decision is made on the server and is provably correct (automated tests: role × action).
2. A hidden document is invisible everywhere: lists, search, counts, direct URLs (404, never 403).
3. Nothing is lost: versions, concurrent uploads, soft delete with restore.
4. Changes in roles and groups apply on the user's very next request.

## Non-goals (out of scope)
Registration, password reset, SSO, cloud storage/deploy, real-time collaboration, editing file contents in the browser,
virus scanning, full-text search inside files.

## Features (must-have)
| ID | Feature | Acceptance criteria |
|---|---|---|
| F1 | Login / logout | 4 seeded users; wrong password → clear error; session survives refresh |
| F2 | Upload | PDF, CSV, TXT only, ≤ 5 MB; anything else → 400 with a clear message; viewer → 403 |
| F3 | Document list | Only visible docs; search by filename (`q`); filter by type; paginated; counts match the list; role-correct actions |
| F4 | Download | Current or any earlier version, only if allowed |
| F5 | Sharing | Owner/admin grant & revoke to users or groups; levels `view`/`edit`; editors can give `view` only; viewers never get edit |
| F6 | Versions | Upload new version (edit right needed); history shows uploader, time, size; download old versions |
| F7 | Trash | Delete = move to trash; grantees see name + who deleted + when (no content); owner/admin view, restore, purge; auto-purge after 7 days; restore brings back versions + shares exactly |
| F8 | Temporary link | Owner/admin create link with 15 min / 1 h / 24 h; guest can only view that doc; expiry ends access even mid-view with "Link expired"; revoke early; list active links |
| F9 | Role change | Admin page to change roles; effective on the user's next request |
| F10 | Groups | Admin creates groups, adds/removes members; share to group; effective access = most generous grant, capped by role; removal is immediate |
| F11 | Concurrent versions | Two simultaneous new-version uploads both succeed with distinct version numbers; no lost/unreferenced files |
| F12 | Auth tests | `npm test` runs role × action matrix + ID guessing + trash + links + groups + role change |

## Nice-to-have (only after must-haves)
Audit log with admin view · Docker one-command start (bonus) · CSV inspector service · S3-compatible storage (MinIO).

## Pages
| Page | Route | Who |
|---|---|---|
| Login | `/login` | everyone (logged out) |
| Documents (list, search, filter, upload) | `/documents` | all roles (upload button hidden for viewers) |
| Document detail (preview, versions, sharing, links) | `/documents/[id]` | anyone who can see it; panels depend on rights |
| Trash | `/trash` | owners (their docs) and admins (all) |
| Users & roles | `/admin/users` | admin |
| Groups | `/admin/groups` | admin |
| Audit log (optional) | `/admin/audit` | admin |
| Public link viewer | `/s/[token]` | anyone with a valid link |

## Success measures
All F1–F12 pass their tests; fresh clone starts with one documented command; README lists demo credentials and assumptions.
