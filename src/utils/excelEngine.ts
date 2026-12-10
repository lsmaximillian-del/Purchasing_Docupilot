import * as XLSX from 'xlsx';
import type { BranchInfo, ExcelParsedRow, InstitutionSettings } from '../types';
import { FIELD_LIMITS } from '../types';
import {
  formatReceiptNumber,
  getTodayIso,
  terbilangRupiah,
} from './terbilang';

const STANDARD_HEADERS = [
  'No. Kuitansi',
  'No. Induk',
  'Sudah Terima Dari',
  'Nominal (Rp)',
  'Untuk Pembayaran',
  'Cabang',
  'Tanggal (YYYY-MM-DD)',
  'Uang Sejumlah (Opsional)',
];

const MONTH_NAME_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  januari: '01',
  feb: '02',
  february: '02',
  februari: '02',
  mar: '03',
  march: '03',
  maret: '03',
  apr: '04',
  april: '04',
  may: '05',
  mei: '05',
  jun: '06',
  june: '06',
  juni: '06',
  jul: '07',
  july: '07',
  juli: '07',
  aug: '08',
  august: '08',
  agu: '08',
  agustus: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  okt: '10',
  oktober: '10',
  nov: '11',
  november: '11',
  nop: '11',
  nopember: '11',
  dec: '12',
  december: '12',
  des: '12',
  desember: '12',
};

export function downloadExcelTemplate(settings: InstitutionSettings): void {
  const today = getTodayIso();
  const branches = settings.branches;
  const b0 = branches[0];
  const b1 = branches[1] || b0;
  const b2 = branches[2] || b0;

  const sampleRows = [
    [
      '',
      'NIS-2026-0101',
      'Budi Santoso (Wali dari Dimas Pratama)',
      1750000,
      'Biaya SPP & Modul Kursus Bulan Desember 2026',
      b0?.name || 'Pusat Surabaya',
      today,
      '',
    ],
    [
      '',
      'NIS-2026-0102',
      'Siti Rahmawati',
      2500000,
      'Pelunasan Biaya Pendaftaran Program Intensif Semester Ganjil',
      b1?.name || 'Cabang Flores Surabaya',
      today,
      '',
    ],
    [
      '',
      'NIS-2026-0103',
      'Hendra Wijaya',
      950000,
      'Biaya Ujian Sertifikasi & Buku Panduan Praktikum',
      b2?.name || 'Cabang Tasikmalaya',
      today,
      '',
    ],
  ];

  const wsData = XLSX.utils.aoa_to_sheet([STANDARD_HEADERS, ...sampleRows]);
  wsData['!cols'] = [
    { wch: 24 },
    { wch: 18 },
    { wch: 36 },
    { wch: 18 },
    { wch: 46 },
    { wch: 26 },
    { wch: 20 },
    { wch: 36 },
  ];

  const guideRows = [
    ['Kolom', 'Wajib?', 'Keterangan & Format'],
    [
      'No. Kuitansi',
      'Opsional',
      `Kosongkan untuk penomoran otomatis (${settings.numberFormat}), atau isi nomor manual.`,
    ],
    ['No. Induk', 'Wajib', 'Nomor Induk Siswa / Pelanggan (maks 64 karakter).'],
    ['Sudah Terima Dari', 'Wajib', 'Nama lengkap pembayar atau wali murid (maks 160 karakter).'],
    ['Nominal (Rp)', 'Wajib', 'Angka nominal pembayaran dalam Rupiah, contoh: 1500000.'],
    ['Untuk Pembayaran', 'Wajib', 'Uraian transaksi / pembayaran kursus (maks 320 karakter).'],
    [
      'Cabang',
      'Wajib',
      `Isi nama atau kode cabang: ${branches.map((b) => `${b.name} (${b.code})`).join(', ')}.`,
    ],
    [
      'Tanggal (YYYY-MM-DD)',
      'Opsional',
      'Format YYYY-MM-DD atau "1 Dec 2026". Kosongkan untuk tanggal hari ini.',
    ],
    [
      'Uang Sejumlah (Opsional)',
      'Opsional',
      'Kosongkan agar sistem mengisi Terbilang otomatis dari Nominal (Rp).',
    ],
  ];
  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 26 }, { wch: 12 }, { wch: 74 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsData, 'Data Kuitansi');
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan Pengisian');

  XLSX.writeFile(wb, 'Template_Kuitansi_KuitansiSign.xlsx');
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function pickCell(row: Record<string, unknown>, aliases: string[]): string {
  // Check aliases in priority order so e.g. 'tgl' wins before a duplicate 'tanggal_1'
  const entries = Object.entries(row).map(([k, v]) => ({
    norm: normalizeKey(k),
    val: v,
  }));

  for (const alias of aliases) {
    const match = entries.find(
      (e) => e.norm === alias && e.val !== undefined && e.val !== null && String(e.val).trim() !== '',
    );
    if (match) {
      return String(match.val).trim();
    }
  }
  return '';
}

