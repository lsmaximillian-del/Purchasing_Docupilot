import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  Archive,
  ChevronRight,
  FileKey2,
  FileSpreadsheet,
  FileText,
  LogOut,
  Menu,
  PenTool,
  QrCode,
  Settings,
  X,
} from 'lucide-react';
import { auth, googleProvider } from './firebase';
import type {
  ActiveP12Session,
  ActiveTab,
  InstitutionSettings,
  ReceiptRecord,
  SignerProfile,
  UserProfile,
} from './types';
import { DEFAULT_SETTINGS } from './types';
import {
  ensureUserProfile,
  listReceipts,
  listSigners,
  loadInstitutionSettings,
} from './services/firestoreService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { ManualFormView } from './components/ManualFormView';
import { ExcelBatchView } from './components/ExcelBatchView';
import { CryptoSignView } from './components/CryptoSignView';
import { ArchiveHistoryView } from './components/ArchiveHistoryView';
import { SignersView } from './components/SignersView';
import { SettingsView } from './components/SettingsView';
import { VerificationPage } from './components/VerificationPage';

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  section: string;
  subLabel: string;
  icon: typeof FileText;
}> = [
  {
    id: 'manual',
    label: 'Form Input Manual',
    section: 'Penerbitan',
    subLabel: 'Form Manual',
    icon: FileText,
  },
  {
    id: 'excel',
    label: 'Upload Excel (Batch)',
    section: 'Penerbitan',
    subLabel: 'Batch Excel ke ZIP',
    icon: FileSpreadsheet,
  },
  {
    id: 'cryptosign',
    label: 'Tanda Tangan PDF (.p12)',
    section: 'Tanda Tangan Digital',
    subLabel: 'Sertifikat .p12 / .pfx',
    icon: FileKey2,
  },
  {
    id: 'archive',
    label: 'Riwayat & Arsip',
    section: 'Arsip',
    subLabel: 'Daftar Kuitansi Terbit',
    icon: Archive,
  },
  {
    id: 'signers',
    label: 'Penanda Tangan',
    section: 'Keamanan',
    subLabel: 'Profil Tanda Tangan Digital',
    icon: PenTool,
  },
  {
    id: 'settings',
    label: 'Pengaturan Template',
    section: 'Master Data',
    subLabel: 'Kop, Cabang & Penomoran',
    icon: Settings,
  },
];

function getVerifyParamFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return params.get('verify')?.trim() || '';
}

