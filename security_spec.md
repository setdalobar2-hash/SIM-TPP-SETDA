# Security Specification: SIP-TPP Setda Lombok Barat Firestore Rules

## 1. Data Invariants
1. **Identity & Email Verification**: Every read or write requires an authenticated user with `request.auth.token.email_verified == true`.
2. **PII Isolation**: User email addresses live strictly under `/users/{userId}/private/info` and are readable/writable only by the owning user (`request.auth.uid == userId`) or a verified admin (`isAdmin()`).
3. **Self-Assigned Role Prevention**: A regular user creating `/users/{userId}` can only assign `role: 'OPERATOR'`. Elevated roles (`'ADMIN BAGIAN UMUM'`) cannot be self-assigned unless verified as `isAdmin()`.
4. **Master Gate Relational Sync**: Employees and daily logs under `/users/{userId}/periods/{periodId}/...` verify parent `/users/{userId}/periods/{periodId}` existence and ownership via `get()` on single-document operations (`get`, `create`, `update`, `delete`), while `list` queries enforce `resource.data.ownerId == request.auth.uid` without `get()`/`exists()` calls.
5. **Immutable Audit Trail & Ownership**: `createdAt`, `uid`, and `ownerId` are immutable once written; `auditLogs` cannot be modified or deleted by non-admins once recorded.
6. **Temporal Integrity & Strict Allowlists**: All `createdAt` and `updatedAt` fields must equal `request.time`; every entity enforces exact key allowlists (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update) and explicit string length/ID regex bounds (`^[a-zA-Z0-9_\-]+$`).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Shadow Field Injection on Employee Create**: Payload includes an extra undeclared field `isVerified: true` alongside required fields.
2. **Privilege Escalation on Profile Create**: Non-admin user creates `/users/{uid}` with `role: 'ADMIN BAGIAN UMUM'`.
3. **Email Spoofing Without Verification**: Attacker sets `email: 'setdalobar2@gmail.com'` with `email_verified: false`.
4. **Cross-User PII Read**: Authenticated User B reads `/users/{userA}/private/info`.
5. **Cross-User Workspace List Scrape**: User B runs `list` on `/users/{userA}/periods` or `/users/{userA}/periods/2026-10/employees`.
6. **ID Poisoning Attack**: Attacker writes document to `/users/{uid}/periods/bad$id_with_spaces_and_1500_chars...`.
7. **Timestamp Forgery**: Client sends `createdAt: Timestamp.fromDate(new Date('2020-01-01'))` instead of `serverTimestamp()`.
8. **Immortal Owner Hijack on Update**: Attacker updates `/users/{uid}/periods/2026-10` changing `ownerId` to another UID.
9. **Orphaned Subcollection Write**: Attacker creates `/users/{uid}/periods/nonexistent-period/employees/emp-1` when parent period document does not exist.
10. **Audit Log Tampering**: Non-admin user attempts `update` or `delete` on `/users/{uid}/auditLogs/{logId}`.
11. **Value Type Poisoning on Update**: Attacker updates `tppDasar` with a string `"99999999"` or negative number `-5000`.
12. **Terminal Signatory Lock Bypass**: Non-admin attempts to modify signatories or period metadata once `signatories.statusValidasiBkpsdm == 'SESUAI'` without admin override.
