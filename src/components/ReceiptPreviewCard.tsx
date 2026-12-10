import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { InstitutionSettings, SignerProfile } from '../types';
import {
  formatDigitalSignatureTimestamp,
  getVerificationUrl,
} from '../utils/terbilang';
import {
  DEFAULT_DIGITAL_SIGNER_NAME,
  splitIntoTwoBoxLines,
  YC_PREVIEW_IMAGE_URL,
  YC_SIG_LOGO_URL,
  YC_TEMPLATE_BOXES,
  type NormalizedBox,
} from '../utils/templateLayout';

interface ReceiptPreviewCardProps {
  receiptNo: string;
  studentId: string;
  receivedFrom: string;
  amount: number;
  amountInWords: string;
  paymentFor: string;
  branchId: string;
  issueDate: string;
  verificationCode: string;
  contentHash?: string;
  status?: 'valid' | 'voided';
  createdAt?: Date | { toDate?: () => Date } | null;
  settings: InstitutionSettings;
  signer?: SignerProfile | null;
  fallbackSignerName?: string;
  fallbackSignerTitle?: string;
}

function boxStyle(b: NormalizedBox): React.CSSProperties {
  return {
    left: `${b.left * 100}%`,
    top: `${b.top * 100}%`,
    width: `${b.width * 100}%`,
    height: `${b.height * 100}%`,
  };
}