function pickRawDateValue(row: Record<string, unknown>): unknown {
  const priorityAliases = ['tgl', 'tanggalyyyymmdd', 'issuedate', 'tanggal', 'date'];
  const entries = Object.entries(row).map(([k, v]) => ({
    norm: normalizeKey(k),
    val: v,
  }));

  for (const alias of priorityAliases) {
    const match = entries.find((e) => {
      if (e.norm !== alias) return false;
      if (e.val === undefined || e.val === null) return false;
      const str = String(e.val).trim();
      if (!str) return false;
      // Skip course date ranges like "12 Des 2026 - 17 Apr 2027"
      if (str.includes(' - ')) return false;
      return true;
    });
    if (match) return match.val;
  }
  return '';
}

export function parseExcelDate(raw: unknown): string {
  if (!raw && raw !== 0) return getTodayIso();

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof raw === 'number' && raw > 25000 && raw < 80000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }

  const str = String(raw).trim();
  if (!str) return getTodayIso();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

  // Handle "1 Dec 2026", "01 Des 2026", "12 Desember 2026", "1-Dec-2026"
  const textDate = str.match(/^(\d{1,2})[\s/-]+([a-zA-Z]+)[\s/-]+(\d{2,4})$/);
  if (textDate) {
    const day = textDate[1].padStart(2, '0');
    const monthKey = textDate[2].toLowerCase();
    const month = MONTH_NAME_MAP[monthKey];
    let year = textDate[3];
    if (year.length === 2) year = `20${year}`;
    if (month) {
      return `${year}-${month}-${day}`;
    }
  }

  // Handle DD/MM/YYYY or DD-MM-YYYY
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const d = dmy[1].padStart(2, '0');
    const m = dmy[2].padStart(2, '0');
    const y = dmy[3];
    return `${y}-${m}-${d}`;
  }

  return str;
}

export function parseAmount(raw: string): number {
  if (!raw) return 0;
  let cleaned = raw.replace(/rp\.?/gi, '').replace(/\s+/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '').replace(/,\d{1,2}$/, '');
  } else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(cleaned)) {
    cleaned = cleaned.replace(/,/g, '').replace(/\.\d{1,2}$/, '');
  } else {
    cleaned = cleaned.replace(/[^\d.]/g, '');
  }
  const val = Math.round(Number(cleaned));
  return Number.isFinite(val) ? val : 0;
}

function matchBranch(rawBranch: string, branches: BranchInfo[]): BranchInfo | undefined {
  if (!rawBranch) return undefined;
  const q = rawBranch.trim().toLowerCase();
  return branches.find(
    (b) =>
      b.id.toLowerCase() === q ||
      b.code.toLowerCase() === q ||
      b.name.toLowerCase() === q ||
      b.name.toLowerCase().includes(q) ||
      q.includes(b.code.toLowerCase()) ||
      q.includes(b.city.toLowerCase()),
  );
}

/**
 * Re-validates a parsed Excel row after inline edits in the batch table.
 * Preserves user selection and automatically selects rows that become valid.
 */
