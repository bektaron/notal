// R38: picture size math (pure) and the canvas shrink (browser only). No network.
export const QUOTE_MAX = 1600;
export const COVER_MAX = 800;
export const THUMB_MAX = 160;
export const JPEG_Q = 0.82;

// Longest side at most max, never enlarged, aspect kept, whole pixels, each side at least 1.
export function fitSize(w, h, max) {
  const long = Math.max(w, h);
  if (long <= max) return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
  const k = max / long;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { src: bmp, w: bmp.width, h: bmp.height, done: () => bmp.close && bmp.close() };
    } catch { /* fall back to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('decode')); img.src = url; });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('decode');
    // The URL lives until the draw is done (revoked by done()).
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

// B6: the canvas is the target size only, never the photo's size.
export async function shrink(file, max) {
  let d;
  try { d = await decode(file); } catch { throw new Error('Bu görsel açılamadı'); }
  try {
    const t = fitSize(d.w, d.h, max);
    const canvas = document.createElement('canvas');
    canvas.width = t.w;
    canvas.height = t.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.fillStyle = '#fff'; // a transparent PNG becomes white, not black, in JPEG
    ctx.fillRect(0, 0, t.w, t.h);
    ctx.drawImage(d.src, 0, 0, t.w, t.h);
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', JPEG_Q));
    canvas.width = 0; canvas.height = 0; // free the canvas memory at once on iOS
    if (!blob) throw new Error('encode');
    return { blob, w: t.w, h: t.h, srcW: d.w, srcH: d.h };
  } finally {
    d.done();
  }
}