export function ReceiptPreviewCard({
  receiptNo,
  studentId,
  receivedFrom,
  amount,
  amountInWords,
  paymentFor,
  issueDate,
  verificationCode,
  contentHash,
  status = 'valid',
  createdAt,
  settings,
  signer,
  fallbackSignerName,
}: ReceiptPreviewCardProps) {
  const [qrUrl, setQrUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    const url = getVerificationUrl(verificationCode || 'PREVIEW');
    QRCode.toDataURL(url, {
      width: 200,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (active) setQrUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [verificationCode]);

  const signerIdentity =
    signer?.name || fallbackSignerName || DEFAULT_DIGITAL_SIGNER_NAME;
  const sigLogoSrc =
    signer?.signatureDataUrl || settings.logoDataUrl || YC_SIG_LOGO_URL;
  const { dateDot, timeWib, tzOffset } = formatDigitalSignatureTimestamp(
    issueDate,
    createdAt,
  );

  const terbilangFormatted = amountInWords ? `# ${amountInWords} #` : '';
  const [tbLine1, tbLine2] = splitIntoTwoBoxLines(terbilangFormatted, 54, 58);
  const [payLine1, payLine2] = splitIntoTwoBoxLines(paymentFor, 54, 58);
  const nominalDisplay =
    amount > 0 ? `${Math.round(amount).toLocaleString('id-ID')},-` : '';

  const templateBgSrc = settings.backgroundDataUrl || YC_PREVIEW_IMAGE_URL;

  return (
    <div className="w-full overflow-x-auto">
      <div
        className="relative bg-white border border-slate-200/90 shadow-md rounded-[4px] overflow-hidden select-none mx-auto"
        style={{
          aspectRatio: '20 / 14',
          minWidth: '540px',
        }}
      >
        {/* Exact official Yong Chun 20 x 14 cm template artwork */}
        <img
          src={templateBgSrc}
          alt="Template Kuitansi Resmi Yong Chun 20 x 14 cm"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-fill pointer-events-none"
        />

        {/* VOID stamp */}
        {status === 'voided' && (
          <div className="absolute inset-0 flex items-center justify-center z-30 pointer-events-none">
            <div className="px-6 py-2 border-2 border-red-700 text-red-700 font-bold text-2xl tracking-widest rounded -rotate-12 bg-white/80">
              DIBATALKAN
            </div>
          </div>
        )}

        {/* 1. Sudah Terima Dari */}
        <div
          style={boxStyle(YC_TEMPLATE_BOXES.receivedFrom)}
          className="absolute z-10 flex items-center px-2.5 overflow-hidden"
        >
          <span className="text-[12px] font-bold text-slate-900 truncate">
            {receivedFrom}
          </span>
        </div>

        {/* 2. Uang Sejumlah (Line 1) */}
        <div
          style={boxStyle(YC_TEMPLATE_BOXES.amountWordsLine1)}
          className="absolute z-10 flex items-center px-2.5 overflow-hidden"
        >
          <span className="text-[11px] italic text-slate-900 truncate">
            {tbLine1}
          </span>
        </div>

        {/* 3. Uang Sejumlah (Line 2) */}
        <div
          style={boxStyle(YC_TEMPLATE_BOXES.amountWordsLine2)}
          className="absolute z-10 flex items-center px-2.5 overflow-hidden"
        >
          <span className="text-[11px] italic text-slate-900 truncate">
            {tbLine2}
          </span>
        </div>

        {/* 4. Untuk Pembayaran (Line 1) */}
        <div
          style={boxStyle(YC_TEMPLATE_BOXES.paymentForLine1)}
          className="absolute z-10 flex items-center px-2.5 overflow-hidden"
        >
          <span className="text-[11px] text-slate-900 truncate">
            {payLine1}
          </span>
        </div>

        {/* 5. Untuk Pembayaran (Line 2) */}
        <div
          style={boxStyle(YC_TEMPLATE_BOXES.paymentForLine2)}
          className="absolute z-10 flex items-center px-2.5 overflow-hidden"
        >
          <span className="text-[11px] text-slate-900 truncate">
            {payLine2}
          </span>
        </div>

        {/* 6. Nominal (Rp.) */}
        <div
          style={boxStyle(YC_TEMPLATE_BOXES.nominal)}
          className="absolute z-10 flex items-center px-3 overflow-hidden"
        >
          <span className="font-mono text-[14px] font-bold text-slate-900 tabular-nums truncate">
            {nominalDisplay}
          </span>
        </div>

        {/* 7. No. Induk */}
        <div
          style={boxStyle(YC_TEMPLATE_BOXES.studentId)}
          className="absolute z-10 flex items-center justify-center px-1.5 overflow-hidden"
        >
          <span className="font-mono text-[10.5px] font-bold text-slate-900 tabular-nums truncate">
            {studentId}
          </span>
        </div>

        {/* 8. No. Kuitansi */}
        <div
          style={boxStyle(YC_TEMPLATE_BOXES.receiptNo)}
          className="absolute z-10 flex items-center justify-center px-1.5 overflow-hidden"
        >
          <span className="font-mono text-[9.5px] font-bold text-slate-900 tabular-nums truncate">
            {receiptNo}
          </span>
        </div>

        {/* 9. QR Code Verifikasi Keaslian */}
        <div
          style={boxStyle(YC_TEMPLATE_BOXES.qrVerification)}
          className="absolute z-10 flex items-center gap-1.5 overflow-hidden"
        >
          {qrUrl ? (
            <img
              src={qrUrl}
              alt="QR Verifikasi Keaslian"
              className="h-[86%] aspect-square object-contain shrink-0 bg-white"
            />
          ) : (
            <div className="h-[86%] aspect-square bg-slate-100 shrink-0" />
          )}
          <div className="min-w-0 leading-[1.2]">
            <div className="text-[7px] font-bold text-teal-700 tracking-wide">
              VERIFIKASI QR
            </div>
            <div className="font-mono text-[6.5px] font-semibold text-slate-900 truncate mt-0.5">
              {verificationCode || 'AUTO-GEN'}
            </div>
            <div className="text-[6px] text-slate-500 mt-0.5">
              Pindai untuk cek keaslian dokumen
            </div>
            {contentHash && (
              <div className="font-mono text-[5.5px] text-slate-400 truncate mt-0.5">
                SHA:{contentHash.slice(0, 10)}
              </div>
            )}
          </div>
        </div>

        {/* 10. Adobe-style Digital Signature Stamp inside Tanda Tangan box */}
        <div
          style={boxStyle(YC_TEMPLATE_BOXES.signature)}
          className="absolute z-10 grid grid-cols-[46%_54%] items-center px-1.5 py-1 overflow-hidden"
        >
          {/* Left: Official Yong Chun Logo (or custom signer stamp) */}
          <div className="h-full flex items-center justify-center pr-1 overflow-hidden">
            <img
              src={sigLogoSrc}
              alt="Logo Digital Signature Yong Chun"
              referrerPolicy="no-referrer"
              className="max-h-[82%] max-w-full object-contain"
            />
          </div>

          {/* Right: Exact Digital Signature Metadata Block */}
          <div className="text-left text-black leading-[1.18] text-[9.2px] font-normal tracking-[-0.01em] overflow-hidden pl-0.5">
            <div>Digitally</div>
            <div>signed by</div>
            <div className="truncate">{signerIdentity}</div>
            <div>Date:</div>
            <div className="tabular-nums">{dateDot}</div>
            <div className="tabular-nums">{timeWib}</div>
            <div className="tabular-nums">{tzOffset}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
