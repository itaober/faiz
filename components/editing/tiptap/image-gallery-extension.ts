import { mergeAttributes, Node } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';

import { postGalleryConfig } from '@/lib/post-image-extensions';
import { readPhotoList } from '@/lib/post-images';
import { formatMarkdownGallery, type MdxImageGalleryItem } from '@/lib/utils/editor-image';

import { ImageGalleryNodeView } from './image-gallery-node-view';

export const parseGalleryImages = (value: unknown): MdxImageGalleryItem[] => {
  if (typeof value === 'string') {
    try {
      return parseGalleryImages(JSON.parse(value));
    } catch {
      return [];
    }
  }
  return readPhotoList(value) ?? [];
};

export const ImageGallery = Node.create({
  name: 'imageGallery',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      images: {
        default: [] as MdxImageGalleryItem[],
        parseHTML: element => parseGalleryImages(element.getAttribute('data-images')),
        renderHTML: attributes => ({
          'data-images': JSON.stringify(parseGalleryImages(attributes.images)),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-image-gallery]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-image-gallery': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageGalleryNodeView, {
      // Let interactive controls (caption input, thumbnail buttons) own their
      // pointer/keyboard events so ProseMirror doesn't select the atom or steal
      // focus.
      stopEvent: ({ event }) =>
        event.target instanceof HTMLElement &&
        event.target.closest('[data-gallery-interactive]') != null,
    });
  },

  renderMarkdown(node) {
    return formatMarkdownGallery(parseGalleryImages(node.attrs?.images));
  },
});

export const PostImageGallery = ImageGallery.extend({ ...postGalleryConfig, draggable: false });
