import crypto from 'node:crypto';
import { SignPdf } from '@signpdf/signpdf';
import { P12Signer } from '@signpdf/signer-p12';
import {
  DEFAULT_BYTE_RANGE_PLACEHOLDER,
  SUBFILTER_ADOBE_PKCS7_DETACHED,
  extractSignature,
} from '@signpdf/utils';
import forge from 'node-forge';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  StandardFonts,
} from 'pdf-lib';

export interface CertificateMetadata {
  commonName: string;
  organization: string;
  organizationalUnit: string;
  country: string;
  email: string;
  issuerCommonName: string;
  serialNumber: string;
  validFrom: string;
  validTo: string;
  fingerprintSha256: string;
  isSelfSigned: boolean;
  isExpired: boolean;
}

export interface SignPdfOptions {
  pdfBuffer: Buffer;
  p12Buffer: Buffer;
  password: string;
  logoBuffer?: Buffer | null;
  pageNumber: number; // 1-indexed
  x: number; // PDF points
  y: number; // PDF points
  width: number; // PDF points
  height: number; // PDF points
  origin?: 'bottom-left' | 'top-left';
  reason?: string;
  location?: string;
  contactInfo?: string;
  lockDocument?: boolean;
  signedAt?: Date;
}

export interface SignPdfResult {
  signedPdf: Buffer;
  certInfo: CertificateMetadata;
  signedAtWib: {
    dateDot: string;
    timeWib: string;
    tzOffset: string;
    fullDisplay: string;
  };
  pageCount: number;
  pageSize: { width: number; height: number };
  appliedRect: [number, number, number, number];
}

export interface PdfSignatureVerificationResult {
  hasSignature: boolean;
  integrityValid: boolean;
  coversWholeDocument: boolean;
  isDocumentLocked: boolean;
  subFilter: string;
  reason: string;
  location: string;
  signingTime: string;
  digestAlgorithm: string;
  byteRange: number[];
  signer: CertificateMetadata | null;
  message: string;
}

const SIGNATURE_HEX_BYTE_LENGTH = 16384; // 16 KB room for PKCS#7 CMS + certificate chains

function getAttr(
  attrs: forge.pki.CertificateField[],
  shortName: string,
  longName?: string,
): string {
  const found = attrs.find(
    (a) =>
      a.shortName === shortName ||
      (longName ? a.name === longName : false),
  );
  if (!found || found.value === undefined || found.value === null) return '';
  return String(found.value).trim();
}

function extractCertMetadata(cert: forge.pki.Certificate): CertificateMetadata {
  const subjectAttrs = cert.subject.attributes;
  const issuerAttrs = cert.issuer.attributes;

  const commonName =
    getAttr(subjectAttrs, 'CN', 'commonName') ||
    getAttr(subjectAttrs, 'O', 'organizationName') ||
    'Digital Signer';
  const organization = getAttr(subjectAttrs, 'O', 'organizationName');
  const organizationalUnit = getAttr(subjectAttrs, 'OU', 'organizationalUnitName');
  const country = getAttr(subjectAttrs, 'C', 'countryName');
  const email = getAttr(subjectAttrs, 'E', 'emailAddress');
  const issuerCommonName =
    getAttr(issuerAttrs, 'CN', 'commonName') ||
    getAttr(issuerAttrs, 'O', 'organizationName') ||
    commonName;

  const certDer = forge.asn1
    .toDer(forge.pki.certificateToAsn1(cert))
    .getBytes();
  const sha256Hex = crypto
    .createHash('sha256')
    .update(Buffer.from(certDer, 'binary'))
    .digest('hex')
    .toUpperCase();
  const fingerprintSha256 = sha256Hex.match(/.{1,2}/g)?.join(':') || sha256Hex;

  const now = new Date();
  const validFrom = cert.validity.notBefore.toISOString();
  const validTo = cert.validity.notAfter.toISOString();
  const isExpired = now < cert.validity.notBefore || now > cert.validity.notAfter;
  const isSelfSigned =
    cert.subject.hash === cert.issuer.hash &&
    commonName === issuerCommonName;

  return {
    commonName,
    organization,
    organizationalUnit,
    country,
    email,
    issuerCommonName,
    serialNumber: cert.serialNumber.toUpperCase(),
    validFrom,
    validTo,
    fingerprintSha256,
    isSelfSigned,
    isExpired,
  };
}

