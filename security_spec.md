# Firestore Security Specification

## 1. Data Invariants
1. Default-deny catch-all closes every unspecified path.
2. Users may only read and write their own `/users/{userId}` document when `request.auth != null`, `request.auth.uid == userId`, and `request.auth.token.email_verified == true`.
3. Only `google.com` and `password` sign-in providers are accepted for profile writes (`request.auth.token.firebase.sign_in_provider in ['google.com', 'password']`).
4. Client profile creation cannot self-escalate `role` (must be `'creator'`) or `planId` (must be `'free'`), and `createdAt` / `updatedAt` must equal `request.time`.
5. Client profile updates may only mutate `displayName` and `updatedAt` (`updatedAt == request.time`), keeping `uid`, `email`, `authProvider`, `role`, `planId`, and `createdAt` immutable.
6. Blanket `list` queries on `/users` are restricted to verified admins only; non-admins may not enumerate other accounts' emails.
7. `/admins/{userId}` is read-only/admin-protected against client writes.

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated read of `/users/u1` -> `PERMISSION_DENIED`.
2. Unauthenticated write to `/users/u1` -> `PERMISSION_DENIED`.
3. Cross-user read: `u2` reading `/users/u1` -> `PERMISSION_DENIED`.
4. Unverified email write (`email_verified: false`) to `/users/u1` -> `PERMISSION_DENIED`.
5. Disallowed provider write (`sign_in_provider: 'anonymous'` or `'phone'`) -> `PERMISSION_DENIED`.
6. Role self-escalation on create (`role: 'admin'`) -> `PERMISSION_DENIED`.
7. Plan self-escalation on create (`planId: 'pro'`) -> `PERMISSION_DENIED`.
8. Shadow field injection on create (`extraVerifiedFlag: true`) -> `PERMISSION_DENIED`.
9. Identity spoofing on create (`uid: 'other_uid'` on `/users/u1`) -> `PERMISSION_DENIED`.
10. Timestamp spoofing on create (`createdAt` != `request.time`) -> `PERMISSION_DENIED`.
11. Unauthorized update of immutable `role` / `planId` / `email` on `/users/u1` -> `PERMISSION_DENIED`.
12. Collection enumeration (`list` on `/users`) by non-admin user -> `PERMISSION_DENIED`.
