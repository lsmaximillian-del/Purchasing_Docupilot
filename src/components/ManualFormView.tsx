import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileKey2,
  FileText,
  Lock,
  QrCode,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  ActiveP12Session,
  InstitutionSettings,
  ReceiptRecord,
  SignerProfile,
  UserProfile,
} from '../types';
import { FIELD_LIMITS } from '../types';
import { issueReceiptsBatch } from '../services/firestoreService';
import { downloadSingleReceiptPdf } from '../utils/pdfEngine';
import {
  buildPdfFilename,
  formatReceiptNumber,
  formatRupiah,
  getTodayIso,
  parseCurrencyInput,
  terbilangRupiah,
} from '../utils/terbilang';
import { DEFAULT_DIGITAL_SIGNER_NAME } from '../utils/templateLayout';
import { ReceiptPreviewCard } from './ReceiptPreviewCard';

interface ManualFormViewProps {
  user: UserProfile;
  settings: InstitutionSettings;
  settingsExistsInDb: boolean;
  signers: SignerProfile[];
  p12Session: ActiveP12Session | null;
  onIssued: (created: ReceiptRecord[], nextSequence: number) => void;
  onOpenSigners: () => void;
  onOpenCryptoSign: () => void;
  onOpenVerification: (code: string) => void;
}

