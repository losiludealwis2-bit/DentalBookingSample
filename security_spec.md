# Security Specification — Nordic Dental Care

## 1. Data Invariants
1. **PII Isolation**: Patient personally identifiable information (`patientName`, `patientEmail`, `patientPhone`, `notes`) lives exclusively in `/bookings/{bookingId}` and `/notifications/{notificationId}` and can never be read or listed by non-owners unless `isAdmin()` is true.
2. **Real-Time Availability Without PII**: Public schedule visibility is served from `/dentists/{dentistId}` and `/slots/{slotId}`, which hold zero patient PII.
3. **Atomic Slot Locking**: Creating a booking in `/bookings/{bookingId}` MUST atomically create/bind `/slots/{slotId}` in the same Firestore `writeBatch` (`getAfter(...).data.bookingId == bookingId`), preventing double-booking or orphaned slots.
4. **Identity & Timestamp Integrity**: Every user write requires `request.auth != null && request.auth.token.email_verified == true`. `patientUid` must equal `request.auth.uid`, and `createdAt`/`updatedAt` must equal `request.time`.
5. **Terminal State Locking**: Once a booking reaches `'completed'` or `'cancelled'`, non-admin patients cannot transition it back to `'pending'` or `'confirmed'`.
6. **Admin Verification**: `isAdmin()` checks `request.auth.token.email_verified == true` alongside the bootstrapped admin email or `/admins/{uid}` existence.

## 2. "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Shadow Field Injection on Booking Create**: `{ ..., isAdmin: true }` -> Blocked by `keys().hasOnly(...)`.
2. **Identity Spoofing on Booking Create**: `{ patientUid: "other_user_uid", ... }` -> Blocked by `incoming().patientUid == request.auth.uid`.
3. **Status Shortcutting on Booking Create**: `{ status: "confirmed", ... }` -> Blocked by `incoming().status == 'pending'`.
4. **Orphaned Booking Without Slot Lock**: Creating `/bookings/{id}` without creating `/slots/{slotId}` in the same batch -> Blocked by `getAfter(/databases/$(database)/documents/slots/$(incoming().slotId)).data.bookingId == bookingId`.
5. **Unverified Email Spoof**: Signed-in user with `email_verified: false` claiming `email: "losiludealwis@gmail.com"` -> Blocked by `email_verified == true`.
6. **Patient Reading Another Patient's Booking**: `get(/bookings/{otherId})` or `list(/bookings)` without `where('patientUid', '==', auth.uid)` -> Blocked by `resource.data.patientUid == request.auth.uid || isAdmin()`.
7. **Patient Re-Opening Cancelled Booking**: Updating a `'cancelled'` booking back to `'pending'` -> Blocked by terminal state lock.
8. **Patient Updating Someone Else's Slot Lock**: Deleting `/slots/{slotId}` where `bookedByUid != request.auth.uid` or `status == 'blocked'` -> Blocked by owner + status guard.
9. **ID Poisoning**: Creating `/bookings/invalid$$id` or a 1KB document ID -> Blocked by `isValidId()`.
10. **Payload Exhaustion ("Denial of Wallet")**: Submitting a 10KB `notes` string -> Blocked by `notes.size() <= 500`.
11. **Mutating Immutable Timestamps**: Updating `createdAt` on booking update -> Blocked by `incoming().createdAt == existing().createdAt`.
12. **Non-Admin Modifying Dentist Roster or Blocking Slots**: Patient writing to `/dentists/{id}` or creating `/slots/{id}` with `status: 'blocked'` -> Blocked by `isAdmin()`.
