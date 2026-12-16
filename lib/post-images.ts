import { fromMarkdown } from 'mdast-util-from-markdown';

import { parseMdx } from './mdx-editing.ts';
import {
  decodeMdxPhoto,
  encodeMdxPhoto,
  escapeMdxAttribute,
  formatMarkdownImage,
  type MdxImageGalleryItem,
} from './utils/editor-image.ts';

type PhotoDocument = ReturnType<typeof parseMdx>;
type Nodes = PhotoDocument['children'][number];
type PhotoContainer = Nodes | PhotoDocument | null;
type Photo = MdxImageGalleryItem;

export function readPhotoList(value: unknown): Photo[] | null {
  if (!Array.isArray(value) || !value.length) return null;
  const photos: Photo[] = [];
  for (const item of value) {
    const photo = typeof item === 'string' ? { src: item } : item;
    if (
      !photo ||
      typeof photo.src !== 'string' ||
      !photo.src.trim() ||
      (photo.alt !== undefined && typeof photo.alt !== 'string') ||
      (photo.caption !== undefined && typeof photo.caption !== 'string') ||
      Object.keys(photo).some(key => !['src', 'alt', 'caption'].includes(key))
    )
      return null;
    photos.push({
      src: photo.src,
      ...(photo.alt !== undefined && { alt: photo.alt }),
      ...(photo.caption !== undefined && { caption: photo.caption }),
    });
  }
  return photos;
}

const attr = (s: string) =>
  escapeMdxAttribute(s)
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');

export const singlePhotoMarkup = (photo: Photo, standalone = true) => {
  const { src, alt, caption } = encodeMdxPhoto(photo);
  const captionAttr = caption === undefined ? '' : ` caption="${attr(caption)}"`;
  return `<Image src="${attr(src)}" alt="${attr(alt ?? '')}"${captionAttr}${standalone ? ' standalone' : ''} />`;
};

export const galleryMarkup = (images: Photo[]) => {
  // Keep literal braces in labels distinct from MDX expression delimiters.
  const json = JSON.stringify(images.map(encodeMdxPhoto)).replace(/"(?:\\.|[^"\\])*"/g, literal =>
    literal.replace(/[<>{}]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`),
  );
  return `<ImageGallery images={${json}} />`;
};

function singlePhoto(node: Nodes): Photo | null {
  if (node.type === 'image') return { src: node.url, alt: node.alt ?? '' };
  if (
    (node.type !== 'mdxJsxFlowElement' && node.type !== 'mdxJsxTextElement') ||
    node.name !== 'Image' ||
    node.children.length
  )
    return null;
  return photoFromAttributes(node.attributes);
}

function photoFromAttributes(
  attributes: Extract<Nodes, { type: 'mdxJsxFlowElement' }>['attributes'],
) {
  const photo: Photo = { src: '' };
  for (const attribute of attributes) {
    if (attribute.type !== 'mdxJsxAttribute') return null;
    const { name, value } = attribute;
    if (name === 'standalone' && value == null) continue;
    if (name !== 'src' && name !== 'alt' && name !== 'caption') return null;
    const literal =
      typeof value === 'string' ? value : value?.value.trim().match(/^`([^`\\$]*)`$/)?.[1];
    if (literal === undefined) return null;
    photo[name] = literal;
  }
  return photo.src ? decodeMdxPhoto(photo) : null;
}

// Gallery expressions are data only when the entire attribute is a JSON array.
function literalGallery(source: string) {
  const json = /^<ImageGallery\s+images\s*=\s*\{\s*(\[[\s\S]*\])\s*\}\s*\/>$/.exec(source)?.[1];
  if (!json) return null;
  try {
    return readPhotoList(JSON.parse(json))?.map(decodeMdxPhoto) ?? null;
  } catch {
    return null;
  }
}

export function postImageBlock(name: string, source: string) {
  if (name !== 'Image' && name !== 'ImageGallery') return null;
  if (name === 'ImageGallery') {
    const images = literalGallery(source);
    return images ? { type: 'imageGallery', attrs: { images } } : null;
  }
  const photo = singlePhotoBlock(source);
  return photo ? { type: 'image', attrs: { ...photo } } : null;
}

function singlePhotoBlock(source: string) {
  try {
    const { children } = parsePhotoDocument(source);
    const [node] = children;
    if (children.length !== 1 || node?.type !== 'mdxJsxFlowElement' || node.children.length)
      return null;
    return singlePhoto(node);
  } catch {
    return null;
  }
}

