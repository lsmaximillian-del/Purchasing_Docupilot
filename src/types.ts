import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'admin' | 'staff';

export type ActiveTab =
  | 'manual'
  | 'excel'
  | 'cryptosign'
  | 'archive'
  | 'signers'
  | 'settings';

export interface CertificateMetadata {
  commonName: string;
  organization: string;
  organizationalUnit: string;
  country: string;
  email: string;
  issuerCommonName: string;
  serialNumber: string;
  validFrom: string;
  validTo: string;
  fingerprintSha256: string;
  isSelfSigned: boolean;
  isExpired: boolean;
}

export interface ActiveP12Session {
  file: File;
  password: string;
  certInfo: CertificateMetadata;
  logoFile: File | null;
  logoPreviewUrl: string;
  useDefaultLogo: boolean;
  lockDocument: boolean;
  reason: string;
  location: string;
  applyToReceipts: boolean;
}

export interface BranchInfo {
  id: string;
  code: string;
  name: string;
  city: string;
  address: string;
  phone: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  defaultBranchId?: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface SignerProfile {
  id: string;
  name: string;
  title: string;
  branchId: string;
  certificateSerial: string;
  signatureDataUrl: string;
  ownerId: string;
  isActive: boolean;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface InstitutionSettings {
  institutionName: string;
  institutionSubtitle: string;
  institutionWebsite: string;
  accentColor: string;
  logoDataUrl: string;
  backgroundDataUrl: string;
  numberFormat: string;
  nextSequence: number;
  sequencePadding: number;
  branches: BranchInfo[];
  updatedByUid?: string;
  updatedAt?: Timestamp | Date;
}

export interface ReceiptRecord {
  id: string;
  receiptNo: string;
  studentId: string;
  receivedFrom: string;
  amount: number;
  amountInWords: string;
  paymentFor: string;
  branchId: string;
  branchName: string;
  branchAddress: string;
  issueDate: string; // YYYY-MM-DD
  signerId: string;
  signerName: string;
  signerTitle: string;
  source: 'manual' | 'excel';
  status: 'valid' | 'voided';
  verificationCode: string;
  contentHash: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface VerificationRecord {
  verificationCode: string;
  receiptId: string;
  receiptNo: string;
  receivedFrom: string;
  amount: number;
  paymentFor: string;
  branchName: string;
  issueDate: string;
  signerName: string;
  signerTitle: string;
  institutionName: string;
  contentHash: string;
  status: 'valid' | 'voided';
  createdByUid: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface ReceiptFormDraft {
  receiptNo: string;
  autoNumber: boolean;
  studentId: string;
  receivedFrom: string;
  amountRaw: string;
  amount: number;
  amountInWords: string;
  autoTerbilang: boolean;
  paymentFor: string;
  branchId: string;
  issueDate: string;
  signerId: string;
}

export interface ExcelParsedRow {
  rowIndex: number;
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
  errors: string[];
  warnings: string[];
  isValid: boolean;
  selected: boolean;
}

// Validation limits synchronized verbatim with firebase-blueprint.json
export const FIELD_LIMITS = {
  displayName: 120,
  receiptNo: 64,
  studentId: 64,
  receivedFrom: 160,
  amountInWords: 320,
  paymentFor: 320,
  branchName: 120,
  branchAddress: 240,
  signerName: 120,
  signerTitle: 120,
  certificateSerial: 80,
  institutionName: 160,
  institutionSubtitle: 200,
  institutionWebsite: 160,
  numberFormat: 64,
  signatureDataUrl: 90000,
  logoDataUrl: 120000,
  backgroundDataUrl: 250000,
  maxBranches: 10,
} as const;

export const DEFAULT_BRANCHES: BranchInfo[] = [
  {
    id: 'pusat-surabaya',
    code: 'SBY',
    name: 'Pusat Surabaya',
    city: 'Surabaya',
    address:
      'Jl. SUKO SEMOLO No. 154 - 156, Ruko Araya Galaxy Bumi Permai Blok i1 No. 7 - 8, Surabaya, Jawa Timur',
    phone: '+6231-595 2358 / +6281 7527 8787',
  },
  {
    id: 'flores-surabaya',
    code: 'FLS',
    name: 'Cabang Flores Surabaya',
    city: 'Surabaya',
    address: 'Jl. FLORES 20, Surabaya, Jawa Timur - Indonesia',
    phone: '+6231 501 7636 | 501 4839 / +62812 907 111 88',
  },
  {
    id: 'tasikmalaya',
    code: 'TSM',
    name: 'Cabang Tasikmalaya',
    city: 'Tasikmalaya',
    address: 'RUKO PERMATA REGENCY Tasikmalaya Blok C No. 11, Jawa Barat',
    phone: '+62823 4040 1408',
  },
];

export const DEFAULT_SETTINGS: InstitutionSettings = {
  institutionName: 'YONG CHUN Chinese Language Center',
  institutionSubtitle: 'Lembaga Kursus Bahasa Mandarin',
  institutionWebsite: 'Pusat Surabaya · Cabang Flores Surabaya · Cabang Tasikmalaya',
  accentColor: '#00979C',
  logoDataUrl: '',
  backgroundDataUrl: '',
  numberFormat: 'YC/{BRANCH}/{YEAR}/{SEQ}',
  nextSequence: 1,
  sequencePadding: 4,
  branches: DEFAULT_BRANCHES,
};
