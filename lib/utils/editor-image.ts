export type EditorImageScope = 'memos' | 'posts' | 'pages' | 'records';

/** An image compressed in the browser and held in memory until the surface saves. */
export interface StagedEditorImage {
  alt: string;
  /** Asset key the content references; the server derives the same key from the same ids. */
  key: string;
  imageId: string;
  scope: EditorImageScope;
  uploadEntityId: string;
  blob: Blob;
  width: number;
  height: number;
  blur: string;
}

export interface MdxImageGalleryItem {
  alt?: string;
  caption?: string;
  src: string;
}

type EditorImageExtension = 'webp' | 'jpg' | 'jpeg' | 'png' | 'gif';

const MAX_IMAGE_SEGMENT_LENGTH = 80;

export const sanitizeImageSegment = (value: string) =>
  Array.from(
    value
      .normalize('NFKC')
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/-+/g, '-')
      .replace(/^[-_]+|[-_]+$/g, ''),
  )
    .slice(0, MAX_IMAGE_SEGMENT_LENGTH)
    .join('')
    .trim()
    .replace(/^[-_]+|[-_]+$/g, '');

export const generateEditorImageId = () => Math.random().toString(36).slice(2, 8);

/**
 * Image id of a record cover: its readable name plus the upload's suffix. Assets are cached as
 * immutable, so the name gives way to the length cap and the suffix, which keeps keys unique,
 * always survives.
 */
export const coverImageId = (name: string, uploadId: string) =>
  `${Array.from(name)
    .slice(0, MAX_IMAGE_SEGMENT_LENGTH - uploadId.length - 1)
    .join('')}_${uploadId}`;

/** Key of an uploaded image inside this project's assets folder: `{scope}/{entity}_{image}.webp`. */
export const buildAssetKey = ({
  entityId,
  extension = 'webp',
  imageId,
  scope,
}: {
  entityId: string;
  extension?: EditorImageExtension;
  imageId: string;
  scope: EditorImageScope;
}) => {
  const safeEntityId = sanitizeImageSegment(entityId) || 'content';
  const safeImageId = sanitizeImageSegment(imageId) || generateEditorImageId();

  return `${scope}/${safeEntityId}_${safeImageId}.${extension}`;
};

/**
 * Merge freshly-staged images into an existing list, de-duplicated by `key`
 * (a re-upload of the same key replaces the prior entry). `toItem` maps each
 * incoming image to the caller's item shape (identity, or e.g. a memo attachment).
 */
export const mergeByKey = <T extends { key: string }, S extends { key: string }>(
  existing: T[],
  incoming: S[],
  toItem: (image: S) => T,
): T[] => {
  const byKey = new Map<string, T>(existing.map(item => [item.key, item]));
  for (const image of incoming) {
    byKey.set(image.key, toItem(image));
  }
  return [...byKey.values()];
};

export const unescapeMarkdownValue = (value: string) =>
  value.replace(/\\([\\`*_{}[\]()#+\-.!_>])/g, '$1');

function mapPhotoLabels(photo: MdxImageGalleryItem, convert: (text: string) => string) {
  return {
    ...photo,
    ...(typeof photo.alt === 'string' && { alt: convert(photo.alt) }),
    ...(typeof photo.caption === 'string' && { caption: convert(photo.caption) }),
  };
}

// Stored JSX labels accept legacy Markdown escapes. Editor and Markdown AST labels are plain text.
export const decodeMdxPhoto = (photo: MdxImageGalleryItem) =>
  mapPhotoLabels(photo, unescapeMarkdownValue);
export const encodeMdxPhoto = (photo: MdxImageGalleryItem) =>
  mapPhotoLabels(photo, text => text.replaceAll('\\', '\\\\'));

export function photoLabels(alt?: string | null, caption?: string | null) {
  const description = typeof alt === 'string' ? alt.trim() : '';
  const label = typeof caption === 'string' ? caption.trim() : description;
  return { alt: description || label || 'Content image', caption: label };
}

export function photoKeys(images: ReadonlyArray<{ src: string }>) {
  const occurrences = new Map<string, number>();
  return images.map(({ src }) => {
    const count = occurrences.get(src) ?? 0;
    occurrences.set(src, count + 1);
    return `${count}:${src}`;
  });
}

/**
 * Markdown for an editor image. Alt and src come from the document, which a paste can fill
 * with anything: a newline or an unescaped `]`/`)` would stop the save from turning it into
 * `<Image>`, leaving its text to be read as markdown and JSX.
 */
export const formatMarkdownImage = (src: string, alt: string) => {
  const safeAlt = alt.replace(/\s*[\r\n]+\s*/g, ' ').replace(/[\\[\]]/g, '\\$&');
  const safeSrc = src.replace(/[\s)]/g, char => (char === ')' ? '%29' : encodeURIComponent(char)));
  return `![${safeAlt}](${safeSrc})`;
};

/** A gallery's markdown: each image as {@link formatMarkdownImage}, a blank line apart. */
export const formatMarkdownGallery = (images: MdxImageGalleryItem[]) =>
  images.map(image => formatMarkdownImage(image.src, (image.alt ?? '').trim())).join('\n\n');

export const getImageCaptionFromFilename = (filename: string, fallback = 'image') =>
  unescapeMarkdownValue(filename.replace(/\.[^.]+$/, '').trim()) || fallback;

export const escapeMdxAttribute = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
