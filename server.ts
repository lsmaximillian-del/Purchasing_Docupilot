import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import {
  generateSelfSignedP12,
  inspectP12Certificate,
  signPdfWithP12,
  verifySignedPdf,
} from './server/cryptoPdfSigner';
import {
  requireFirebaseAuth,
  type AuthenticatedRequest,
} from './server/firebaseAuthMiddleware';

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Keep all uploaded certificates, keys, and PDFs strictly in RAM (never write secrets to disk)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB max per file
    files: 4,
    fields: 20,
  },
});

function sanitizeDownloadFilename(rawName: string, fallback: string): string {
  const cleaned = (rawName || '')
    .replace(/[\r\n"\\/]+/g, '')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .trim();
  return cleaned || fallback;
}

function parseFiniteNumber(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // 1. Inspect a .p12 / .pfx certificate in memory and return its CN & X.509 metadata
  app.post(
    '/api/crypto/inspect-cert',
    requireFirebaseAuth,
    upload.single('certificate'),
    (req: AuthenticatedRequest, res) => {
      const certBuf = req.file?.buffer;
      try {
        if (!certBuf) {
          res.status(400).json({ error: 'File sertifikat (.p12 / .pfx) wajib diunggah.' });
          return;
        }
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        const info = inspectP12Certificate(certBuf, password);
        res.json({ certificate: info });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal membaca sertifikat .p12 / .pfx.',
        });
      } finally {
        certBuf?.fill(0);
      }
    },
  );

  // 2. Generate a real self-signed .p12 certificate for testing in Adobe Acrobat Reader
  app.post(
    '/api/crypto/generate-test-cert',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res) => {
      let p12Buffer: Buffer | null = null;
      try {
        const body = req.body as Record<string, unknown>;
        const commonName =
          typeof body?.commonName === 'string' ? body.commonName : '';
        const organization =
          typeof body?.organization === 'string'
            ? body.organization
            : 'YONG CHUN Chinese Language Center';
        const organizationalUnit =
          typeof body?.organizationalUnit === 'string'
            ? body.organizationalUnit
            : 'Finance & Administration';
        const locality =
          typeof body?.locality === 'string' ? body.locality : 'Surabaya';
        const country =
          typeof body?.country === 'string' ? body.country : 'ID';
        const email =
          typeof body?.email === 'string'
            ? body.email
            : req.firebaseUser?.email || '';
        const password =
          typeof body?.password === 'string' ? body.password : '';
        const validDays = parseFiniteNumber(body?.validDays, 365);

        const generated = generateSelfSignedP12({
          commonName,
          organization,
          organizationalUnit,
          locality,
          country,
          email,
          password,
          validDays,
        });
        p12Buffer = generated.p12Buffer;

        const safeCn = sanitizeDownloadFilename(
          commonName.toLowerCase().replace(/\s+/g, '_'),
          'digital_cert',
        );
        const filename = `${safeCn}_selfsigned.p12`;

        res.setHeader('Content-Type', 'application/x-pkcs12');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${filename}"`,
        );
        res.setHeader(
          'X-Certificate-CN',
          encodeURIComponent(generated.info.commonName),
        );
        res.setHeader(
          'X-Certificate-Fingerprint',
          generated.info.fingerprintSha256,
        );
        res.setHeader(
          'X-Certificate-Valid-To',
          generated.info.validTo,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.send(Buffer.from(p12Buffer));
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal membuat sertifikat .p12 testing.',
        });
      } finally {
        p12Buffer?.fill(0);
      }
    },
  );

  // 3. Cryptographically sign any PDF with .p12/.pfx + 2-column Adobe Acrobat appearance + DocMDP lock
  app.post(
    '/api/crypto/sign-pdf',
    requireFirebaseAuth,
    upload.fields([
      { name: 'pdf', maxCount: 1 },
      { name: 'certificate', maxCount: 1 },
      { name: 'logo', maxCount: 1 },
    ]),
    async (req: AuthenticatedRequest, res) => {
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const pdfFile = files?.pdf?.[0];
      const certFile = files?.certificate?.[0];
      const logoFile = files?.logo?.[0];

      try {
        if (!pdfFile?.buffer) {
          res.status(400).json({ error: 'File PDF wajib diunggah.' });
          return;
        }
        if (!certFile?.buffer) {
          res.status(400).json({ error: 'File sertifikat (.p12 / .pfx) wajib diunggah.' });
          return;
        }

        const body = req.body as Record<string, unknown>;
        const password = typeof body?.password === 'string' ? body.password : '';
        const pageNumber = Math.max(1, Math.round(parseFiniteNumber(body?.pageNumber, 1)));
        const x = parseFiniteNumber(body?.x, 445.4);
        const y = parseFiniteNumber(body?.y, 27.7);
        const width = parseFiniteNumber(body?.width, 113.8);
        const height = parseFiniteNumber(body?.height, 94.6);
        const origin =
          body?.origin === 'top-left' ? 'top-left' : 'bottom-left';
        const reason =
          typeof body?.reason === 'string' && body.reason.trim()
            ? body.reason.trim().slice(0, 200)
            : 'Dokumen ditandatangani secara digital menggunakan sertifikat kriptografi.';
        const location =
          typeof body?.location === 'string' && body.location.trim()
            ? body.location.trim().slice(0, 120)
            : 'Surabaya, Indonesia';
        const lockDocument = body?.lockDocument !== 'false';

        // If user opted to use default Yong Chun official logo when no custom logo uploaded
        let logoBuffer: Buffer | null = logoFile?.buffer ?? null;
        if (!logoBuffer && body?.useDefaultLogo === 'true') {
          const defaultLogoPath = path.resolve(
            process.cwd(),
            'public',
            'assets',
            'yc-sig-logo.png',
          );
          if (fs.existsSync(defaultLogoPath)) {
            logoBuffer = fs.readFileSync(defaultLogoPath);
          }
        }

        const result = await signPdfWithP12({
          pdfBuffer: pdfFile.buffer,
          p12Buffer: certFile.buffer,
          password,
          logoBuffer,
          pageNumber,
          x,
          y,
          width,
          height,
          origin,
          reason,
          location,
          lockDocument,
        });

        const baseName = sanitizeDownloadFilename(
          (pdfFile.originalname || 'dokumen.pdf').replace(/\.pdf$/i, ''),
          'dokumen',
        );
        const signedFilename = `${baseName}_signed.pdf`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${signedFilename}"`,
        );
        res.setHeader(
          'X-Signer-CN',
          encodeURIComponent(result.certInfo.commonName),
        );
        res.setHeader(
          'X-Signed-At-Wib',
          encodeURIComponent(result.signedAtWib.fullDisplay),
        );
        res.setHeader(
          'X-Cert-Fingerprint',
          result.certInfo.fingerprintSha256,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.send(result.signedPdf);
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal menandatangani dokumen PDF secara kriptografi.',
        });
      } finally {
        certFile?.buffer?.fill(0);
      }
    },
  );

  // 4. Verify an uploaded signed PDF's PKCS#7 signature & ByteRange integrity
  app.post(
    '/api/crypto/verify-pdf',
    requireFirebaseAuth,
    upload.single('pdf'),
    (req: AuthenticatedRequest, res) => {
      try {
        if (!req.file?.buffer) {
          res.status(400).json({ error: 'File PDF yang ingin diperiksa wajib diunggah.' });
          return;
        }
        const report = verifySignedPdf(req.file.buffer);
        res.json({ verification: report });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal memeriksa tanda tangan kriptografi PDF.',
        });
      }
    },
  );

  // Global multer / API error handler
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (err instanceof multer.MulterError) {
        res.status(400).json({
          error:
            err.code === 'LIMIT_FILE_SIZE'
              ? 'Ukuran file melebihi batas maksimal (15 MB).'
              : `Gagal mengunggah file: ${err.message}`,
        });
        return;
      }
      next(err);
    },
  );

  // Mount Vite middleware in dev, or serve built dist/ in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KuitansiSign server running on http://0.0.0.0:${PORT}`);
  });
}

void createApp();
