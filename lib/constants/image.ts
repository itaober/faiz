// Shared image constants (client + server)

const HEIF_TYPES = ['image/heic', 'image/heif'];
const HEIF_EXTENSIONS = ['.heic', '.heif'];
const SUPPORTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', ...HEIF_TYPES];

export const IMAGE_FILE_ACCEPT = [...SUPPORTED_IMAGE_TYPES, ...HEIF_EXTENSIONS].join(',');

// Stored (already-compressed WebP) size, checked on the server.
export const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
// The blur data URL shares R2's 2KB custom metadata budget with the image dimensions.
export const MAX_BLUR_LENGTH = 1024;

export const ASSET_UPLOAD_BATCH_SIZE = 16;
export const UPLOAD_URL_TTL_SECONDS = 10 * 60;

// Picked file before compression. Phone photos and screenshots can exceed the stored
// limit but re-encode well under it, so this only guards browser decode memory.
export const MAX_SOURCE_IMAGE_SIZE = 50 * 1024 * 1024;

export function isHeifImage(file: File): boolean {
  return (
    HEIF_TYPES.includes(file.type) ||
    ((!file.type || file.type === 'application/octet-stream') &&
      HEIF_EXTENSIONS.some(extension => file.name.toLowerCase().endsWith(extension)))
  );
}

export function isSupportedImageFile(file: File): boolean {
  return SUPPORTED_IMAGE_TYPES.includes(file.type) || isHeifImage(file);
}
