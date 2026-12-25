# Firestore Security Specification (Thanh Văn Accounts & Credits)

## 1. Data Invariants
1. **PII Isolation**: `/users/{uid}` stores user `email`. No non-owner, non-admin authenticated user may `get` or `list` another user's document.
2. **No Self-Privilege Escalation**: A non-admin user creating `/users/{uid}` MUST set `uid == request.auth.uid`, `email == request.auth.token.email`, `role == 'user'`, `tier == 'free'`, `status == 'active'`, `totalUsed == 0`, and `credits` strictly bounded to the Free starter allotment (<= 30 or configured `freeStarterCredits`).
3. **Monotonic Credit Deduction for Non-Admins**: A non-admin user updating `/users/{uid}` can ONLY either:
   - sync safe profile metadata (`displayName`, `photoURL`, `updatedAt`), OR
   - decrease `credits` (`incoming().credits < existing().credits && incoming().credits >= 0`) while incrementing `totalUsed` by the exact delta (`existing().credits - incoming().credits`). They can NEVER increase `credits`, reset `totalUsed`, or alter `tier`, `role`, `status`, `email`, `uid`, `note`, or `createdAt`.
4. **Master Gate & Immutability for Usage Logs**: `/users/{uid}/usageLogs/{logId}` requires parent `/users/{uid}` to exist, restricts `uid` to match path & auth, blocks non-admins from writing `admin_adjust` or negative costs, and forbids all `update`/`delete` mutations.
5. **Email Verification & Temporal Integrity**: All write operations require `request.auth.token.email_verified == true` and enforce `request.time` for `createdAt` / `updatedAt`.
6. **Admin Protection**: Only verified bootstrapped owner (`ard9cj@gmail.com` with `email_verified == true`) or explicit `/admins/{uid}` members can manage tiers, credits, account status, and `/settings/quota`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Admin Registration**: User registers `/users/{uid}` with `role: "admin", tier: "vip", credits: 99999`.
2. **Self-Credit Top-Up**: Free user updates own `/users/{uid}` setting `credits: 500` (greater than existing `30`).
3. **Self-Tier Upgrade**: Free user updates own `/users/{uid}` setting `tier: "vip"`.
4. **Self-Unsuspend**: Suspended user updates own `/users/{uid}` setting `status: "active"`.
5. **Shadow Ghost Field Injection**: User updates own `/users/{uid}` adding `isPremium: true` (blocked by `hasOnly`).
6. **PII Cross-Read**: User A executes `get(/users/userB)` or `list(/users)` without admin privileges.
7. **Unverified Admin Email Spoof**: Caller has `email: "ard9cj@gmail.com"` with `email_verified: false`.
8. **Invalid Path ID Poisoning**: Caller attempts `create` at `/users/../../evil` or 200-char ID.
9. **Client Timestamp Forgery**: Caller creates `/users/{uid}` with backdated `createdAt` (`!= request.time`).
10. **Fake Usage Log Tampering**: User attempts to `update` or `delete` an existing `/users/{uid}/usageLogs/{logId}` or create one with `action: "admin_adjust"` and `cost: -500`.
11. **Non-Admin Settings Poisoning**: Regular user tries to update `/settings/quota` to set `costTts: 0` and `freeStarterCredits: 9999`.
12. **Orphaned Usage Log**: Caller attempts to create `/users/{nonExistentUid}/usageLogs/{logId}` without an existing parent user document.