/**
 * Decrypt and parse a .p12 / .pfx certificate strictly in memory and extract X.509 metadata.
 */
export function inspectP12Certificate(
  p12Buffer: Buffer,
  password: string,
): CertificateMetadata {
  if (!p12Buffer || p12Buffer.length === 0) {
    throw new Error('File sertifikat .p12 / .pfx kosong.');
  }

  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const p12Der = p12Buffer.toString('binary');
    const p12Asn1 = forge.asn1.fromDer(p12Der, false);
    p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, password);
  } catch {
    throw new Error(
      'Gagal membuka sertifikat .p12/.pfx. Periksa kembali password atau keutuhan file sertifikat.',
    );
  }

  const keyBags = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] || []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ||
      []),
  ];

  const certBags =
    p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ||
    [];

  if (keyBags.length === 0) {
    throw new Error(
      'File .p12/.pfx tidak memiliki Private Key untuk penandatanganan.',
    );
  }
  if (certBags.length === 0) {
    throw new Error(
      'File .p12/.pfx tidak memiliki sertifikat X.509.',
    );
  }

  // Match the certificate belonging to the private key via localKeyId
  const keyLocalId = keyBags[0]?.attributes?.localKeyId?.[0];
  let signingCert = certBags.find(
    (b) => keyLocalId && b.attributes?.localKeyId?.[0] === keyLocalId && b.cert,
  )?.cert;

  if (!signingCert) {
    signingCert = certBags.find((b) => Boolean(b.cert))?.cert;
  }
  if (!signingCert) {
    throw new Error('Tidak dapat membaca sertifikat penanda tangan dari file .p12/.pfx.');
  }

  return extractCertMetadata(signingCert);
}

/**
 * Generate a real self-signed PKCS#12 (.p12) certificate with RSA 2048 + SHA-256
 * for immediate testing in Adobe Acrobat Reader.
 */
export function generateSelfSignedP12(options: {
  commonName: string;
  organization?: string;
  organizationalUnit?: string;
  country?: string;
  locality?: string;
  email?: string;
  password: string;
  validDays?: number;
}): { p12Buffer: Buffer; info: CertificateMetadata } {
  const cn = options.commonName.trim();
  if (!cn || cn.length > 120) {
    throw new Error('Common Name (CN) wajib diisi (maksimal 120 karakter).');
  }
  if (!options.password || options.password.length < 4 || options.password.length > 128) {
    throw new Error('Password sertifikat minimal 4 karakter dan maksimal 128 karakter.');
  }

  const validDays = Math.min(Math.max(Math.round(options.validDays ?? 365), 1), 3650);
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = crypto.randomBytes(16).toString('hex');

  const now = new Date();
  cert.validity.notBefore = new Date(now.getTime() - 5 * 60 * 1000);
  cert.validity.notAfter = new Date(
    now.getTime() + validDays * 24 * 60 * 60 * 1000,
  );

  const attrs: forge.pki.CertificateField[] = [
    { shortName: 'CN', value: cn },
    {
      shortName: 'O',
      value: (options.organization || 'YONG CHUN Chinese Language Center').trim().slice(0, 120),
    },
    {
      shortName: 'OU',
      value: (options.organizationalUnit || 'Finance & Digital Verification').trim().slice(0, 120),
    },
    {
      shortName: 'L',
      value: (options.locality || 'Surabaya').trim().slice(0, 80),
    },
    {
      shortName: 'C',
      value: (options.country || 'ID').trim().toUpperCase().slice(0, 2) || 'ID',
    },
  ];
  if (options.email?.trim()) {
    attrs.push({ name: 'emailAddress', value: options.email.trim().slice(0, 120) });
  }

  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    {
      name: 'keyUsage',
      digitalSignature: true,
      nonRepudiation: true,
      keyEncipherment: false,
      dataEncipherment: false,
    },
    {
      name: 'extKeyUsage',
      emailProtection: true,
    },
    { name: 'subjectKeyIdentifier' },
  ]);

  cert.sign(keys.privateKey, forge.md.sha256.create());

  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], options.password, {
    friendlyName: cn,
    algorithm: '3des',
    generateLocalKeyId: true,
  });
  const p12Der = forge.asn1.toDer(p12Asn1).getBytes();
  const p12Buffer = Buffer.from(p12Der, 'binary');

  return {
    p12Buffer,
    info: extractCertMetadata(cert),
  };
}

