/** Shared photo helpers for the profile photo (layout) and the Account cover photo. */

export const MAX_PROFILE_IMAGE_BYTES = 5_000_000;
export const MAX_PROFILE_IMAGE_SOURCE_BYTES = 10_000_000;

export function isSupportedImageFile(file: File) {
  return ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name);
}

export async function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number) {
  if (typeof canvas.toBlob === 'function') {
    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, quality));
  }
  try {
    return await (await fetch(canvas.toDataURL(mimeType, quality))).blob();
  } catch {
    return null;
  }
}

/** WebP where supported, else JPEG, else PNG — shrinking until it fits under 5 MB. */
export async function encodeImageUnderLimit(source: CanvasImageSource, sourceWidth: number, sourceHeight: number) {
  const canvas = document.createElement('canvas');
  let width = sourceWidth;
  let height = sourceHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser could not prepare this image.');
  let blob: Blob | null = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    canvas.width = width;
    canvas.height = height;
    context.drawImage(source, 0, 0, width, height);
    for (let quality = 0.95; quality >= 0.82; quality -= 0.03) {
      blob = await canvasToBlob(canvas, 'image/webp', quality);
      if (!blob || blob.type !== 'image/webp') {
        const jpeg = await canvasToBlob(canvas, 'image/jpeg', quality);
        blob = jpeg?.type === 'image/jpeg' ? jpeg : await canvasToBlob(canvas, 'image/png');
      }
      if (blob && blob.size <= MAX_PROFILE_IMAGE_BYTES) return blob;
    }
    width = Math.max(1, Math.round(width * 0.9));
    height = Math.max(1, Math.round(height * 0.9));
  }
  if (!blob || blob.size > MAX_PROFILE_IMAGE_BYTES) throw new Error('Could not fit this photo under 5 MB. Try cropping a smaller area.');
  return blob;
}

export function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read this image.')));
    reader.onerror = () => reject(new Error('Could not read this image.'));
    reader.readAsDataURL(blob);
  });
}

export function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('This image could not be opened.'));
    image.src = url;
  });
}
