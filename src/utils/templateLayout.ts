/**
 * Exact normalized (0..1) box coordinates measured directly from
 * public/assets/aistudio/YC_Kuitansi_20_x_14_cm_-_Final_fe2e8c28.pdf
 * Page dimensions: 567.12 pt x 396.96 pt (20.0 cm x 14.0 cm).
 *
 * All y values are top-down (0 = top edge, 1 = bottom edge) so both
 * CSS Live Preview and pdf-lib (converted via pageHeight * (1 - top)) stay
 * 100% synchronized.
 */

export const YC_PDF_TEMPLATE_URL =
  '/assets/aistudio/YC_Kuitansi_20_x_14_cm_-_Final_fe2e8c28.pdf';

export const YC_PREVIEW_IMAGE_URL = '/assets/yc-kuitansi-template.png';

export const YC_SIG_LOGO_URL = '/assets/yc-sig-logo.png';

export const DEFAULT_DIGITAL_SIGNER_NAME = 'yongchun';

export const YC_PAGE_PT = {
  width: 567.12,
  height: 396.96,
} as const;

export interface NormalizedBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const YC_TEMPLATE_BOXES: Record<
  | 'receivedFrom'
  | 'amountWordsLine1'
  | 'amountWordsLine2'
  | 'paymentForLine1'
  | 'paymentForLine2'
  | 'nominal'
  | 'studentId'
  | 'receiptNo'
  | 'signature'
  | 'qrVerification',
  NormalizedBox
> = {
  // Left column boxes
  receivedFrom: { left: 0.1981, top: 0.1151, width: 0.5676, height: 0.0644 },
  amountWordsLine1: { left: 0.1981, top: 0.2058, width: 0.5663, height: 0.0635 },
  amountWordsLine2: { left: 0.1987, top: 0.2856, width: 0.5663, height: 0.0635 },
  paymentForLine1: { left: 0.2006, top: 0.3772, width: 0.5663, height: 0.0635 },
  paymentForLine2: { left: 0.2006, top: 0.4551, width: 0.567, height: 0.0635 },
  nominal: { left: 0.2019, top: 0.5666, width: 0.379, height: 0.0626 },

  // Right column boxes
  studentId: { left: 0.7867, top: 0.3853, width: 0.1956, height: 0.0526 },
  receiptNo: { left: 0.7854, top: 0.5186, width: 0.1981, height: 0.058 },
  signature: { left: 0.7854, top: 0.6917, width: 0.2006, height: 0.2384 },

  // Clean open space to the right of the Rp. box & above Cabang addresses
  qrVerification: { left: 0.594, top: 0.542, width: 0.175, height: 0.135 },
};

/**
 * Splits text cleanly into at most two lines fitting maxCharsPerLine on word
 * boundaries so multi-box fields (Uang Sejumlah & Untuk Pembayaran) flow
 * naturally from Box 1 into Box 2.
 */
export function splitIntoTwoBoxLines(
  text: string,
  maxCharsFirstLine = 54,
  maxCharsSecondLine = 58,
): [string, string] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return ['', ''];
  if (clean.length <= maxCharsFirstLine) {
    return [clean, ''];
  }

  const words = clean.split(' ');
  let line1 = '';
  let idx = 0;

  while (idx < words.length) {
    const candidate = line1 ? `${line1} ${words[idx]}` : words[idx];
    if (candidate.length <= maxCharsFirstLine || !line1) {
      line1 = candidate;
      idx++;
    } else {
      break;
    }
  }

  let line2 = words.slice(idx).join(' ');
  if (line2.length > maxCharsSecondLine) {
    line2 = `${line2.slice(0, maxCharsSecondLine - 1).trim()}…`;
  }

  return [line1, line2];
}
