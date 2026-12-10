import { auth } from '../firebase';
import type { CertificateMetadata } from '../types';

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

export interface SignPdfApiParams {
  pdfBlob: Blob;
  pdfFilename: string;
  certFile: File;
  password: string;
  logoFile?: File | null;
  useDefaultLogo?: boolean;
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  origin?: 'bottom-left' | 'top-left';
  reason?: string;
  location?: string;
  lockDocument?: boolean;
}

export interface SignPdfApiResponse {
  blob: Blob;
  filename: string;
  signerCN: string;
  signedAtWib: string;
  fingerprint: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Silakan login terlebih dahulu untuk menggunakan layanan tanda tangan kriptografi.');
  }
  const idToken = await user.getIdToken();
  return {
    Authorization: `Bearer ${idToken}`,
  };
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // ignore json parse errors
  }
  return fallback;
}

export async function inspectP12CertificateApi(
  certFile: File,
  password: string,
): Promise<CertificateMetadata> {
  const headers = await getAuthHeaders();
  const formData = new FormData();
  formData.append('certificate', certFile, certFile.name);
  formData.append('password', password);

  const res = await fetch('/api/crypto/inspect-cert', {
    method: 'POST',
    headers,
    body: formData,
  });

  if (!res.ok) {
    throw new Error(
      await parseErrorMessage(
        res,
        'Gagal membaca sertifikat .p12/.pfx. Periksa kembali password Anda.',
      ),
    );
  }

  const data = (await res.json()) as { certificate: CertificateMetadata };
  return data.certificate;
}

export async function generateTestP12Api(payload: {
  commonName: string;
  organization: string;
  organizationalUnit?: string;
  locality?: string;
  country?: string;
  email?: string;
  password: string;
  validDays?: number;
}): Promise<{
  blob: Blob;
  file: File;
  filename: string;
  commonName: string;
  fingerprint: string;
  validTo: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/crypto/generate-test-cert', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Error(
      await parseErrorMessage(res, 'Gagal membuat sertifikat .p12 testing.'),
    );
  }

  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const filename = match?.[1] || `${payload.commonName.trim() || 'test'}_selfsigned.p12`;
  const file = new File([blob], filename, { type: 'application/x-pkcs12' });

  return {
    blob,
    file,
    filename,
    commonName: decodeURIComponent(
      res.headers.get('X-Certificate-CN') || payload.commonName,
    ),
    fingerprint: res.headers.get('X-Certificate-Fingerprint') || '',
    validTo: res.headers.get('X-Certificate-Valid-To') || '',
  };
}

export async function signPdfWithP12Api(
  params: SignPdfApiParams,
): Promise<SignPdfApiResponse> {
  const headers = await getAuthHeaders();
  const formData = new FormData();
  formData.append('pdf', params.pdfBlob, params.pdfFilename);
  formData.append('certificate', params.certFile, params.certFile.name);
  formData.append('password', params.password);
  formData.append('pageNumber', String(params.pageNumber));
  formData.append('x', String(params.x));
  formData.append('y', String(params.y));
  formData.append('width', String(params.width));
  formData.append('height', String(params.height));
  formData.append('origin', params.origin || 'bottom-left');
  formData.append('lockDocument', params.lockDocument === false ? 'false' : 'true');
  formData.append('useDefaultLogo', params.useDefaultLogo ? 'true' : 'false');

  if (params.reason) formData.append('reason', params.reason);
  if (params.location) formData.append('location', params.location);
  if (params.logoFile) {
    formData.append('logo', params.logoFile, params.logoFile.name);
  }

  const res = await fetch('/api/crypto/sign-pdf', {
    method: 'POST',
    headers,
    body: formData,
  });

  if (!res.ok) {
    throw new Error(
      await parseErrorMessage(
        res,
        'Gagal menandatangani PDF secara kriptografi.',
      ),
    );
  }

  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const fallbackName = params.pdfFilename.replace(/\.pdf$/i, '') + '_signed.pdf';

  return {
    blob,
    filename: match?.[1] || fallbackName,
    signerCN: decodeURIComponent(res.headers.get('X-Signer-CN') || ''),
    signedAtWib: decodeURIComponent(res.headers.get('X-Signed-At-Wib') || ''),
    fingerprint: res.headers.get('X-Cert-Fingerprint') || '',
  };
}

export async function verifySignedPdfApi(
  pdfFile: File | Blob,
  filename = 'signed.pdf',
): Promise<PdfSignatureVerificationResult> {
  const headers = await getAuthHeaders();
  const formData = new FormData();
  formData.append('pdf', pdfFile, filename);

  const res = await fetch('/api/crypto/verify-pdf', {
    method: 'POST',
    headers,
    body: formData,
  });

  if (!res.ok) {
    throw new Error(
      await parseErrorMessage(res, 'Gagal memeriksa tanda tangan kriptografi PDF.'),
    );
  }

  const data = (await res.json()) as {
    verification: PdfSignatureVerificationResult;
  };
  return data.verification;
}
