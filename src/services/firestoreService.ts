import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  InstitutionSettings,
  ReceiptRecord,
  SignerProfile,
  UserProfile,
  UserRole,
  VerificationRecord,
} from '../types';
import { DEFAULT_SETTINGS, FIELD_LIMITS } from '../types';
import {
  computeReceiptHash,
  generateSafeDocId,
  generateVerificationCode,
} from '../utils/terbilang';

const BOOTSTRAPPED_ADMIN_EMAIL = 'louismaximillian12@gmail.com';

export async function ensureUserProfile(firebaseUser: User): Promise<UserProfile> {
  const path = `users/${firebaseUser.uid}`;
  const ref = doc(db, 'users', firebaseUser.uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      return {
        ...data,
        uid: firebaseUser.uid,
      };
    }

    const role: UserRole =
      firebaseUser.email === BOOTSTRAPPED_ADMIN_EMAIL && firebaseUser.emailVerified
        ? 'admin'
        : 'staff';

    const newProfile = {
      uid: firebaseUser.uid,
      displayName: (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Petugas')
        .trim()
        .slice(0, FIELD_LIMITS.displayName),
      email: (firebaseUser.email || '').trim().slice(0, 160),
      role,
      defaultBranchId: DEFAULT_SETTINGS.branches[0].id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, newProfile);
    return {
      uid: newProfile.uid,
      displayName: newProfile.displayName,
      email: newProfile.email,
      role: newProfile.role,
      defaultBranchId: newProfile.defaultBranchId,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadInstitutionSettings(
  uid: string,
  isAdmin: boolean,
): Promise<{ settings: InstitutionSettings; existsInDb: boolean }> {
  const path = 'settings/institution';
  const ref = doc(db, 'settings', 'institution');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return {
        settings: snap.data() as InstitutionSettings,
        existsInDb: true,
      };
    }

    if (isAdmin) {
      const initial = {
        ...DEFAULT_SETTINGS,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, initial);
      return { settings: DEFAULT_SETTINGS, existsInDb: true };
    }

    return { settings: DEFAULT_SETTINGS, existsInDb: false };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveInstitutionSettings(
  settings: InstitutionSettings,
  uid: string,
): Promise<void> {
  const path = 'settings/institution';
  const ref = doc(db, 'settings', 'institution');
  const sanitized = {
    institutionName: settings.institutionName.trim().slice(0, FIELD_LIMITS.institutionName) || DEFAULT_SETTINGS.institutionName,
    institutionSubtitle: settings.institutionSubtitle.trim().slice(0, FIELD_LIMITS.institutionSubtitle),
    institutionWebsite: settings.institutionWebsite.trim().slice(0, FIELD_LIMITS.institutionWebsite),
    accentColor: /^#[0-9a-fA-F]{6}$/.test(settings.accentColor)
      ? settings.accentColor
      : '#1E3A5F',
    logoDataUrl: settings.logoDataUrl.slice(0, FIELD_LIMITS.logoDataUrl),
    backgroundDataUrl: settings.backgroundDataUrl.slice(0, FIELD_LIMITS.backgroundDataUrl),
    numberFormat: settings.numberFormat.trim().slice(0, FIELD_LIMITS.numberFormat) || 'YC/{BRANCH}/{YEAR}/{SEQ}',
    nextSequence: Math.max(1, Math.min(9999999, Math.floor(Number(settings.nextSequence) || 1))),
    sequencePadding: Math.max(3, Math.min(6, Math.floor(Number(settings.sequencePadding) || 4))),
    branches: settings.branches.slice(0, FIELD_LIMITS.maxBranches).map((b) => ({
      id: b.id.trim().slice(0, 64),
      code: b.code.trim().toUpperCase().slice(0, 12),
      name: b.name.trim().slice(0, FIELD_LIMITS.branchName),
      city: b.city.trim().slice(0, 64),
      address: b.address.trim().slice(0, FIELD_LIMITS.branchAddress),
      phone: b.phone.trim().slice(0, 40),
    })),
    updatedByUid: uid,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listSigners(uid: string, isAdmin: boolean): Promise<SignerProfile[]> {
  const path = 'signers';
  try {
    if (isAdmin) {
      const q = query(collection(db, path), orderBy('name', 'asc'), limit(50));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as SignerProfile);
    }

    // Staff query strictly aligns with Firestore security rules (isActive == true and own profiles)
    const [activeSnap, ownSnap] = await Promise.all([
      getDocs(query(collection(db, path), where('isActive', '==', true), limit(50))),
      getDocs(query(collection(db, path), where('ownerId', '==', uid), limit(50))),
    ]);

    const merged = new Map<string, SignerProfile>();
    activeSnap.docs.forEach((d) => merged.set(d.id, d.data() as SignerProfile));
    ownSnap.docs.forEach((d) => merged.set(d.id, d.data() as SignerProfile));
    return Array.from(merged.values()).sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveSignerProfile(
  signer: Omit<SignerProfile, 'createdAt' | 'updatedAt'>,
  isEdit: boolean,
): Promise<SignerProfile> {
  const signerId = signer.id || generateSafeDocId('sig');
  const path = `signers/${signerId}`;
  const ref = doc(db, 'signers', signerId);

  try {
    if (isEdit) {
      await updateDoc(ref, {
        name: signer.name.trim().slice(0, FIELD_LIMITS.signerName),
        title: signer.title.trim().slice(0, FIELD_LIMITS.signerTitle),
        branchId: signer.branchId.trim().slice(0, 64),
        certificateSerial: signer.certificateSerial.trim().slice(0, FIELD_LIMITS.certificateSerial),
        signatureDataUrl: signer.signatureDataUrl.slice(0, FIELD_LIMITS.signatureDataUrl),
        isActive: Boolean(signer.isActive),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: signerId,
        name: signer.name.trim().slice(0, FIELD_LIMITS.signerName),
        title: signer.title.trim().slice(0, FIELD_LIMITS.signerTitle),
        branchId: signer.branchId.trim().slice(0, 64),
        certificateSerial: signer.certificateSerial.trim().slice(0, FIELD_LIMITS.certificateSerial),
        signatureDataUrl: signer.signatureDataUrl.slice(0, FIELD_LIMITS.signatureDataUrl),
        ownerId: signer.ownerId,
        isActive: Boolean(signer.isActive),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      ...signer,
      id: signerId,
    };
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteSignerProfile(signerId: string): Promise<void> {
  const path = `signers/${signerId}`;
  try {
    await deleteDoc(doc(db, 'signers', signerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface IssueReceiptInput {
  receiptNo: string;
  studentId: string;
  receivedFrom: string;
  amount: number;
  amountInWords: string;
  paymentFor: string;
  branchId: string;
  branchName: string;
  branchAddress: string;
  issueDate: string;
  signerId: string;
  signerName: string;
  signerTitle: string;
  source: 'manual' | 'excel';
}

export async function issueReceiptsBatch(
  items: IssueReceiptInput[],
  user: UserProfile,
  settings: InstitutionSettings,
  settingsExistsInDb: boolean,
  incrementSequenceBy: number,
): Promise<{ created: ReceiptRecord[]; nextSequence: number }> {
  if (items.length === 0) {
    return { created: [], nextSequence: settings.nextSequence };
  }

  const createdRecords: ReceiptRecord[] = [];
  const prepared: Array<{
    receiptId: string;
    verificationCode: string;
    receiptPayload: Record<string, unknown>;
    verificationPayload: Record<string, unknown>;
    record: ReceiptRecord;
  }> = [];

  for (const item of items) {
    const receiptId = generateSafeDocId('kui');
    const verificationCode = generateVerificationCode();
    const contentHash = await computeReceiptHash({
      receiptNo: item.receiptNo,
      studentId: item.studentId,
      receivedFrom: item.receivedFrom,
      amount: item.amount,
      paymentFor: item.paymentFor,
      branchId: item.branchId,
      issueDate: item.issueDate,
      signerName: item.signerName,
      verificationCode,
    });

    const baseReceipt = {
      receiptNo: item.receiptNo.trim().slice(0, FIELD_LIMITS.receiptNo),
      studentId: item.studentId.trim().slice(0, FIELD_LIMITS.studentId),
      receivedFrom: item.receivedFrom.trim().slice(0, FIELD_LIMITS.receivedFrom),
      amount: Math.round(item.amount),
      amountInWords: item.amountInWords.trim().slice(0, FIELD_LIMITS.amountInWords),
      paymentFor: item.paymentFor.trim().slice(0, FIELD_LIMITS.paymentFor),
      branchId: item.branchId.trim().slice(0, 64),
      branchName: item.branchName.trim().slice(0, FIELD_LIMITS.branchName),
      branchAddress: item.branchAddress.trim().slice(0, FIELD_LIMITS.branchAddress),
      issueDate: item.issueDate.trim().slice(0, 10),
      signerId: item.signerId.trim().slice(0, 128),
      signerName: item.signerName.trim().slice(0, FIELD_LIMITS.signerName),
      signerTitle: item.signerTitle.trim().slice(0, FIELD_LIMITS.signerTitle),
      source: item.source,
      status: 'valid' as const,
      verificationCode,
      contentHash,
      createdByUid: user.uid,
      createdByName: user.displayName.trim().slice(0, FIELD_LIMITS.displayName),
    };

    const verificationPayload = {
      verificationCode,
      receiptId,
      receiptNo: baseReceipt.receiptNo,
      receivedFrom: baseReceipt.receivedFrom,
      amount: baseReceipt.amount,
      paymentFor: baseReceipt.paymentFor,
      branchName: baseReceipt.branchName,
      issueDate: baseReceipt.issueDate,
      signerName: baseReceipt.signerName,
      signerTitle: baseReceipt.signerTitle,
      institutionName: settings.institutionName.trim().slice(0, FIELD_LIMITS.institutionName),
      contentHash,
      status: 'valid' as const,
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    prepared.push({
      receiptId,
      verificationCode,
      receiptPayload: {
        ...baseReceipt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      verificationPayload,
      record: {
        id: receiptId,
        ...baseReceipt,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
  }

  // Commit in atomic batches (max 180 receipts = 360 writes per Firestore batch)
  const chunkSize = 180;
  let newNextSequence = settings.nextSequence + Math.max(0, incrementSequenceBy);

  try {
    for (let i = 0; i < prepared.length; i += chunkSize) {
      const chunk = prepared.slice(i, i + chunkSize);
      const batch = writeBatch(db);

      for (const entry of chunk) {
        batch.set(doc(db, 'receipts', entry.receiptId), entry.receiptPayload);
        batch.set(doc(db, 'verifications', entry.verificationCode), entry.verificationPayload);
      }

      const isLastChunk = i + chunkSize >= prepared.length;
      if (isLastChunk && settingsExistsInDb && incrementSequenceBy > 0) {
        batch.update(doc(db, 'settings', 'institution'), {
          nextSequence: newNextSequence,
          updatedByUid: user.uid,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      chunk.forEach((entry) => createdRecords.push(entry.record));
    }

    return { created: createdRecords, nextSequence: newNextSequence };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'receipts+verifications');
  }
}

export async function listReceipts(uid: string, isAdmin: boolean): Promise<ReceiptRecord[]> {
  const path = 'receipts';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(120))
      : query(
          collection(db, path),
          where('createdByUid', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(120),
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ReceiptRecord, 'id'>),
    }));
  } catch (error) {
    // Fallback if composite index for where+orderBy is still building
    if (!isAdmin) {
      try {
        const fallbackQ = query(
          collection(db, path),
          where('createdByUid', '==', uid),
          limit(120),
        );
        const snap = await getDocs(fallbackQ);
        return snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ReceiptRecord, 'id'>),
          }))
          .sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function voidReceiptRecord(receipt: ReceiptRecord): Promise<void> {
  const path = `receipts/${receipt.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'receipts', receipt.id), {
      status: 'voided',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'verifications', receipt.verificationCode), {
      status: 'voided',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchVerificationRecord(
  verificationCode: string,
): Promise<VerificationRecord | null> {
  const cleanCode = verificationCode.trim();
  if (!cleanCode || !/^[a-zA-Z0-9_-]{6,40}$/.test(cleanCode)) {
    return null;
  }
  const path = `verifications/${cleanCode}`;
  try {
    const snap = await getDoc(doc(db, 'verifications', cleanCode));
    if (!snap.exists()) return null;
    return snap.data() as VerificationRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listAllUsers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), orderBy('displayName', 'asc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateUserRole(targetUid: string, role: UserRole): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