function sanitizePdfText(input: string): string {
  return (input || '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfLiteralString(text: string): string {
  return sanitizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function formatWibTimestamps(date: Date): {
  dateDot: string;
  timeWib: string;
  tzOffset: string;
  fullDisplay: string;
  pdfDateString: string;
} {
  // Shift UTC epoch by +7 hours (WIB / Asia/Jakarta)
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const yyyy = String(wib.getUTCFullYear());
  const mm = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(wib.getUTCDate()).padStart(2, '0');
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const mi = String(wib.getUTCMinutes()).padStart(2, '0');
  const ss = String(wib.getUTCSeconds()).padStart(2, '0');

  const dateDot = `${yyyy}.${mm}.${dd}`;
  const timeWib = `${hh}:${mi}:${ss}`;
  const tzOffset = "+07'00'";
  return {
    dateDot,
    timeWib,
    tzOffset,
    fullDisplay: `${dateDot} ${timeWib} ${tzOffset}`,
    pdfDateString: `D:${yyyy}${mm}${dd}${hh}${mi}${ss}+07'00'`,
  };
}

function detectImageType(buffer: Buffer): 'png' | 'jpg' | null {
  if (buffer.length < 4) return null;
  // PNG magic: 89 50 4E 47
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  // JPEG magic: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  return null;
}

function fitFontSizeForLines(
  lines: string[],
  font: { widthOfTextAtSize: (t: string, s: number) => number },
  maxWidth: number,
  maxHeight: number,
  preferredSize: number,
  minSize = 5.2,
): { fontSize: number; lineHeight: number } {
  let size = preferredSize;
  const lineSpacingFactor = 1.24;

  while (size > minSize) {
    const lh = size * lineSpacingFactor;
    const totalH = (lines.length - 1) * lh + size * 0.85;
    const widest = Math.max(
      ...lines.map((l) => font.widthOfTextAtSize(l, size)),
      0,
    );
    if (widest <= maxWidth && totalH <= maxHeight) {
      return { fontSize: size, lineHeight: lh };
    }
    size -= 0.25;
  }
  return { fontSize: minSize, lineHeight: minSize * lineSpacingFactor };
}

function buildAdobeSignatureLines(
  commonName: string,
  dateDot: string,
  timeWib: string,
  tzOffset: string,
  rightColWidth: number,
  innerHeight: number,
): string[] {
  const safeCn = sanitizePdfText(commonName) || 'Digital Signer';

  // Wide banner layout: 2-3 lines matching Adobe Acrobat wide widget appearance
  if (rightColWidth >= 125 && innerHeight <= 70) {
    return [
      `Digitally signed by ${safeCn}`,
      `Date: ${dateDot} ${timeWib} ${tzOffset}`,
    ];
  }

  // Medium layout
  if (rightColWidth >= 95 && innerHeight <= 85) {
    return [
      'Digitally signed by',
      safeCn,
      `Date: ${dateDot}`,
      `${timeWib} ${tzOffset}`,
    ];
  }

  // Standard Adobe Acrobat square/compact box layout (exact match to tanda_tangan.jpeg)
  return [
    'Digitally',
    'signed by',
    safeCn,
    'Date:',
    dateDot,
    timeWib,
    tzOffset,
  ];
}

/**
 * Cryptographically sign a PDF using a .p12 / .pfx certificate with a real Adobe Acrobat
 * 2-column visual signature widget (/AP /N Form XObject) + PKCS#7 detached signature + DocMDP lock.
 */
export async function signPdfWithP12(
  options: SignPdfOptions,
): Promise<SignPdfResult> {
  const {
    pdfBuffer,
    p12Buffer,
    password,
    logoBuffer,
    pageNumber,
    x,
    y,
    width,
    height,
    origin = 'bottom-left',
    reason = 'Dokumen ditandatangani secara digital menggunakan sertifikat kriptografi.',
    location = 'Surabaya, Indonesia',
    contactInfo = '',
    lockDocument = true,
    signedAt = new Date(),
  } = options;

  // Validate PDF magic bytes
  if (
    !pdfBuffer ||
    pdfBuffer.length < 8 ||
    pdfBuffer.subarray(0, 5).toString('latin1') !== '%PDF-'
  ) {
    throw new Error('File yang diunggah bukan dokumen PDF yang valid.');
  }

  if (width < 40 || height < 24 || width > 2000 || height > 2000) {
    throw new Error(
      'Ukuran kotak tanda tangan tidak valid (minimal 40 × 24 pt, maksimal 2000 × 2000 pt).',
    );
  }

  // 1. Decrypt & extract Common Name (CN) and metadata from the .p12/.pfx certificate
  const certInfo = inspectP12Certificate(p12Buffer, password);
  const wib = formatWibTimestamps(signedAt);

  // 2. Load raw PDF with pdf-lib
  let pdfDoc: PDFDocument;
  try {
    pdfDoc = await PDFDocument.load(pdfBuffer, {
      updateMetadata: false,
      ignoreEncryption: false,
    });
  } catch {
    throw new Error(
      'Gagal membaca file PDF. Pastikan PDF tidak diproteksi password atau rusak.',
    );
  }

  const pages = pdfDoc.getPages();
  if (pages.length === 0) {
    throw new Error('Dokumen PDF tidak memiliki halaman.');
  }
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pages.length) {
    throw new Error(
      `Nomor halaman tidak valid. PDF ini memiliki ${pages.length} halaman (1 - ${pages.length}).`,
    );
  }

  const page = pages[pageNumber - 1];
  const { width: pageW, height: pageH } = page.getSize();

  // Compute bottom-left PDF coordinates
  const rectX = Math.max(0, Math.min(x, Math.max(0, pageW - 10)));
  const rectY =
    origin === 'top-left'
      ? Math.max(0, Math.min(pageH - y - height, Math.max(0, pageH - 10)))
      : Math.max(0, Math.min(y, Math.max(0, pageH - 10)));
  const appliedRect: [number, number, number, number] = [
    Number(rectX.toFixed(2)),
    Number(rectY.toFixed(2)),
    Number((rectX + width).toFixed(2)),
    Number((rectY + height).toFixed(2)),
  ];

  // 3. Build the 2-column Adobe Acrobat visual appearance as a PDF Form XObject (/AP /N)
  const helveticaFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  await helveticaFont.embed();

  let embeddedLogo: Awaited<ReturnType<PDFDocument['embedPng']>> | null = null;
  if (logoBuffer && logoBuffer.length > 0) {
    const imgType = detectImageType(logoBuffer);
    if (!imgType) {
      throw new Error('Format file logo harus berupa PNG atau JPG yang valid.');
    }
    embeddedLogo =
      imgType === 'png'
        ? await pdfDoc.embedPng(logoBuffer)
        : await pdfDoc.embedJpg(logoBuffer);
    await embeddedLogo.embed();
  }

  const padX = Math.max(2.5, Math.min(5, width * 0.03));
  const padY = Math.max(2.5, Math.min(5, height * 0.04));
  const innerW = Math.max(20, width - padX * 2);
  const innerH = Math.max(16, height - padY * 2);

  const ops: string[] = [];

  let textStartX = padX;
  let rightColW = innerW;

  if (embeddedLogo) {
    const leftColW = innerW * 0.45;
    const gap = Math.max(2.5, Math.min(6, innerW * 0.03));
    const maxLogoW = Math.max(10, leftColW - 2);
    const maxLogoH = Math.max(10, innerH * 0.82);

    const scale = Math.min(
      maxLogoW / embeddedLogo.width,
      maxLogoH / embeddedLogo.height,
      1,
    );
    const drawW = embeddedLogo.width * scale;
    const drawH = embeddedLogo.height * scale;
    const drawX = padX + (leftColW - drawW) / 2;
    const drawY = (height - drawH) / 2;

    ops.push(
      'q',
      `${drawW.toFixed(3)} 0 0 ${drawH.toFixed(3)} ${drawX.toFixed(3)} ${drawY.toFixed(3)} cm`,
      '/Im1 Do',
      'Q',
    );

    textStartX = padX + leftColW + gap;
    rightColW = Math.max(24, width - padX - textStartX);
  }

  // Right Column: Adobe Acrobat Digital Signature Text
  const sigLines = buildAdobeSignatureLines(
    certInfo.commonName,
    wib.dateDot,
    wib.timeWib,
    wib.tzOffset,
    rightColW,
    innerH,
  );

  const preferredFontSize = Math.max(7.2, Math.min(11, height * 0.11));
  const { fontSize, lineHeight } = fitFontSizeForLines(
    sigLines,
    helveticaFont,
    rightColW,
    innerH,
    preferredFontSize,
    5.0,
  );

  const totalTextBlockH = (sigLines.length - 1) * lineHeight + fontSize * 0.78;
  const firstBaselineY = (height + totalTextBlockH) / 2 - fontSize * 0.78;

  ops.push('q', '0 0 0 rg');
  sigLines.forEach((line, idx) => {
    const baselineY = firstBaselineY - idx * lineHeight;
    // Shrink individual overly-long CN line slightly if needed
    let lineSize = fontSize;
    while (
      lineSize > 4.8 &&
      helveticaFont.widthOfTextAtSize(line, lineSize) > rightColW
    ) {
      lineSize -= 0.2;
    }
    ops.push(
      'BT',
      `/F1 ${lineSize.toFixed(2)} Tf`,
      `1 0 0 1 ${textStartX.toFixed(3)} ${baselineY.toFixed(3)} Tm`,
      `(${escapePdfLiteralString(line)}) Tj`,
      'ET',
    );
  });
  ops.push('Q');

  const xObjectResources = pdfDoc.context.obj({
    Font: pdfDoc.context.obj({
      F1: helveticaFont.ref,
    }),
    ...(embeddedLogo
      ? {
          XObject: pdfDoc.context.obj({
            Im1: embeddedLogo.ref,
          }),
        }
      : {}),
  });

  const appearanceStream = pdfDoc.context.stream(ops.join('\n'), {
    Type: PDFName.of('XObject'),
    Subtype: PDFName.of('Form'),
    FormType: PDFNumber.of(1),
    Matrix: pdfDoc.context.obj([1, 0, 0, 1, 0, 0]),
    BBox: pdfDoc.context.obj([0, 0, width, height]),
    Resources: xObjectResources,
  });
  const appearanceRef = pdfDoc.context.register(appearanceStream);

  // 4. Create the PDF /Sig dictionary with /ByteRange placeholder + optional DocMDP lock
  const byteRange = PDFArray.withContext(pdfDoc.context);
  byteRange.push(PDFNumber.of(0));
  byteRange.push(PDFName.of(DEFAULT_BYTE_RANGE_PLACEHOLDER));
  byteRange.push(PDFName.of(DEFAULT_BYTE_RANGE_PLACEHOLDER));
  byteRange.push(PDFName.of(DEFAULT_BYTE_RANGE_PLACEHOLDER));

  const sigDict = pdfDoc.context.obj({
    Type: PDFName.of('Sig'),
    Filter: PDFName.of('Adobe.PPKLite'),
    SubFilter: PDFName.of(SUBFILTER_ADOBE_PKCS7_DETACHED),
    ByteRange: byteRange,
    Contents: PDFHexString.of('0'.repeat(SIGNATURE_HEX_BYTE_LENGTH * 2)),
    Reason: PDFString.of(sanitizePdfText(reason)),
    Location: PDFString.of(sanitizePdfText(location)),
    Name: PDFString.of(sanitizePdfText(certInfo.commonName)),
    M: PDFString.of(wib.pdfDateString),
  });

  if (contactInfo.trim()) {
    sigDict.set(
      PDFName.of('ContactInfo'),
      PDFString.of(sanitizePdfText(contactInfo)),
    );
  }

  if (lockDocument) {
    // ISO 32000-1 DocMDP /P 1: Certify & lock document (no changes permitted)
    const transformParams = pdfDoc.context.obj({
      Type: PDFName.of('TransformParams'),
      P: PDFNumber.of(1),
      V: PDFName.of('1.2'),
    });
    const sigRefDict = pdfDoc.context.obj({
      Type: PDFName.of('SigRef'),
      TransformMethod: PDFName.of('DocMDP'),
      TransformParams: transformParams,
      DigestMethod: PDFName.of('SHA256'),
    });
    sigDict.set(PDFName.of('Reference'), pdfDoc.context.obj([sigRefDict]));
  }

  const sigDictRef = pdfDoc.context.register(sigDict);

  // Register DocMDP certification permission in Catalog /Perms when lockDocument is enabled
  if (lockDocument) {
    const existingPerms = pdfDoc.catalog.lookupMaybe(PDFName.of('Perms'), PDFDict);
    if (existingPerms) {
      existingPerms.set(PDFName.of('DocMDP'), sigDictRef);
    } else {
      pdfDoc.catalog.set(
        PDFName.of('Perms'),
        pdfDoc.context.obj({ DocMDP: sigDictRef }),
      );
    }
  }

  // 5. Create the clickable Signature Widget Annotation (/Subtype /Widget, /FT /Sig)
  const fieldName = `DigitalSignature_${Date.now()}`;
  const widgetDict = pdfDoc.context.obj({
    Type: PDFName.of('Annot'),
    Subtype: PDFName.of('Widget'),
    FT: PDFName.of('Sig'),
    Rect: pdfDoc.context.obj(appliedRect),
    V: sigDictRef,
    T: PDFString.of(fieldName),
    F: PDFNumber.of(132), // Print (4) + Locked (128)
    P: page.ref,
    Border: pdfDoc.context.obj([0, 0, 0]),
    AP: pdfDoc.context.obj({
      N: appearanceRef,
    }),
  });
  const widgetRef = pdfDoc.context.register(widgetDict);

  // Attach widget to target page's /Annots
  const existingAnnots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (existingAnnots) {
    existingAnnots.push(widgetRef);
  } else {
    page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([widgetRef]));
  }

  // Attach widget to Catalog /AcroForm and set /SigFlags 3 (SignaturesExist | AppendOnly)
  const existingAcroForm = pdfDoc.catalog.lookupMaybe(
    PDFName.of('AcroForm'),
    PDFDict,
  );
  if (existingAcroForm) {
    const fields = existingAcroForm.lookupMaybe(PDFName.of('Fields'), PDFArray);
    if (fields) {
      fields.push(widgetRef);
    } else {
      existingAcroForm.set(PDFName.of('Fields'), pdfDoc.context.obj([widgetRef]));
    }
    existingAcroForm.set(PDFName.of('SigFlags'), PDFNumber.of(3));
    existingAcroForm.delete(PDFName.of('NeedAppearances'));
  } else {
    const acroForm = pdfDoc.context.obj({
      Fields: pdfDoc.context.obj([widgetRef]),
      SigFlags: PDFNumber.of(3),
    });
    pdfDoc.catalog.set(PDFName.of('AcroForm'), acroForm);
  }

  // 6. Save WITHOUT object streams so @signpdf/signpdf can locate and patch /ByteRange + /Contents
  const pdfWithPlaceholder = Buffer.from(
    await pdfDoc.save({ useObjectStreams: false }),
  );

  // 7. Compute /ByteRange and embed real PKCS#7 / CMS cryptographic signature
  const signer = new P12Signer(p12Buffer, { passphrase: password });
  const signPdf = new SignPdf();
  const signedPdf = await signPdf.sign(pdfWithPlaceholder, signer);

  return {
    signedPdf,
    certInfo,
    signedAtWib: {
      dateDot: wib.dateDot,
      timeWib: wib.timeWib,
      tzOffset: wib.tzOffset,
      fullDisplay: wib.fullDisplay,
    },
    pageCount: pages.length,
    pageSize: { width: pageW, height: pageH },
    appliedRect,
  };
}

