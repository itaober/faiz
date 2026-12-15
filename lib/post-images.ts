import { fromMarkdown } from 'mdast-util-from-markdown';

import { parseMdx } from './mdx-editing.ts';
import {
  escapeMdxAttribute,
  formatMarkdownImage,
  type MdxImageGalleryItem,
} from './utils/editor-image.ts';

type Nodes = ReturnType<typeof parseMdx>['children'][number];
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

export const singlePhotoMarkup = ({ src, alt, caption }: Photo, standalone = true) =>
  `<Image src="${attr(src)}" alt="${attr(alt ?? '')}"${caption !== undefined ? ` caption="${attr(caption)}"` : ''}${standalone ? ' standalone' : ''} />`;

export const galleryMarkup = (images: Photo[]) => {
  // The MDX brace scanner also counts braces inside strings.
  const json = JSON.stringify(images).replace(/"(?:\\.|[^"\\])*"/g, literal =>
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
  const photo: Photo = { src: '' };
  for (const attribute of node.attributes) {
    if (attribute.type !== 'mdxJsxAttribute') return null;
    const { name, value } = attribute;
    if (name === 'standalone' && value == null) continue;
    if (name !== 'src' && name !== 'alt' && name !== 'caption') return null;
    const literal =
      typeof value === 'string' ? value : value?.value.trim().match(/^`([^`\\$]*)`$/)?.[1];
    if (literal === undefined) return null;
    photo[name] = literal;
  }
  return photo.src ? photo : null;
}

// The only accepted expression is a complete JSON array. Reading its source also
// accepts old captions with unmatched braces, which MDX's lightweight scanner cannot parse.
function literalGallery(source: string) {
  const json = /^<ImageGallery\s+images\s*=\s*\{\s*(\[[\s\S]*\])\s*\}\s*\/>$/.exec(source)?.[1];
  if (!json) return null;
  try {
    return readPhotoList(JSON.parse(json));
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
    const { children } = parseMdx(source);
    const [node] = children;
    if (children.length !== 1 || node?.type !== 'mdxJsxFlowElement' || node.children.length)
      return null;
    return singlePhoto(node);
  } catch {
    return null;
  }
}

// Only adjacent photo ranges separated by whitespace belong to a legacy run.
// JSX, expressions and code are opaque. A new standalone image ends any old run.
export function preparePhotoMarkup(
  source: string,
  mode: 'legacy' | 'edit' | 'preserve' | 'markdown',
) {
  if (!/<Image(?:Gallery)?\b|!\[/.test(source)) return source;
  let tree: ReturnType<typeof parseMdx>;
  let masked = false;
  try {
    tree = parseMdx(source);
  } catch {
    // Older markdown labels may contain literal MDX punctuation. Locate images on
    // a same-length copy; only a real image in the MDX tree gets rewritten.
    const forParsing = source
      .replace(/!\[(?:\\.|[^\\\]\n])*\]\(/g, label => label.replace(/[<>{}]/g, 'x'))
      .replace(
        /<ImageGallery\s+images\s*=\s*\{\s*\[(?:"(?:\\.|[^"\\])*"|[^"\]])*\]\s*\}\s*\/>/g,
        tag => tag.replace(/"(?:\\.|[^"\\])*"/g, literal => literal.replace(/[{}]/g, 'x')),
      );
    if (forParsing === source) return source;
    try {
      tree = parseMdx(forParsing);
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
    container: Nodes | typeof tree;
  }[] = [];
  function visit(node: Nodes, container: Nodes | typeof tree) {
    const from = node.position?.start.offset;
    const to = node.position?.end.offset;
    if (from === undefined || to === undefined) return;
    let photo = singlePhoto(node);
    if (masked && photo && node.type !== 'image') {
      photo = singlePhotoBlock(source.slice(from, to));
    }
    if (masked && node.type === 'image') {
      const paragraph = fromMarkdown(source.slice(from, to)).children[0];
      photo =
        paragraph?.type === 'paragraph' && paragraph.children.length === 1
          ? singlePhoto(paragraph.children[0])
          : null;
    }
    if (mode === 'markdown') {
      const photos =
        photo && node.type !== 'image'
          ? [photo]
          : node.type === 'mdxJsxFlowElement' && node.name === 'ImageGallery'
            ? literalGallery(source.slice(from, to))
            : null;
      if (photos) {
        edits.push({
          from,
          to,
          photos: [],
          container,
          text: photos.map(p => formatMarkdownImage(p.src, p.caption ?? p.alt ?? '')).join('\n\n'),
        });
        return;
      }
    } else if (photo) {
      if (
        'attributes' in node &&
        node.attributes.some(a => a.type === 'mdxJsxAttribute' && a.name === 'standalone')
      )
        return;
      const prev = edits.at(-1);
      if (
        mode === 'legacy' &&
        prev?.container === container &&
        !source.slice(prev.to, from).trim()
      ) {
        prev.to = to;
        prev.photos.push(photo);
      } else {
        edits.push({
          from,
          to,
          photos: [photo],
          container,
          text:
            node.type === 'image' || mode === 'edit'
              ? singlePhotoMarkup(photo, mode === 'edit')
              : source.slice(from, to),
        });
      }
      return;
    }
    if ('children' in node && !node.type.startsWith('mdx')) {
      const parent = node.type === 'paragraph' ? container : node;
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
