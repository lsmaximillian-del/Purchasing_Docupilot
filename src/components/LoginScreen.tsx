import React, { useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  QrCode,
  Search,
  ShieldCheck,
} from 'lucide-react';

interface LoginScreenProps {
  onGoogleLogin: () => Promise<void>;
  loggingIn: boolean;
  error: string;
  onOpenVerification: (code: string) => void;
}

export function LoginScreen({
  onGoogleLogin,
  loggingIn,
  error,
  onOpenVerification,
}: LoginScreenProps) {
  const [verifyCode, setVerifyCode] = useState('');

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (verifyCode.trim()) {
      onOpenVerification(verifyCode.trim());
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 lg:px-10 py-4 flex items-center justify-between gap-8">
        <span className="text-lg font-bold tracking-tight text-[#1E3A5F] whitespace-nowrap shrink-0">
          KuitansiSign
        </span>

        <div className="hidden md:flex items-center gap-6 text-xs text-slate-500">
          <span>Input Form Manual</span>
          <span aria-hidden="true">·</span>
          <span>Batch Excel ke PDF & ZIP</span>
          <span aria-hidden="true">·</span>
          <span>Tanda Tangan Digital & QR Verifikasi</span>
        </div>

        <button
          type="button"
          disabled={loggingIn}
          onClick={() => void onGoogleLogin()}
          className="px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {loggingIn ? 'Menghubungkan...' : 'Masuk Petugas'}
        </button>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-12 items-center">
        {/* Left: Institutional Product Summary */}
        <div className="space-y-6">
          <div className="space-y-3">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight max-w-xl">
              Penerbitan Kuitansi PDF Otomatis dari Form & Excel dengan Tanda Tangan Digital
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl">
              Terbitkan dokumen kuitansi resmi secara satuan melalui form web atau ratusan dokumen sekaligus melalui unggah file Excel, lengkap dengan kop instansi, tanda tangan PNG transparan, dan QR Code verifikasi keaslian.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-4 border-t border-slate-200">
            <div className="space-y-1.5">
              <FileText className="w-5 h-5 text-[#1E3A5F]" />
              <div className="text-sm font-semibold text-slate-900">
                Form Manual & Live Preview
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Penomoran otomatis, konversi Terbilang Rupiah instan, dan pratinjau A5 langsung sebelum diunduh.
              </p>
            </div>

            <div className="space-y-1.5">
              <FileSpreadsheet className="w-5 h-5 text-[#1E3A5F]" />
              <div className="text-sm font-semibold text-slate-900">
                Drag & Drop Excel ke ZIP
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Validasi tabel otomatis untuk .xlsx, .xls, dan .csv, lalu gabungkan seluruh PDF ke 1 file .ZIP.
              </p>
            </div>

            <div className="space-y-1.5">
              <QrCode className="w-5 h-5 text-[#1E3A5F]" />
              <div className="text-sm font-semibold text-slate-900">
                Tanda Tangan & QR Keaslian
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Penempatan tanda tangan petugas otomatis dan sidik jari SHA-256 yang dapat diverifikasi publik.
              </p>
            </div>
          </div>
        </div>

        {/* Right: Sign-In & Public Verification Column */}
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-7 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Masuk Dashboard Admin & Staf
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Akses pembuatan dokumen, profil penanda tangan, dan arsip kuitansi hanya untuk petugas berwenang.
              </p>
            </div>

            {error && (
              <div className="px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={loggingIn}
              onClick={() => void onGoogleLogin()}
              className="w-full inline-flex items-center justify-center gap-3 px-4 py-3 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 rounded-lg transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              {loggingIn ? 'Memverifikasi Akun...' : 'Masuk dengan Akun Google'}
            </button>

            <div className="text-[11px] text-slate-500 leading-relaxed">
              Setiap penerbitan dokumen tercatat secara permanen atas nama petugas yang masuk beserta stempel waktu server.
            </div>
          </div>

          {/* Public QR Verification Quick Check */}
          <form
            onSubmit={handleVerifySubmit}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Cek Keaslian Kuitansi (Publik)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Masukkan kode verifikasi yang tercetak di sebelah QR Code dokumen.
              </p>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="KS-2026-XXXXXXXXXX"
                  className="w-full pl-9 pr-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E3A5F]"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-[#1E3A5F] bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                Verifikasi
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
