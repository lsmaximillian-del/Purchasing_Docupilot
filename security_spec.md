# Security Specification — KuitansiSign Firestore Rules

## 1. Data Invariants
1. **Verified Identity Gate**: All authenticated writes and private reads require `request.auth != null && request.auth.token.email_verified == true`.
2. **No Self-Assigned Privilege Escalation**: A non-admin user creating `/users/{userId}` can only create `role == 'staff'` for their own `uid` and can never modify their own `role`.
3. **PII Isolation**: `/users/{userId}` (containing `email`) is readable only by the document owner (`userId == request.auth.uid`) or a verified admin. Listing `/users` is restricted strictly to verified admins.
4. **Atomic Receipt + QR Verification Binding**: Creating `/verifications/{verificationCode}` requires `existsAfter(/databases/$(database)/documents/receipts/$(incoming().receiptId))` and matching `createdByUid == request.auth.uid`.
5. **Public QR Lookup Without Enumeration**: `/verifications/{verificationCode}` allows `get` by exact valid `verificationCode` so scanned QR codes work without login, while `allow list: if false` blocks any collection scraping.
6. **Terminal Void Lock**: Once a receipt or verification transitions to `status == 'voided'`, non-admin users cannot revert it to `'valid'`.
7. **Tiered Settings Access**: Only verified admins may modify institution kop, logo, background, branches, or numbering format in `/settings/institution`. Verified staff may only read `/settings/institution` and perform monotonic `nextSequence` increments (`affectedKeys().hasOnly(['nextSequence', 'updatedByUid', 'updatedAt'])`).
8. **Strict Schema & Size Bounds**: Every collection enforces `hasAll` + `hasOnly`, string `.size()` bounds matching `firebase-blueprint.json`, `isValidId()` path hardening, and server timestamp integrity (`request.time`).

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Admin Registration**: Non-admin creates `/users/{uid}` with `{ role: "admin", ... }`.
2. **Role Escalation Update**: Staff updates `/users/{uid}` changing `role` from `"staff"` to `"admin"`.
3. **PII Cross-User Read**: Staff A calls `get` on `/users/{staffB_uid}`.
4. **Email Spoof (Unverified Token)**: Token with admin email but `email_verified: false` attempts write to `/settings/institution`.
5. **Shadow Field Injection**: Staff creates `/receipts/{id}` with extra undocumented field `isApproved: true`.
6. **Identity Spoofing on Receipt**: Staff A creates `/receipts/{id}` with `createdByUid: "other_uid"`.
7. **Orphan Verification Record**: Staff creates `/verifications/{code}` pointing to a non-existent `receiptId` without batching the receipt creation.
8. **Verification Enumeration**: Anonymous or staff user attempts `list` on `/verifications`.
9. **Terminal State Reversal**: Non-admin attempts to update a `'voided'` receipt back to `status: 'valid'`.
10. **ID Poisoning**: Attacker attempts to create `/receipts/../../../bad$id` or 200-char ID.
11. **Backdated Timestamp Forgery**: Staff creates `/receipts/{id}` with client-supplied `createdAt` instead of `serverTimestamp()`.
12. **Unauthorized Template Mutation**: Staff updates `/settings/institution` trying to alter `institutionName` or `branches` instead of only incrementing `nextSequence`.
