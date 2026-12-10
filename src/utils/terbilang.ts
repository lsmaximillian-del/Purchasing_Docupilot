import type { BranchInfo } from '../types';

const SATUAN = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
];

function convertChunk(n: number): string {
  if (n < 12) {
    return SATUAN[n];
  }
  if (n < 20) {
    return `${convertChunk(n - 10)} Belas`;
  }
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const rem = n % 10;
    return `${SATUAN[tens]} Puluh${rem > 0 ? ` ${convertChunk(rem)}` : ''}`;
  }
  if (n < 200) {
    const rem = n - 100;
    return `Seratus${rem > 0 ? ` ${convertChunk(rem)}` : ''}`;
  }
  if (n < 1000) {
    const hundreds = Math.floor(n / 100);
    const rem = n % 100;
    return `${SATUAN[hundreds]} Ratus${rem > 0 ? ` ${convertChunk(rem)}` : ''}`;
  }
  if (n < 2000) {
    const rem = n - 1000;
    return `Seribu${rem > 0 ? ` ${convertChunk(rem)}` : ''}`;
  }
  if (n < 1_000_000) {
    const thousands = Math.floor(n / 1000);
    const rem = n % 1000;
    return `${convertChunk(thousands)} Ribu${rem > 0 ? ` ${convertChunk(rem)}` : ''}`;
  }
  if (n < 1_000_000_000) {
    const millions = Math.floor(n / 1_000_000);
    const rem = n % 1_000_000;
    return `${convertChunk(millions)} Juta${rem > 0 ? ` ${convertChunk(rem)}` : ''}`;
  }
  if (n < 1_000_000_000_000) {
    const billions = Math.floor(n / 1_000_000_000);
    const rem = n % 1_000_000_000;
    return `${convertChunk(billions)} Miliar${rem > 0 ? ` ${convertChunk(rem)}` : ''}`;
  }
  const trillions = Math.floor(n / 1_000_000_000_000);
  const rem = n % 1_000_000_000_000;
  return `${convertChunk(trillions)} Triliun${rem > 0 ? ` ${convertChunk(rem)}` : ''}`;
}

export function terbilangRupiah(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    return '';
  }
  const rounded = Math.round(amount);
  const words = convertChunk(rounded).replace(/\s+/g, ' ').trim();
  return `${words} Rupiah`;
}

export function formatRupiah(amount: number): string {
  if (!Number.isFinite(amount)) return 'Rp 0';
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
}

export function parseCurrencyInput(raw: string): number {
  const cleaned = raw.replace(/[^\d]/g, '');
  if (!cleaned) return 0;
  const parsed = Number.parseInt(cleaned, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function formatTanggalIndonesia(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return isoDate || '-';
  }
  const [y, m, d] = isoDate.split('-').map((v) => Number.parseInt(v, 10));
  const monthName = MONTHS_ID[m - 1] ?? '';
  return `${d} ${monthName} ${y}`;
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDigitalSignatureTimestamp(
  issueDate?: string,
  createdAt?: Date | { toDate?: () => Date } | null,
): { dateDot: string; timeWib: string; tzOffset: string } {
  let dt: Date;
  if (createdAt instanceof Date) {
    dt = createdAt;
  } else if (createdAt && typeof createdAt.toDate === 'function') {
    dt = createdAt.toDate();
  } else {
    dt = new Date();
  }

  // Format time in Asia/Jakarta (WIB, UTC+7)
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(dt);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const fallbackDateDot = `${get('year')}.${get('month')}.${get('day')}`;
  const dateDot =
    issueDate && /^\d{4}-\d{2}-\d{2}$/.test(issueDate)
      ? issueDate.replace(/-/g, '.')
      : fallbackDateDot;

  const timeWib = `${get('hour')}:${get('minute')}:${get('second')}`;
  return {
    dateDot,
    timeWib,
    tzOffset: "+07'00'",
  };
}

export function formatReceiptNumber(
  pattern: string,
  branch: BranchInfo | undefined,
  sequence: number,
  padding: number,
  isoDate?: string,
): string {
  const dateStr = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? isoDate : getTodayIso();
  const [year, month] = dateStr.split('-');
  const seqStr = String(Math.max(1, Math.floor(sequence))).padStart(
    Math.min(6, Math.max(3, padding || 4)),
    '0',
  );
  const branchCode = (branch?.code || 'PST').toUpperCase();

  return (pattern || 'YC/{BRANCH}/{YEAR}/{SEQ}')
    .replace(/\{BRANCH\}/gi, branchCode)
    .replace(/\{YEAR\}/gi, year)
    .replace(/\{MONTH\}/gi, month)
    .replace(/\{SEQ\}/gi, seqStr);
}

export function generateVerificationCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < bytes.length; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  const year = new Date().getFullYear();
  return `KS-${year}-${suffix}`;
}

export function generateSafeDocId(prefix: string): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let token = '';
  for (let i = 0; i < bytes.length; i++) {
    token += chars[bytes[i] % chars.length];
  }
  return `${prefix}_${Date.now().toString(36)}_${token}`;
}

export async function computeReceiptHash(payload: {
  receiptNo: string;
  studentId: string;
  receivedFrom: string;
  amount: number;
  paymentFor: string;
  branchId: string;
  issueDate: string;
  signerName: string;
  verificationCode: string;
}): Promise<string> {
  const canonical = [
    payload.receiptNo.trim(),
    payload.studentId.trim(),
    payload.receivedFrom.trim(),
    String(Math.round(payload.amount)),
    payload.paymentFor.trim(),
    payload.branchId.trim(),
    payload.issueDate.trim(),
    payload.signerName.trim(),
    payload.verificationCode.trim(),
  ].join('|');

  const data = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function buildPdfFilename(receiptNo: string, receivedFrom: string): string {
  const safeNo = receiptNo
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 40);
  const safeName = receivedFrom
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 40);
  return `Kuitansi_${safeNo || 'DOC'}_${safeName || 'Pembayar'}.pdf`;
}

export function getVerificationUrl(verificationCode: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://kuitansisign.app';
  return `${origin}/?verify=${encodeURIComponent(verificationCode)}`;
}
