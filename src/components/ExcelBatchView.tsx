import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  FileKey2,
  FileSpreadsheet,
  FolderArchive,
  Lock,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ActiveP12Session,
  ExcelParsedRow,
  InstitutionSettings,
  ReceiptRecord,
  SignerProfile,
  UserProfile,
} from '../types';
import { FIELD_LIMITS } from '../types';
import { issueReceiptsBatch } from '../services/firestoreService';
import {
  downloadExcelTemplate,
  parseExcelFile,
  revalidateExcelRow,
} from '../utils/excelEngine';
import { generateAndDownloadBatchZip } from '../utils/pdfEngine';
import {
  formatReceiptNumber,
  formatRupiah,
  getTodayIso,
  parseCurrencyInput,
  terbilangRupiah,
} from '../utils/terbilang';
import { DEFAULT_DIGITAL_SIGNER_NAME } from '../utils/templateLayout';
import { ReceiptPreviewCard } from './ReceiptPreviewCard';

interface ExcelBatchViewProps {
  user: UserProfile;
  settings: InstitutionSettings;
  settingsExistsInDb: boolean;
  signers: SignerProfile[];
  p12Session: ActiveP12Session | null;
  onIssued: (created: ReceiptRecord[], nextSequence: number) => void;
  onOpenSigners: () => void;
  onOpenCryptoSign: () => void;
}

type RowFilterMode = 'all' | 'incomplete' | 'valid';

