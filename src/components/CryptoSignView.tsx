import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  FileKey2,
  FileText,
  HelpCircle,
  Image as ImageIcon,
  KeyRound,
  Lock,
  Move,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { PDFDocument } from 'pdf-lib';
import type { ActiveP12Session, CertificateMetadata, UserProfile } from '../types';
import {
  generateTestP12Api,
  inspectP12CertificateApi,
  signPdfWithP12Api,
  verifySignedPdfApi,
  type PdfSignatureVerificationResult,
} from '../services/cryptoSignService';
import { triggerBlobDownload } from '../utils/pdfEngine';
import { renderPdfPageThumbnail } from '../utils/pdfThumbnail';
import {
  DEFAULT_DIGITAL_SIGNER_NAME,
  YC_PAGE_PT,
  YC_PDF_TEMPLATE_URL,
  YC_PREVIEW_IMAGE_URL,
  YC_SIG_LOGO_URL,
  YC_TEMPLATE_BOXES,
} from '../utils/templateLayout';
import { formatDigitalSignatureTimestamp } from '../utils/terbilang';

type StudioTab = 'sign' | 'generate' | 'verify';

interface CryptoSignViewProps {
  user: UserProfile;
  p12Session: ActiveP12Session | null;
  onUpdateP12Session: (session: ActiveP12Session | null) => void;
}

const YC_SIG_DEFAULT_COORDS = {
  pageNumber: 1,
  x: Number((YC_TEMPLATE_BOXES.signature.left * YC_PAGE_PT.width).toFixed(1)),
  y: Number(
    (
      YC_PAGE_PT.height *
      (1 - YC_TEMPLATE_BOXES.signature.top - YC_TEMPLATE_BOXES.signature.height)
    ).toFixed(1),
  ),
  width: Number((YC_TEMPLATE_BOXES.signature.width * YC_PAGE_PT.width).toFixed(1)),
  height: Number(
    (YC_TEMPLATE_BOXES.signature.height * YC_PAGE_PT.height).toFixed(1),
  ),
};

const OPENSSL_TEST_COMMANDS = `# 1. Buat Private Key RSA 2048-bit & Sertifikat Self-Signed (berlaku 365 hari)
openssl req -x509 -newkey rsa:2048 -keyout yongchun.key -out yongchun.crt \\
  -days 365 -nodes \\
  -subj "/CN=yongchun/O=YONG CHUN Chinese Language Center/OU=Finance/L=Surabaya/C=ID"

# 2. Gabungkan Key + Sertifikat ke format PKCS#12 (.p12) kompatibel Adobe Acrobat
openssl pkcs12 -export -out yongchun_cert.p12 \\
  -inkey yongchun.key -in yongchun.crt \\
  -name "yongchun" -legacy`;

function InfoTooltip({ text }: { text: string }) {
  return (
    <span className="relative inline-flex items-center group align-middle">
      <button
        type="button"
        tabIndex={0}
        aria-label="Informasi teknis"
        className="text-slate-400 hover:text-[#1552A4] focus:text-[#1552A4] focus:outline-none transition-colors"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity absolute left-1/2 -translate-x-1/2 bottom-full mb-2 w-64 px-3 py-2 rounded-lg bg-slate-900 text-white text-[11px] font-normal leading-relaxed shadow-lg z-30 text-left"
      >
        {text}
      </span>
    </span>
  );
}

