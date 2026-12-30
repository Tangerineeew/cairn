import { PICTURE } from '../shared/values.cjs';

export type Prepared = { data: string; thumb: string; width: number; height: number };

function redraw(bitmap: ImageBitmap, width: number, height: number, quality: number) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  const pen = canvas.getContext('2d')!;
  pen.imageSmoothingQuality = 'high';
  // JPEG has no transparency, and an unpainted canvas would turn it black.
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, width, height);
  pen.drawImage(bitmap, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

// The largest copy that is at most this big, and takes at most this many characters.
function fit(bitmap: ImageBitmap, share: number, chars: number) {
  for (let scale = Math.min(1, share); scale > 0.01; scale *= 0.85) {
    const [width, height] = [bitmap.width, bitmap.height].map((side) => Math.max(1, Math.round(side * scale)));
    for (const quality of [0.82, 0.72]) {
      const data = redraw(bitmap, width, height, quality);
      if (data.length <= chars) return { data, width, height };
    }
  }
  throw new Error('Picture could not be made small enough.');
}

// Every picture, whether read, pasted or uploaded, is redrawn here, which also drops its location and other metadata.
export async function prepare(source: Blob): Promise<Prepared> {
  const bitmap = await createImageBitmap(source);
  try {
    const large = fit(bitmap, PICTURE.side / Math.max(bitmap.width, bitmap.height), PICTURE.chars);
    return { ...large, thumb: fit(bitmap, PICTURE.small / bitmap.width, PICTURE.smallChars).data };
  } finally {
    bitmap.close?.();
  }
}

export function fromDataUrl(data: string) {
  const [head, body] = data.split(',');
  const type = /^data:(image\/(?:jpeg|png|webp));base64$/.exec(head)?.[1];
  if (!type) throw new Error('Not a picture.');
  return new Blob([Uint8Array.from(atob(body), (char) => char.charCodeAt(0))], { type });
}