export function ExcelBatchView({
  user,
  settings,
  settingsExistsInDb,
  signers,
  p12Session,
  onIssued,
  onOpenSigners,
  onOpenCryptoSign,
}: ExcelBatchViewProps) {
  const activeSigners = useMemo(
    () => signers.filter((s) => s.isActive),
    [signers],
  );

  const [signerId, setSignerId] = useState('');
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ExcelParsedRow[]>([]);
  const [rowFilter, setRowFilter] = useState<RowFilterMode>('all');
  const [parseError, setParseError] = useState('');
  const [editingRowIndex, setEditingRowIndex] = useState<number | null>(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [batchSuccess, setBatchSuccess] = useState<{
    count: number;
    zipFilename: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedSigner = useMemo(
    () => (signerId ? activeSigners.find((s) => s.id === signerId) || null : null),
    [activeSigners, signerId],
  );

  const editingRow = useMemo(
    () =>
      editingRowIndex !== null
        ? rows.find((r) => r.rowIndex === editingRowIndex) || null
        : null,
    [rows, editingRowIndex],
  );

  const summary = useMemo(() => {
    const total = rows.length;
    const valid = rows.filter((r) => r.isValid).length;
    const invalid = total - valid;
    const selectedRows = rows.filter((r) => r.isValid && r.selected);
    const totalNominal = selectedRows.reduce((sum, r) => sum + r.amount, 0);
    return { total, valid, invalid, selectedCount: selectedRows.length, totalNominal };
  }, [rows]);

  const visibleRows = useMemo(() => {
    if (rowFilter === 'incomplete') return rows.filter((r) => !r.isValid);
    if (rowFilter === 'valid') return rows.filter((r) => r.isValid);
    return rows;
  }, [rows, rowFilter]);

  const handleFile = async (file: File) => {
    setParseError('');
    setBatchSuccess(null);
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      setParseError('Format file tidak didukung. Unggah file .xlsx, .xls, atau .csv.');
      return;
    }

    try {
      const parsed = await parseExcelFile(file, settings);
      setFileName(file.name);
      setRows(parsed);
      setRowFilter('all');
    } catch (err) {
      setRows([]);
      setFileName('');
      setParseError(
        err instanceof Error ? err.message : 'Gagal membaca file Excel.',
      );
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const handleLoadSampleBatch = () => {
    setParseError('');
    setBatchSuccess(null);
    const today = getTodayIso();
    const b0 = settings.branches[0];
    const b1 = settings.branches[1] || b0;
    const b2 = settings.branches[2] || b0;

    const rawSamples: ExcelParsedRow[] = [
      {
        rowIndex: 2,
        receiptNo: formatReceiptNumber(
          settings.numberFormat,
          b0,
          settings.nextSequence,
          settings.sequencePadding,
          today,
        ),
        studentId: '123456789',
        receivedFrom: '',
        amount: 1850000,
        amountInWords: terbilangRupiah(1850000),
        paymentFor: 'Perpanjangan Kursus Mandarin (12 Des 2026 - 17 Apr 2027)',
        branchId: b0.id,
        branchName: b0.name,
        branchAddress: `${b0.address} · Telp. ${b0.phone}`,
        issueDate: today,
        errors: [],
        warnings: [],
        isValid: false,
        selected: false,
      },
      {
        rowIndex: 3,
        receiptNo: formatReceiptNumber(
          settings.numberFormat,
          b1,
          settings.nextSequence + 1,
          settings.sequencePadding,
          today,
        ),
        studentId: 'NIS-2026-0202',
        receivedFrom: 'Ahmad Fauzi',
        amount: 2400000,
        amountInWords: terbilangRupiah(2400000),
        paymentFor: 'Biaya Pelatihan Intensif & Sertifikasi HSK',
        branchId: b1.id,
        branchName: b1.name,
        branchAddress: `${b1.address} · Telp. ${b1.phone}`,
        issueDate: today,
        errors: [],
        warnings: [],
        isValid: false,
        selected: false,
      },
      {
        rowIndex: 4,
        receiptNo: formatReceiptNumber(
          settings.numberFormat,
          b2,
          settings.nextSequence + 2,
          settings.sequencePadding,
          today,
        ),
        studentId: 'NIS-2026-0203',
        receivedFrom: 'Dewi Anggraini',
        amount: 950000,
        amountInWords: terbilangRupiah(950000),
        paymentFor: 'Biaya Pendaftaran & Buku Panduan Semester Genap',
        branchId: b2.id,
        branchName: b2.name,
        branchAddress: `${b2.address} · Telp. ${b2.phone}`,
        issueDate: today,
        errors: [],
        warnings: [],
        isValid: false,
        selected: false,
      },
    ];

    setFileName('Contoh_Batch_Kuitansi_Desember_2026.xlsx');
    setRows(rawSamples.map((r) => revalidateExcelRow(r, settings.branches)));
    setRowFilter('all');
  };

  // Live inline field update with automatic Terbilang sync and instant re-validation
  const updateRowField = (
    rowIndex: number,
    patch: Partial<
      Pick<
        ExcelParsedRow,
        | 'receiptNo'
        | 'studentId'
        | 'receivedFrom'
        | 'amount'
        | 'amountInWords'
        | 'paymentFor'
        | 'branchId'
        | 'issueDate'
      >
    >,
    syncTerbilang = false,
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowIndex !== rowIndex) return row;
        const nextRow: ExcelParsedRow = {
          ...row,
          ...patch,
        };
        if (syncTerbilang && patch.amount !== undefined) {
          nextRow.amountInWords =
            patch.amount > 0 ? terbilangRupiah(patch.amount) : '';
        }
        return revalidateExcelRow(nextRow, settings.branches, {
          autoSelectOnValid: true,
        });
      }),
    );
  };

  const applyBranchToAll = (branchId: string) => {
    if (!branchId) return;
    setRows((prev) =>
      prev.map((row) =>
        revalidateExcelRow(
          { ...row, branchId },
          settings.branches,
          { autoSelectOnValid: false },
        ),
      ),
    );
  };

  const removeRow = (rowIndex: number) => {
    setRows((prev) => prev.filter((r) => r.rowIndex !== rowIndex));
    if (editingRowIndex === rowIndex) {
      setEditingRowIndex(null);
    }
  };

  const toggleRow = (rowIndex: number) => {
    setRows((prev) =>
      prev.map((r) =>
        r.rowIndex === rowIndex && r.isValid ? { ...r, selected: !r.selected } : r,
      ),
    );
  };

  const toggleAllValid = (checked: boolean) => {
    setRows((prev) =>
      prev.map((r) => (r.isValid ? { ...r, selected: checked } : r)),
    );
  };

  const handleProcessBatch = async () => {
    const selectedRows = rows.filter((r) => r.isValid && r.selected);
    if (selectedRows.length === 0) return;

    setProcessing(true);
    setParseError('');
    setProgress({ done: 0, total: selectedRows.length });

    const cryptoActive = Boolean(p12Session?.applyToReceipts);
    const signerName = cryptoActive
      ? p12Session!.certInfo.commonName
      : selectedSigner?.name || DEFAULT_DIGITAL_SIGNER_NAME;
    const signerTitle = cryptoActive
      ? 'Sertifikat Kriptografi .p12 (PKCS#7)'
      : selectedSigner?.title || 'Digital Signature Resmi Yong Chun';

    try {
      const { created, nextSequence } = await issueReceiptsBatch(
        selectedRows.map((r) => ({
          receiptNo: r.receiptNo,
          studentId: r.studentId,
          receivedFrom: r.receivedFrom,
          amount: r.amount,
          amountInWords: r.amountInWords,
          paymentFor: r.paymentFor,
          branchId: r.branchId,
          branchName: r.branchName,
          branchAddress: r.branchAddress,
          issueDate: r.issueDate,
          signerId: selectedSigner?.id || '',
          signerName,
          signerTitle,
          source: 'excel',
        })),
        user,
        settings,
        settingsExistsInDb,
        selectedRows.length,
      );

      const zipFilename = await generateAndDownloadBatchZip(
        created,
        settings,
        selectedSigner,
        (done, total) => setProgress({ done, total }),
        p12Session,
      );

      onIssued(created, nextSequence);
      setBatchSuccess({ count: created.length, zipFilename });
      setRows([]);
      setFileName('');
    } catch (err) {
      setParseError(
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat memproses batch PDF.',
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Template Download + Signer Selector */}
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Unggah Massal Excel ke PDF (Batch Processing)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Seret dan lepas file .xlsx, .xls, atau .csv — kolom yang kosong (seperti Nama Murid / Sudah Terima Dari) dapat langsung diisi atau diubah di tabel sebelum generate ZIP.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-600 whitespace-nowrap">
              Penanda Tangan:
            </label>
            <select
              value={selectedSigner?.id || ''}
              onChange={(e) => setSignerId(e.target.value)}
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F] max-w-[220px]"
            >
              <option value="">yongchun (Digital Signature Resmi)</option>
              {activeSigners.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.title})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onOpenSigners}
              className="text-xs font-semibold text-[#1552A4] hover:underline whitespace-nowrap"
            >
              Atur Profil
            </button>
          </div>

          <button
            type="button"
            onClick={() => downloadExcelTemplate(settings)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#1552A4] bg-white hover:bg-[#F4F8FE] border border-slate-200/90 rounded-[10px] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Unduh Template Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* Cryptographic P12 Signing Status Strip */}
      {p12Session?.applyToReceipts ? (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950">
          <span className="inline-flex items-center gap-2 font-medium">
            <Lock className="w-4 h-4 text-emerald-700 shrink-0" />
            Batch ZIP otomatis ditandatangani secara kriptografi PKCS#7 dengan sertifikat .p12 (CN: {p12Session.certInfo.commonName}).
          </span>
          <button
            type="button"
            onClick={onOpenCryptoSign}
            className="text-emerald-800 hover:underline font-semibold"
          >
            Kelola Sertifikat .p12
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-2">
            <FileKey2 className="w-4 h-4 text-slate-400 shrink-0" />
            Aktifkan sertifikat digital .p12/.pfx jika ingin semua PDF di dalam ZIP terdeteksi valid di panel Signatures Adobe Acrobat.
          </span>
          <button
            type="button"
            onClick={onOpenCryptoSign}
            className="text-[#1552A4] hover:underline font-semibold"
          >
            Aktifkan Tanda Tangan .p12
          </button>
        </div>
      )}

      {batchSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-5 py-4 flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
          <div>
            <div className="text-sm font-semibold text-emerald-950">
              {batchSuccess.count} dokumen kuitansi PDF berhasil diterbitkan, diarsipkan, dan digabungkan ke ZIP.
            </div>
            <div className="text-xs font-mono text-emerald-800 mt-0.5">
              File arsip: {batchSuccess.zipFilename} (termasuk daftar manifest CSV & QR Code aktif)
            </div>
          </div>
        </div>
      )}

      {parseError && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-5 py-3.5 flex items-center gap-3 text-sm text-red-800">
          <AlertCircle className="w-5 h-5 text-red-700 shrink-0" />
          <span>{parseError}</span>
        </div>
      )}

      {/* Drag & Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`bg-white border-2 border-dashed rounded-xl p-7 text-center transition-colors ${
          dragging
            ? 'border-[#1E3A5F] bg-slate-50'
            : 'border-slate-300 hover:border-slate-400'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = '';
          }}
          className="sr-only"
        />

        <div className="max-w-xl mx-auto space-y-3">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-[#1E3A5F] flex items-center justify-center mx-auto">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {fileName
                ? `File dimuat: ${fileName}`
                : 'Seret & Lepas File Excel (.xlsx, .xls, .csv) ke Sini'}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Mendukung template standar maupun format rekap Yong Chun (NO KWITANSI, TGL, NO INDUK, NAMA MURID, DETAILS, AMOUNT). Semua sel dapat diedit langsung setelah unggah.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1552A4] hover:bg-[#104185] rounded-[10px] shadow-[0_2px_6px_rgba(21,82,164,0.22)] transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Pilih File dari Komputer
            </button>

            <button
              type="button"
              onClick={handleLoadSampleBatch}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
            >
              Simulasi 3 Baris Contoh
            </button>

            {rows.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setRows([]);
                  setFileName('');
                  setParseError('');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Bersihkan Tabel
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Editable Validation & Preview Data Table */}
      {rows.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Summary & Primary Action Strip */}
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
              <div>
                <span className="text-slate-500">Total Baris: </span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {summary.total}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Siap Diproses: </span>
                <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                  {summary.valid}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Perlu Dilengkapi: </span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    summary.invalid > 0 ? 'text-amber-700' : 'text-slate-900'
                  }`}
                >
                  {summary.invalid}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Total Nominal Dipilih: </span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatRupiah(summary.totalNominal)}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={processing || summary.selectedCount === 0}
              onClick={handleProcessBatch}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1552A4] hover:bg-[#104185] disabled:opacity-50 rounded-[10px] shadow-[0_2px_6px_rgba(21,82,164,0.22)] transition-colors whitespace-nowrap shrink-0"
            >
              <FolderArchive className="w-4 h-4" />
              {processing
                ? `Membuat PDF (${progress.done}/${progress.total})...`
                : `Generate & Unduh ZIP (${summary.selectedCount} Dokumen)`}
            </button>
          </div>

          {/* Inline Editing Helper Toolbar: Filter Tabs + Bulk Branch */}
          <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg self-start">
              <button
                type="button"
                onClick={() => setRowFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  rowFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua ({summary.total})
              </button>
              <button
                type="button"
                onClick={() => setRowFilter('incomplete')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  rowFilter === 'incomplete'
                    ? 'bg-white text-amber-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Perlu Dilengkapi ({summary.invalid})
              </button>
              <button
                type="button"
                onClick={() => setRowFilter('valid')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  rowFilter === 'valid'
                    ? 'bg-white text-emerald-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Siap Diproses ({summary.valid})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-600 whitespace-nowrap">
                Terapkan cabang ke semua baris:
              </span>
              <select
                defaultValue=""
                onChange={(e) => {
                  applyBranchToAll(e.target.value);
                  e.target.value = '';
                }}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A5F]"
              >
                <option value="" disabled>
                  Pilih cabang...
                </option>
                {settings.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {processing && progress.total > 0 && (
            <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200">
              <div className="flex items-center justify-between text-xs text-slate-600 mb-1.5">
                <span>Merender template PDF, digital signature, & QR Code...</span>
                <span className="font-mono tabular-nums">
                  {Math.round((progress.done / progress.total) * 100)}%
                </span>
              </div>
              <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#1E3A5F] transition-all duration-150"
                  style={{ width: `${(progress.done / progress.total) * 100}%` }}
                />
              </div>
            </div>
          )}

          {/* Direct Inline Editable Spreadsheet Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1140px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 pl-4 pr-2 w-9">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua baris valid"
                      checked={
                        summary.valid > 0 && summary.selectedCount === summary.valid
                      }
                      onChange={(e) => toggleAllValid(e.target.checked)}
                      className="rounded border-slate-300 text-[#1E3A5F]"
                    />
                  </th>
                  <th className="py-2.5 px-2 w-12">Baris</th>
                  <th className="py-2.5 px-2 w-40">No. Kuitansi</th>
                  <th className="py-2.5 px-2 w-32">No. Induk</th>
                  <th className="py-2.5 px-2 w-52">Sudah Terima Dari</th>
                  <th className="py-2.5 px-2 w-56">Untuk Pembayaran</th>
                  <th className="py-2.5 px-2 w-36 text-right">Nominal (Rp)</th>
                  <th className="py-2.5 px-2 w-44">Cabang & Tanggal</th>
                  <th className="py-2.5 px-2 w-36">Status</th>
                  <th className="py-2.5 pl-2 pr-4 w-28 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs align-top">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-500">
                      Tidak ada baris pada filter ini.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row) => {
                    const missingReceiptNo = !row.receiptNo.trim();
                    const missingStudentId = !row.studentId.trim();
                    const missingReceivedFrom = !row.receivedFrom.trim();
                    const missingPaymentFor = !row.paymentFor.trim();
                    const missingAmount = !row.amount || row.amount <= 0;
                    const badDate = !/^\d{4}-\d{2}-\d{2}$/.test(row.issueDate);

                    return (
                      <tr
                        key={row.rowIndex}
                        className={
                          row.isValid
                            ? 'hover:bg-slate-50/70 transition-colors'
                            : 'bg-amber-50/40'
                        }
                      >
                        <td className="py-2.5 pl-4 pr-2 pt-3.5">
                          <input
                            type="checkbox"
                            disabled={!row.isValid}
                            checked={row.selected}
                            onChange={() => toggleRow(row.rowIndex)}
                            className="rounded border-slate-300 text-[#1E3A5F] disabled:opacity-40"
                          />
                        </td>
                        <td className="py-2.5 px-2 pt-3.5 font-mono text-slate-500 tabular-nums">
                          #{row.rowIndex}
                        </td>

                        {/* No. Kuitansi */}
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.receiptNo}
                            value={row.receiptNo}
                            onChange={(e) =>
                              updateRowField(row.rowIndex, {
                                receiptNo: e.target.value,
                              })
                            }
                            placeholder="No. Kuitansi..."
                            className={`w-full px-2 py-1.5 text-xs font-mono rounded-md border focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 ${
                              missingReceiptNo
                                ? 'bg-amber-50 border-amber-400 placeholder:text-amber-700'
                                : 'bg-white border-slate-200 hover:border-slate-300 focus:border-[#1E3A5F]'
                            }`}
                          />
                        </td>

                        {/* No. Induk */}
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.studentId}
                            value={row.studentId}
                            onChange={(e) =>
                              updateRowField(row.rowIndex, {
                                studentId: e.target.value,
                              })
                            }
                            placeholder="Isi No. Induk..."
                            className={`w-full px-2 py-1.5 text-xs font-mono rounded-md border focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 ${
                              missingStudentId
                                ? 'bg-amber-50 border-amber-400 placeholder:text-amber-700'
                                : 'bg-white border-slate-200 hover:border-slate-300 focus:border-[#1E3A5F]'
                            }`}
                          />
                        </td>

                        {/* Sudah Terima Dari */}
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.receivedFrom}
                            value={row.receivedFrom}
                            onChange={(e) =>
                              updateRowField(row.rowIndex, {
                                receivedFrom: e.target.value,
                              })
                            }
                            placeholder="Isi nama pembayar / murid..."
                            className={`w-full px-2 py-1.5 text-xs font-medium rounded-md border focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 ${
                              missingReceivedFrom
                                ? 'bg-amber-50 border-amber-500 placeholder:text-amber-800'
                                : 'bg-white border-slate-200 hover:border-slate-300 focus:border-[#1E3A5F]'
                            }`}
                          />
                        </td>

                        {/* Untuk Pembayaran */}
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.paymentFor}
                            value={row.paymentFor}
                            onChange={(e) =>
                              updateRowField(row.rowIndex, {
                                paymentFor: e.target.value,
                              })
                            }
                            placeholder="Isi keterangan pembayaran..."
                            className={`w-full px-2 py-1.5 text-xs rounded-md border focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 ${
                              missingPaymentFor
                                ? 'bg-amber-50 border-amber-400 placeholder:text-amber-700'
                                : 'bg-white border-slate-200 hover:border-slate-300 focus:border-[#1E3A5F]'
                            }`}
                          />
                        </td>

                        {/* Nominal (Rp) */}
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={
                              row.amount > 0
                                ? row.amount.toLocaleString('id-ID')
                                : ''
                            }
                            onChange={(e) =>
                              updateRowField(
                                row.rowIndex,
                                { amount: parseCurrencyInput(e.target.value) },
                                true,
                              )
                            }
                            placeholder="0"
                            className={`w-full px-2 py-1.5 text-xs font-mono font-semibold text-right tabular-nums rounded-md border focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 ${
                              missingAmount
                                ? 'bg-amber-50 border-amber-400 placeholder:text-amber-700'
                                : 'bg-white border-slate-200 hover:border-slate-300 focus:border-[#1E3A5F]'
                            }`}
                          />
                        </td>

                        {/* Cabang & Tanggal */}
                        <td className="py-2 px-2 space-y-1">
                          <select
                            value={row.branchId}
                            onChange={(e) =>
                              updateRowField(row.rowIndex, {
                                branchId: e.target.value,
                              })
                            }
                            className="w-full px-2 py-1 text-[11px] bg-white border border-slate-200 hover:border-slate-300 rounded-md focus:outline-none focus:border-[#1E3A5F]"
                          >
                            {settings.branches.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                          </select>
                          <input
                            type="date"
                            value={/^\d{4}-\d{2}-\d{2}$/.test(row.issueDate) ? row.issueDate : ''}
                            onChange={(e) =>
                              updateRowField(row.rowIndex, {
                                issueDate: e.target.value,
                              })
                            }
                            className={`w-full px-2 py-1 text-[11px] font-mono rounded-md border focus:outline-none focus:border-[#1E3A5F] ${
                              badDate
                                ? 'bg-amber-50 border-amber-400'
                                : 'bg-white border-slate-200'
                            }`}
                          />
                        </td>

                        {/* Status Validasi */}
                        <td className="py-2.5 px-2 pt-3">
                          {row.isValid ? (
                            <div className="text-emerald-700 font-medium leading-snug">
                              Siap diproses
                            </div>
                          ) : (
                            <div className="text-amber-800 font-medium leading-snug text-[11px]">
                              {row.errors.join(' · ')}
                            </div>
                          )}
                        </td>

                        {/* Aksi */}
                        <td className="py-2.5 pl-2 pr-4 pt-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingRowIndex(row.rowIndex)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#1E3A5F] hover:bg-slate-100 rounded border border-slate-200 transition-colors"
                            >
                              <Edit3 className="w-3 h-3" />
                              Detail
                            </button>
                            <button
                              type="button"
                              onClick={() => removeRow(row.rowIndex)}
                              title="Hapus baris ini"
                              className="p-1 text-slate-400 hover:text-red-700 rounded hover:bg-red-50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Per-Row Full Detail Editor + Live Preview Modal */}
      {editingRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Edit Data & Pratinjau Kuitansi Baris #{editingRow.rowIndex}
                </h3>
                <p className="text-xs text-slate-500">
                  Perubahan langsung tersimpan ke tabel batch dan memperbarui pratinjau PDF secara real-time.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRowIndex(null)}
                aria-label="Tutup editor"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6 items-start">
              <div className="space-y-3.5">
                {!editingRow.isValid && (
                  <div className="px-3 py-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg">
                    {editingRow.errors.join(' · ')}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      No. Kuitansi
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.receiptNo}
                      value={editingRow.receiptNo}
                      onChange={(e) =>
                        updateRowField(editingRow.rowIndex, {
                          receiptNo: e.target.value,
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      No. Induk
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.studentId}
                      value={editingRow.studentId}
                      onChange={(e) =>
                        updateRowField(editingRow.rowIndex, {
                          studentId: e.target.value,
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Sudah Terima Dari
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.receivedFrom}
                    value={editingRow.receivedFrom}
                    onChange={(e) =>
                      updateRowField(editingRow.rowIndex, {
                        receivedFrom: e.target.value,
                      })
                    }
                    placeholder="Nama pembayar atau wali murid"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Nominal (Rp)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={
                      editingRow.amount > 0
                        ? editingRow.amount.toLocaleString('id-ID')
                        : ''
                    }
                    onChange={(e) =>
                      updateRowField(
                        editingRow.rowIndex,
                        { amount: parseCurrencyInput(e.target.value) },
                        true,
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Uang Sejumlah (Terbilang)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={FIELD_LIMITS.amountInWords}
                    value={editingRow.amountInWords}
                    onChange={(e) =>
                      updateRowField(editingRow.rowIndex, {
                        amountInWords: e.target.value,
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs italic border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Untuk Pembayaran
                  </label>
                  <textarea
                    rows={2}
                    maxLength={FIELD_LIMITS.paymentFor}
                    value={editingRow.paymentFor}
                    onChange={(e) =>
                      updateRowField(editingRow.rowIndex, {
                        paymentFor: e.target.value,
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Cabang
                    </label>
                    <select
                      value={editingRow.branchId}
                      onChange={(e) =>
                        updateRowField(editingRow.rowIndex, {
                          branchId: e.target.value,
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      {settings.branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 mb-1">
                      Tanggal
                    </label>
                    <input
                      type="date"
                      value={
                        /^\d{4}-\d{2}-\d{2}$/.test(editingRow.issueDate)
                          ? editingRow.issueDate
                          : ''
                      }
                      onChange={(e) =>
                        updateRowField(editingRow.rowIndex, {
                          issueDate: e.target.value,
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setEditingRowIndex(null)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#1552A4] hover:bg-[#104185] rounded-[10px]"
                  >
                    Selesai Edit
                  </button>
                </div>
              </div>

              <div className="bg-slate-100 border border-slate-200 rounded-lg p-4">
                <ReceiptPreviewCard
                  receiptNo={editingRow.receiptNo}
                  studentId={editingRow.studentId}
                  receivedFrom={editingRow.receivedFrom}
                  amount={editingRow.amount}
                  amountInWords={editingRow.amountInWords}
                  paymentFor={editingRow.paymentFor}
                  branchId={editingRow.branchId}
                  issueDate={editingRow.issueDate}
                  verificationCode="QR-AKTIF-SAAT-TERBIT"
                  settings={settings}
                  signer={selectedSigner}
                  fallbackSignerName={DEFAULT_DIGITAL_SIGNER_NAME}
                  fallbackSignerTitle="Digital Signature Resmi Yong Chun"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
