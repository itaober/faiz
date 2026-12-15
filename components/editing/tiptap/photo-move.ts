import { closeHistory } from '@tiptap/pm/history';
import type { Node as DocNode, ResolvedPos } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';

import { readPhotoList } from '../../../lib/post-images.ts';
import type { MdxImageGalleryItem } from '../../../lib/utils/editor-image.ts';

import { markGalleryChange } from './gallery-selection.ts';

export interface PhotoSource {
  pos: number;
  node: DocNode;
  index?: number;
}

export type PhotoTarget =
  | { kind: 'insert'; pos: number }
  | { kind: 'join'; pos: number; index?: number };

function photosOf(node: DocNode | null): MdxImageGalleryItem[] | null {
  if (node?.type.name === 'imageGallery') return readPhotoList(node.attrs.images);
  if (node?.type.name !== 'image' || typeof node.attrs.src !== 'string') return null;
  return [
    {
      src: node.attrs.src,
      alt: node.attrs.alt ?? '',
      ...(node.attrs.caption != null && { caption: node.attrs.caption }),
    },
  ];
}

function insertBlock(state: EditorState, source: PhotoSource, target: ResolvedPos) {
  const end = source.pos + source.node.nodeSize;
  if (target.pos === source.pos || target.pos === end) return null;
  if (!target.parent.canReplaceWith(target.index(), target.index(), source.node.type)) return null;
  const tr = closeHistory(state.tr).delete(source.pos, end);
  return tr.insert(tr.mapping.map(target.pos), source.node);
}

export function movePhoto(state: EditorState, source: PhotoSource, target: PhotoTarget) {
  const { doc } = state;
  if (
    source.pos < 0 ||
    source.pos >= doc.content.size ||
    target.pos < 0 ||
    target.pos > doc.content.size ||
    doc.nodeAt(source.pos) !== source.node
  )
    return null;
  const $target = doc.resolve(target.pos);
  if ($target.depth !== 0) return null;
  const wholeBlock =
    (source.node.type.name === 'image' && source.index === 0) ||
    (source.node.type.name === 'imageGallery' && source.index === undefined);
  if (wholeBlock && target.kind === 'insert') return insertBlock(state, source, $target);
  const photos = photosOf(source.node);
  if (source.index === undefined || !photos?.[source.index]) return null;
  const [photo] = photos.splice(source.index, 1);
  if (target.kind === 'join' && source.pos === target.pos) {
    const to = target.index;
    if (to === undefined || to === source.index || to < 0 || to > photos.length) return null;
    photos.splice(to, 0, photo);
    const reordered = state.schema.nodes.imageGallery.create({ images: photos });
    markGalleryChange(reordered, { selected: to });
    return closeHistory(state.tr).replaceWith(
      source.pos,
      source.pos + source.node.nodeSize,
      reordered,
    );
  }
  const tr = placePhoto(state, photo, $target, target.kind);
  if (!tr) return null;
  const from = tr.mapping.map(source.pos, 1);
  const end = from + source.node.nodeSize;
  if (!photos.length) return tr.delete(from, end);
  if (photos.length === 1)
    return tr.replaceWith(from, end, state.schema.nodes.image.create(photos[0]));
  const remaining = state.schema.nodes.imageGallery.create({ images: photos });
  markGalleryChange(remaining, { before: source.node, removed: source.index });
  return tr.replaceWith(from, end, remaining);
}

function placePhoto(
  state: EditorState,
  photo: MdxImageGalleryItem,
  target: ResolvedPos,
  kind: PhotoTarget['kind'],
) {
  const tr = closeHistory(state.tr);
  if (kind === 'insert') {
    const image = state.schema.nodes.image.create(photo);
    if (!target.parent.canReplaceWith(target.index(), target.index(), image.type)) return null;
    return tr.insert(target.pos, image);
  }
  const dest = target.nodeAfter;
  const items = photosOf(dest);
  if (!dest || !items) return null;
  items.push(photo);
  const joined = state.schema.nodes.imageGallery.create({ images: items });
  markGalleryChange(joined, { selected: items.length - 1 });
  return tr.replaceWith(target.pos, target.pos + dest.nodeSize, joined);
}
