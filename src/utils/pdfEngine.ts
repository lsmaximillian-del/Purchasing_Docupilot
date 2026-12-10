import JSZip from 'jszip';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  StandardFonts,
  degrees,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  translate,
} from 'pdf-lib';
import QRCode from 'qrcode';
import type {
  ActiveP12Session,
  InstitutionSettings,
  ReceiptRecord,
  SignerProfile,
} from '../types';
import { signPdfWithP12Api } from '../services/cryptoSignService';
import {
  buildPdfFilename,
  formatDigitalSignatureTimestamp,
  getVerificationUrl,
} from './terbilang';
import {
  DEFAULT_DIGITAL_SIGNER_NAME,
  splitIntoTwoBoxLines,
  YC_PAGE_PT,
  YC_PDF_TEMPLATE_URL,
  YC_SIG_LOGO_URL,
  YC_TEMPLATE_BOXES,
  type NormalizedBox,
} from './templateLayout';

export interface PdfRenderInput {
  receiptNo: string;
  studentId: string;
  receivedFrom: string;
  amount: number;
  amountInWords: string;
  paymentFor: string;
  branchId: string;
  branchName: string;
  branchAddress: string;
  issueDate: string;
  signerName: string;
  signerTitle: string;
  verificationCode: string;
  contentHash: string;
  status?: 'valid' | 'voided';
  createdAt?: Date | { toDate?: () => Date } | null;
}

// Cache the raw template PDF and signature logo bytes in memory for fast batch ZIP generation
let cachedTemplateBytes: Uint8Array | null = null;
let cachedSigLogoBytes: Uint8Array | null = null;

async function getOfficialTemplateBytes(): Promise<Uint8Array> {
  if (cachedTemplateBytes) {
    return cachedTemplateBytes;
  }
  const res = await fetch(YC_PDF_TEMPLATE_URL);
  if (!res.ok) {
    throw new Error('Gagal memuat file template PDF resmi Yong Chun.');
  }
  const arrBuf = await res.arrayBuffer();
  cachedTemplateBytes = new Uint8Array(arrBuf);
  return cachedTemplateBytes;
}