export function revalidateExcelRow(
  row: ExcelParsedRow,
  branches: BranchInfo[],
  options?: { preserveWarnings?: string[]; autoSelectOnValid?: boolean },
): ExcelParsedRow {
  const errors: string[] = [];
  const warnings: string[] = options?.preserveWarnings ? [...options.preserveWarnings] : [];

  const receiptNo = row.receiptNo.trim();
  const studentId = row.studentId.trim();
  const receivedFrom = row.receivedFrom.trim();
  const paymentFor = row.paymentFor.trim();
  const issueDate = row.issueDate.trim();
  const amount = Math.round(Number(row.amount) || 0);

  if (!receiptNo) {
    errors.push('No. Kuitansi wajib diisi');
  } else if (receiptNo.length > FIELD_LIMITS.receiptNo) {
    errors.push(`No. Kuitansi maks ${FIELD_LIMITS.receiptNo} karakter`);
  }

  if (!studentId) {
    errors.push('No. Induk wajib diisi');
  } else if (studentId.length > FIELD_LIMITS.studentId) {
    errors.push(`No. Induk maks ${FIELD_LIMITS.studentId} karakter`);
  }

  if (!receivedFrom) {
    errors.push('Sudah Terima Dari wajib diisi');
  } else if (receivedFrom.length > FIELD_LIMITS.receivedFrom) {
    errors.push(`Nama pembayar maks ${FIELD_LIMITS.receivedFrom} karakter`);
  }

  if (!amount || amount <= 0) {
    errors.push('Nominal (Rp) harus lebih dari 0');
  } else if (amount > 1_000_000_000_000) {
    errors.push('Nominal melebihi batas maksimum');
  }

  if (!paymentFor) {
    errors.push('Untuk Pembayaran wajib diisi');
  } else if (paymentFor.length > FIELD_LIMITS.paymentFor) {
    errors.push(`Untuk Pembayaran maks ${FIELD_LIMITS.paymentFor} karakter`);
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
    errors.push('Format tanggal harus YYYY-MM-DD');
  }

  const branch = branches.find((b) => b.id === row.branchId) || branches[0];
  const wasValid = row.isValid;
  const isValid = errors.length === 0;

  let nextSelected = row.selected;
  if (!isValid) {
    nextSelected = false;
  } else if (!wasValid && (options?.autoSelectOnValid ?? true)) {
    nextSelected = true;
  }

  const amountInWords =
    row.amountInWords.trim() || (amount > 0 ? terbilangRupiah(amount) : '');

  return {
    ...row,
    receiptNo: receiptNo.slice(0, FIELD_LIMITS.receiptNo),
    studentId: studentId.slice(0, FIELD_LIMITS.studentId),
    receivedFrom: receivedFrom.slice(0, FIELD_LIMITS.receivedFrom),
    amount,
    amountInWords: amountInWords.slice(0, FIELD_LIMITS.amountInWords),
    paymentFor: paymentFor.slice(0, FIELD_LIMITS.paymentFor),
    branchId: branch?.id || row.branchId,
    branchName: branch?.name || row.branchName,
    branchAddress: branch
      ? `${branch.address} · Telp. ${branch.phone}`
      : row.branchAddress,
    issueDate,
    errors,
    warnings,
    isValid,
    selected: nextSelected,
  };
}

