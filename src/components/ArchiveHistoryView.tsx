import { useMemo, useState } from 'react';
import {
  Ban,
  Download,
  ExternalLink,
  Eye,
  FolderArchive,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type {
  InstitutionSettings,
  ReceiptRecord,
  SignerProfile,
  UserProfile,
} from '../types';
import { voidReceiptRecord } from '../services/firestoreService';
import {
  downloadSingleReceiptPdf,
  generateAndDownloadBatchZip,
} from '../utils/pdfEngine';
import { formatRupiah, formatTanggalIndonesia } from '../utils/terbilang';
import { ReceiptPreviewCard } from './ReceiptPreviewCard';

interface ArchiveHistoryViewProps {
  user: UserProfile;
  receipts: ReceiptRecord[];
  loading: boolean;
  settings: InstitutionSettings;
  signers: SignerProfile[];
  onRefresh: () => void;
  onVoided: (receiptId: string) => void;
  onOpenVerification: (code: string) => void;
  onGoToManual: () => void;
}

export function ArchiveHistoryView({
  user,
  receipts,
  loading,
  settings,
  signers,
  onRefresh,
  onVoided,
  onOpenVerification,
  onGoToManual,
}: ArchiveHistoryViewProps) {
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'manual' | 'excel'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewRec, setPreviewRec] = useState<ReceiptRecord | null>(null);
  const [confirmVoid, setConfirmVoid] = useState<ReceiptRecord | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [zipping, setZipping] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receipts.filter((r) => {
      if (branchFilter !== 'all' && r.branchId !== branchFilter) return false;
      if (sourceFilter !== 'all' && r.source !== sourceFilter) return false;
      if (dateFrom && r.issueDate < dateFrom) return false;
      if (dateTo && r.issueDate > dateTo) return false;
      if (!q) return true;
      return (
        r.receiptNo.toLowerCase().includes(q) ||
        r.studentId.toLowerCase().includes(q) ||
        r.receivedFrom.toLowerCase().includes(q) ||
        r.paymentFor.toLowerCase().includes(q) ||
        r.verificationCode.toLowerCase().includes(q)
      );
    });
  }, [receipts, search, branchFilter, sourceFilter, dateFrom, dateTo]);

  const metrics = useMemo(() => {
    const validDocs = filtered.filter((r) => r.status === 'valid');
    const totalAmount = validDocs.reduce((sum, r) => sum + r.amount, 0);
    return {
      totalDocs: filtered.length,
      validCount: validDocs.length,
      voidCount: filtered.length - validDocs.length,
      totalAmount,
    };
  }, [filtered]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleSelectAll = (checked: boolean) => {
    setSelectedIds(checked ? filtered.map((r) => r.id) : []);
  };

  const handleBulkZip = async () => {
    const chosen = filtered.filter((r) => selectedIds.includes(r.id));
    if (chosen.length === 0) return;
    setZipping(true);
    try {
      const firstSigner = signers.find((s) => s.id === chosen[0].signerId) || null;
      await generateAndDownloadBatchZip(chosen, settings, firstSigner);
    } finally {
      setZipping(false);
    }
  };

  const handleConfirmVoid = async () => {
    if (!confirmVoid) return;
    setVoiding(true);
    try {
      await voidReceiptRecord(confirmVoid);
      onVoided(confirmVoid.id);
      setConfirmVoid(null);
    } finally {
      setVoiding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Compact Stats Bar (Clean Hairline Divided Grid) */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Dokumen Terarsip</div>
          <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {metrics.totalDocs}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Dokumen Sah (Aktif)</div>
          <div className="text-xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {metrics.validCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Dibatalkan</div>
          <div className="text-xl font-bold text-slate-700 font-mono tabular-nums mt-1">
            {metrics.voidCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Akumulasi Nominal Sah</div>
          <div className="text-xl font-bold text-[#1E3A5F] font-mono tabular-nums mt-1 truncate">
            {formatRupiah(metrics.totalAmount)}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari No. Kuitansi, No. Induk, Nama, atau Kode Verifikasi..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              {(['all', 'manual', 'excel'] as const).map((src) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setSourceFilter(src)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    sourceFilter === src
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {src === 'all' ? 'Semua' : src === 'manual' ? 'Manual' : 'Excel'}
                </button>
              ))}
            </div>

            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A5F]"
            >
              <option value="all">Semua Cabang</option>
              {settings.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>

            <input
              type="date"
              aria-label="Dari tanggal"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
            />
            <span className="text-xs text-slate-400">s/d</span>
            <input
              type="date"
              aria-label="Sampai tanggal"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
            />

            <button
              type="button"
              onClick={onRefresh}
              title="Muat ulang arsip"
              className="p-2 text-slate-600 hover:text-slate-900 border border-slate-300 rounded-lg transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-4">
            <span className="text-xs text-slate-600">
              <strong className="text-slate-900">{selectedIds.length}</strong> dokumen dipilih
            </span>
            <button
              type="button"
              disabled={zipping}
              onClick={handleBulkZip}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              <FolderArchive className="w-3.5 h-3.5" />
              {zipping ? 'Menyiapkan ZIP...' : `Unduh ${selectedIds.length} PDF (.ZIP)`}
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Belum ada arsip kuitansi yang cocok
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Setiap kuitansi yang diterbitkan melalui Form Manual atau Batch Excel akan tercatat otomatis di sini beserta tautan verifikasi QR Code.
            </p>
            <button
              type="button"
              onClick={onGoToManual}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg transition-colors"
            >
              Terbitkan Kuitansi Pertama
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 pl-5 pr-2 w-10">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua dokumen"
                      checked={
                        filtered.length > 0 && selectedIds.length === filtered.length
                      }
                      onChange={(e) => toggleSelectAll(e.target.checked)}
                      className="rounded border-slate-300 text-[#1E3A5F]"
                    />
                  </th>
                  <th className="py-2.5 px-3">No. Kuitansi & Tanggal</th>
                  <th className="py-2.5 px-3">Pembayar & No. Induk</th>
                  <th className="py-2.5 px-3 text-right">Nominal (Rp)</th>
                  <th className="py-2.5 px-3">Cabang & Sumber</th>
                  <th className="py-2.5 px-3">Status & Verifikasi</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((rec) => {
                  const recSigner = signers.find((s) => s.id === rec.signerId) || null;
                  const canVoid =
                    rec.status === 'valid' &&
                    (user.role === 'admin' || rec.createdByUid === user.uid);

                  return (
                    <tr
                      key={rec.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3 pl-5 pr-2">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(rec.id)}
                          onChange={() => toggleSelect(rec.id)}
                          className="rounded border-slate-300 text-[#1E3A5F]"
                        />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900">
                          {rec.receiptNo}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {formatTanggalIndonesia(rec.issueDate)}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-[240px]">
                        <div className="font-medium text-slate-900 truncate">
                          {rec.receivedFrom}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          <span className="font-mono">{rec.studentId}</span> · {rec.paymentFor}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatRupiah(rec.amount)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="text-slate-800">{rec.branchName}</div>
                        <div className="text-[11px] text-slate-500">
                          {rec.source === 'excel' ? 'Batch Excel' : 'Form Manual'} · {rec.signerName}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div
                          className={
                            rec.status === 'valid'
                              ? 'font-semibold text-emerald-700'
                              : 'font-semibold text-red-700'
                          }
                        >
                          {rec.status === 'valid' ? 'Dokumen Sah' : 'Dibatalkan'}
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenVerification(rec.verificationCode)}
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 hover:text-[#1E3A5F] mt-0.5"
                        >
                          {rec.verificationCode}
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewRec(rec)}
                            title="Pratinjau"
                            className="p-1.5 text-slate-600 hover:text-slate-900 rounded hover:bg-slate-100 transition-colors"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void downloadSingleReceiptPdf(rec, settings, recSigner)
                            }
                            title="Unduh Ulang PDF"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E3A5F] border border-slate-200 hover:bg-slate-100 rounded-md transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            PDF
                          </button>
                          {canVoid && (
                            <button
                              type="button"
                              onClick={() => setConfirmVoid(rec)}
                              title="Batalkan dokumen"
                              className="p-1.5 text-slate-500 hover:text-red-700 rounded hover:bg-red-50 transition-colors"
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Preview Modal */}
      {previewRec && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Arsip Kuitansi {previewRec.receiptNo}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  SHA-256: {previewRec.contentHash}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void downloadSingleReceiptPdf(
                      previewRec,
                      settings,
                      signers.find((s) => s.id === previewRec.signerId) || null,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewRec(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 bg-slate-100">
              <ReceiptPreviewCard
                receiptNo={previewRec.receiptNo}
                studentId={previewRec.studentId}
                receivedFrom={previewRec.receivedFrom}
                amount={previewRec.amount}
                amountInWords={previewRec.amountInWords}
                paymentFor={previewRec.paymentFor}
                branchId={previewRec.branchId}
                issueDate={previewRec.issueDate}
                verificationCode={previewRec.verificationCode}
                contentHash={previewRec.contentHash}
                status={previewRec.status}
                createdAt={previewRec.createdAt}
                settings={settings}
                signer={signers.find((s) => s.id === previewRec.signerId) || null}
                fallbackSignerName={previewRec.signerName}
                fallbackSignerTitle={previewRec.signerTitle}
              />
            </div>
          </div>
        </div>
      )}

      {/* Void Confirmation Modal */}
      {confirmVoid && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              Batalkan Kuitansi {confirmVoid.receiptNo}?
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Status dokumen pada arsip dan halaman verifikasi QR Code akan diperbarui menjadi{' '}
              <strong className="text-red-700">Dibatalkan</strong> secara permanen agar tidak dapat disalahgunakan.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmVoid(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={voiding}
                onClick={handleConfirmVoid}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg"
              >
                {voiding ? 'Memproses...' : 'Ya, Batalkan Dokumen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
