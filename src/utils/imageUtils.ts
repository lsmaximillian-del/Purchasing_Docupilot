/**
 * Client-side image optimization helpers so transparent PNG signatures,
 * institutional logos, and template backgrounds stay crisp and well under
 * Firestore document payload limits.
 */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

export async function processSignatureImage(
  file: File,
  removeWhiteBg = true,
  maxBytes = 85000,
): Promise<string> {
  const rawUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawUrl);

  const maxW = 420;
  const maxH = 160;
  const ratio = Math.min(1, maxW / img.width, maxH / img.height);
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia.');

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  if (removeWhiteBg) {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const brightness = (r + g + b) / 3;
      if (brightness > 232) {
        d[i + 3] = 0;
      } else if (brightness > 205) {
        d[i + 3] = Math.round(((232 - brightness) / 27) * d[i + 3]);
      }
    }
    ctx.putImageData(imageData, 0, 0);
  }

  let dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length > maxBytes) {
    const smaller = document.createElement('canvas');
    smaller.width = Math.round(w * 0.72);
    smaller.height = Math.round(h * 0.72);
    const sctx = smaller.getContext('2d');
    if (sctx) {
      sctx.drawImage(canvas, 0, 0, smaller.width, smaller.height);
      dataUrl = smaller.toDataURL('image/png');
    }
  }

  if (dataUrl.length > maxBytes) {
    throw new Error('Ukuran gambar tanda tangan terlalu besar. Gunakan file PNG yang lebih sederhana.');
  }
  return dataUrl;
}

export async function processLogoImage(file: File, maxBytes = 115000): Promise<string> {
  const rawUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawUrl);

  const maxDim = 220;
  const ratio = Math.min(1, maxDim / img.width, maxDim / img.height);
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia.');

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  let dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length > maxBytes) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  }
  if (dataUrl.length > maxBytes) {
    throw new Error('Ukuran logo melebihi batas penyimpanan (115 KB).');
  }
  return dataUrl;
}

export async function processBackgroundImage(file: File, maxBytes = 240000): Promise<string> {
  const rawUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawUrl);

  const maxW = 1050;
  const maxH = 740;
  const ratio = Math.min(1, maxW / img.width, maxH / img.height);
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  let quality = 0.82;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > maxBytes && quality > 0.35) {
    quality -= 0.12;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }

  if (dataUrl.length > maxBytes) {
    throw new Error('Ukuran gambar background terlalu besar setelah kompresi.');
  }
  return dataUrl;
}