function originalPhoto(node: Nodes, source: string, from: number, to: number, masked: boolean) {
  const photo = singlePhoto(node);
  if (!masked || !photo) return photo;
  const original = source.slice(from, to);
  if (node.type !== 'image') return singlePhotoBlock(original);
  const paragraph = fromMarkdown(original).children[0];
  if (paragraph?.type !== 'paragraph' || paragraph.children.length !== 1) return null;
  return singlePhoto(paragraph.children[0]);
}

function parsePhotoDocument(source: string) {
  try {
    return parseMdx(source);
  } catch (error) {
    if (!source.includes('{')) throw error;
    return parseMdx(source, 'structure');
  }
}

function childPhotoContainer(node: Nodes, container: PhotoContainer): PhotoContainer {
  if (node.type === 'blockquote' || node.type === 'listItem') return node;
  if (node.type !== 'paragraph') return null;
  const photosOnly = node.children.every(child =>
    child.type === 'text' ? !child.value.trim() : singlePhoto(child) !== null,
  );
  return photosOnly ? container : null;
}

// Only adjacent photo ranges separated by whitespace belong to a legacy run.
// JSX, expressions and code are opaque. A new standalone image ends any old run.
export function preparePhotoMarkup(
  source: string,
  mode: 'legacy' | 'edit' | 'preserve' | 'markdown',
) {
  if (mode === 'markdown') {
    if (!source.includes('<Image')) return source;
  } else if (!source.includes('![') && (mode === 'preserve' || !/<Image\b/.test(source))) {
    return source;
  }
  let tree: PhotoDocument;
  let masked = false;
  try {
    tree = parsePhotoDocument(source);
  } catch {
    // Older markdown labels may contain literal MDX punctuation. Locate images on
    // a same-length copy; only a real image in the MDX tree gets rewritten.
    const forParsing = source.replace(/!\[(?:\\.|[^\\\]\n])*\]\(/g, label =>
      label.replace(/[<>{}]/g, 'x'),
    );
    if (forParsing === source) return source;
    try {
      tree = parsePhotoDocument(forParsing);
      masked = true;
    } catch {
      return source;
    }
  }
  const edits: {
    from: number;
    to: number;
    photos: Photo[];
    text: string;
    container: PhotoContainer;
  }[] = [];
  function recordPhoto(
    photo: Photo,
    node: Nodes,
    container: PhotoContainer,
    from: number,
    to: number,
  ) {
    if (
      'attributes' in node &&
      node.attributes.some(a => a.type === 'mdxJsxAttribute' && a.name === 'standalone')
    )
      return;
    const prev = edits.at(-1);
    if (
      mode === 'legacy' &&
      container &&
      prev?.container === container &&
      !source.slice(prev.to, from).trim()
    ) {
      prev.to = to;
      prev.photos.push(photo);
      return;
    }
    const text =
      node.type === 'image' || mode === 'edit'
        ? singlePhotoMarkup(photo, mode === 'edit')
        : source.slice(from, to);
    edits.push({ from, to, photos: [photo], container, text });
  }

  function markdownPhotos(node: Nodes, from: number, to: number) {
    if (node.type === 'image') return null;
    if (node.type === 'mdxJsxFlowElement' && node.name === 'ImageGallery')
      return literalGallery(source.slice(from, to));
    const photo = originalPhoto(node, source, from, to, masked);
    return photo ? [photo] : null;
  }

  function visit(node: Nodes, container: PhotoContainer) {
    const from = node.position?.start.offset;
    const to = node.position?.end.offset;
    if (from === undefined || to === undefined) return;
    if (mode === 'markdown') {
      const photos = markdownPhotos(node, from, to);
      if (photos) {
        const text = photos
          .map(p => formatMarkdownImage(p.src, p.caption ?? p.alt ?? ''))
          .join('\n\n');
        edits.push({ from, to, photos: [], container, text });
        return;
      }
    } else {
      const photo = originalPhoto(node, source, from, to, masked);
      if (photo) {
        recordPhoto(photo, node, container, from, to);
        return;
      }
    }
    if ('children' in node && !node.type.startsWith('mdx')) {
      const parent = childPhotoContainer(node, container);
      for (const child of node.children) visit(child, parent);
    }
  }
  for (const child of tree.children) visit(child, tree);
  let result = '';
  let last = 0;
  for (const { from, to, photos, text } of edits) {
    result += source.slice(last, from) + (photos.length > 1 ? galleryMarkup(photos) : text);
    last = to;
  }
  return result + source.slice(last);
}

export const mdxImagesToMarkdown = (value: string) => preparePhotoMarkup(value, 'markdown');
