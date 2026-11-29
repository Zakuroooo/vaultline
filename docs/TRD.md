# TRD — Secure Document Workspace

## 1. Stack
| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | Required; types catch permission-shape mistakes early |
| App | **Next.js 16 App Router, one monolith** (pages + Route Handlers under `/api`) | One of the two allowed stacks; my strongest; one deployable; all access checks server-side in one codebase |
| DB | MongoDB 7 + Mongoose | Required; embedded ACL array fits "doc + its grants" read pattern |
| Files | Local disk `STORAGE_DIR/<docId>/<uuid>` behind a `Storage` interface | Required local; interface allows S3/MinIO later without touching callers |
| Auth | Server sessions: random token in httpOnly cookie, `sessions` collection | Role/group read fresh from DB every request → F9/F10 immediate; logout = delete row |
| Passwords | bcryptjs | Salted slow hash |
| Validation | Zod | One schema per input → 400 with details |
| UI | React client components + Tailwind 4 (no component library) | Already installed; zero downloads mid-round |
| Tests | Vitest calling **real Route Handlers** against a real Mongo test DB | Tests the exact code path that serves users, including the auth wrapper |
| Packaging | Multi-stage Dockerfile (Next standalone) + compose (app + mongo + seed) | Bonus: one command from clean checkout |

## 2. Data model (Mongo collections)
```ts
User      { _id, name, email (unique), passwordHash, role: 'admin'|'editor'|'viewer', createdAt, updatedAt }
Session   { _id, tokenHash (unique), userId, expiresAt (TTL index) }
Group     { _id, name (unique), memberIds: ObjectId[] (index), createdAt, updatedAt }
Document  { _id, filename, filenameLower (index), type: 'pdf'|'csv'|'txt', ownerId (index),
            latestVersionNo, size, mime,              // denormalised from latest version
            acl: [{ principalType: 'user'|'group', principalId, level: 'view'|'edit', grantedBy, grantedAt }],
            deletedAt: Date|null, deletedBy: ObjectId|null, purgeAt: Date|null,
            rev: number,                              // optimistic-concurrency counter
            createdAt, updatedAt }
            indexes: { ownerId:1, deletedAt:1 }, { 'acl.principalId':1, deletedAt:1 }, { filenameLower:1 }, { purgeAt:1 }
Version   { _id, docId, versionNo, storageKey, size, mime, sha256, uploadedBy, createdAt }
            unique index { docId:1, versionNo:1 }      // ← the concurrency guard
ShareLink { _id, docId (index), tokenHash (unique), createdBy, expiresAt, revokedAt|null, createdAt }
AuditLog  { _id, actorId|null, action, docId|null, meta, at }   // optional
```

## 3. Authorization rules (single source of truth: `src/server/authz.ts`)
- `roleCap = { admin: 'manage', editor: 'edit', viewer: 'view' }`
- `effective(user, doc)`:
  1. admin → `manage`
  2. owner → `min(manage, roleCap)` (an owner demoted to viewer gets `view`)
  3. else `max(direct grant, all group grants)` → `min(that, roleCap)`; none → `none`
- Action needs: `view`/`download`/`listVersions` ≥ view · `newVersion` ≥ edit · `delete`/`restore`/`purge`/`share`/`createLink`/`revokeLink` = manage
- Trashed doc: non-manage users get **tombstone only** (filename, deletedBy, deletedAt); content/download/versions → 404.
- Grant rules: grantor admin → view|edit; grantor editor (owner) → view only; target user with role viewer → view only.
  Group grants may say `edit`, but members are still capped by role when read.
- Invisible (`none`) → **404** on every route. Visible but not allowed → 403.

