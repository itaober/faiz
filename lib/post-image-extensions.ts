import type { NodeConfig } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';

import { separateInListItem } from './mdx-block.ts';
import { galleryMarkup, readPhotoList, singlePhotoMarkup } from './post-images.ts';

export const postImageConfig = {
  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      // EditorContent clears its React node views before detaching the DOM. An
      // inert fallback keeps that transient view from fetching an unuploaded key.
      new Plugin({
        props: {
          nodeViews: {
            image: (_node, view) => ({ dom: view.dom.ownerDocument.createElement('span') }),
          },
        },
      }),
    ];
  },
  addAttributes() {
    return {
      ...this.parent?.(),
      caption: {
        default: null,
        parseHTML: el => el.getAttribute('data-caption'),
        renderHTML: attrs => (attrs.caption == null ? {} : { 'data-caption': attrs.caption }),
      },
    };
  },
  renderMarkdown: (node, _helpers, context) =>
    separateInListItem(
      singlePhotoMarkup({
        src: String(node.attrs?.src ?? ''),
        alt: String(node.attrs?.alt ?? ''),
        caption: node.attrs?.caption ?? undefined,
      }),
      context,
    ),
} satisfies Partial<NodeConfig>;

export const postGalleryConfig = {
  renderMarkdown: (node, _helpers, context) =>
    separateInListItem(galleryMarkup(readPhotoList(node.attrs?.images) ?? []), context),
} satisfies Partial<NodeConfig>;