async function getOfficialSigLogoBytes(): Promise<Uint8Array | null> {
  if (cachedSigLogoBytes) {
    return cachedSigLogoBytes;
  }
  try {
    const res = await fetch(YC_SIG_LOGO_URL);
    if (!res.ok) return null;
    cachedSigLogoBytes = new Uint8Array(await res.arrayBuffer());
    return cachedSigLogoBytes;
  } catch {
    return null;
  }
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Strip characters unsupported by WinAnsi StandardFonts so pdf-lib never throws
 * on unexpected unicode punctuation pasted from Excel.
 */
function sanitizeWinAnsi(input: string): string {
  return (input || '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fitFontSize(
  text: string,
  font: { widthOfTextAtSize: (t: string, s: number) => number },
  maxWidth: number,
  preferredSize: number,
  minSize = 6.5,
): number {
  let size = preferredSize;
  while (size > minSize && font.widthOfTextAtSize(text, size) > maxWidth) {
    size -= 0.4;
  }
  return size;
}

/**
 * The official Yong Chun template PDF stores its central circular watermark as a
 * /Subtype /Watermark annotation (Rect [186.8, 156.0, 380.3, 354.4]) and its cyan
 * field boxes as interactive /FT /Tx AcroForm widgets. Because PDF annotations always
 * render ON TOP of page content streams, leaving them in /Annots covers drawn text
 * (e.g. cutting off Terbilang, Nominal, and QR Code) and shows blue interactive overlays.
 *
 * This helper moves the watermark XObject into the page content stream FIRST (behind
 * all text), redraws the exact cyan box borders from the original widget rectangles,
 * and removes the old interactive annotations so every character and QR code renders
 * cleanly on top.
 */
function flattenOfficialTemplateLayers(pdfDoc: PDFDocument): void {
  const page = pdfDoc.getPage(0);
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (!annots || annots.size() === 0) return;

  const widgetRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  let watermarkInfo: { ref: PDFRef; x: number; y: number } | null = null;

  const parseRect = (rectArr: PDFArray | undefined) => {
    if (!rectArr || rectArr.size() < 4) return null;
    const nums: number[] = [];
    for (let i = 0; i < 4; i++) {
      const obj = pdfDoc.context.lookup(rectArr.get(i));
      if (obj instanceof PDFNumber) {
        nums.push(obj.asNumber());
      } else {
        return null;
      }
    }
    const [x1, y1, x2, y2] = nums;
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      w: Math.abs(x2 - x1),
      h: Math.abs(y2 - y1),
    };
  };

  for (let i = 0; i < annots.size(); i++) {
    const annotDict = pdfDoc.context.lookupMaybe(annots.get(i), PDFDict);
    if (!annotDict) continue;

    const subtype = annotDict.get(PDFName.of('Subtype'));
    const rect = parseRect(annotDict.lookupMaybe(PDFName.of('Rect'), PDFArray));
    if (!rect) continue;

    if (subtype === PDFName.of('Watermark')) {
      const apDict = annotDict.lookupMaybe(PDFName.of('AP'), PDFDict);
      const normalRef = apDict?.get(PDFName.of('N'));
      if (normalRef instanceof PDFRef) {
        watermarkInfo = { ref: normalRef, x: rect.x, y: rect.y };
      }
    } else if (subtype === PDFName.of('Widget')) {
      widgetRects.push(rect);
    }
  }

  // Strip the template's interactive form widgets & watermark annotation so they
  // can never paint over receipt text, nominal, QR code, or digital signatures.
  page.node.delete(PDFName.of('Annots'));
  pdfDoc.catalog.delete(PDFName.of('AcroForm'));

  // 1. Re-draw the exact original Yong Chun circular watermark BEHIND all boxes & text
  if (watermarkInfo) {
    const wmName = PDFName.of('YcWatermark');
    page.node.setXObject(wmName, watermarkInfo.ref);
    page.pushOperators(
      pushGraphicsState(),
      translate(watermarkInfo.x, watermarkInfo.y),
      drawObject(wmName),
      popGraphicsState(),
    );
  }

  // 2. Re-draw all 9 crisp cyan box borders cleanly on top of the watermark
  for (const r of widgetRects) {
    page.drawRectangle({
      x: r.x,
      y: r.y,
      width: r.w,
      height: r.h,
      borderColor: rgb(0, 0.88, 0.92),
      borderWidth: 1.0,
    });
  }
}

export async function generateReceiptPdfBlob(
  data: PdfRenderInput,
  settings: InstitutionSettings,
  signer?: SignerProfile | null,
  p12Session?: ActiveP12Session | null,
): Promise<{ blob: Blob; filename: string }> {
  const useCryptoP12 = Boolean(p12Session && p12Session.applyToReceipts);
  let pdfDoc: PDFDocument;
  let pageW: number;
  let pageH: number;

  if (settings.backgroundDataUrl) {
    // Custom uploaded template background at official 20 x 14 cm dimensions
    pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([YC_PAGE_PT.width, YC_PAGE_PT.height]);
    pageW = YC_PAGE_PT.width;
    pageH = YC_PAGE_PT.height;
    try {
      const bgBytes = dataUrlToUint8Array(settings.backgroundDataUrl);
      const bgImg = settings.backgroundDataUrl.startsWith('data:image/png')
        ? await pdfDoc.embedPng(bgBytes)
        : await pdfDoc.embedJpg(bgBytes);
      page.drawImage(bgImg, { x: 0, y: 0, width: pageW, height: pageH });
    } catch {
      // Fallback to official vector PDF if custom background fails
      const tplBytes = await getOfficialTemplateBytes();
      pdfDoc = await PDFDocument.load(tplBytes);
      flattenOfficialTemplateLayers(pdfDoc);
      const size = pdfDoc.getPage(0).getSize();
      pageW = size.width;
      pageH = size.height;
    }
  } else {
    // Load the exact official Yong Chun 20 x 14 cm vector PDF directly (lossless!)
    const tplBytes = await getOfficialTemplateBytes();
    pdfDoc = await PDFDocument.load(tplBytes);
    flattenOfficialTemplateLayers(pdfDoc);
    const size = pdfDoc.getPage(0).getSize();
    pageW = size.width;
    pageH = size.height;
  }

  const page = pdfDoc.getPage(0);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const fontMono = await pdfDoc.embedFont(StandardFonts.CourierBold);

  const inkDark = rgb(0.06, 0.09, 0.16); // #0F172A
  const inkMuted = rgb(0.32, 0.38, 0.46); // #526175
  const inkTeal = rgb(0.0, 0.48, 0.52);

  // Convert normalized top-down box to pdf-lib bottom-up rectangle in points
  const toRect = (b: NormalizedBox) => {
    const x = b.left * pageW;
    const w = b.width * pageW;
    const h = b.height * pageH;
    const y = pageH * (1 - b.top - b.height);
    return { x, y, w, h };
  };

  const drawTextInBox = (
    box: NormalizedBox,
    rawText: string,
    options: {
      font: typeof fontRegular;
      preferredSize: number;
      minSize?: number;
      align?: 'left' | 'center';
      padX?: number;
      color?: ReturnType<typeof rgb>;
    },
  ) => {
    const text = sanitizeWinAnsi(rawText);
    if (!text) return;
    const rect = toRect(box);
    const padX = options.padX ?? 7;
    const maxW = Math.max(20, rect.w - padX * 2);
    const size = fitFontSize(
      text,
      options.font,
      maxW,
      options.preferredSize,
      options.minSize ?? 6.5,
    );
    const textWidth = options.font.widthOfTextAtSize(text, size);
    const x =
      options.align === 'center'
        ? rect.x + (rect.w - textWidth) / 2
        : rect.x + padX;
    // Vertically center baseline inside cyan box
    const y = rect.y + (rect.h - size * 0.72) / 2;
    page.drawText(text, {
      x,
      y,
      size,
      font: options.font,
      color: options.color ?? inkDark,
    });
  };

  // 1. Sudah Terima Dari
  drawTextInBox(YC_TEMPLATE_BOXES.receivedFrom, data.receivedFrom, {
    font: fontBold,
    preferredSize: 11,
    minSize: 8,
  });

  // 2. Uang Sejumlah (Terbilang) split cleanly across the 2 cyan boxes
  const terbilangText = data.amountInWords ? `# ${data.amountInWords} #` : '';
  const [tbLine1, tbLine2] = splitIntoTwoBoxLines(terbilangText, 54, 58);
  drawTextInBox(YC_TEMPLATE_BOXES.amountWordsLine1, tbLine1, {
    font: fontItalic,
    preferredSize: 10,
    minSize: 7.5,
  });
  if (tbLine2) {
    drawTextInBox(YC_TEMPLATE_BOXES.amountWordsLine2, tbLine2, {
      font: fontItalic,
      preferredSize: 10,
      minSize: 7.5,
    });
  }

  // 3. Untuk Pembayaran split cleanly across the 2 cyan boxes
  const [payLine1, payLine2] = splitIntoTwoBoxLines(data.paymentFor, 54, 58);
  drawTextInBox(YC_TEMPLATE_BOXES.paymentForLine1, payLine1, {
    font: fontRegular,
    preferredSize: 10,
    minSize: 7.5,
  });
  if (payLine2) {
    drawTextInBox(YC_TEMPLATE_BOXES.paymentForLine2, payLine2, {
      font: fontRegular,
      preferredSize: 10,
      minSize: 7.5,
    });
  }

  // 4. Nominal (Rp.) — template already prints "Rp." to the left of the box
  const formattedNominal = `${Math.round(data.amount).toLocaleString('id-ID')},-`;
  drawTextInBox(YC_TEMPLATE_BOXES.nominal, formattedNominal, {
    font: fontMono,
    preferredSize: 13,
    minSize: 9,
    padX: 10,
  });

  // 5. No. Induk (Right column top box)
  drawTextInBox(YC_TEMPLATE_BOXES.studentId, data.studentId, {
    font: fontMono,
    preferredSize: 9.5,
    minSize: 7,
    align: 'center',
    padX: 5,
  });

  // 6. No. Kuitansi (Right column middle box)
  drawTextInBox(YC_TEMPLATE_BOXES.receiptNo, data.receiptNo, {
    font: fontMono,
    preferredSize: 9,
    minSize: 6.5,
    align: 'center',
    padX: 5,
  });

  // 7. QR Code Verifikasi Keaslian (open clean space right of Rp. box)
  const qrBox = toRect(YC_TEMPLATE_BOXES.qrVerification);
  const verifyUrl = getVerificationUrl(data.verificationCode);
  const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
    width: 240,
    margin: 1,
    color: { dark: '#0f172a', light: '#ffffff' },
  });
  const qrImg = await pdfDoc.embedPng(dataUrlToUint8Array(qrDataUrl));
  const qrSize = Math.min(qrBox.h * 0.86, 46);
  const qrX = qrBox.x;
  const qrY = qrBox.y + (qrBox.h - qrSize) / 2;

  page.drawImage(qrImg, {
    x: qrX,
    y: qrY,
    width: qrSize,
    height: qrSize,
  });

  const qrTextX = qrX + qrSize + 5;
  page.drawText('VERIFIKASI QR', {
    x: qrTextX,
    y: qrY + qrSize - 8,
    size: 6.2,
    font: fontBold,
    color: inkTeal,
  });
  const shortCode = sanitizeWinAnsi(data.verificationCode);
  const codeSize = fitFontSize(shortCode, fontMono, qrBox.w - qrSize - 6, 5.8, 4.8);
  page.drawText(shortCode, {
    x: qrTextX,
    y: qrY + qrSize - 17,
    size: codeSize,
    font: fontMono,
    color: inkDark,
  });
  page.drawText('Pindai untuk cek', {
    x: qrTextX,
    y: qrY + qrSize - 25,
    size: 5.4,
    font: fontRegular,
    color: inkMuted,
  });
  page.drawText('keaslian dokumen', {
    x: qrTextX,
    y: qrY + qrSize - 32,
    size: 5.4,
    font: fontRegular,
    color: inkMuted,
  });
  if (data.contentHash) {
    page.drawText(`SHA:${data.contentHash.slice(0, 10)}`, {
      x: qrTextX,
      y: qrY + 2.5,
      size: 4.8,
      font: fontMono,
      color: inkMuted,
    });
  }

  // 8. Adobe-style Digital Signature Stamp inside the bottom-right Tanda Tangan cyan box.
  // When a live .p12 cryptographic session is active, skip drawing the flat visual stamp here
  // because the server embeds the real clickable PKCS#7 Signature Widget (/AP /N) into this exact box.
  const sigBox = toRect(YC_TEMPLATE_BOXES.signature);
  if (!useCryptoP12) {
    const padX = 3.5;
    const padY = 4;
    const innerW = sigBox.w - padX * 2;
    const innerH = sigBox.h - padY * 2;

    // Left half (~45% width): Official Yong Chun logo (or custom signer PNG / institution logo)
    const leftAreaW = innerW * 0.45;
    const leftAreaX = sigBox.x + padX;
    const leftCenterY = sigBox.y + sigBox.h / 2;

    try {
      let logoImg = null;
      if (signer?.signatureDataUrl) {
        const bytes = dataUrlToUint8Array(signer.signatureDataUrl);
        logoImg = signer.signatureDataUrl.startsWith('data:image/jpeg')
          ? await pdfDoc.embedJpg(bytes)
          : await pdfDoc.embedPng(bytes);
      } else if (settings.logoDataUrl) {
        const bytes = dataUrlToUint8Array(settings.logoDataUrl);
        logoImg = settings.logoDataUrl.startsWith('data:image/jpeg')
          ? await pdfDoc.embedJpg(bytes)
          : await pdfDoc.embedPng(bytes);
      } else {
        const officialBytes = await getOfficialSigLogoBytes();
        if (officialBytes) {
          logoImg = await pdfDoc.embedPng(officialBytes);
        }
      }

      if (logoImg) {
        const maxLogoW = leftAreaW - 2;
        const maxLogoH = innerH * 0.78;
        const scale = Math.min(maxLogoW / logoImg.width, maxLogoH / logoImg.height, 1);
        const drawW = logoImg.width * scale;
        const drawH = logoImg.height * scale;
        page.drawImage(logoImg, {
          x: leftAreaX + (leftAreaW - drawW) / 2,
          y: leftCenterY - drawH / 2,
          width: drawW,
          height: drawH,
        });
      }
    } catch {
      // Ignore malformed custom logo
    }

    // Right half (~55% width): Exact 7-line Adobe Digital Signature text block
    const rightX = sigBox.x + padX + leftAreaW + 2.5;
    const rightMaxW = sigBox.w - padX - (rightX - sigBox.x);
    const signerIdentity = sanitizeWinAnsi(
      signer?.name || data.signerName || DEFAULT_DIGITAL_SIGNER_NAME,
    );
    const { dateDot, timeWib, tzOffset } = formatDigitalSignatureTimestamp(
      data.issueDate,
      data.createdAt,
    );

    const sigLines = [
      'Digitally',
      'signed by',
      signerIdentity,
      'Date:',
      dateDot,
      timeWib,
      tzOffset,
    ];

    const baseFontSize = 9.2;
    const lineHeight = 11.4;
    const totalBlockH = (sigLines.length - 1) * lineHeight + baseFontSize * 0.75;
    const topBaselineY = sigBox.y + (sigBox.h + totalBlockH) / 2 - baseFontSize * 0.75;

    sigLines.forEach((line, idx) => {
      const size = fitFontSize(line, fontRegular, rightMaxW, baseFontSize, 6.2);
      page.drawText(line, {
        x: rightX,
        y: topBaselineY - idx * lineHeight,
        size,
        font: fontRegular,
        color: rgb(0, 0, 0),
      });
    });
  }

  // VOID stamp overlay if document is voided
  if (data.status === 'voided') {
    const stampText = 'DIBATALKAN';
    const stampW = fontBold.widthOfTextAtSize(stampText, 28);
    page.drawText(stampText, {
      x: (pageW - stampW) / 2,
      y: pageH * 0.48,
      size: 28,
      font: fontBold,
      color: rgb(0.75, 0.11, 0.11),
      opacity: 0.75,
      rotate: degrees(12),
    });
  }

  // Embed PDF document metadata for traceability
  pdfDoc.setTitle(`Kuitansi ${data.receiptNo} - ${data.receivedFrom}`);
  pdfDoc.setAuthor(settings.institutionName);
  pdfDoc.setSubject(`Verifikasi: ${data.verificationCode} | SHA-256: ${data.contentHash}`);
  pdfDoc.setCreator('KuitansiSign Digital Receipt Engine');

  const pdfBytes = await pdfDoc.save({ useObjectStreams: !useCryptoP12 });
  const rawBlob = new Blob([pdfBytes.slice().buffer], { type: 'application/pdf' });
  const filename = buildPdfFilename(data.receiptNo, data.receivedFrom);

  if (useCryptoP12 && p12Session) {
    const signed = await signPdfWithP12Api({
      pdfBlob: rawBlob,
      pdfFilename: filename,
      certFile: p12Session.file,
      password: p12Session.password,
      logoFile: p12Session.logoFile,
      useDefaultLogo: p12Session.useDefaultLogo,
      pageNumber: 1,
      x: sigBox.x,
      y: sigBox.y,
      width: sigBox.w,
      height: sigBox.h,
      origin: 'bottom-left',
      reason: p12Session.reason || `Kuitansi Resmi ${data.receiptNo}`,
      location: p12Session.location || data.branchName || 'Surabaya, Indonesia',
      lockDocument: p12Session.lockDocument,
    });
    return { blob: signed.blob, filename };
  }

  return { blob: rawBlob, filename };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadSingleReceiptPdf(
  data: PdfRenderInput,
  settings: InstitutionSettings,
  signer?: SignerProfile | null,
  p12Session?: ActiveP12Session | null,
): Promise<string> {
  const { blob, filename } = await generateReceiptPdfBlob(
    data,
    settings,
    signer,
    p12Session,
  );
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function generateAndDownloadBatchZip(
  receipts: ReceiptRecord[],
  settings: InstitutionSettings,
  signer: SignerProfile | null,
  onProgress?: (done: number, total: number) => void,
  p12Session?: ActiveP12Session | null,
): Promise<string> {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();
  const manifestLines: string[] = [
    'No_Kuitansi,No_Induk,Sudah_Terima_Dari,Nominal_Rp,Cabang,Tanggal,Kode_Verifikasi,SHA256_Hash,Nama_File_PDF',
  ];

  for (let i = 0; i < receipts.length; i++) {
    const rec = receipts[i];
    const { blob, filename } = await generateReceiptPdfBlob(
      rec,
      settings,
      signer,
      p12Session,
    );

    const count = usedNames.get(filename) ?? 0;
    usedNames.set(filename, count + 1);
    const finalName =
      count === 0 ? filename : filename.replace(/\.pdf$/i, `_${count + 1}.pdf`);

    zip.file(finalName, blob);

    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    manifestLines.push(
      [
        esc(rec.receiptNo),
        esc(rec.studentId),
        esc(rec.receivedFrom),
        rec.amount,
        esc(rec.branchName),
        esc(rec.issueDate),
        esc(rec.verificationCode),
        esc(rec.contentHash),
        esc(finalName),
      ].join(','),
    );

    onProgress?.(i + 1, receipts.length);
  }

  zip.file('Daftar_Kuitansi_Terbit.csv', `\uFEFF${manifestLines.join('\n')}`);

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate(),
  ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(
    now.getMinutes(),
  ).padStart(2, '0')}`;
  const zipFilename = `Kuitansi_Batch_${stamp}_${receipts.length}dok.zip`;
  triggerBlobDownload(zipBlob, zipFilename);
  return zipFilename;
}
