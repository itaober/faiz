import ImageGallery, { type GalleryImage } from '@/components/image-gallery';
import { isAssetKey, resolveAssetSrc } from '@/lib/assets';
import { getImageMeta } from '@/lib/data/images';
import {
  decodeMdxPhoto,
  type MdxImageGalleryItem,
  photoLabels,
  unescapeMarkdownValue,
} from '@/lib/utils/editor-image';

interface MDXImageGalleryProps {
  readonly images?: ReadonlyArray<MdxImageGalleryItem | string>;
}

const toGalleryImage = async (photo: MdxImageGalleryItem): Promise<GalleryImage | null> => {
  const stored = typeof photo.src === 'string' ? unescapeMarkdownValue(photo.src).trim() : '';
  if (!stored) {
    return null;
  }
  // A recorded size reserves each slot before its file arrives; legacy URLs have none and size
  // themselves on load.
  const meta = isAssetKey(stored) ? await getImageMeta(stored) : null;
  return {
    src: resolveAssetSrc(stored),
    ...photoLabels(photo.alt, photo.caption),
    width: meta?.width,
    height: meta?.height,
    blurDataURL: meta?.blurDataURL,
  };
};

/** Read view for a run of images in a post: the same fixed-height strip memos use. */
export async function PostImages({ images }: { readonly images: readonly MdxImageGalleryItem[] }) {
  const items = (await Promise.all(images.map(toGalleryImage))).filter(
    (image): image is GalleryImage => Boolean(image),
  );

  if (items.length === 0) {
    return null;
  }

  return (
    <span className="mb-4 block">
      <ImageGallery items={items} layout="post" />
    </span>
  );
}

export default function MDXImageGallery({ images }: MDXImageGalleryProps) {
  const photos = (images ?? [])
    .filter(Boolean)
    .map(value => (typeof value === 'string' ? { src: value } : decodeMdxPhoto(value)));
  return <PostImages images={photos} />;
}
