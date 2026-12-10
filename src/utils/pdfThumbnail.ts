import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/**
 * Render a specific 1-indexed page of a PDF file into a crisp PNG data URL
 * so the user sees the real document layout underneath the signature placement box.
 */
export async function renderPdfPageThumbnail(
  fileOrBytes: File | Uint8Array | ArrayBuffer,
  pageNumber = 1,
  targetMaxWidth = 920,
): Promise<string> {
  const rawBuffer =
    fileOrBytes instanceof File
      ? await fileOrBytes.arrayBuffer()
      : fileOrBytes instanceof Uint8Array
        ? fileOrBytes.slice().buffer
        : fileOrBytes.slice(0);

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(rawBuffer),
  });

  const pdf = await loadingTask.promise;
  try {
    const safePage = Math.max(1, Math.min(pdf.numPages, Math.round(pageNumber)));
    const page = await pdf.getPage(safePage);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.min(
      2.2,
      Math.max(0.75, targetMaxWidth / Math.max(1, baseViewport.width)),
    );
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context tidak tersedia.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      canvas,
      viewport,
    }).promise;

    return canvas.toDataURL('image/png');
  } finally {
    await loadingTask.destroy();
  }
}
