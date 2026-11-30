# Z3X Finance Portal — Security Specification (Phase 0)

## 1. Data Invariants
1. All fleet documents under `/users/{userId}/...` must enforce `data.userId == userId` and `request.auth.uid == userId` (or verified `SUPER_ADMIN` with `email_verified == true`).
2. `depositCents` and `dailyInstallmentCents` on a `Device` document are immutable after creation.
3. Once a `Device` reaches terminal `lockState == 'RELEASED'`, only a verified `SUPER_ADMIN` may modify or delete it.
4. `DeviceCommand` documents require an existing parent `Device` document (`exists()`) and can only be updated while `existing().status == 'PENDING'`, modifying only `['status', 'updatedAt']`.
5. `DevicePayment` and `AuditLog` documents are strictly append-only (`update` and `delete` denied).
6. `StaffMember` documents may only be created, updated, or deleted by a verified `SUPER_ADMIN`.
7. All `createdAt` and `updatedAt` fields must equal `request.time`, and `createdAt` is immutable on update.
8. Every `allow list` query rule explicitly evaluates `resource.data.userId == request.auth.uid` (or `isSuperAdmin()`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Shadow Field Injection on Device Create**: `{ ..., "isVerified": true }` -> rejected by `hasOnly(...)`.
2. **Unverified Admin Email Spoof**: Auth token with `email: "kelvinkirui30@gmail.com"`, `email_verified: false` -> rejected by `isSignedIn()`.
3. **Cross-Tenant Device Read (`get`)**: User B requests `get(/users/userA/devices/dev_1)` -> rejected by `isOwner(userId)`.
4. **Cross-Tenant List Scrape**: User B runs unfiltered `collectionGroup('payments')` without `where('userId', '==', userB)` -> rejected by `resource.data.userId == request.auth.uid`.
5. **Immutable Deposit Tampering**: Update `depositCents` on an existing device -> rejected by `incoming().depositCents == existing().depositCents`.
6. **Immutable Daily Rate Tampering**: Update `dailyInstallmentCents` on an existing device -> rejected by `incoming().dailyInstallmentCents == existing().dailyInstallmentCents`.
7. **Terminal `RELEASED` Override by Non-SuperAdmin**: Tenant owner attempts to modify device after `lockState == 'RELEASED'` -> rejected by `existing().lockState != 'RELEASED' || isSuperAdmin()`.
8. **Orphaned Command Write**: Create `commands/cmd_1` for non-existent `deviceId` -> rejected by `exists(...)`.
9. **Post-Applied Command Tampering**: Update command `commandType` or update when `status == 'APPLIED'` -> rejected by `existing().status == 'PENDING'` & `affectedKeys().hasOnly(['status', 'updatedAt'])`.
10. **Audit Log Erasure / Edit**: Update or delete an `auditLogs/{logId}` document -> rejected by `allow update, delete: if false`.
11. **Privilege Escalation in Staff Roster**: Non-SuperAdmin creates/updates `/users/{uid}/staff/{id}` with `role: 'SUPER_ADMIN'` -> rejected by `isSuperAdmin()`.
12. **Resource Poisoning / Oversized String / Fake Timestamp**: `noticeText` of 5,000 chars or backdated `createdAt` != `request.time` -> rejected by `.size() <= 300` and `incoming().createdAt == request.time`.
