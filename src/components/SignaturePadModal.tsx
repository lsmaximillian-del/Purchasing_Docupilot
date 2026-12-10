import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, Upload, X } from 'lucide-react';
import type { BranchInfo, SignerProfile } from '../types';
import { FIELD_LIMITS } from '../types';
import { processSignatureImage } from '../utils/imageUtils';

interface SignaturePadModalProps {
  open: boolean;
  initialSigner?: SignerProfile | null;
  branches: BranchInfo[];
  ownerId: string;
  onClose: () => void;
  onSave: (
    signer: Omit<SignerProfile, 'createdAt' | 'updatedAt'>,
    isEdit: boolean,
  ) => Promise<void>;
}

export function SignaturePadModal({
  open,
  initialSigner,
  branches,
  ownerId,
  onClose,
  onSave,
}: SignaturePadModalProps) {
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [branchId, setBranchId] = useState(branches[0]?.id || 'pusat-surabaya');
  const [certificateSerial, setCertificateSerial] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [mode, setMode] = useState<'draw' | 'upload'>('draw');
  const [inkColor, setInkColor] = useState<'#0f172a' | '#1e3a8a'>('#1e3a8a');
  const [removeWhiteBg, setRemoveWhiteBg] = useState(true);
  const [signatureDataUrl, setSignatureDataUrl] = useState('');
  const [hasDrawn, setHasDrawn] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (initialSigner) {
      setName(initialSigner.name);
      setTitle(initialSigner.title);
      setBranchId(initialSigner.branchId || branches[0]?.id || 'pusat-surabaya');
      setCertificateSerial(initialSigner.certificateSerial || '');
      setIsActive(initialSigner.isActive);
      setSignatureDataUrl(initialSigner.signatureDataUrl || '');
      setMode(initialSigner.signatureDataUrl ? 'upload' : 'draw');
      setHasDrawn(false);
    } else {
      setName('');
      setTitle('Bendahara / Administrasi Keuangan');
      setBranchId(branches[0]?.id || 'pusat-surabaya');
      const randomHex = Math.floor(100000 + Math.random() * 899999);
      setCertificateSerial(`CERT-KS-${new Date().getFullYear()}-${randomHex}`);
      setIsActive(true);
      setSignatureDataUrl('');
      setMode('draw');
      setHasDrawn(false);
    }
  }, [open, initialSigner, branches]);

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pos = getPointerPos(e);
    drawingRef.current = true;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    setHasDrawn(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pos = getPointerPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas) {
      setSignatureDataUrl(canvas.toDataURL('image/png'));
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasDrawn(false);
    setSignatureDataUrl('');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const processed = await processSignatureImage(file, removeWhiteBg);
      setSignatureDataUrl(processed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses gambar tanda tangan.');
    }
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!name.trim()) {
      setError('Nama lengkap penanda tangan wajib diisi.');
      return;
    }
    if (!title.trim()) {
      setError('Jabatan penanda tangan wajib diisi.');
      return;
    }
    if (!signatureDataUrl) {
      setError('Silakan gambar tanda tangan atau unggah file PNG tanda tangan.');
      return;
    }

    setSaving(true);
    try {
      await onSave(
        {
          id: initialSigner?.id || '',
          name: name.trim().slice(0, FIELD_LIMITS.signerName),
          title: title.trim().slice(0, FIELD_LIMITS.signerTitle),
          branchId,
          certificateSerial: certificateSerial.trim().slice(0, FIELD_LIMITS.certificateSerial),
          signatureDataUrl,
          ownerId: initialSigner?.ownerId || ownerId,
          isActive,
        },
        Boolean(initialSigner),
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan profil penanda tangan.');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            {initialSigner ? 'Ubah Profil Penanda Tangan' : 'Tambah Profil Penanda Tangan'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="px-3.5 py-2.5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Nama Lengkap Pejabat / Petugas
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.signerName}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Dra. Ratna Kusuma"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Jabatan
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.signerTitle}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Kepala Bagian Keuangan"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Cabang Penempatan
              </label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                No. Sertifikat Digital / ID Petugas
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.certificateSerial}
                value={certificateSerial}
                onChange={(e) => setCertificateSerial(e.target.value)}
                placeholder="CERT-KS-2026-001"
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
              />
            </div>
          </div>

          {/* Signature Capture Mode Selector */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <label className="text-xs font-medium text-slate-700">
                Tanda Tangan Digital (PNG Transparan)
              </label>
              <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setMode('draw')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'draw'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <PenTool className="w-3.5 h-3.5" />
                  Gambar Langsung
                </button>
                <button
                  type="button"
                  onClick={() => setMode('upload')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'upload'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Unggah PNG
                </button>
              </div>
            </div>

            {mode === 'draw' ? (
              <div className="space-y-2">
                <div className="relative border border-slate-300 rounded-lg bg-[linear-gradient(45deg,#f8fafc_25%,transparent_25%,transparent_75%,#f8fafc_75%,#f8fafc),linear-gradient(45deg,#f8fafc_25%,transparent_25%,transparent_75%,#f8fafc_75%,#f8fafc)] bg-[length:16px_16px] bg-[position:0_0,8px_8px] overflow-hidden">
                  <canvas
                    ref={canvasRef}
                    width={460}
                    height={160}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    className="w-full h-40 touch-none cursor-crosshair block"
                  />
                  {!hasDrawn && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-xs text-slate-400">
                      Goreskan tanda tangan di area ini menggunakan mouse atau sentuhan
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3">
                    <span className="text-slate-600">Warna tinta:</span>
                    <button
                      type="button"
                      onClick={() => setInkColor('#1e3a8a')}
                      className={`px-2.5 py-1 rounded border text-xs transition-colors ${
                        inkColor === '#1e3a8a'
                          ? 'border-[#1E3A5F] bg-slate-100 text-slate-900 font-medium'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      Biru Tua
                    </button>
                    <button
                      type="button"
                      onClick={() => setInkColor('#0f172a')}
                      className={`px-2.5 py-1 rounded border text-xs transition-colors ${
                        inkColor === '#0f172a'
                          ? 'border-[#1E3A5F] bg-slate-100 text-slate-900 font-medium'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      Hitam
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={clearCanvas}
                    className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-900 font-medium"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    Hapus Goresan
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="flex flex-col items-center justify-center border border-dashed border-slate-300 rounded-lg p-5 cursor-pointer hover:border-[#1E3A5F] hover:bg-slate-50 transition-colors">
                  <Upload className="w-5 h-5 text-slate-500 mb-1.5" />
                  <span className="text-sm font-medium text-slate-800">
                    Pilih file gambar tanda tangan (PNG / JPG)
                  </span>
                  <span className="text-xs text-slate-500 mt-0.5">
                    Otomatis dioptimalkan ke PNG transparan agar rapi di atas template PDF
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileUpload}
                    className="sr-only"
                  />
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={removeWhiteBg}
                    onChange={(e) => setRemoveWhiteBg(e.target.checked)}
                    className="rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
                  />
                  Hapus latar belakang putih kertas secara otomatis
                </label>

                {signatureDataUrl && (
                  <div className="border border-slate-200 rounded-lg p-3 bg-slate-50 flex items-center justify-between gap-4">
                    <img
                      src={signatureDataUrl}
                      alt="Pratinjau tanda tangan"
                      className="max-h-16 object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setSignatureDataUrl('')}
                      className="text-xs text-red-700 hover:underline font-medium shrink-0"
                    >
                      Hapus
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded border-slate-300 text-[#1E3A5F] focus:ring-[#1E3A5F]"
            />
            Aktifkan profil ini untuk pemilihan penanda tangan kuitansi
          </label>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              {saving ? 'Menyimpan...' : 'Simpan Profil'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