export function CryptoSignView({
  user,
  p12Session,
  onUpdateP12Session,
}: CryptoSignViewProps) {
  const [studioTab, setStudioTab] = useState<StudioTab>('sign');

  // --- Sign PDF state ---
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfPageCount, setPdfPageCount] = useState<number>(1);
  const [pdfPageSize, setPdfPageSize] = useState<{ width: number; height: number }>({
    width: YC_PAGE_PT.width,
    height: YC_PAGE_PT.height,
  });
  const [pageThumbnailUrl, setPageThumbnailUrl] = useState<string>(
    YC_PREVIEW_IMAGE_URL,
  );
  const [renderingThumbnail, setRenderingThumbnail] = useState<boolean>(false);
  const [isUsingYcTemplate, setIsUsingYcTemplate] = useState<boolean>(true);

  const [certFile, setCertFile] = useState<File | null>(p12Session?.file ?? null);
  const [certPassword, setCertPassword] = useState<string>(
    p12Session?.password ?? '',
  );
  const [showPassword, setShowPassword] = useState(false);
  const [certInfo, setCertInfo] = useState<CertificateMetadata | null>(
    p12Session?.certInfo ?? null,
  );
  const [inspectingCert, setInspectingCert] = useState(false);

  const [logoFile, setLogoFile] = useState<File | null>(
    p12Session?.logoFile ?? null,
  );
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string>(
    p12Session?.logoPreviewUrl || YC_SIG_LOGO_URL,
  );
  const [useDefaultLogo, setUseDefaultLogo] = useState<boolean>(
    p12Session ? p12Session.useDefaultLogo : true,
  );

  const [pageNumber, setPageNumber] = useState<number>(
    YC_SIG_DEFAULT_COORDS.pageNumber,
  );
  const [posX, setPosX] = useState<number>(YC_SIG_DEFAULT_COORDS.x);
  const [posY, setPosY] = useState<number>(YC_SIG_DEFAULT_COORDS.y);
  const [boxWidth, setBoxWidth] = useState<number>(YC_SIG_DEFAULT_COORDS.width);
  const [boxHeight, setBoxHeight] = useState<number>(YC_SIG_DEFAULT_COORDS.height);
  const [origin, setOrigin] = useState<'bottom-left' | 'top-left'>('bottom-left');
  const [showAdvancedCoords, setShowAdvancedCoords] = useState<boolean>(false);

  const [reason, setReason] = useState<string>(
    p12Session?.reason ||
      'Dokumen resmi ditandatangani secara digital menggunakan sertifikat tepercaya.',
  );
  const [location, setLocation] = useState<string>(
    p12Session?.location || 'Surabaya, Indonesia',
  );
  const [lockDocument, setLockDocument] = useState<boolean>(
    p12Session ? p12Session.lockDocument : true,
  );
  const [applyToReceipts, setApplyToReceipts] = useState<boolean>(
    p12Session ? p12Session.applyToReceipts : true,
  );

  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState('');
  const [signedResult, setSignedResult] = useState<{
    blob: Blob;
    filename: string;
    signerCN: string;
    signedAtWib: string;
    fingerprint: string;
  } | null>(null);

  // --- Dragging state for interactive page canvas ---
  const pageCanvasRef = useRef<HTMLDivElement | null>(null);
  const [isDraggingBox, setIsDraggingBox] = useState(false);

  // --- Generate Test Certificate state ---
  const [genCN, setGenCN] = useState(DEFAULT_DIGITAL_SIGNER_NAME);
  const [genOrg, setGenOrg] = useState('YONG CHUN Chinese Language Center');
  const [genOU, setGenOU] = useState('Keuangan & Administrasi');
  const [genCity, setGenCity] = useState('Surabaya');
  const [genCountry, setGenCountry] = useState('ID');
  const [genDays, setGenDays] = useState(365);
  const [genPassword, setGenPassword] = useState('YongChun2026!');
  const [showGenPass, setShowGenPass] = useState(false);
  const [generatingCert, setGeneratingCert] = useState(false);
  const [genError, setGenError] = useState('');
  const [genSuccess, setGenSuccess] = useState<{
    filename: string;
    commonName: string;
    fingerprint: string;
  } | null>(null);
  const [copiedOpenSsl, setCopiedOpenSsl] = useState(false);

  // --- Verify Signed PDF state ---
  const [verifyFile, setVerifyFile] = useState<File | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [verifyReport, setVerifyReport] =
    useState<PdfSignatureVerificationResult | null>(null);

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const certInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const verifyInputRef = useRef<HTMLInputElement | null>(null);

  const syncActiveSession = (
    nextCertFile: File | null,
    nextPassword: string,
    nextCertInfo: CertificateMetadata | null,
    nextLogoFile: File | null,
    nextLogoPreviewUrl: string,
    nextUseDefaultLogo: boolean,
    nextLockDocument: boolean,
    nextReason: string,
    nextLocation: string,
    nextApplyToReceipts: boolean,
  ) => {
    if (nextCertFile && nextCertInfo) {
      onUpdateP12Session({
        file: nextCertFile,
        password: nextPassword,
        certInfo: nextCertInfo,
        logoFile: nextLogoFile,
        logoPreviewUrl: nextLogoPreviewUrl,
        useDefaultLogo: nextUseDefaultLogo,
        lockDocument: nextLockDocument,
        reason: nextReason,
        location: nextLocation,
        applyToReceipts: nextApplyToReceipts,
      });
    } else {
      onUpdateP12Session(null);
    }
  };

  useEffect(() => {
    if (certFile && certInfo) {
      onUpdateP12Session({
        file: certFile,
        password: certPassword,
        certInfo,
        logoFile,
        logoPreviewUrl,
        useDefaultLogo,
        lockDocument,
        reason,
        location,
        applyToReceipts,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockDocument, reason, location, applyToReceipts, useDefaultLogo, logoFile]);

  // Re-render real PDF page thumbnail whenever uploaded PDF or pageNumber changes
  useEffect(() => {
    if (!pdfFile) {
      setPageThumbnailUrl(YC_PREVIEW_IMAGE_URL);
      setIsUsingYcTemplate(true);
      return;
    }

    if (isUsingYcTemplate && pageNumber === 1) {
      setPageThumbnailUrl(YC_PREVIEW_IMAGE_URL);
      return;
    }

    let cancelled = false;
    setRenderingThumbnail(true);
    renderPdfPageThumbnail(pdfFile, pageNumber, 920)
      .then((dataUrl) => {
        if (!cancelled) {
          setPageThumbnailUrl(dataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPageThumbnailUrl('');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRenderingThumbnail(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pdfFile, pageNumber, isUsingYcTemplate]);

  const inspectUploadedPdf = async (file: File, fromYcTemplate = false) => {
    setSignError('');
    setSignedResult(null);
    try {
      const buf = await file.arrayBuffer();
      const doc = await PDFDocument.load(buf, { ignoreEncryption: false });
      const pages = doc.getPages();
      if (pages.length === 0) {
        throw new Error('Dokumen PDF tidak memiliki halaman.');
      }
      const firstSize = pages[0].getSize();
      const matchesYc =
        fromYcTemplate ||
        (Math.abs(firstSize.width - YC_PAGE_PT.width) < 4 &&
          Math.abs(firstSize.height - YC_PAGE_PT.height) < 4);

      setIsUsingYcTemplate(fromYcTemplate);
      setPdfFile(file);
      setPdfPageCount(pages.length);
      setPdfPageSize({
        width: Number(firstSize.width.toFixed(1)),
        height: Number(firstSize.height.toFixed(1)),
      });
      setPageNumber(1);

      if (matchesYc) {
        setOrigin('bottom-left');
        setPosX(YC_SIG_DEFAULT_COORDS.x);
        setPosY(YC_SIG_DEFAULT_COORDS.y);
        setBoxWidth(YC_SIG_DEFAULT_COORDS.width);
        setBoxHeight(YC_SIG_DEFAULT_COORDS.height);
      } else {
        const defaultW = Math.min(200, Math.round(firstSize.width * 0.34));
        const defaultH = Math.min(82, Math.round(firstSize.height * 0.14));
        setOrigin('bottom-left');
        setBoxWidth(defaultW);
        setBoxHeight(defaultH);
        setPosX(Math.max(24, Math.round(firstSize.width - defaultW - 36)));
        setPosY(36);
      }
    } catch (err) {
      setSignError(
        err instanceof Error
          ? err.message
          : 'Gagal membaca informasi halaman PDF.',
      );
    }
  };

  const handleLoadYongChunSamplePdf = async () => {
    setSignError('');
    try {
      const res = await fetch(YC_PDF_TEMPLATE_URL);
      if (!res.ok) throw new Error('Gagal memuat template PDF Yong Chun.');
      const blob = await res.blob();
      const file = new File([blob], 'YC_Kuitansi_20x14cm_Mentah.pdf', {
        type: 'application/pdf',
      });
      await inspectUploadedPdf(file, true);
    } catch (err) {
      setSignError(
        err instanceof Error ? err.message : 'Gagal memuat contoh PDF.',
      );
    }
  };

  const handleInspectCert = async (
    targetFile = certFile,
    targetPass = certPassword,
  ) => {
    if (!targetFile) {
      setSignError('Pilih file sertifikat .p12 atau .pfx terlebih dahulu.');
      return;
    }
    setInspectingCert(true);
    setSignError('');
    try {
      const info = await inspectP12CertificateApi(targetFile, targetPass);
      setCertInfo(info);
      syncActiveSession(
        targetFile,
        targetPass,
        info,
        logoFile,
        logoPreviewUrl,
        useDefaultLogo,
        lockDocument,
        reason,
        location,
        applyToReceipts,
      );
    } catch (err) {
      setCertInfo(null);
      onUpdateP12Session(null);
      setSignError(
        err instanceof Error ? err.message : 'Gagal memverifikasi sertifikat.',
      );
    } finally {
      setInspectingCert(false);
    }
  };

  const handleLogoFileChange = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      setLogoFile(file);
      setLogoPreviewUrl(dataUrl);
      setUseDefaultLogo(false);
    };
    reader.readAsDataURL(file);
  };

  const handleResetDefaultLogo = () => {
    setLogoFile(null);
    setLogoPreviewUrl(YC_SIG_LOGO_URL);
    setUseDefaultLogo(true);
  };

  const handleRemoveLogo = () => {
    setLogoFile(null);
    setLogoPreviewUrl('');
    setUseDefaultLogo(false);
  };

  const handleSignPdf = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignError('');
    setSignedResult(null);

    if (!pdfFile) {
      setSignError('Unggah file PDF mentah yang ingin ditandatangani terlebih dahulu.');
      return;
    }
    if (!certFile) {
      setSignError(
        'Unggah file sertifikat digital (.p12 / .pfx) terlebih dahulu atau buat baru di tab Buat Sertifikat .p12.',
      );
      return;
    }

    setSigning(true);
    try {
      if (!certInfo) {
        const info = await inspectP12CertificateApi(certFile, certPassword);
        setCertInfo(info);
        syncActiveSession(
          certFile,
          certPassword,
          info,
          logoFile,
          logoPreviewUrl,
          useDefaultLogo,
          lockDocument,
          reason,
          location,
          applyToReceipts,
        );
      }

      const result = await signPdfWithP12Api({
        pdfBlob: pdfFile,
        pdfFilename: pdfFile.name,
        certFile,
        password: certPassword,
        logoFile,
        useDefaultLogo,
        pageNumber,
        x: posX,
        y: posY,
        width: boxWidth,
        height: boxHeight,
        origin,
        reason,
        location,
        lockDocument,
      });

      setSignedResult(result);
      triggerBlobDownload(result.blob, result.filename);
    } catch (err) {
      setSignError(
        err instanceof Error
          ? err.message
          : 'Gagal menandatangani PDF secara digital.',
      );
    } finally {
      setSigning(false);
    }
  };

  const handleGenerateTestCert = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenError('');
    setGenSuccess(null);
    setGeneratingCert(true);

    try {
      const generated = await generateTestP12Api({
        commonName: genCN,
        organization: genOrg,
        organizationalUnit: genOU,
        locality: genCity,
        country: genCountry,
        email: user.email,
        password: genPassword,
        validDays: genDays,
      });

      triggerBlobDownload(generated.blob, generated.filename);

      const info = await inspectP12CertificateApi(generated.file, genPassword);
      setCertFile(generated.file);
      setCertPassword(genPassword);
      setCertInfo(info);
      syncActiveSession(
        generated.file,
        genPassword,
        info,
        logoFile,
        logoPreviewUrl,
        useDefaultLogo,
        lockDocument,
        reason,
        location,
        applyToReceipts,
      );

      setGenSuccess({
        filename: generated.filename,
        commonName: generated.commonName,
        fingerprint: generated.fingerprint,
      });
    } catch (err) {
      setGenError(
        err instanceof Error
          ? err.message
          : 'Gagal membuat sertifikat .p12 uji coba.',
      );
    } finally {
      setGeneratingCert(false);
    }
  };

  const handleRunVerify = async (fileOrBlob: File | Blob, name = 'signed.pdf') => {
    setVerifyError('');
    setVerifyReport(null);
    setVerifying(true);
    try {
      const report = await verifySignedPdfApi(fileOrBlob, name);
      setVerifyReport(report);
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : 'Gagal memverifikasi keaslian tanda tangan PDF.',
      );
    } finally {
      setVerifying(false);
    }
  };

  const moveSignatureToClientPoint = (clientX: number, clientY: number) => {
    const el = pageCanvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const clickRatioX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const clickRatioY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));

    const clickPtX = clickRatioX * pdfPageSize.width;
    const clickPtYFromTop = clickRatioY * pdfPageSize.height;

    const nextX = Math.max(
      0,
      Math.min(pdfPageSize.width - boxWidth, clickPtX - boxWidth / 2),
    );
    if (origin === 'top-left') {
      const nextY = Math.max(
        0,
        Math.min(pdfPageSize.height - boxHeight, clickPtYFromTop - boxHeight / 2),
      );
      setPosX(Number(nextX.toFixed(1)));
      setPosY(Number(nextY.toFixed(1)));
    } else {
      const clickPtYFromBottom = pdfPageSize.height - clickPtYFromTop;
      const nextY = Math.max(
        0,
        Math.min(
          pdfPageSize.height - boxHeight,
          clickPtYFromBottom - boxHeight / 2,
        ),
      );
      setPosX(Number(nextX.toFixed(1)));
      setPosY(Number(nextY.toFixed(1)));
    }
  };

  const previewOverlay = useMemo(() => {
    const wPct = Math.min(100, (boxWidth / Math.max(1, pdfPageSize.width)) * 100);
    const hPct = Math.min(100, (boxHeight / Math.max(1, pdfPageSize.height)) * 100);
    const leftPct = Math.max(
      0,
      Math.min(100 - wPct, (posX / Math.max(1, pdfPageSize.width)) * 100),
    );
    const topFromPdf =
      origin === 'top-left'
        ? posY
        : pdfPageSize.height - posY - boxHeight;
    const topPct = Math.max(
      0,
      Math.min(100 - hPct, (topFromPdf / Math.max(1, pdfPageSize.height)) * 100),
    );
    return { leftPct, topPct, wPct, hPct };
  }, [boxWidth, boxHeight, posX, posY, origin, pdfPageSize]);

  const nowWib = formatDigitalSignatureTimestamp(
    new Date().toISOString().slice(0, 10),
    new Date(),
  );
  const previewCN = certInfo?.commonName || DEFAULT_DIGITAL_SIGNER_NAME;
  const isWideAppearance = boxWidth * 0.52 >= 125 && boxHeight <= 70;

  const missingRequirements = useMemo(() => {
    const missing: string[] = [];
    if (!pdfFile) missing.push('file PDF mentah');
    if (!certFile) missing.push('sertifikat digital (.p12 / .pfx)');
    return missing;
  }, [pdfFile, certFile]);

  const canSubmitSign = !signing && missingRequirements.length === 0;

  const inputBaseClass =
    'w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-200/90 rounded-[10px] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1552A4]/15 focus:border-[#1552A4] transition-colors';

  const cardShellClass =
    'bg-white border border-slate-200/80 rounded-2xl shadow-[0_2px_8px_rgba(15,23,42,0.04)]';

  return (
    <div className="space-y-5">
      {/* Top Card with Clear Underline Tab Navigation */}
      <div className={`${cardShellClass} overflow-hidden`}>
        <div className="px-6 pt-5 pb-4">
          <div className="flex items-center gap-2">
            <h2 className="text-[16px] font-bold text-[#0F172A] tracking-tight">
              Tanda Tangan Digital PDF (.p12 / .pfx)
            </h2>
            <InfoTooltip text="Menggunakan tanda tangan kriptografi standar Adobe Acrobat (PKCS#7 Detached) sehingga tervalidasi di panel Signatures, bukan sekadar gambar tempelan." />
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Bubuhkan tanda tangan digital resmi dengan logo instansi, nama sertifikat, stempel waktu WIB, dan penguncian dokumen agar tidak dapat diubah.
          </p>
        </div>

        {/* Dedicated Underline Tab Bar */}
        <div
          role="tablist"
          aria-label="Mode tanda tangan digital PDF"
          className="px-6 border-t border-slate-100 flex items-center gap-1 overflow-x-auto bg-slate-50/50"
        >
          {(
            [
              { id: 'sign', label: 'Tandatangani PDF', icon: FileKey2 },
              { id: 'generate', label: 'Buat Sertifikat .p12', icon: KeyRound },
              { id: 'verify', label: 'Verifikasi PDF', icon: ShieldCheck },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = studioTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStudioTab(tab.id)}
                className={`relative inline-flex items-center gap-2 px-4 py-3 text-xs transition-colors whitespace-nowrap border-b-2 -mb-px ${
                  active
                    ? 'border-[#1552A4] text-[#1552A4] font-semibold bg-white'
                    : 'border-transparent text-slate-500 hover:text-slate-900 font-medium'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Certificate Session Banner */}
      {p12Session && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-emerald-950">
            <Lock className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">
                Sertifikat Aktif di Sesi Ini: {p12Session.certInfo.commonName}
              </span>
              <span className="text-emerald-800">
                {' '}
                · {p12Session.applyToReceipts
                  ? 'Otomatis digunakan untuk Form Manual, Batch Excel, dan halaman ini.'
                  : 'Hanya digunakan di halaman Tanda Tangan PDF ini.'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setCertFile(null);
              setCertPassword('');
              setCertInfo(null);
              onUpdateP12Session(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Hapus dari Memori
          </button>
        </div>
      )}

      {/* TAB 1: TANDATANGANI PDF */}
      {studioTab === 'sign' && (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(440px,48%)_1fr] gap-6 items-start">
          {/* Left Column: Clean Step-by-Step Form */}
          <form
            onSubmit={handleSignPdf}
            className={`${cardShellClass} p-6 space-y-5`}
          >
            {signError && (
              <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <span>{signError}</span>
              </div>
            )}

            {/* Step 1: File PDF Mentah */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-900">
                  1. File PDF Mentah
                </label>
                <button
                  type="button"
                  onClick={() => void handleLoadYongChunSamplePdf()}
                  className="text-xs font-semibold text-[#1552A4] hover:underline"
                >
                  Pakai Template Kuitansi Yong Chun
                </button>
              </div>
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void inspectUploadedPdf(f, false);
                  e.target.value = '';
                }}
                className="sr-only"
              />
              <div
                onClick={() => pdfInputRef.current?.click()}
                className="border border-dashed border-slate-300 hover:border-[#1552A4] bg-slate-50/70 rounded-xl px-4 py-3.5 cursor-pointer flex items-center justify-between gap-3 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="w-5 h-5 text-[#1552A4] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {pdfFile ? pdfFile.name : 'Pilih file PDF (.pdf) untuk ditandatangani'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {pdfFile
                        ? `${pdfPageCount} halaman · ${pdfPageSize.width} × ${pdfPageSize.height} pt`
                        : 'Maksimal 15 MB · Tidak diproteksi kata sandi'}
                    </div>
                  </div>
                </div>
                <span className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] shrink-0">
                  Pilih PDF
                </span>
              </div>
            </div>

            {/* Step 2: Sertifikat Digital & Kata Sandi */}
            <div className="space-y-3 pt-4 border-t border-slate-100">
              <div className="flex items-center gap-1.5">
                <label className="text-xs font-semibold text-slate-900">
                  2. Sertifikat Digital (.p12 / .pfx) & Kata Sandi
                </label>
                <InfoTooltip text="Sertifikat digital berisi identitas pemilik (Common Name / CN) dan kunci privat untuk menandatangani dokumen. Jika belum punya, buka tab Buat Sertifikat .p12 di atas." />
              </div>

              <input
                ref={certInputRef}
                type="file"
                accept=".p12,.pfx,application/x-pkcs12"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setCertFile(f);
                    setCertInfo(null);
                    setSignError('');
                  }
                  e.target.value = '';
                }}
                className="sr-only"
              />

              <button
                type="button"
                onClick={() => certInputRef.current?.click()}
                className="w-full px-3 py-2.5 text-xs text-left bg-white border border-slate-200/90 hover:border-slate-300 rounded-lg truncate flex items-center gap-2 transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="truncate text-slate-800 font-medium">
                  {certFile ? certFile.name : 'Unggah file sertifikat .p12 atau .pfx...'}
                </span>
              </button>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={certPassword}
                    onChange={(e) => {
                      setCertPassword(e.target.value);
                      if (certInfo) setCertInfo(null);
                    }}
                    placeholder="Kata sandi sertifikat .p12 / .pfx"
                    className={`${inputBaseClass} pr-9 py-2.5`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Tampilkan atau sembunyikan kata sandi"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!certFile || inspectingCert}
                  onClick={() => void handleInspectCert()}
                  className="px-3.5 py-2.5 text-xs font-semibold text-[#1552A4] bg-white hover:bg-[#F4F8FE] disabled:opacity-50 border border-slate-200/90 rounded-[10px] shadow-[0_1px_2px_rgba(15,23,42,0.04)] whitespace-nowrap transition-colors"
                >
                  {inspectingCert ? 'Memeriksa...' : 'Cek Sertifikat'}
                </button>
              </div>

              {certInfo && (
                <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Nama Pemilik Sertifikat:</span>
                    <span className="font-semibold text-slate-900 font-mono">
                      {certInfo.commonName}
                    </span>
                  </div>
                  {certInfo.organization && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Instansi / Organisasi:</span>
                      <span className="text-slate-800 truncate">
                        {certInfo.organization}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Masa Berlaku s/d:</span>
                    <span className="font-mono text-slate-700">
                      {certInfo.validTo.slice(0, 10)}
                      {certInfo.isSelfSigned ? ' (Uji Coba Mandiri)' : ''}
                    </span>
                  </div>
                </div>
              )}

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-0.5 leading-relaxed">
                <input
                  type="checkbox"
                  checked={applyToReceipts}
                  onChange={(e) => setApplyToReceipts(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-slate-300 mt-0.5"
                />
                <span>
                  Terapkan otomatis saat menerbitkan kuitansi di <strong>Form Manual</strong> & <strong>Batch Excel</strong> selama sesi ini (kunci tidak disimpan ke database).
                </span>
              </label>
            </div>

            {/* Step 3: Logo Instansi */}
            <div className="space-y-2.5 pt-4 border-t border-slate-100">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-900">
                  3. Logo Instansi (Kolom Kiri)
                </label>
                <div className="flex items-center gap-3">
                  {!useDefaultLogo && (
                    <button
                      type="button"
                      onClick={handleResetDefaultLogo}
                      className="text-xs font-medium text-[#1552A4] hover:underline"
                    >
                      Pakai Logo Yong Chun
                    </button>
                  )}
                  {(logoFile || useDefaultLogo) && (
                    <button
                      type="button"
                      onClick={handleRemoveLogo}
                      className="text-xs text-slate-500 hover:text-red-700"
                    >
                      Tanpa Logo
                    </button>
                  )}
                </div>
              </div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleLogoFileChange(f);
                  e.target.value = '';
                }}
                className="sr-only"
              />
              <div className="flex items-center gap-3">
                <div className="w-14 h-11 rounded-lg border border-slate-200 bg-white flex items-center justify-center overflow-hidden p-1 shrink-0">
                  {logoPreviewUrl ? (
                    <img
                      src={logoPreviewUrl}
                      alt="Logo tanda tangan"
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <ImageIcon className="w-4 h-4 text-slate-300" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 hover:text-slate-950 bg-white hover:bg-slate-50 border border-slate-200/90 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors"
                >
                  {logoFile ? `Ganti Logo (${logoFile.name})` : 'Unggah PNG / JPG Transparan'}
                </button>
              </div>
            </div>

            {/* Step 4: Posisi, Keterangan & Penguncian Dokumen */}
            <div className="space-y-3.5 pt-4 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-900">
                  4. Penempatan & Keterangan Dokumen
                </label>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setOrigin('bottom-left');
                      setPageNumber(1);
                      setPosX(YC_SIG_DEFAULT_COORDS.x);
                      setPosY(YC_SIG_DEFAULT_COORDS.y);
                      setBoxWidth(YC_SIG_DEFAULT_COORDS.width);
                      setBoxHeight(YC_SIG_DEFAULT_COORDS.height);
                    }}
                    className="font-medium text-[#1552A4] hover:underline"
                  >
                    Preset Yong Chun
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => {
                      setOrigin('bottom-left');
                      setBoxWidth(210);
                      setBoxHeight(72);
                      setPosX(Math.max(20, Number((pdfPageSize.width - 240).toFixed(1))));
                      setPosY(42);
                    }}
                    className="font-medium text-[#1552A4] hover:underline"
                  >
                    Kanan Bawah
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => {
                      setOrigin('bottom-left');
                      setBoxWidth(210);
                      setBoxHeight(72);
                      setPosX(36);
                      setPosY(42);
                    }}
                    className="font-medium text-[#1552A4] hover:underline"
                  >
                    Kiri Bawah
                  </button>
                </div>
              </div>

              {/* Full-width Alasan Penandatanganan (2-row textarea so text never truncates) */}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Alasan Penandatanganan
                </label>
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Contoh: Dokumen resmi ditandatangani secara digital oleh bagian keuangan."
                  className={`${inputBaseClass} resize-none leading-relaxed`}
                />
              </div>

              {/* Lokasi & Halaman */}
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px] gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Lokasi Penandatanganan
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Surabaya, Indonesia"
                    className={inputBaseClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Halaman (1–{pdfPageCount})
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={pdfPageCount}
                    value={pageNumber}
                    onChange={(e) =>
                      setPageNumber(
                        Math.max(1, Math.min(pdfPageCount, Number(e.target.value) || 1)),
                      )
                    }
                    className={`${inputBaseClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              {/* Collapsible Accordion for Manual Coordinates */}
              <div className="border border-slate-200/80 rounded-xl overflow-hidden bg-slate-50/50">
                <button
                  type="button"
                  onClick={() => setShowAdvancedCoords((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-slate-700 hover:bg-slate-100/70 transition-colors"
                >
                  <span className="truncate">
                    Pengaturan Lanjutan & Koordinat Manual
                  </span>
                  <span className="inline-flex items-center gap-2 shrink-0 text-[11px] font-mono text-slate-500">
                    <span>
                      X:{posX} · Y:{posY} · {boxWidth}×{boxHeight}pt
                    </span>
                    {showAdvancedCoords ? (
                      <ChevronUp className="w-4 h-4 text-slate-500" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500" />
                    )}
                  </span>
                </button>

                {showAdvancedCoords && (
                  <div className="p-3.5 border-t border-slate-200/80 bg-white grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">
                        Posisi X (pt)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={posX}
                        onChange={(e) => setPosX(Number(e.target.value) || 0)}
                        className={`${inputBaseClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">
                        Posisi Y (pt)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={posY}
                        onChange={(e) => setPosY(Number(e.target.value) || 0)}
                        className={`${inputBaseClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">
                        Lebar (pt)
                      </label>
                      <input
                        type="number"
                        min={40}
                        max={1000}
                        step="0.5"
                        value={boxWidth}
                        onChange={(e) =>
                          setBoxWidth(Math.max(40, Number(e.target.value) || 40))
                        }
                        className={`${inputBaseClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">
                        Tinggi (pt)
                      </label>
                      <input
                        type="number"
                        min={24}
                        max={600}
                        step="0.5"
                        value={boxHeight}
                        onChange={(e) =>
                          setBoxHeight(Math.max(24, Number(e.target.value) || 24))
                        }
                        className={`${inputBaseClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-2">
                      <label className="block text-[11px] text-slate-600 mb-1">
                        Titik Acuan Koordinat Y
                      </label>
                      <select
                        value={origin}
                        onChange={(e) =>
                          setOrigin(e.target.value as 'bottom-left' | 'top-left')
                        }
                        className={inputBaseClass}
                      >
                        <option value="bottom-left">Bawah-Kiri (Standar PDF)</option>
                        <option value="top-left">Atas-Kiri</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-0.5 leading-relaxed">
                <input
                  type="checkbox"
                  checked={lockDocument}
                  onChange={(e) => setLockDocument(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-slate-300 mt-0.5"
                />
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <span>Kunci dokumen dari perubahan setelah ditandatangani</span>
                  <InfoTooltip text="Mengaktifkan sertifikasi DocMDP (/P 1) standar Adobe Acrobat sehingga setiap perubahan isi PDF akan otomatis terdeteksi sebagai tidak valid." />
                </span>
              </label>
            </div>

            {/* Submit Button with High-Contrast Disabled State & Explicit Helper Text */}
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <button
                type="submit"
                disabled={!canSubmitSign}
                className={`w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-[10px] transition-colors ${
                  canSubmitSign
                    ? 'text-white bg-[#1552A4] hover:bg-[#104185] shadow-[0_2px_6px_rgba(21,82,164,0.22)] cursor-pointer'
                    : 'text-slate-600 bg-slate-200/90 border border-slate-300 cursor-not-allowed'
                }`}
              >
                <FileKey2 className="w-4 h-4" />
                {signing
                  ? 'Memproses Tanda Tangan Digital...'
                  : 'Tandatangani PDF & Unduh'}
              </button>

              {missingRequirements.length > 0 && (
                <p className="text-[11.5px] text-slate-500 text-center">
                  Lengkapi terlebih dahulu:{' '}
                  <span className="font-medium text-slate-700">
                    unggah {missingRequirements.join(' dan ')}
                  </span>{' '}
                  untuk mengaktifkan tombol di atas.
                </p>
              )}
            </div>
          </form>

          {/* Right Column: Two Distinct, Cleanly Separated Preview Cards */}
          <div className="space-y-5">
            {signedResult && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-emerald-950">
                      Dokumen PDF berhasil ditandatangani secara digital
                    </div>
                    <div className="text-xs text-emerald-800 mt-1 space-y-0.5 font-mono">
                      <div>File: {signedResult.filename}</div>
                      <div>
                        Penanda Tangan: {signedResult.signerCN} · Waktu: {signedResult.signedAtWib}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      triggerBlobDownload(signedResult.blob, signedResult.filename)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Unduh Ulang PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudioTab('verify');
                      setVerifyFile(
                        new File([signedResult.blob], signedResult.filename, {
                          type: 'application/pdf',
                        }),
                      );
                      void handleRunVerify(signedResult.blob, signedResult.filename);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Cek Keaslian PDF Ini
                  </button>
                </div>
              </div>
            )}

            {/* Right Card 1: Pratinjau Tampilan Tanda Tangan */}
            <div className={`${cardShellClass} p-6 space-y-4`}>
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-[15px] font-bold text-[#0F172A]">
                      Pratinjau Tampilan Tanda Tangan
                    </h3>
                    <InfoTooltip text="Tampilan 2 kolom ini ditanam langsung sebagai PDF Signature Widget Appearance (/AP /N) sehingga dapat diklik untuk membuka detail sertifikat di Adobe Acrobat Reader." />
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Layout 2 kolom standar Adobe Acrobat Reader (Logo di kiri + identitas sertifikat & waktu WIB di kanan).
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">
                  {boxWidth} × {boxHeight} pt
                </span>
              </div>

              <div className="bg-[#EEF2F6] border border-slate-200/90 rounded-xl p-5 flex items-center justify-center">
                <div
                  className="bg-white border-2 border-[#00D2D3] flex items-center px-3 py-2 shadow-sm overflow-hidden"
                  style={{
                    width: `${Math.min(340, Math.max(200, boxWidth * 1.85))}px`,
                    aspectRatio: `${boxWidth} / ${boxHeight}`,
                  }}
                >
                  {logoPreviewUrl && (
                    <div className="w-[45%] h-full flex items-center justify-center pr-2 shrink-0">
                      <img
                        src={logoPreviewUrl}
                        alt="Logo penanda tangan"
                        className="max-w-full max-h-[82%] object-contain"
                      />
                    </div>
                  )}
                  <div
                    className={`${
                      logoPreviewUrl ? 'w-[55%] pl-1' : 'w-full'
                    } text-black font-sans leading-[1.22] text-[12px]`}
                  >
                    {isWideAppearance ? (
                      <>
                        <div className="truncate">
                          Digitally signed by {previewCN}
                        </div>
                        <div className="truncate">
                          Date: {nowWib.dateDot} {nowWib.timeWib} {nowWib.tzOffset}
                        </div>
                      </>
                    ) : (
                      <>
                        <div>Digitally</div>
                        <div>signed by</div>
                        <div className="truncate">{previewCN}</div>
                        <div>Date:</div>
                        <div>{nowWib.dateDot}</div>
                        <div>{nowWib.timeWib}</div>
                        <div>{nowWib.tzOffset}</div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Card 2: Posisi di Halaman (with Real PDF Page Thumbnail & Drag-to-Move) */}
            <div className={`${cardShellClass} p-6 space-y-4`}>
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-[15px] font-bold text-[#0F172A]">
                    Posisi di Halaman #{pageNumber}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                    <Move className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>
                      Klik atau seret kotak tanda tangan di atas dokumen untuk mengatur letaknya agar tidak menimpa teks.
                    </span>
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">
                  {pdfPageSize.width} × {pdfPageSize.height} pt
                </span>
              </div>

              <div className="bg-[#EEF2F6] border border-slate-200/90 rounded-xl p-4 flex items-center justify-center">
                <div
                  ref={pageCanvasRef}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setIsDraggingBox(true);
                    moveSignatureToClientPoint(e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (!isDraggingBox) return;
                    moveSignatureToClientPoint(e.clientX, e.clientY);
                  }}
                  onPointerUp={(e) => {
                    if (isDraggingBox) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                      setIsDraggingBox(false);
                    }
                  }}
                  title="Klik atau seret untuk memindahkan kotak tanda tangan"
                  className="relative bg-white border border-slate-300 shadow-md cursor-crosshair select-none touch-none w-full max-w-[500px] overflow-hidden rounded-[4px]"
                  style={{
                    aspectRatio: `${pdfPageSize.width} / ${pdfPageSize.height}`,
                  }}
                >
                  {/* Real PDF Page Thumbnail Background */}
                  {pageThumbnailUrl ? (
                    <img
                      src={pageThumbnailUrl}
                      alt={`Pratinjau halaman ${pageNumber}`}
                      draggable={false}
                      className="absolute inset-0 w-full h-full object-fill pointer-events-none"
                    />
                  ) : (
                    <div className="absolute inset-0 opacity-30 pointer-events-none bg-[linear-gradient(to_right,#cbd5e1_1px,transparent_1px),linear-gradient(to_bottom,#cbd5e1_1px,transparent_1px)] bg-[size:20%_20%]" />
                  )}

                  {renderingThumbnail && (
                    <div className="absolute inset-0 bg-white/75 flex items-center justify-center text-xs font-medium text-slate-600 pointer-events-none">
                      Memuat pratinjau halaman PDF...
                    </div>
                  )}

                  {/* Draggable / Clickable Signature Target Box */}
                  <div
                    className={`absolute border-2 rounded-[2px] flex flex-col items-center justify-center text-center px-1 pointer-events-none transition-colors ${
                      isDraggingBox
                        ? 'border-[#1552A4] bg-[#1552A4]/20'
                        : 'border-[#00979C] bg-[#00979C]/15'
                    }`}
                    style={{
                      left: `${previewOverlay.leftPct}%`,
                      top: `${previewOverlay.topPct}%`,
                      width: `${previewOverlay.wPct}%`,
                      height: `${previewOverlay.hPct}%`,
                    }}
                  >
                    <span className="text-[10px] font-mono font-bold text-[#0F172A] bg-white/90 px-1.5 py-0.5 rounded shadow-xs truncate max-w-full">
                      TTD: {previewCN}
                    </span>
                  </div>
                </div>
              </div>

              {!pdfFile && (
                <div className="text-[11.5px] text-slate-500">
                  Menampilkan contoh latar template Yong Chun. Unggah file PDF Anda di langkah 1 untuk melihat halaman asli dokumen Anda.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BUAT SERTIFIKAT .P12 */}
      {studioTab === 'generate' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
          <form
            onSubmit={handleGenerateTestCert}
            className={`${cardShellClass} p-6 space-y-4`}
          >
            <div className="pb-3 border-b border-slate-100">
              <div className="flex items-center gap-1.5">
                <h3 className="text-[15px] font-bold text-[#0F172A]">
                  Generator Sertifikat Digital .p12 (Uji Coba)
                </h3>
                <InfoTooltip text="Membuat pasangan kunci RSA 2048-bit dan sertifikat X.509 self-signed berformat PKCS#12 (.p12) standar Adobe Acrobat." />
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Buat file sertifikat .p12 asli untuk keperluan uji coba tanda tangan digital langsung di Adobe Acrobat Reader.
              </p>
            </div>

            {genError && (
              <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {genError}
              </div>
            )}

            {genSuccess && (
              <div className="px-4 py-3 text-xs text-emerald-950 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2">
                <div className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  Sertifikat {genSuccess.filename} berhasil dibuat, diunduh & langsung aktif!
                </div>
                <div className="font-mono text-[11px] text-emerald-800 break-all">
                  Nama Sertifikat: {genSuccess.commonName} · Sidik Jari SHA-256: {genSuccess.fingerprint}
                </div>
                <button
                  type="button"
                  onClick={() => setStudioTab('sign')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  Lanjut Tandatangani PDF Sekarang
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Pemilik Sertifikat (tampil di tanda tangan)
                </label>
                <input
                  type="text"
                  required
                  value={genCN}
                  onChange={(e) => setGenCN(e.target.value)}
                  placeholder="yongchun"
                  className={`${inputBaseClass} font-mono`}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Instansi / Organisasi
                </label>
                <input
                  type="text"
                  value={genOrg}
                  onChange={(e) => setGenOrg(e.target.value)}
                  className={inputBaseClass}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Divisi / Unit Kerja
                </label>
                <input
                  type="text"
                  value={genOU}
                  onChange={(e) => setGenOU(e.target.value)}
                  className={inputBaseClass}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kota & Kode Negara
                </label>
                <div className="grid grid-cols-[1fr_72px] gap-2">
                  <input
                    type="text"
                    value={genCity}
                    onChange={(e) => setGenCity(e.target.value)}
                    className={inputBaseClass}
                  />
                  <input
                    type="text"
                    maxLength={2}
                    value={genCountry}
                    onChange={(e) => setGenCountry(e.target.value.toUpperCase())}
                    className={`${inputBaseClass} font-mono text-center uppercase`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kata Sandi Sertifikat (.p12)
                </label>
                <div className="relative">
                  <input
                    type={showGenPass ? 'text' : 'password'}
                    required
                    minLength={4}
                    value={genPassword}
                    onChange={(e) => setGenPassword(e.target.value)}
                    className={`${inputBaseClass} pr-9 font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowGenPass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showGenPass ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Masa Berlaku (Hari)
                </label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={genDays}
                  onChange={(e) => setGenDays(Number(e.target.value) || 365)}
                  className={`${inputBaseClass} font-mono tabular-nums`}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={generatingCert}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1552A4] hover:bg-[#104185] disabled:opacity-50 rounded-[10px] shadow-[0_2px_6px_rgba(21,82,164,0.22)] transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              {generatingCert
                ? 'Membuat Sertifikat .p12...'
                : 'Buat, Unduh .p12 & Pakai Sekarang'}
            </button>
          </form>

          {/* OpenSSL Reference & Adobe Trust Guide */}
          <div className={`${cardShellClass} p-6 space-y-4`}>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-[15px] font-bold text-[#0F172A]">
                  Panduan Verifikasi di Adobe Acrobat & Alternatif OpenSSL
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Perintah OpenSSL untuk pembuatan lokal serta cara mempercayai sertifikat uji coba di Adobe Reader.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(OPENSSL_TEST_COMMANDS);
                  setCopiedOpenSsl(true);
                  setTimeout(() => setCopiedOpenSsl(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedOpenSsl ? 'Disalin' : 'Salin OpenSSL'}
              </button>
            </div>

            <pre className="bg-slate-900 text-slate-100 text-[11px] font-mono rounded-xl p-4 overflow-x-auto leading-relaxed">
              {OPENSSL_TEST_COMMANDS}
            </pre>

            <div className="space-y-2 text-xs text-slate-600 leading-relaxed">
              <div className="font-semibold text-slate-900">
                Cara Memunculkan Centang Hijau di Adobe Acrobat Reader (Sertifikat Uji Coba):
              </div>
              <ol className="list-decimal pl-5 space-y-1.5">
                <li>
                  Buka PDF hasil penandatanganan di <strong>Adobe Acrobat Reader</strong> — tanda tangan otomatis muncul di panel <strong>Signatures</strong> lengkap dengan status penguncian dokumen.
                </li>
                <li>
                  Untuk sertifikat uji coba mandiri, Adobe awalnya menampilkan tanda kuning karena penerbit lokal belum ada di daftar tepercaya komputer Anda.
                </li>
                <li>
                  Klik kotak tanda tangan → <strong>Signature Properties</strong> → <strong>Show Signer&apos;s Certificate</strong> → tab <strong>Trust</strong> → <strong>Add to Trusted Certificates</strong> → centang <em>Certified documents</em> → OK.
                </li>
                <li>
                  Untuk kebutuhan resmi agar langsung hijau di semua perangkat tanpa pengaturan manual, gunakan sertifikat <code>.p12/.pfx</code> dari penerbit resmi (seperti PSrE Kominfo / DigiCert / GlobalSign).
                </li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: VERIFIKASI PDF */}
      {studioTab === 'verify' && (
        <div className="grid grid-cols-1 xl:grid-cols-[420px_1fr] gap-6 items-start">
          <div className={`${cardShellClass} p-6 space-y-4`}>
            <div>
              <h3 className="text-[15px] font-bold text-[#0F172A]">
                Pemeriksa Keaslian Tanda Tangan PDF
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Unggah file PDF yang telah ditandatangani untuk memastikan tanda tangan digital sah dan isi dokumen belum pernah diubah.
              </p>
            </div>

            <input
              ref={verifyInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setVerifyFile(f);
                  void handleRunVerify(f, f.name);
                }
                e.target.value = '';
              }}
              className="sr-only"
            />

            <button
              type="button"
              onClick={() => verifyInputRef.current?.click()}
              className="w-full border-2 border-dashed border-slate-300 hover:border-[#1552A4] bg-slate-50/70 rounded-xl p-6 text-center space-y-2 transition-colors"
            >
              <FileCheck2 className="w-7 h-7 text-[#1552A4] mx-auto" />
              <div className="text-xs font-semibold text-slate-900">
                {verifyFile ? verifyFile.name : 'Pilih PDF Tertandatangani (.pdf)'}
              </div>
              <div className="text-[11px] text-slate-500">
                Sistem akan mengecek integritas dokumen secara kriptografi dan mendeteksi bila ada satu karakter pun yang diubah.
              </div>
            </button>

            {verifyError && (
              <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {verifyError}
              </div>
            )}
          </div>

          <div className={`${cardShellClass} p-6`}>
            {verifying ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Memeriksa tanda tangan digital dan keutuhan dokumen...
              </div>
            ) : !verifyReport ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Unggah file PDF di sebelah kiri untuk melihat laporan pemeriksaan keaslian dokumen.
              </div>
            ) : (
              <div className="space-y-5">
                <div
                  className={`p-4 rounded-xl border flex items-start gap-3 ${
                    verifyReport.hasSignature &&
                    verifyReport.integrityValid &&
                    verifyReport.coversWholeDocument
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-red-50 border-red-200 text-red-950'
                  }`}
                >
                  {verifyReport.hasSignature &&
                  verifyReport.integrityValid &&
                  verifyReport.coversWholeDocument ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="text-sm font-semibold">
                      {verifyReport.hasSignature && verifyReport.integrityValid
                        ? 'Tanda Tangan Digital VALID & Dokumen Utuh'
                        : verifyReport.hasSignature
                          ? 'Tanda Tangan TIDAK VALID / Dokumen Pernah Diubah'
                          : 'Tidak Ditemukan Tanda Tangan Digital'}
                    </div>
                    <p className="text-xs mt-1 leading-relaxed">
                      {verifyReport.message}
                    </p>
                  </div>
                </div>

                {verifyReport.hasSignature && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div className="space-y-2 border border-slate-200 rounded-xl p-4">
                      <div className="font-semibold text-slate-900">
                        Identitas Pemilik Sertifikat
                      </div>
                      <div className="space-y-1.5 text-slate-600">
                        <div>
                          <span className="text-slate-400">Nama Pemilik: </span>
                          <span className="font-mono font-semibold text-slate-900">
                            {verifyReport.signer?.commonName || '-'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Instansi: </span>
                          <span className="text-slate-800">
                            {verifyReport.signer?.organization || '-'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Penerbit Sertifikat: </span>
                          <span className="text-slate-800">
                            {verifyReport.signer?.issuerCommonName || '-'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Nomor Seri: </span>
                          <span className="font-mono text-slate-800 break-all">
                            {verifyReport.signer?.serialNumber || '-'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Sidik Jari SHA-256: </span>
                          <div className="font-mono text-[10px] text-slate-700 break-all mt-0.5">
                            {verifyReport.signer?.fingerprintSha256 || '-'}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 border border-slate-200 rounded-xl p-4">
                      <div className="font-semibold text-slate-900">
                        Status Keamanan Dokumen
                      </div>
                      <div className="space-y-1.5 text-slate-600">
                        <div>
                          <span className="text-slate-400">Standar Tanda Tangan: </span>
                          <span className="font-mono text-slate-900">
                            {verifyReport.subFilter}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Algoritma Hash: </span>
                          <span className="font-mono text-slate-900">
                            {verifyReport.digestAlgorithm}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Kunci Dokumen: </span>
                          <span className="font-semibold text-slate-900">
                            {verifyReport.isDocumentLocked
                              ? 'Aktif (Terkunci dari perubahan)'
                              : 'Tidak dikunci'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Keutuhan File: </span>
                          <span className="font-mono text-slate-800">
                            {verifyReport.coversWholeDocument
                              ? '100% utuh seluruh file'
                              : 'Ada perubahan setelah ditandatangani'}
                          </span>
                        </div>
                        {verifyReport.signingTime && (
                          <div>
                            <span className="text-slate-400">Waktu Tanda Tangan: </span>
                            <span className="font-mono text-slate-800">
                              {verifyReport.signingTime}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