export async function parseExcelFile(
  file: File,
  settings: InstitutionSettings,
): Promise<ExcelParsedRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File tidak memiliki sheet yang dapat dibaca.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: true,
  });

  if (rawRows.length === 0) {
    throw new Error('File Excel kosong atau tidak memiliki baris data di bawah header.');
  }

  let seqCursor = settings.nextSequence;
  const parsedRows: ExcelParsedRow[] = [];

  rawRows.forEach((row, idx) => {
    const rawReceiptNo = pickCell(row, [
      'nokwitansi',
      'nokuitansi',
      'nomorkwitansi',
      'nomorkuitansi',
      'receiptno',
      'kwitansi',
      'kuitansi',
    ]);
    const studentId = pickCell(row, [
      'noinduk',
      'nomorinduk',
      'nis',
      'studentid',
      'idpelanggan',
      'idsiswa',
    ]);
    const receivedFrom = pickCell(row, [
      'sudahterimadari',
      'terimadari',
      'namamurid',
      'namasiswa',
      'namapembayar',
      'nama',
      'pembayar',
      'murid',
      'siswa',
      'receivedfrom',
      'studentname',
    ]);
    const rawAmount = pickCell(row, [
      'nominalrp',
      'nominal',
      'amount',
      'amount1',
      'jumlah',
      'total',
      'rp',
    ]);
    const rawDetails = pickCell(row, [
      'untukpembayaran',
      'details',
      'detail',
      'pembayaran',
      'keterangan',
      'uraian',
      'deskripsi',
      'paymentfor',
    ]);
    // If Yong Chun spreadsheet includes a second TANGGAL column with course period ("12 Des 2026 - 17 Apr 2027"), append it cleanly
    const periodRange = pickCell(row, ['tanggal1', 'periode', 'period']);
    const paymentFor =
      rawDetails && periodRange && periodRange.includes('-') && !rawDetails.includes(periodRange)
        ? `${rawDetails} (${periodRange})`
        : rawDetails;

    const rawBranch = pickCell(row, [
      'cabang',
      'cabanglokasi',
      'lokasi',
      'branch',
      'kodecabang',
    ]);
    const rawDateCell = pickRawDateValue(row);
    const customTerbilang = pickCell(row, [
      'uangsejumlahopsional',
      'uangsejumlah',
      'terbilang',
      'amountinwords',
    ]);

    // Skip completely empty trailing rows
    if (!studentId && !receivedFrom && !rawAmount && !paymentFor && !rawReceiptNo) {
      return;
    }

    const warnings: string[] = [];
    let matchedBranch = matchBranch(rawBranch, settings.branches);
    if (!rawBranch) {
      matchedBranch = settings.branches[0];
      warnings.push(`Cabang default: ${matchedBranch?.name || 'Pusat'}`);
    } else if (!matchedBranch) {
      matchedBranch = settings.branches[0];
      warnings.push(`Cabang "${rawBranch}" tidak dikenali — pilih cabang di kolom Cabang`);
    }

    const issueDate = parseExcelDate(rawDateCell);
    const activeBranch = matchedBranch || settings.branches[0];

    let receiptNo = rawReceiptNo;
    if (!receiptNo) {
      receiptNo = formatReceiptNumber(
        settings.numberFormat,
        activeBranch,
        seqCursor,
        settings.sequencePadding,
        /^\d{4}-\d{2}-\d{2}$/.test(issueDate) ? issueDate : getTodayIso(),
      );
      seqCursor += 1;
    }

    const amount = parseAmount(rawAmount);
    const amountInWords = customTerbilang
      ? customTerbilang.slice(0, FIELD_LIMITS.amountInWords)
      : amount > 0
        ? terbilangRupiah(amount).slice(0, FIELD_LIMITS.amountInWords)
        : '';

    const initialRow: ExcelParsedRow = {
      rowIndex: idx + 2,
      receiptNo,
      studentId,
      receivedFrom,
      amount,
      amountInWords,
      paymentFor,
      branchId: activeBranch?.id || 'pusat-surabaya',
      branchName: activeBranch?.name || 'Pusat Surabaya',
      branchAddress: activeBranch
        ? `${activeBranch.address} · Telp. ${activeBranch.phone}`
        : '',
      issueDate,
      errors: [],
      warnings: [],
      isValid: false,
      selected: false,
    };

    parsedRows.push(
      revalidateExcelRow(initialRow, settings.branches, {
        preserveWarnings: warnings,
        autoSelectOnValid: true,
      }),
    );
  });

  if (parsedRows.length === 0) {
    throw new Error('Tidak ditemukan baris data valid pada file Excel.');
  }

  return parsedRows;
}
