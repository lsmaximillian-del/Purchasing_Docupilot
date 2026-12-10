import { useState } from 'react';
import { Edit3, PenTool, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { BranchInfo, SignerProfile, UserProfile } from '../types';
import {
  deleteSignerProfile,
  saveSignerProfile,
} from '../services/firestoreService';
import { SignaturePadModal } from './SignaturePadModal';

interface SignersViewProps {
  user: UserProfile;
  signers: SignerProfile[];
  branches: BranchInfo[];
  onSignersChanged: () => Promise<void>;
}

export function SignersView({
  user,
  signers,
  branches,
  onSignersChanged,
}: SignersViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SignerProfile | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleSave = async (
    signer: Omit<SignerProfile, 'createdAt' | 'updatedAt'>,
    isEdit: boolean,
  ) => {
    await saveSignerProfile(signer, isEdit);
    await onSignersChanged();
  };

  const handleDelete = async (signerId: string) => {
    setDeletingId(signerId);
    try {
      await deleteSignerProfile(signerId);
      await onSignersChanged();
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Manajemen Profil Penanda Tangan Digital
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Simpan profil pejabat atau petugas keuangan beserta tanda tangan PNG transparan dan nomor sertifikat digital.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Tambah Penanda Tangan
        </button>
      </div>

      {signers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-[#1E3A5F] flex items-center justify-center mx-auto">
            <PenTool className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            Belum ada profil penanda tangan
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Buat profil tanda tangan pertama dengan menggambar langsung di layar atau mengunggah gambar tanda tangan PNG transparan.
          </p>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-lg transition-colors"
          >
            <Plus className="w-4 h-4" />
            Buat Profil Pertama
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {signers.map((signer) => {
            const branch = branches.find((b) => b.id === signer.branchId);
            const canManage = user.role === 'admin' || signer.ownerId === user.uid;

            return (
              <div
                key={signer.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900 truncate">
                        {signer.name}
                      </h3>
                      <div className="text-xs text-slate-600 truncate">
                        {signer.title}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-medium shrink-0 ${
                        signer.isActive ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {signer.isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>

                  {/* Signature preview box */}
                  <div className="h-24 rounded-lg border border-slate-200 bg-[linear-gradient(45deg,#f8fafc_25%,transparent_25%,transparent_75%,#f8fafc_75%,#f8fafc),linear-gradient(45deg,#f8fafc_25%,transparent_25%,transparent_75%,#f8fafc_75%,#f8fafc)] bg-[length:14px_14px] bg-[position:0_0,7px_7px] flex items-center justify-center p-3">
                    {signer.signatureDataUrl ? (
                      <img
                        src={signer.signatureDataUrl}
                        alt={`Tanda tangan ${signer.name}`}
                        referrerPolicy="no-referrer"
                        className="max-h-16 max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-slate-400">
                        Belum ada gambar tanda tangan
                      </span>
                    )}
                  </div>

                  <div className="space-y-1 text-xs text-slate-600">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Cabang</span>
                      <span className="font-medium text-slate-800 truncate">
                        {branch?.name || signer.branchId}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Sertifikat ID</span>
                      <span className="font-mono text-[11px] text-slate-800 inline-flex items-center gap-1 truncate">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0" />
                        {signer.certificateSerial || '—'}
                      </span>
                    </div>
                  </div>
                </div>

                {canManage && (
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(signer);
                        setModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 border border-slate-200 rounded-lg transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Ubah
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === signer.id}
                      onClick={() => void handleDelete(signer.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded-lg transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {deletingId === signer.id ? 'Menghapus...' : 'Hapus'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <SignaturePadModal
        open={modalOpen}
        initialSigner={editing}
        branches={branches}
        ownerId={user.uid}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onSave={handleSave}
      />
    </div>
  );
}
