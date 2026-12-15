import { JOB_LIMITS } from './jobOptions';

export const LOGO_ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml';
const SIZE = 128; // shown at 64px at most, so 2x for sharp screens
const PAD = 0.14; // margin around a logo that sits on the white tile
const WORK = 512; // drawn this big first to find the logo's edges
const MAX_FILE = 2 * 1024 * 1024;

const loadImage = (src) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error("That file couldn't be read as an image. Try a PNG."));
  image.src = src;
});

// The box around everything that isn't transparent, so a logo with wide empty
// margins still fills its tile.
function visibleBox(ctx, width, height) {
  const { data } = ctx.getImageData(0, 0, width, height);
  let top = height, left = width, right = -1, bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  return right < 0 ? { x: 0, y: 0, w: width, h: height } : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

// A logo that is already its own tile (an app icon) is opaque at the middle of
// all four edges once trimmed, and about square.
function isTile(ctx, box) {
  if (box.w / box.h < 0.85 || box.w / box.h > 1.15) return false;
  const opaque = (x, y) => ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data[3] > 200;
  const { x, y, w, h } = box;
  return opaque(x + w / 2, y + 1) && opaque(x + w / 2, y + h - 2) && opaque(x + 1, y + h / 2) && opaque(x + w - 2, y + h / 2);
}

/**
 * Turns an uploaded logo into the 128px square PNG data URL the post stores.
 * An app-icon logo fills the square; any other logo is trimmed, centered and
 * set on white with a margin, so every badge renders the same way.
 */
export async function logoFromFile(file) {
  if (!LOGO_ACCEPT.split(',').includes(file.type)) throw new Error('Use a PNG, JPG, SVG or WebP file.');
  if (file.size > MAX_FILE) throw new Error('Use a file under 2 MB.');
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const width = image.naturalWidth || WORK;
    const height = image.naturalHeight || WORK;
    const fit = Math.min(WORK / width, WORK / height);
    const work = document.createElement('canvas');
    work.width = Math.max(1, Math.round(width * fit));
    work.height = Math.max(1, Math.round(height * fit));
    const workCtx = work.getContext('2d', { willReadFrequently: true });
    workCtx.drawImage(image, 0, 0, work.width, work.height);
    const box = visibleBox(workCtx, work.width, work.height);

    const out = document.createElement('canvas');
    out.width = SIZE;
    out.height = SIZE;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const tile = isTile(workCtx, box);
    if (!tile) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, SIZE, SIZE);
    }
    const room = tile ? SIZE : SIZE * (1 - PAD * 2);
    const scale = tile ? Math.max(SIZE / box.w, SIZE / box.h) : Math.min(room / box.w, room / box.h);
    const w = box.w * scale;
    const h = box.h * scale;
    ctx.drawImage(work, box.x, box.y, box.w, box.h, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
    const logo = out.toDataURL('image/png');
    if (logo.length > JOB_LIMITS.logo) throw new Error('That logo is too detailed to store. Try a simpler PNG.');
    return logo;
  } finally {
    URL.revokeObjectURL(url);
  }
}
