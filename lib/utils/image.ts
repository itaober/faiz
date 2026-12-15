import { isHeifImage, MAX_BLUR_LENGTH, MAX_IMAGE_SIZE } from '@/lib/constants/image';

export {
  IMAGE_FILE_ACCEPT,
  isSupportedImageFile,
  MAX_SOURCE_IMAGE_SIZE,
} from '@/lib/constants/image';

// Near-original masters: large enough for any screen, small enough to decode on a phone.
const MAX_DIMENSION = 4096;
const QUALITY = 90;
const MIN_DIMENSION = 320;
const BLUR_DIMENSION = 8;

export interface CompressedImage {
  blob: Blob;
  /** Pixel size of the encoded WebP, so pages can reserve its box before it loads. */
  width: number;
  height: number;
  /** Tiny WebP data URL painted (blurred by next/image) while the full image loads. */
  blur: string;
}

/**
 * Re-encode an image as WebP with its long side capped at {@link MAX_DIMENSION}. Steps quality
 * (then size) down only when the result would still exceed the stored limit.
 */
export const compressImage = async (file: File): Promise<CompressedImage> => {
  const bitmap = await decodeBitmap(file);
  let context: CanvasRenderingContext2D;
  try {
    context = drawScaled(bitmap, MAX_DIMENSION);
  } finally {
    bitmap.close();
  }

  let quality = QUALITY;
  try {
    while (true) {
      const { width, height } = context.canvas;
      const blob = await encodeWithinLimit(context, quality);
      if (blob) {
        const tiny = drawScaled(context.canvas, BLUR_DIMENSION);
        return { blob, width, height, blur: await encodeBlur(tiny) };
      }
      const longSide = Math.max(width, height);
      if (longSide <= MIN_DIMENSION) {
        throw new Error('Unable to compress image within the size limit');
      }
      const smaller = drawScaled(
        context.canvas,
        Math.max(MIN_DIMENSION, Math.floor(longSide * 0.8)),
      );
      context.canvas.width = 0;
      context = smaller;
      quality = 60;
    }
  } finally {
    context.canvas.width = 0;
  }
};

async function decodeBitmap(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    if (isHeifImage(file)) {
      const { heicTo } = await import('heic-to/csp');
      try {
        return await heicTo({ blob: file, type: 'bitmap' });
      } catch (cause) {
        throw new Error(`This browser cannot read ${file.name}`, { cause });
      }
    }
    throw new Error(`This browser cannot read ${file.name}`);
  }
}

function drawScaled(
  source: ImageBitmap | HTMLCanvasElement,
  max: number,
): CanvasRenderingContext2D {
  const { width, height } = calculateDimensions(source.width, source.height, max);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas is not available');
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return context;
}

function readPixels(context: CanvasRenderingContext2D) {
  return context.getImageData(0, 0, context.canvas.width, context.canvas.height);
}

async function encodePixels(pixels: ImageData, quality = 75) {
  const { encode } = await import('@jsquash/webp');
  return encode(pixels, { quality });
}

async function encodeBlur(context: CanvasRenderingContext2D) {
  const prefix = 'data:image/webp;base64,';
  try {
    const url = context.canvas.toDataURL('image/webp', 0.75);
    if (url.startsWith(prefix) && url.length > prefix.length && url.length <= MAX_BLUR_LENGTH) {
      return url;
    }
  } catch {
    // Some browsers cannot encode WebP natively.
  }
  const bytes = new Uint8Array(await encodePixels(readPixels(context)));
  return prefix + btoa(String.fromCharCode(...bytes));
}

async function encodeWithinLimit(context: CanvasRenderingContext2D, initialQuality: number) {
  const { canvas } = context;
  for (let quality = initialQuality; quality >= 30; quality -= 15) {
    const blob = await new Promise<Blob | null>(resolve =>
      canvas.toBlob(resolve, 'image/webp', quality / 100),
    ).catch(() => null);
    // Browsers without a WebP encoder may silently return PNG.
    if (blob?.type !== 'image/webp' || blob.size === 0)
      return encodePixelsWithinLimit(readPixels(context), quality);
    if (blob.size <= MAX_IMAGE_SIZE) return blob;
    if (Math.max(canvas.width, canvas.height) <= MIN_DIMENSION)
      return encodePixelsWithinLimit(readPixels(context), quality);
  }
  return null;
}

async function encodePixelsWithinLimit(pixels: ImageData, initialQuality: number) {
  for (let quality = initialQuality; quality >= 30; quality -= 15) {
    const buffer = await encodePixels(pixels, quality);
    if (buffer.byteLength <= MAX_IMAGE_SIZE) {
      return new Blob([buffer], { type: 'image/webp' });
    }
  }
  return null;
}

function calculateDimensions(width: number, height: number, max: number) {
  if (width <= max && height <= max) {
    return { width, height };
  }

  // Clamp to 1px so an extreme panorama never rounds its short side to zero.
  const aspectRatio = width / height;
  if (width > height) {
    return { width: max, height: Math.max(1, Math.round(max / aspectRatio)) };
  }
  return { width: Math.max(1, Math.round(max * aspectRatio)), height: max };
}
