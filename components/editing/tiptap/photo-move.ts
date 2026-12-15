import { closeHistory } from '@tiptap/pm/history';
import type { Node as DocNode } from '@tiptap/pm/model';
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

export function movePhoto(state: EditorState, source: PhotoSource, target: PhotoTarget) {
  const { doc, schema } = state;
  if (
    source.pos < 0 ||
    source.pos >= doc.content.size ||
    target.pos < 0 ||
    target.pos > doc.content.size ||
    doc.nodeAt(source.pos) !== source.node
  )
    return null;
  if (doc.resolve(target.pos).depth !== 0) return null;
  const tr = closeHistory(state.tr);
  const endPos = source.pos + source.node.nodeSize;
  const wholeBlock =
    (source.node.type.name === 'image' && source.index === 0) ||
    (source.node.type.name === 'imageGallery' && source.index === undefined);
  if (wholeBlock && target.kind === 'insert') {
    const $target = doc.resolve(target.pos);
    if (
      target.pos === source.pos ||
      target.pos === endPos ||
      !$target.parent.canReplaceWith($target.index(), $target.index(), source.node.type)
    )
      return null;
    tr.delete(source.pos, endPos);
    return tr.insert(tr.mapping.map(target.pos), source.node);
  }
  const photos = photosOf(source.node);
  if (source.index === undefined || !photos?.[source.index]) return null;
  const [photo] = photos.splice(source.index, 1);
  const image = schema.nodes.image.create(photo);
  if (target.kind === 'join') {
    if (source.pos === target.pos) {
      if (
        target.index === undefined ||
        target.index === source.index ||
        target.index < 0 ||
        target.index > photos.length
      )
        return null;
      photos.splice(target.index, 0, photo);
      const reordered = schema.nodes.imageGallery.create({ images: photos });
      markGalleryChange(reordered, { selected: target.index });
      return tr.replaceWith(source.pos, source.pos + source.node.nodeSize, reordered);
    }
    const dest = doc.nodeAt(target.pos);
    const items = photosOf(dest);
    if (!dest || !items) return null;
    items.push(photo);
    const joined = schema.nodes.imageGallery.create({ images: items });
    markGalleryChange(joined, { selected: items.length - 1 });
    tr.replaceWith(target.pos, target.pos + dest.nodeSize, joined);
  } else {
    const $target = doc.resolve(target.pos);
    if (!$target.parent.canReplaceWith($target.index(), $target.index(), image.type)) return null;
    tr.insert(target.pos, image);
  }
  const from = tr.mapping.map(source.pos, 1);
  const end = from + source.node.nodeSize;
  if (!photos.length) tr.delete(from, end);
  else if (photos.length === 1) tr.replaceWith(from, end, schema.nodes.image.create(photos[0]));
  else {
    const remaining = schema.nodes.imageGallery.create({ images: photos });
    markGalleryChange(remaining, { before: source.node, removed: source.index });
    tr.replaceWith(from, end, remaining);
  }
  return tr;
}
