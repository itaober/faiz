import { isAssetKey, resolveAssetSrc, transformAssetUrl } from '../../../lib/assets.ts';

/**
 * Newly-staged images live only in memory until the parent uploads them on save,
 * so their asset key does not resolve yet. We keep a map of key → object-URL
 * preview and swap it in at render time, while markdown serialisation keeps
 * emitting the key.
 */
const previewSrcByKey = new Map<string, string>();

export const registerImagePreview = (key: string, previewSrc: string) => {
  previewSrcByKey.set(key, previewSrc);
};

export const releaseImagePreviews = (keys: Iterable<string>) => {
  for (const key of keys) {
    const previewSrc = previewSrcByKey.get(key);
    if (previewSrc) {
      URL.revokeObjectURL(previewSrc);
      previewSrcByKey.delete(key);
    }
  }
};

/** What an editor `<img>` loads for a stored src: the staged preview, else the public URL. */
export const resolveEditorImageSrc = (src: string) =>
  previewSrcByKey.get(src) ?? resolveAssetSrc(src);

export const resolveEditorThumbnailSrc = (src: string) => {
  const url = resolveEditorImageSrc(src);
  return isAssetKey(src) ? transformAssetUrl(url, 128, 75) : url;
};
