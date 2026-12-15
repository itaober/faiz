import type { Node as DocNode } from '@tiptap/pm/model';

type GalleryChange = { selected: number } | { before: DocNode; removed: number };

const changes = new WeakMap<DocNode, GalleryChange>();

// The document node and its view can be replaced by the same drop. Keying
// the selection hint to the resulting node also reaches newly mounted views.
export function markGalleryChange(node: DocNode, change: GalleryChange) {
  changes.set(node, change);
}

export function galleryIndex(node: DocNode, previous?: { node: DocNode; index: number }) {
  const images = node.attrs.images;
  const index = previous?.index ?? 0;
  const fallback = Math.max(0, Math.min(index, images.length - 1));
  if (previous?.node === node) return fallback;
  const change = changes.get(node);
  if (change && 'selected' in change) return change.selected;
  if (change && previous?.node === change.before) {
    return index > change.removed ? index - 1 : fallback;
  }
  const src = previous?.node.attrs.images[index]?.src;
  if (!src || images[fallback]?.src === src) return fallback;
  const found = images.findIndex((image: { src: string }) => image.src === src);
  return found < 0 ? fallback : found;
}
