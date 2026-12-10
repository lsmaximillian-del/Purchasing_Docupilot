import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Plus,
  Save,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type {
  BranchInfo,
  InstitutionSettings,
  UserProfile,
  UserRole,
} from '../types';
import { FIELD_LIMITS } from '../types';
import {
  listAllUsers,
  saveInstitutionSettings,
  updateUserRole,
} from '../services/firestoreService';
import {
  processBackgroundImage,
  processLogoImage,
} from '../utils/imageUtils';
import { formatReceiptNumber } from '../utils/terbilang';

interface SettingsViewProps {
  user: UserProfile;
  settings: InstitutionSettings;
  onSettingsSaved: (updated: InstitutionSettings) => void;
}

export function SettingsView({
  user,
  settings,
  onSettingsSaved,
}: SettingsViewProps) {
  const isAdmin = user.role === 'admin';
  const [draft, setDraft] = useState<InstitutionSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [error, setError] = useState('');

  // Admin user management state
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    if (!isAdmin) return;
    setLoadingUsers(true);
    listAllUsers()
      .then((list) => setUsersList(list))
      .catch(() => {
        // Handled by service
      })
      .finally(() => setLoadingUsers(false));
  }, [isAdmin]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const dataUrl = await processLogoImage(file);
      setDraft((prev) => ({ ...prev, logoDataUrl: dataUrl }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses logo.');
    }
    e.target.value = '';
  };

  const handleBgUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const dataUrl = await processBackgroundImage(file);
      setDraft((prev) => ({ ...prev, backgroundDataUrl: dataUrl }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memproses background template.',
      );
    }
    e.target.value = '';
  };

  const updateBranch = (index: number, patch: Partial<BranchInfo>) => {
    setDraft((prev) => ({
      ...prev,
      branches: prev.branches.map((b, i) =>
        i === index ? { ...b, ...patch } : b,
      ),
    }));
  };

  const addBranch = () => {
    if (draft.branches.length >= FIELD_LIMITS.maxBranches) return;
    const num = draft.branches.length + 1;
    setDraft((prev) => ({
      ...prev,
      branches: [
        ...prev.branches,
        {
          id: `cabang-${Date.now().toString(36)}`,
          code: `CB${num}`,
          name: `Cabang Baru ${num}`,
          city: 'Surabaya',
          address: 'Jl. Alamat Cabang No. 1',
          phone: '(031) 000-0000',
        },
      ],
    }));
  };

  const removeBranch = (index: number) => {
    if (draft.branches.length <= 1) return;
    setDraft((prev) => ({
      ...prev,
      branches: prev.branches.filter((_, i) => i !== index),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setError('');
    setSavedNotice('');

    if (!draft.institutionName.trim()) {
      setError('Nama instansi wajib diisi.');
      return;
    }
    if (draft.branches.length === 0) {
      setError('Minimal harus ada 1 cabang instansi.');
      return;
    }

    setSaving(true);
    try {
      await saveInstitutionSettings(draft, user.uid);
      onSettingsSaved(draft);
      setSavedNotice('Pengaturan template, kop instansi, cabang, dan penomoran berhasil disimpan.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRoleToggle = async (target: UserProfile, nextRole: UserRole) => {
    setUpdatingUid(target.uid);
    try {
      await updateUserRole(target.uid, nextRole);
      setUsersList((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, role: nextRole } : u)),
      );
    } finally {
      setUpdatingUid(null);
    }
  };

  const sampleNumber = formatReceiptNumber(
    draft.numberFormat,
    draft.branches[0],
    draft.nextSequence,
    draft.sequencePadding,
  );

  return (
    <div className="space-y-6">
      {!isAdmin && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 text-sm text-amber-900">
          Akun Anda memiliki peran <strong>Staf</strong>. Pengaturan kop instansi, daftar cabang, dan format nomor kuitansi hanya dapat diubah oleh Administrator.
        </div>
      )}

      {savedNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-5 py-3.5 flex items-center gap-2.5 text-sm text-emerald-900">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-5 py-3.5 text-sm text-red-800">
          {error}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Section 1: Kop & Template */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="pb-4 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Identitas Kop & Desain Template PDF
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ubah nama instansi, logo resmi, warna aksen, atau unggah latar belakang template kuitansi tanpa mengubah kode program.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Nama Instansi / Lembaga
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={FIELD_LIMITS.institutionName}
                value={draft.institutionName}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, institutionName: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Subjudul / Bidang Layanan
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={FIELD_LIMITS.institutionSubtitle}
                value={draft.institutionSubtitle}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, institutionSubtitle: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Situs Web & Kontak Resmi
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={FIELD_LIMITS.institutionWebsite}
                value={draft.institutionWebsite}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, institutionWebsite: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Warna Aksen Kop & Kotak Nominal
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  disabled={!isAdmin}
                  value={draft.accentColor}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, accentColor: e.target.value }))
                  }
                  className="h-9 w-12 rounded border border-slate-300 cursor-pointer disabled:cursor-not-allowed"
                />
                <input
                  type="text"
                  disabled={!isAdmin}
                  maxLength={7}
                  value={draft.accentColor}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, accentColor: e.target.value }))
                  }
                  className="w-32 px-3 py-2 text-sm font-mono bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
            {/* Logo Upload */}
            <div className="border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  Logo Instansi (PNG / JPG)
                </span>
                {isAdmin && draft.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, logoDataUrl: '' }))}
                    className="text-xs text-red-700 hover:underline"
                  >
                    Gunakan Emblem Bawaan
                  </button>
                )}
              </div>
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                  {draft.logoDataUrl ? (
                    <img
                      src={draft.logoDataUrl}
                      alt="Logo instansi"
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-400">Default</span>
                  )}
                </div>
                {isAdmin && (
                  <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Unggah Logo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoUpload}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>
            </div>

            {/* Template Background Upload */}
            <div className="border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  Desain Background Template (20 × 14 cm)
                </span>
                {isAdmin && draft.backgroundDataUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((p) => ({ ...p, backgroundDataUrl: '' }))
                    }
                    className="text-xs text-red-700 hover:underline"
                  >
                    Kembali ke Template Yong Chun
                  </button>
                )}
              </div>
              <div className="flex items-center gap-4">
                <div className="w-24 h-16 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                  <img
                    src={draft.backgroundDataUrl || '/assets/yc-kuitansi-template.png'}
                    alt="Background template kuitansi"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                {isAdmin && (
                  <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Ganti Background
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleBgUpload}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Penomoran Otomatis */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              Format Penomoran Kuitansi Otomatis
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Gunakan variabel <code className="font-mono">{'{BRANCH}'}</code>,{' '}
              <code className="font-mono">{'{YEAR}'}</code>,{' '}
              <code className="font-mono">{'{MONTH}'}</code>, dan{' '}
              <code className="font-mono">{'{SEQ}'}</code>.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Pola Format Nomor
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={FIELD_LIMITS.numberFormat}
                value={draft.numberFormat}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, numberFormat: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Nomor Urut Berikutnya
              </label>
              <input
                type="number"
                min={1}
                max={9999999}
                disabled={!isAdmin}
                value={draft.nextSequence}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    nextSequence: Math.max(1, Number.parseInt(e.target.value || '1', 10)),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Jumlah Digit Urut (Padding)
              </label>
              <select
                disabled={!isAdmin}
                value={draft.sequencePadding}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    sequencePadding: Number.parseInt(e.target.value, 10),
                  }))
                }
                className="w-full px-3 py-2 text-sm bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              >
                <option value={3}>3 Digit (001)</option>
                <option value={4}>4 Digit (0001)</option>
                <option value={5}>5 Digit (00001)</option>
                <option value={6}>6 Digit (000001)</option>
              </select>
            </div>
          </div>

          <div className="text-xs text-slate-600 pt-1">
            Pratinjau nomor berikutnya:{' '}
            <span className="font-mono font-semibold text-slate-900">
              {sampleNumber}
            </span>
          </div>
        </div>

        {/* Section 3: Manajemen Cabang */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Daftar Cabang & Alamat Footer Kuitansi
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Alamat cabang ditampilkan otomatis pada bagian bawah dokumen PDF sesuai pilihan lokasi.
              </p>
            </div>
            {isAdmin && draft.branches.length < FIELD_LIMITS.maxBranches && (
              <button
                type="button"
                onClick={addBranch}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E3A5F] border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Cabang
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {draft.branches.map((branch, idx) => (
              <div key={branch.id} className="py-4 first:pt-1 last:pb-1 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-[1.5fr_0.7fr_1fr_auto] gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Nama Cabang
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={branch.name}
                      onChange={(e) => updateBranch(idx, { name: e.target.value })}
                      className="w-full px-3 py-1.5 text-sm bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Kode
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      maxLength={8}
                      value={branch.code}
                      onChange={(e) =>
                        updateBranch(idx, { code: e.target.value.toUpperCase() })
                      }
                      className="w-full px-3 py-1.5 text-sm font-mono uppercase bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Kota (Tanggal TTD)
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={branch.city}
                      onChange={(e) => updateBranch(idx, { city: e.target.value })}
                      className="w-full px-3 py-1.5 text-sm bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  {isAdmin && draft.branches.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeBranch(idx)}
                      title="Hapus cabang"
                      className="p-2 text-slate-400 hover:text-red-700 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-[2fr_1fr] gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Alamat Lengkap
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={branch.address}
                      onChange={(e) =>
                        updateBranch(idx, { address: e.target.value })
                      }
                      className="w-full px-3 py-1.5 text-xs bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Telepon
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={branch.phone}
                      onChange={(e) => updateBranch(idx, { phone: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs font-mono bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {isAdmin && (
            <div className="pt-4 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan Master'}
              </button>
            </div>
          )}
        </div>
      </form>

      {/* Section 4: Admin User Roles Management */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <Users className="w-4 h-4 text-[#1E3A5F]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Manajemen Peran Pengguna (Admin & Staf)
              </h2>
              <p className="text-xs text-slate-500">
                Atur hak akses petugas yang sudah masuk ke sistem.
              </p>
            </div>
          </div>

          {loadingUsers ? (
            <div className="h-16 bg-slate-100 rounded animate-pulse" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4 font-semibold">Nama Petugas</th>
                    <th className="py-2 px-4 font-semibold">Email</th>
                    <th className="py-2 pl-4 font-semibold text-right">Peran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {usersList.map((u) => (
                    <tr key={u.uid}>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">
                        {u.displayName}
                        {u.uid === user.uid && (
                          <span className="text-slate-400 font-normal"> · Anda</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">
                        {u.email}
                      </td>
                      <td className="py-2.5 pl-4 text-right">
                        <select
                          disabled={updatingUid === u.uid || u.uid === user.uid}
                          value={u.role}
                          onChange={(e) =>
                            void handleRoleToggle(u, e.target.value as UserRole)
                          }
                          className="px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-md disabled:opacity-50"
                        >
                          <option value="staff">Staf</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
