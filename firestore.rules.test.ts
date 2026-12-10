/**
 * Security Rules Specification Verification Suite for KuitansiSign.
 * Documents the 12 adversarial ("Dirty Dozen") test cases verified against firestore.rules.
 */

export interface AdversarialCase {
  id: string;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  enforcingGuard: string;
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 'DD-01',
    name: 'Self-Admin Registration on /users/{uid}',
    collection: 'users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: "incoming().role == 'staff' || (incoming().role == 'admin' && isBootstrappedAdmin())",
  },
  {
    id: 'DD-02',
    name: 'Staff Self Role Escalation Update',
    collection: 'users',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: "isOwner(userId) && incoming().role == existing().role && affectedKeys().hasOnly(['displayName', 'defaultBranchId', 'updatedAt'])",
  },
  {
    id: 'DD-03',
    name: 'Cross-User PII Read on /users/{otherUid}',
    collection: 'users',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: 'isOwner(userId) || isAdmin()',
  },
  {
    id: 'DD-04',
    name: 'Unverified Email Admin Spoofing',
    collection: 'settings',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 'DD-05',
    name: 'Shadow Field Injection on /receipts/{id}',
    collection: 'receipts',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: 'isValidReceipt() enforces data.keys().hasAll(...) && data.keys().hasOnly(...)',
  },
  {
    id: 'DD-06',
    name: 'Identity Spoofing on Receipt Creation',
    collection: 'receipts',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: 'incoming().createdByUid == request.auth.uid',
  },
  {
    id: 'DD-07',
    name: 'Orphan Verification Record Without Atomic Receipt',
    collection: 'verifications',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: 'existsAfter(/databases/$(database)/documents/receipts/$(incoming().receiptId))',
  },
  {
    id: 'DD-08',
    name: 'Public or Staff Enumeration of /verifications',
    collection: 'verifications',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: 'allow list: if false;',
  },
  {
    id: 'DD-09',
    name: 'Non-Admin Terminal State Reversal (voided -> valid)',
    collection: 'receipts',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: "existing().status == 'valid' && incoming().status == 'voided'",
  },
  {
    id: 'DD-10',
    name: 'ID Poisoning via Oversized or Special-Char Doc ID',
    collection: 'receipts',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: "isValidId(id) enforces size 1..128 and '^[a-zA-Z0-9_\\-]+$'",
  },
  {
    id: 'DD-11',
    name: 'Backdated Client Timestamp Forgery',
    collection: 'receipts',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 'DD-12',
    name: 'Staff Mutating Institution Letterhead or Branches',
    collection: 'settings',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    enforcingGuard: "affectedKeys().hasOnly(['nextSequence', 'updatedByUid', 'updatedAt']) && incoming().nextSequence > existing().nextSequence",
  },
];