## 4. API (all JSON unless file; all behind `withAuth` except `/api/auth/login` and `/api/public/*`)
| Method | Path | Query / body | Admin | Editor | Viewer |
|---|---|---|---|---|---|
| POST | /api/auth/login | `{email,password}` | ✓ | ✓ | ✓ |
| POST | /api/auth/logout | – | ✓ | ✓ | ✓ |
| GET | /api/auth/me | – | ✓ | ✓ | ✓ |
| GET | /api/documents | `q, type=pdf,csv,txt, scope=all\|mine\|shared, status=active\|trash, sort=updatedAt\|filename\|size, order=asc\|desc, page, limit(≤50)` → `{items,total,page,limit}` | all docs | own + granted | granted |
| POST | /api/documents | multipart `file` | ✓ | ✓ | 403 |
| GET | /api/documents/:id | – (meta + myPermission + actions) | ✓ | if visible | if visible |
| GET | /api/documents/:id/download | `version` (default latest), `inline=1` | ✓ | ≥view | ≥view |
| GET | /api/documents/:id/versions | – | ✓ | ≥view | ≥view |
| POST | /api/documents/:id/versions | multipart `file` | ✓ | ≥edit | 403 |
| DELETE | /api/documents/:id | – soft delete | ✓ | owner | 403 |
| POST | /api/documents/:id/restore | – | ✓ | owner | 403 |
| DELETE | /api/documents/:id/permanent | – | ✓ | owner | 403 |
| GET | /api/documents/:id/shares | – | ✓ | owner | 403 |
| PUT | /api/documents/:id/shares | `{principalType,principalId,level}` upsert | view/edit | view only | 403 |
| DELETE | /api/documents/:id/shares/:principalType/:principalId | – | ✓ | owner | 403 |
| GET | /api/documents/:id/links | `status=active\|all` | ✓ | owner | 403 |
| POST | /api/documents/:id/links | `{ttlMinutes: 15\|60\|1440}` → `{url, expiresAt}` | ✓ | owner | 403 |
| DELETE | /api/documents/:id/links/:linkId | – revoke | ✓ | owner | 403 |
| GET | /api/users | `q, role` → `[{id,name,role}]` (share picker) | ✓ | ✓ | ✓ |
| GET | /api/admin/users | – full list | ✓ | 403 | 403 |
| PATCH | /api/admin/users/:id/role | `{role}` | ✓ | 403 | 403 |
| GET | /api/groups | – (admin all; others: groups they're in) | ✓ | ✓ | ✓ |
| POST | /api/admin/groups | `{name}` | ✓ | 403 | 403 |
| DELETE | /api/admin/groups/:id | – (also removes its ACL entries) | ✓ | 403 | 403 |
| POST | /api/admin/groups/:id/members | `{userId}` | ✓ | 403 | 403 |
| DELETE | /api/admin/groups/:id/members/:userId | – | ✓ | 403 | 403 |
| GET | /api/admin/audit | `action, docId, page` (optional) | ✓ | 403 | 403 |
| GET | /api/public/links/:token | – → `{filename,type,expiresAt}` or 410 | guest | | |
| GET | /api/public/links/:token/content | – inline file, `no-store` | guest | | |

Status codes: 200, 201, 204, 400 (validation / bad type / too big → also 413), 401 (no session), 403, 404, 409 (duplicate
group name, conflicting state e.g. restore a non-trashed doc), 410 (expired/revoked link), 500.

## 5. Non-functional
- Upload limit enforced on server (`Content-Length` pre-check + actual bytes). Type check = extension + magic bytes
  (`%PDF-`) / UTF-8 text without NUL bytes for CSV/TXT.
- Files always served with our stored MIME, `X-Content-Type-Options: nosniff`, `Content-Disposition` attachment
  (inline only for preview), `Cache-Control: private, no-store`.
- Config only from env (`MONGODB_URI`, `STORAGE_DIR`, `SEED_PASSWORD`); `.env.example` committed with placeholders, `.env` ignored.
- Purge job every 10 min (in-process `setInterval` started from `instrumentation.ts`) + orphan-file sweep.
- Tests runnable with one command: `npm test` (needs Mongo; `docker compose up -d mongo` first).