/**
 * Cryptographically inspect and verify an uploaded signed PDF's PKCS#7 signature & ByteRange integrity.
 */
export function verifySignedPdf(
  pdfBuffer: Buffer,
): PdfSignatureVerificationResult {
  if (
    !pdfBuffer ||
    pdfBuffer.length < 8 ||
    pdfBuffer.subarray(0, 5).toString('latin1') !== '%PDF-'
  ) {
    throw new Error('File yang diunggah bukan dokumen PDF yang valid.');
  }

  let extracted: {
    ByteRange: number[];
    signature: string;
    signedData: Buffer;
    signatureMeta: {
      reason?: string;
      contactInfo?: string;
      name?: string;
      location?: string;
    };
  };

  try {
    extracted = extractSignature(pdfBuffer);
  } catch {
    return {
      hasSignature: false,
      integrityValid: false,
      coversWholeDocument: false,
      isDocumentLocked: false,
      subFilter: '',
      reason: '',
      location: '',
      signingTime: '',
      digestAlgorithm: '',
      byteRange: [],
      signer: null,
      message:
        'Dokumen PDF ini tidak mengandung tanda tangan kriptografi (/ByteRange & PKCS#7).',
    };
  }

  const rawText = pdfBuffer.toString('latin1');
  const subFilterMatch = rawText.match(/\/SubFilter\s*\/([^\s/[\]<>()]+)/);
  const signingTimeMatch = rawText.match(/\/M\s*\(([^)]+)\)/);
  const isDocumentLocked = /\/TransformMethod\s*\/DocMDP/.test(rawText);

  const [b0, b1, b2, b3] = extracted.ByteRange;
  const coversWholeDocument =
    b0 === 0 && b2 + b3 >= pdfBuffer.length - 4 && b2 + b3 <= pdfBuffer.length;

  let signerMeta: CertificateMetadata | null = null;
  let integrityValid = false;
  let digestAlgorithm = 'SHA-256';

  try {
    const p7Asn1 = forge.asn1.fromDer(extracted.signature);
    const p7 = forge.pkcs7.messageFromAsn1(p7Asn1) as unknown as {
      certificates?: forge.pki.Certificate[];
      rawCapture?: {
        digestAlgorithm?: string;
        authenticatedAttributes?: Array<{ value: forge.asn1.Asn1[] }>;
        signature?: string;
      };
    };

    const cert = p7.certificates?.[0] || null;
    if (cert) {
      signerMeta = extractCertMetadata(cert);
    }

    const digestOid = p7.rawCapture?.digestAlgorithm
      ? forge.asn1.derToOid(p7.rawCapture.digestAlgorithm)
      : forge.pki.oids.sha256;

    const hashMap: Record<string, string> = {
      [forge.pki.oids.sha256]: 'sha256',
      [forge.pki.oids.sha384]: 'sha384',
      [forge.pki.oids.sha512]: 'sha512',
      [forge.pki.oids.sha1]: 'sha1',
    };
    const nodeHashAlgo = hashMap[digestOid] || 'sha256';
    digestAlgorithm = nodeHashAlgo.toUpperCase();

    const actualDigest = crypto
      .createHash(nodeHashAlgo)
      .update(extracted.signedData)
      .digest();

    // Locate messageDigest attribute (OID 1.2.840.113549.1.9.4) in authenticatedAttributes
    const authAttrs = p7.rawCapture?.authenticatedAttributes || [];
    let embeddedDigest: Buffer | null = null;

    for (const attr of authAttrs) {
      const oidAsn1 = attr.value?.[0];
      if (!oidAsn1) continue;
      const oid = forge.asn1.derToOid(oidAsn1.value as string);
      if (oid === forge.pki.oids.messageDigest) {
        const setAsn1 = attr.value?.[1];
        const octetAsn1 = (setAsn1?.value as forge.asn1.Asn1[] | undefined)?.[0];
        if (octetAsn1 && typeof octetAsn1.value === 'string') {
          embeddedDigest = Buffer.from(octetAsn1.value, 'binary');
        }
      }
    }

    const digestMatches =
      embeddedDigest !== null &&
      embeddedDigest.length === actualDigest.length &&
      crypto.timingSafeEqual(embeddedDigest, actualDigest);

    // Also cryptographically verify RSA signature over DER-encoded SET OF authenticatedAttributes
    let rsaSignatureValid = false;
    if (cert && p7.rawCapture?.signature && authAttrs.length > 0) {
      const attrsSetAsn1 = forge.asn1.create(
        forge.asn1.Class.UNIVERSAL,
        forge.asn1.Type.SET,
        true,
        authAttrs as unknown as forge.asn1.Asn1[],
      );
      const attrsDer = Buffer.from(
        forge.asn1.toDer(attrsSetAsn1).getBytes(),
        'binary',
      );
      const certPem = forge.pki.certificateToPem(cert);
      const verifier = crypto.createVerify(`RSA-${nodeHashAlgo.toUpperCase()}`);
      verifier.update(attrsDer);
      verifier.end();
      rsaSignatureValid = verifier.verify(
        certPem,
        Buffer.from(p7.rawCapture.signature, 'binary'),
      );
    }

    integrityValid = digestMatches && rsaSignatureValid;
  } catch {
    integrityValid = false;
  }

  return {
    hasSignature: true,
    integrityValid,
    coversWholeDocument,
    isDocumentLocked,
    subFilter: subFilterMatch?.[1] || SUBFILTER_ADOBE_PKCS7_DETACHED,
    reason: extracted.signatureMeta?.reason || '',
    location: extracted.signatureMeta?.location || '',
    signingTime: signingTimeMatch?.[1] || '',
    digestAlgorithm,
    byteRange: extracted.ByteRange,
    signer: signerMeta,
    message:
      integrityValid && coversWholeDocument
        ? 'Tanda tangan kriptografi PKCS#7 VALID dan dokumen utuh tanpa perubahan sejak ditandatangani.'
        : integrityValid
          ? 'Tanda tangan PKCS#7 valid pada rentang yang ditandatangani, namun terdapat data tambahan setelah penandatanganan.'
          : 'Tanda tangan kriptografi tidak valid atau dokumen telah dimodifikasi setelah ditandatangani.',
  };
}
