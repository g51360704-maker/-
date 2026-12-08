# Security Specification — กูกูเก้า้กาโง่ (SMART VIDEO)

## 1. Data Invariants
1. **Identity Integrity**: Every user-created document (`users_public`, `users_private`, `videos`, `comments`, `likes`, `bookmarks`, `follows`, `reports`) must bind its owner/author/reporter UID strictly to `request.auth.uid` on creation and keep it immutable on update.
2. **PII Isolation**: User email, role, and suspension reasons reside exclusively in `/users_private/{userId}` and `/admins/{adminUid}`. Public discovery reads only `/users_public/{userId}`.
3. **Zero Self-Promotion**: Regular users can only initialize `/users_private/{userId}` with `role: 'user'` and `status: 'active'`, and can never write to `/admins/{adminUid}` or escalate `role` or `status`.
4. **Master Gate & Atomic Counters**: Likes, bookmarks, and comments verify parent `/videos/{videoId}` existence and `status == 'active'`. Updating `likesCount` or `bookmarksCount` requires synchronous `existsAfter`/`!existsAfter` batch verification on the corresponding subcollection doc.
5. **Suspension Enforcement**: Any user with `users_private/{uid}.status == 'suspended'` is synchronously blocked from creating or updating videos, comments, likes, bookmarks, follows, or reports.
6. **Admin Authority**: Admin privileges are verified server-side via `/admins/$(request.auth.uid)` or verified bootstrap admin email (`t23917293@gmail.com` with `email_verified == true`). Only Admins can remove/flag videos, suspend/unsuspend accounts, list `/users_private`, or resolve `/reports`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Admin Escalation**: `POST /admins/{uid}` by non-admin user `{ uid, email, grantedBy: uid, createdAt: serverTime }`.
2. **Role Spoofing on Signup**: `POST /users_private/{uid}` with `{ role: 'admin', status: 'active', ... }`.
3. **Ghost Shadow Field Injection**: `POST /videos/{id}` with all valid fields + `{ isVerified: true }` (blocked by `keys().hasOnly(...)`).
4. **Unverified Email Spoofing**: Request claiming `token.email == 't23917293@gmail.com'` with `token.email_verified == false`.
5. **PII Blanket Read**: Non-owner authenticated user attempting `get /users_private/{otherUid}` or `list /users_private`.
6. **Author Impersonation**: `POST /videos/{id}` by User A with `authorId: UserB`.
7. **Arbitrary Counter Inflation**: `PATCH /videos/{id}` setting `likesCount: 99999` without atomic `likes/{uid}` doc creation or `+/-1` delta.
8. **Suspended User Write Bypass**: Suspended user attempting `POST /videos/{id}` or `POST /videos/{id}/comments/{cId}`.
9. **Client Timestamp Forgery**: `POST /videos/{id}` with `createdAt` set to past/future client timestamp instead of `request.time`.
10. **ID Poisoning / Buffer Exhaustion**: `POST /videos/{1500_char_invalid_id}` or `title` > 120 chars.
11. **Terminal Report Tampering**: Non-admin user attempting `PATCH /reports/{id}` to set `status: 'resolved'`.
12. **Blanket Video Scrape of Removed Content**: Non-admin querying `/videos` without `status == 'active'` filter (attempts to read `removed`/`flagged` videos).
