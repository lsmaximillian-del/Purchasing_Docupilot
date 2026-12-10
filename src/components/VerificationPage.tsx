import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FileWarning,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { VerificationRecord } from '../types';
import { fetchVerificationRecord } from '../services/firestoreService';
import { formatRupiah, formatTanggalIndonesia } from '../utils/terbilang';

interface VerificationPageProps {
  initialCode: string;
  onBack: () => void;
}

export function VerificationPage({ initialCode, onBack }: VerificationPageProps) {
  const [queryCode, setQueryCode] = useState(initialCode);
  const [loading, setLoading] = useState(Boolean(initialCode));
  const [record, setRecord] = useState<VerificationRecord | null>(null);
  const [searched, setSearched] = useState(Boolean(initialCode));
  const [error, setError] = useState('');

  const runVerify = async (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    setLoading(true);
    setError('');
    setSearched(true);
    try {
      const result = await fetchVerificationRecord(clean);
      setRecord(result);
    } catch (err) {
      setRecord(null);
      setError(
        err instanceof Error ? err.message : 'Gagal memeriksa kode verifikasi.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCode) {
      setQueryCode(initialCode);
      void runVerify(initialCode);
    }
  }, [initialCode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runVerify(queryCode);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-5 h-5 text-[#1E3A5F]" />
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            KuitansiSign
          </span>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Aplikasi
        </button>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-10 space-y-6">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-slate-900">
            Verifikasi Keaslian Dokumen Kuitansi
          </h1>
          <p className="text-sm text-slate-600">
            Masukkan atau pindai Kode Verifikasi QR yang tertera pada dokumen PDF untuk memeriksa keabsahan dan sidik jari SHA-256 dokumen.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryCode}
              onChange={(e) => setQueryCode(e.target.value)}
              placeholder="Contoh: KS-2026-ABCDEF1234"
              className="w-full pl-9 pr-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
          >
            {loading ? 'Memeriksa...' : 'Periksa Keaslian'}
          </button>
        </form>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-800">
            {error}
          </div>
        )}

        {!loading && searched && !error && !record && (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
            <FileWarning className="w-8 h-8 text-amber-600 mx-auto" />
            <h2 className="text-base font-semibold text-slate-900">
              Dokumen Tidak Ditemukan
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Kode verifikasi <span className="font-mono font-semibold">{queryCode}</span> tidak terdaftar dalam sistem kami. Pastikan kode diketik dengan benar atau hubungi pihak administrasi instansi.
            </p>
          </div>
        )}

        {!loading && record && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Status Banner */}
            <div
              className={`px-6 py-5 border-b flex items-start gap-3.5 ${
                record.status === 'valid'
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-red-50 border-red-200'
              }`}
            >
              {record.status === 'valid' ? (
                <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-6 h-6 text-red-700 shrink-0 mt-0.5" />
              )}
              <div>
                <div
                  className={`text-base font-bold ${
                    record.status === 'valid' ? 'text-emerald-950' : 'text-red-950'
                  }`}
                >
                  {record.status === 'valid'
                    ? 'Dokumen Sah & Terverifikasi'
                    : 'Dokumen Telah Dibatalkan (Void)'}
                </div>
                <p
                  className={`text-xs mt-0.5 ${
                    record.status === 'valid' ? 'text-emerald-800' : 'text-red-800'
                  }`}
                >
                  {record.status === 'valid'
                    ? `Diterbitkan secara resmi oleh ${record.institutionName}. Cocokkan detail di bawah ini dengan dokumen PDF fisik/digital Anda.`
                    : `Dokumen ini telah dibatalkan secara resmi oleh ${record.institutionName} dan tidak lagi berlaku sebagai bukti pembayaran sah.`}
                </p>
              </div>
            </div>

            {/* Verified Details */}
            <dl className="divide-y divide-slate-100 text-sm">
              <div className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1">
                <dt className="text-slate-500">Nomor Kuitansi</dt>
                <dd className="font-mono font-semibold text-slate-900">
                  {record.receiptNo}
                </dd>
              </div>
              <div className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1">
                <dt className="text-slate-500">Sudah Terima Dari</dt>
                <dd className="font-semibold text-slate-900">
                  {record.receivedFrom}
                </dd>
              </div>
              <div className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1">
                <dt className="text-slate-500">Nominal Pembayaran</dt>
                <dd className="font-mono text-base font-bold text-[#1E3A5F] tabular-nums">
                  {formatRupiah(record.amount)},-
                </dd>
              </div>
              <div className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1">
                <dt className="text-slate-500">Untuk Pembayaran</dt>
                <dd className="text-slate-800">{record.paymentFor}</dd>
              </div>
              <div className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1">
                <dt className="text-slate-500">Cabang Penerbit</dt>
                <dd className="text-slate-800">{record.branchName}</dd>
              </div>
              <div className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1">
                <dt className="text-slate-500">Tanggal Terbit</dt>
                <dd className="text-slate-800">
                  {formatTanggalIndonesia(record.issueDate)}
                </dd>
              </div>
              <div className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1">
                <dt className="text-slate-500">Penanda Tangan</dt>
                <dd className="text-slate-800">
                  <span className="font-medium text-slate-900">
                    {record.signerName}
                  </span>
                  <span className="text-slate-500"> · {record.signerTitle}</span>
                </dd>
              </div>
              <div className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1">
                <dt className="text-slate-500">Kode Verifikasi</dt>
                <dd className="font-mono text-xs text-slate-900">
                  {record.verificationCode}
                </dd>
              </div>
              <div className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1">
                <dt className="text-slate-500">Sidik Jari SHA-256</dt>
                <dd className="font-mono text-[11px] text-slate-600 break-all">
                  {record.contentHash}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </main>
    </div>
  );
}
