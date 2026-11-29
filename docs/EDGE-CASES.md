# Edge cases: what can go wrong, and what the app does

✅ handled and tested · 🟡 handled, not tested · ⏭ known limit, deliberately left. (Status is updated as we build.)

## Access
| Case | Expected behaviour |
|---|---|
| Charlie requests Bob's doc by guessing its id | 404, same as a non-existent id |
| Invalid ObjectId in URL (`/api/documents/abc`) | 404 (not 500) |
| Viewer calls POST /api/documents directly | 403 |
| Viewer has an `edit` grant (directly or via group) | Treated as `view` |
| Editor tries to grant `edit` | 400 "editors can only share view access" |
| Anyone grants `edit` to a user whose role is viewer | 400 |
| Editor shares a doc they don't own but can edit | 403 (only owner/admin share) |
| Grant to self / to the owner | 400 (no-op grant rejected) |
| Direct grant `view` + group grant `edit` (editor) | Effective `edit` |
| User removed from group | Group-only access disappears on next request (404) |
| Owner demoted to viewer | Still sees own docs, can't change them (capped to view) |
| Viewer promoted to editor | Can upload on next request; old `view` grants stay `view` |
| Admin demotes themselves | Allowed but blocked if they are the last admin (409) |
| Counts/total in list | Computed with the same filter as items: hidden docs never counted |
| Search matches a hidden doc's filename | Not returned, not counted |
| Session cookie for a deleted session | 401 → redirected to /login |

## Files
| Case | Expected behaviour |
|---|---|
| `.exe`, `.html`, `.docx`, no extension | 400 "Only PDF, CSV and TXT files are allowed" |
| `evil.html` renamed to `evil.pdf` | 400 (no `%PDF-` magic bytes) |
| Binary file renamed `.txt` | 400 (NUL bytes / invalid UTF-8) |
| File > 5 MB | 413 "File too large (max 5 MB)" |
| Empty file (0 bytes) | 400 |
| Filename with `../` or very long | Stored only as display text (trimmed to 255); bytes saved under a UUID |
| New version with a different type than the doc | 400 (a doc keeps one type) |
| Same filename uploaded twice | Allowed: two separate documents |
| Download version that doesn't exist | 404 |

## Concurrency and failures
| Case | Expected behaviour |
|---|---|
| Two new-version uploads at once | Both stored as N+1 and N+2; history consistent |
| Pointer update arrives out of order | Conditional update keeps the highest version as latest |
| Crash after writing file, before DB insert | Orphan sweeper deletes the file after 1 h |
| Crash during permanent delete | DB rows gone first; leftover files swept |
| Restore and purge at the same moment | Purge uses `deletedAt != null` in its filter; restore uses `deletedAt != null`; only one wins |
| Delete a doc that's already in trash | 409 |
| Restore a doc that isn't trashed | 409 |

## Trash
| Case | Expected behaviour |
|---|---|
| Grantee opens a trashed doc | Sees tombstone (name, deleted by, when); content/versions/download 404 |
| Viewer tries to restore | 403 |
| Doc trashed 7+ days ago | Purged by the job (versions, links, files gone) |
| Restore after shares changed by an admin while trashed | Shares are whatever is on the doc; restore doesn't touch them |

## Temporary links
| Case | Expected behaviour |
|---|---|
| Link opened after expiry | 410 "Link expired" page |
| Guest is viewing when time runs out | Viewer replaced with "Link expired"; further fetches 410 |
| Link revoked while guest is viewing | Gone within 15 s; fetches 410 immediately |
| Doc trashed while link active | Link returns 410 while trashed |
| Guest tries `/api/documents` or other routes | 401 (no session) |
| Guest tries to download older versions via link | Not possible: link serves latest only |
| Viewer/editor-grantee tries to create a link | 403 (owner/admin only) |
| TTL not in {15, 60, 1440} | 400 |

## Known limits (⏭)
Screenshots / saving viewed content · login brute force (no rate limit) · malware scanning · single-node purge job.