function WorkspaceApp() {
  const initialVerifyCode = getVerifyParamFromUrl();
  const [verifyCodeRoute, setVerifyCodeRoute] = useState<string>(initialVerifyCode);
  const [verifyPageOpen, setVerifyPageOpen] = useState<boolean>(Boolean(initialVerifyCode));
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [activeTab, setActiveTab] = useState<ActiveTab>('manual');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [settings, setSettings] = useState<InstitutionSettings>(DEFAULT_SETTINGS);
  const [settingsExistsInDb, setSettingsExistsInDb] = useState(false);
  const [signers, setSigners] = useState<SignerProfile[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  // Strictly in-memory session for .p12/.pfx private key & passphrase (never persisted to storage/DB)
  const [p12Session, setP12Session] = useState<ActiveP12Session | null>(null);

  // Listen to browser back/forward for ?verify=
  useEffect(() => {
    const onPopState = () => {
      const code = getVerifyParamFromUrl();
      setVerifyCodeRoute(code);
      setVerifyPageOpen(Boolean(code));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openVerificationView = (code: string) => {
    const url = new URL(window.location.href);
    if (code) {
      url.searchParams.set('verify', code);
    } else {
      url.searchParams.delete('verify');
    }
    window.history.pushState({}, '', url.toString());
    setVerifyCodeRoute(code);
    setVerifyPageOpen(true);
  };

  const closeVerificationView = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('verify');
    window.history.pushState({}, '', url.toString());
    setVerifyCodeRoute('');
    setVerifyPageOpen(false);
  };

  const refreshWorkspaceData = useCallback(async (profile: UserProfile) => {
    setLoadingData(true);
    const isAdmin = profile.role === 'admin';
    try {
      const [settingsRes, signersList, receiptsList] = await Promise.all([
        loadInstitutionSettings(profile.uid, isAdmin),
        listSigners(profile.uid, isAdmin),
        listReceipts(profile.uid, isAdmin),
      ]);
      setSettings(settingsRes.settings);
      setSettingsExistsInDb(settingsRes.existsInDb);
      setSigners(signersList);
      setReceipts(receiptsList);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUserProfile(null);
        setAuthReady(true);
        return;
      }
      try {
        const profile = await ensureUserProfile(fbUser);
        setUserProfile(profile);
        setAuthReady(true);
        await refreshWorkspaceData(profile);
      } catch (err) {
        setLoginError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat profil pengguna.',
        );
        setAuthReady(true);
      }
    });
    return unsub;
  }, [refreshWorkspaceData]);

  const handleGoogleLogin = async () => {
    setLoggingIn(true);
    setLoginError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setLoginError(
        err instanceof Error
          ? err.message
          : 'Proses masuk dengan Google dibatalkan atau gagal.',
      );
    } finally {
      setLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setUserProfile(null);
    setReceipts([]);
    setSigners([]);
    setP12Session(null);
  };

  const handleIssued = (created: ReceiptRecord[], nextSequence: number) => {
    setReceipts((prev) => [...created, ...prev]);
    setSettings((prev) => ({ ...prev, nextSequence }));
  };

  const handleSignersChanged = async () => {
    if (!userProfile) return;
    const updated = await listSigners(userProfile.uid, userProfile.role === 'admin');
    setSigners(updated);
  };

  const handleVoided = (receiptId: string) => {
    setReceipts((prev) =>
      prev.map((r) => (r.id === receiptId ? { ...r, status: 'voided' } : r)),
    );
  };

  // Public QR Verification route works with or without authentication
  if (verifyPageOpen) {
    return (
      <VerificationPage
        initialCode={verifyCodeRoute}
        onBack={closeVerificationView}
      />
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] flex items-center justify-center">
        <div className="text-sm text-slate-600">Memuat sistem KuitansiSign...</div>
      </div>
    );
  }

  if (!userProfile) {
    return (
      <LoginScreen
        onGoogleLogin={handleGoogleLogin}
        loggingIn={loggingIn}
        error={loginError}
        onOpenVerification={openVerificationView}
      />
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F3F6FA] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[252px] lg:shrink-0 bg-white border-r border-slate-200/80 sticky top-0 h-screen">
        {/* Brand Header with Dark Navy Icon Badge */}
        <div className="px-5 pt-5 pb-5 border-b border-slate-100 flex items-center gap-3">
          <div className="w-9 h-9 rounded-[10px] bg-[#122B4A] text-white flex items-center justify-center shrink-0 shadow-xs">
            <FileText className="w-[18px] h-[18px]" />
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-bold tracking-tight text-[#0F172A] leading-tight whitespace-nowrap">
              KuitansiSign
            </div>
            <div className="text-[11.5px] text-slate-500 mt-0.5 truncate">
              {settings.institutionName}
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-[13.5px] rounded-[10px] transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#EAF2FD] text-[#1552A4] font-semibold'
                    : 'text-slate-700 font-medium hover:text-slate-950 hover:bg-slate-100/80'
                }`}
              >
                <Icon
                  className={`w-[17px] h-[17px] shrink-0 ${
                    active ? 'text-[#1552A4]' : 'text-slate-500'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <div className="pt-3 mt-3 border-t border-slate-200/80">
            <button
              type="button"
              onClick={() => openVerificationView('')}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 text-[13.5px] font-medium text-slate-700 hover:text-slate-950 hover:bg-slate-100/80 rounded-[10px] transition-colors whitespace-nowrap"
            >
              <QrCode className="w-[17px] h-[17px] shrink-0 text-slate-500" />
              <span className="truncate">Cek Verifikasi QR</span>
            </button>
          </div>
        </nav>

        {/* Account Footer */}
        <div className="p-4 border-t border-slate-200/80 space-y-3 bg-white">
          <div className="min-w-0 px-0.5">
            <div className="text-[13px] font-semibold text-slate-900 truncate">
              {userProfile.displayName}
            </div>
            <div className="text-[11.5px] text-slate-500 truncate mt-0.5">
              {userProfile.role === 'admin' ? 'Administrator' : 'Staf Keuangan'} · {userProfile.email}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-950 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5 text-slate-500" />
            Keluar Akun
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#122B4A] text-white flex items-center justify-center">
                  <FileText className="w-4 h-4" />
                </div>
                <span className="text-[15px] font-bold text-[#0F172A]">
                  KuitansiSign
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-[13.5px] rounded-[10px] ${
                      active
                        ? 'bg-[#EAF2FD] text-[#1552A4] font-semibold'
                        : 'text-slate-700 font-medium hover:bg-slate-100'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#1552A4]' : 'text-slate-500'
                      }`}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              <div className="pt-3 mt-3 border-t border-slate-200/80">
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    openVerificationView('');
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 text-[13.5px] font-medium text-slate-700 hover:bg-slate-100 rounded-[10px]"
                >
                  <QrCode className="w-4 h-4 shrink-0 text-slate-500" />
                  <span>Cek Verifikasi QR</span>
                </button>
              </div>
            </nav>
            <div className="p-4 border-t border-slate-200/80">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar Akun
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col bg-[#F3F6FA]">
        {/* Clean Spacious Top Header Bar */}
        <header className="bg-white border-b border-slate-200/80 px-5 lg:px-8 py-4 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg border border-slate-200 bg-white"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-slate-500 truncate">
                <span>{currentNav.section}</span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate font-semibold text-[#1552A4]">
                  {currentNav.subLabel}
                </span>
              </div>
              <h1 className="text-[22px] sm:text-[24px] font-bold tracking-tight text-[#0F172A] leading-snug truncate mt-0.5">
                {currentNav.label}
              </h1>
            </div>
          </div>

          {(activeTab === 'manual' || activeTab === 'excel') && (
            <div className="flex items-center gap-3 shrink-0">
              {activeTab === 'manual' ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('excel')}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-200/90 rounded-[10px] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-4 h-4 text-slate-600" />
                  Batch Excel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab('manual')}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-200/90 rounded-[10px] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors whitespace-nowrap"
                >
                  <FileText className="w-4 h-4 text-slate-600" />
                  Form Manual
                </button>
              )}
            </div>
          )}
        </header>

        <main className="flex-1 p-5 lg:p-7 max-w-[1460px] w-full mx-auto">
          {activeTab === 'manual' && (
            <ManualFormView
              user={userProfile}
              settings={settings}
              settingsExistsInDb={settingsExistsInDb}
              signers={signers}
              p12Session={p12Session}
              onIssued={handleIssued}
              onOpenSigners={() => setActiveTab('signers')}
              onOpenCryptoSign={() => setActiveTab('cryptosign')}
              onOpenVerification={openVerificationView}
            />
          )}

          {activeTab === 'excel' && (
            <ExcelBatchView
              user={userProfile}
              settings={settings}
              settingsExistsInDb={settingsExistsInDb}
              signers={signers}
              p12Session={p12Session}
              onIssued={handleIssued}
              onOpenSigners={() => setActiveTab('signers')}
              onOpenCryptoSign={() => setActiveTab('cryptosign')}
            />
          )}

          {activeTab === 'cryptosign' && (
            <CryptoSignView
              user={userProfile}
              p12Session={p12Session}
              onUpdateP12Session={setP12Session}
            />
          )}

          {activeTab === 'archive' && (
            <ArchiveHistoryView
              user={userProfile}
              receipts={receipts}
              loading={loadingData}
              settings={settings}
              signers={signers}
              onRefresh={() => void refreshWorkspaceData(userProfile)}
              onVoided={handleVoided}
              onOpenVerification={openVerificationView}
              onGoToManual={() => setActiveTab('manual')}
            />
          )}

          {activeTab === 'signers' && (
            <SignersView
              user={userProfile}
              signers={signers}
              branches={settings.branches}
              onSignersChanged={handleSignersChanged}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              user={userProfile}
              settings={settings}
              onSettingsSaved={(updated) => {
                setSettings(updated);
                setSettingsExistsInDb(true);
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