export function ManualFormView({
  user,
  settings,
  settingsExistsInDb,
  signers,
  p12Session,
  onIssued,
  onOpenSigners,
  onOpenCryptoSign,
  onOpenVerification,
}: ManualFormViewProps) {
  const activeSigners = useMemo(
    () => signers.filter((s) => s.isActive),
    [signers],
  );

  const [autoNumber, setAutoNumber] = useState(true);
  const [manualReceiptNo, setManualReceiptNo] = useState('');
  const [studentId, setStudentId] = useState('');
  const [receivedFrom, setReceivedFrom] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [autoTerbilang, setAutoTerbilang] = useState(true);
  const [manualTerbilang, setManualTerbilang] = useState('');
  const [paymentFor, setPaymentFor] = useState('');
  const [branchId, setBranchId] = useState(
    user.defaultBranchId || settings.branches[0]?.id || 'pusat-surabaya',
  );
  const [issueDate, setIssueDate] = useState(getTodayIso());
  const [signerId, setSignerId] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lastIssued, setLastIssued] = useState<{
    record: ReceiptRecord;
    filename: string;
  } | null>(null);

  useEffect(() => {
    if (signerId && !activeSigners.some((s) => s.id === signerId)) {
      setSignerId('');
    }
  }, [activeSigners, signerId]);

  useEffect(() => {
    if (!settings.branches.some((b) => b.id === branchId) && settings.branches[0]) {
      setBranchId(settings.branches[0].id);
    }
  }, [settings.branches, branchId]);

  const selectedBranch = useMemo(
    () => settings.branches.find((b) => b.id === branchId) || settings.branches[0],
    [settings.branches, branchId],
  );

  const selectedSigner = useMemo(
    () => activeSigners.find((s) => s.id === signerId) || null,
    [activeSigners, signerId],
  );

  const computedAutoNo = useMemo(
    () =>
      formatReceiptNumber(
        settings.numberFormat,
        selectedBranch,
        settings.nextSequence,
        settings.sequencePadding,
        issueDate,
      ),
    [
      settings.numberFormat,
      selectedBranch,
      settings.nextSequence,
      settings.sequencePadding,
      issueDate,
    ],
  );

  const effectiveReceiptNo = autoNumber ? computedAutoNo : manualReceiptNo.trim();
  const amount = parseCurrencyInput(amountRaw);
  const computedTerbilang = terbilangRupiah(amount);
  const effectiveTerbilang = autoTerbilang ? computedTerbilang : manualTerbilang.trim();

  const handleAmountChange = (val: string) => {
    const parsed = parseCurrencyInput(val);
    if (!parsed) {
      setAmountRaw('');
      return;
    }
    setAmountRaw(parsed.toLocaleString('id-ID'));
  };

  const resetForm = () => {
    setManualReceiptNo('');
    setStudentId('');
    setReceivedFrom('');
    setAmountRaw('');
    setManualTerbilang('');
    setPaymentFor('');
    setIssueDate(getTodayIso());
    setError('');
  };

  const handleFillSample = () => {
    setStudentId('NIS-2026-0412');
    setReceivedFrom('Budi Santoso (Wali dari Dimas Pratama)');
    setAmountRaw('1.750.000');
    setPaymentFor('Biaya SPP & Modul Kursus Intensif Bulan Desember 2026');
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!effectiveReceiptNo) {
      setError('Nomor Kuitansi wajib diisi atau aktifkan penomoran otomatis.');
      return;
    }
    if (!studentId.trim()) {
      setError('No. Induk wajib diisi.');
      return;
    }
    if (!receivedFrom.trim()) {
      setError('Nama pembayar (Sudah Terima Dari) wajib diisi.');
      return;
    }
    if (amount <= 0) {
      setError('Nominal pembayaran harus lebih dari Rp 0.');
      return;
    }
    if (!effectiveTerbilang) {
      setError('Uang Sejumlah (Terbilang) wajib diisi.');
      return;
    }
    if (!paymentFor.trim()) {
      setError('Keterangan Untuk Pembayaran wajib diisi.');
      return;
    }
    if (!selectedBranch) {
      setError('Pilih cabang / lokasi penerbitan.');
      return;
    }

    const cryptoActive = Boolean(p12Session?.applyToReceipts);
    const signerName = cryptoActive
      ? p12Session!.certInfo.commonName
      : selectedSigner?.name || DEFAULT_DIGITAL_SIGNER_NAME;
    const signerTitle = cryptoActive
      ? 'Sertifikat Kriptografi .p12 (PKCS#7)'
      : selectedSigner?.title || 'Digital Signature Resmi Yong Chun';

    setSubmitting(true);
    try {
      const { created, nextSequence } = await issueReceiptsBatch(
        [
          {
            receiptNo: effectiveReceiptNo,
            studentId: studentId.trim(),
            receivedFrom: receivedFrom.trim(),
            amount,
            amountInWords: effectiveTerbilang,
            paymentFor: paymentFor.trim(),
            branchId: selectedBranch.id,
            branchName: selectedBranch.name,
            branchAddress: `${selectedBranch.address} · Telp. ${selectedBranch.phone}`,
            issueDate,
            signerId: selectedSigner?.id || '',
            signerName,
            signerTitle,
            source: 'manual',
          },
        ],
        user,
        settings,
        settingsExistsInDb,
        autoNumber ? 1 : 0,
      );

      const record = created[0];
      const filename = await downloadSingleReceiptPdf(
        record,
        settings,
        selectedSigner,
        p12Session,
      );
      onIssued(created, nextSequence);
      setLastIssued({ record, filename });
      resetForm();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal menerbitkan dokumen PDF. Silakan coba lagi.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const previewFilename = buildPdfFilename(effectiveReceiptNo, receivedFrom);
  const activeSignerDisplay = p12Session?.applyToReceipts
    ? p12Session.certInfo.commonName
    : selectedSigner?.name || DEFAULT_DIGITAL_SIGNER_NAME;

  const inputBaseClass =
    'w-full px-3.5 py-2.5 text-[13px] text-slate-900 bg-white border border-slate-200/90 rounded-[10px] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1552A4]/15 focus:border-[#1552A4] transition-colors';
  const readonlyBaseClass =
    'w-full px-3.5 py-2.5 text-[13px] bg-[#EEF2F7] text-slate-600 border border-slate-200/90 rounded-[10px]';

  return (
    <div className="space-y-5">
      {lastIssued && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-emerald-950">
                Kuitansi {lastIssued.record.receiptNo} berhasil diterbitkan & diunduh
              </div>
              <div className="text-xs text-emerald-800 mt-0.5 font-mono">
                File: {lastIssued.filename} · Kode Verifikasi: {lastIssued.record.verificationCode}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                void downloadSingleReceiptPdf(
                  lastIssued.record,
                  settings,
                  signers.find((s) => s.id === lastIssued.record.signerId) || selectedSigner,
                  p12Session,
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh Ulang PDF
            </button>
            <button
              type="button"
              onClick={() => onOpenVerification(lastIssued.record.verificationCode)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Cek Verifikasi QR
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(440px,47%)_1fr] gap-6 items-start">
        {/* Left Card: Form Penerbitan Kuitansi Manual */}
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200/80 rounded-2xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] p-6 space-y-4"
        >
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-[16px] font-bold text-[#0F172A] tracking-tight">
                Form Penerbitan Kuitansi Manual
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Isi rincian pembayaran untuk menerbitkan satu PDF resmi.
              </p>
            </div>
            <button
              type="button"
              onClick={handleFillSample}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1552A4] bg-white hover:bg-[#F4F8FE] border border-slate-200/90 rounded-[10px] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#1552A4]" />
              Isi Contoh
            </button>
          </div>

          {error && (
            <div className="px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          {/* Row 1: Cabang / Lokasi & Tanggal Terbit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Cabang / Lokasi
              </label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className={inputBaseClass}
              >
                {settings.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Tanggal Terbit
              </label>
              <input
                type="date"
                required
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className={`${inputBaseClass} font-mono tabular-nums`}
              />
            </div>
          </div>

          {/* Row 2: No. Kuitansi & No. Induk */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-800">
                  No. Kuitansi
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoNumber}
                    onChange={(e) => setAutoNumber(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300"
                  />
                  Otomatis
                </label>
              </div>
              {autoNumber ? (
                <input
                  type="text"
                  readOnly
                  value={computedAutoNo}
                  className={`${readonlyBaseClass} font-mono tabular-nums`}
                />
              ) : (
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.receiptNo}
                  value={manualReceiptNo}
                  onChange={(e) => setManualReceiptNo(e.target.value)}
                  placeholder="YC/SBY/2026/0001"
                  className={`${inputBaseClass} font-mono`}
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                No. Induk (Siswa / Pelanggan)
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.studentId}
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="NIS-2026-0101"
                className={`${inputBaseClass} font-mono`}
              />
            </div>
          </div>

          {/* Row 3: Sudah Terima Dari & Nominal (Rp.) side-by-side */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Sudah Terima Dari
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.receivedFrom}
                value={receivedFrom}
                onChange={(e) => setReceivedFrom(e.target.value)}
                placeholder="Nama pembayar atau wali murid"
                className={inputBaseClass}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Nominal (Rp.)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-medium text-slate-500">
                  Rp
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={amountRaw}
                  onChange={(e) => handleAmountChange(e.target.value)}
                  placeholder="1.500.000"
                  className={`${inputBaseClass} pl-9 font-mono font-semibold tabular-nums`}
                />
              </div>
            </div>
          </div>

          {/* Row 4: Uang Sejumlah (Terbilang) */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-800">
                Uang Sejumlah (Terbilang)
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoTerbilang}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAutoTerbilang(checked);
                    if (!checked && !manualTerbilang) {
                      setManualTerbilang(computedTerbilang);
                    }
                  }}
                  className="w-3.5 h-3.5 rounded border-slate-300"
                />
                Otomatis dari Nominal
              </label>
            </div>
            <input
              type="text"
              readOnly={autoTerbilang}
              maxLength={FIELD_LIMITS.amountInWords}
              value={effectiveTerbilang}
              onChange={(e) => setManualTerbilang(e.target.value)}
              placeholder="Akan terisi otomatis saat nominal dimasukkan..."
              className={
                autoTerbilang
                  ? `${readonlyBaseClass} italic`
                  : `${inputBaseClass} italic`
              }
            />
          </div>

          {/* Row 5: Untuk Pembayaran */}
          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1.5">
              Untuk Pembayaran
            </label>
            <textarea
              rows={2}
              required
              maxLength={FIELD_LIMITS.paymentFor}
              value={paymentFor}
              onChange={(e) => setPaymentFor(e.target.value)}
              placeholder="Contoh: Biaya SPP Kursus Bulan Desember 2026 & Modul Praktikum"
              className={`${inputBaseClass} resize-none`}
            />
          </div>

          {/* Row 6: Penanda Tangan Digital */}
          <div className="pt-3 border-t border-slate-100">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-800">
                Penanda Tangan Digital
              </label>
              <button
                type="button"
                onClick={onOpenSigners}
                className="text-xs font-semibold text-[#1552A4] hover:text-[#104185] hover:underline"
              >
                Kelola Profil
              </button>
            </div>
            <select
              value={signerId}
              onChange={(e) => setSignerId(e.target.value)}
              className={inputBaseClass}
            >
              <option value="">
                yongchun — Digital Signature Resmi Yong Chun
              </option>
              {activeSigners.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {s.title}
                </option>
              ))}
            </select>

            {p12Session?.applyToReceipts ? (
              <div className="mt-2.5 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between gap-2 text-[11.5px] text-emerald-900">
                <span className="inline-flex items-center gap-1.5 font-medium truncate">
                  <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  Kriptografi .p12 Aktif: CN = {p12Session.certInfo.commonName} (PKCS#7)
                </span>
                <button
                  type="button"
                  onClick={onOpenCryptoSign}
                  className="text-emerald-800 hover:underline font-semibold shrink-0"
                >
                  Atur .p12
                </button>
              </div>
            ) : (
              <div className="mt-2.5 flex items-center justify-between gap-2 text-[11.5px] text-slate-500">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <FileKey2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">
                    Ingin tanda tangan kriptografi .p12 (panel Signatures Adobe)?
                  </span>
                </span>
                <button
                  type="button"
                  onClick={onOpenCryptoSign}
                  className="text-[#1552A4] hover:text-[#104185] hover:underline font-semibold shrink-0"
                >
                  Aktifkan .p12
                </button>
              </div>
            )}
          </div>

          {/* Action Footer */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#1552A4] hover:bg-[#F4F8FE] bg-white border border-slate-200/90 rounded-[10px] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#1552A4]" />
              Reset
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1552A4] hover:bg-[#104185] disabled:opacity-60 rounded-[10px] shadow-[0_2px_6px_rgba(21,82,164,0.22)] transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              {submitting ? 'Memproses PDF...' : 'Generate & Unduh PDF'}
            </button>
          </div>
        </form>

        {/* Right Card: Pratinjau Dokumen PDF */}
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] p-6 space-y-4 xl:sticky xl:top-6">
          <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-100">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-[16px] font-bold text-[#0F172A] tracking-tight">
                  Pratinjau Dokumen PDF
                </h3>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D] bg-[#E7F6EC] rounded-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" aria-hidden="true" />
                  Live Preview
                </span>
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                20 × 14 cm · Template Resmi Yong Chun
              </div>
            </div>

            <div className="text-right shrink-0">
              <div className="text-[18px] font-bold text-[#0F172A] tabular-nums leading-tight">
                {formatRupiah(amount)}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {selectedBranch?.name}
              </div>
            </div>
          </div>

          {/* Preview Stage */}
          <div className="bg-[#F0F4F8] border border-slate-200/80 rounded-xl p-4">
            <ReceiptPreviewCard
              receiptNo={effectiveReceiptNo}
              studentId={studentId}
              receivedFrom={receivedFrom}
              amount={amount}
              amountInWords={effectiveTerbilang}
              paymentFor={paymentFor}
              branchId={branchId}
              issueDate={issueDate}
              verificationCode="QR-AKTIF-SAAT-TERBIT"
              settings={settings}
              signer={p12Session?.applyToReceipts ? null : selectedSigner}
              fallbackSignerName={
                p12Session?.applyToReceipts
                  ? p12Session.certInfo.commonName
                  : DEFAULT_DIGITAL_SIGNER_NAME
              }
              fallbackSignerTitle="Digital Signature Resmi Yong Chun"
            />
          </div>

          {/* Filename Row */}
          <div className="flex items-center gap-2 text-xs text-slate-600 pt-0.5">
            <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="font-mono truncate">{previewFilename}</span>
          </div>

          {/* 3-Column Feature Highlights Footer */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-4 border-t border-slate-100 text-xs text-slate-500">
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#1552A4] shrink-0" />
                <span>Digital Signature Resmi</span>
              </div>
              <p className="mt-1 leading-relaxed">
                Logo Yong Chun, stempel digital {activeSignerDisplay}, dan waktu WIB (+07&apos;00&apos;).
              </p>
            </div>
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                <QrCode className="w-3.5 h-3.5 text-[#1552A4] shrink-0" />
                <span>QR Verifikasi Keaslian</span>
              </div>
              <p className="mt-1 leading-relaxed">
                QR unik & kode SHA-256 dicetak otomatis dan tersimpan di arsip.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                <FileText className="w-3.5 h-3.5 text-[#1552A4] shrink-0" />
                <span>Penamaan File Rapi</span>
              </div>
              <p className="mt-1 leading-relaxed">
                Otomatis mengikuti pola Kuitansi_[No]_[Nama].pdf.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
