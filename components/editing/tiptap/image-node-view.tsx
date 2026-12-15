'use client';

import type { NodeViewProps } from '@tiptap/react';
import { NodeViewWrapper } from '@tiptap/react';
import { useContext } from 'react';
import { photoLabels } from '@/lib/utils/editor-image';
import { EditorViewModeContext } from './editor-view-mode';
import { resolveEditorImageSrc } from './image-preview-store';
import { PhotoCaptionInput } from './photo-caption-input';

export function ImageNodeView({ node, updateAttributes }: NodeViewProps) {
  const src = typeof node.attrs.src === 'string' ? node.attrs.src : '';
  const alt = typeof node.attrs.alt === 'string' ? node.attrs.alt : '';
  const label = node.attrs.caption ?? alt;
  const displayed = photoLabels(alt, node.attrs.caption);
  const mode = useContext(EditorViewModeContext);

  return (
    <NodeViewWrapper as="figure" className="fz-editor-figure">
      <span data-photo-frame className="relative block max-w-full">
        {/* biome-ignore lint/performance/noImgElement: editor node view; src may be a local blob: URL */}
        <img src={resolveEditorImageSrc(src)} alt={displayed.alt} draggable={false} />
      </span>
      {mode === 'wysiwyg' && (
        <PhotoCaptionInput
          key={src}
          className="fz-editor-figcaption"
          value={label}
          onCommit={value =>
            updateAttributes({ ['caption' in node.attrs ? 'caption' : 'alt']: value })
          }
        />
      )}
      {mode === 'preview' && displayed.caption && (
        <figcaption className="fz-editor-figcaption">{displayed.caption}</figcaption>
      )}
    </NodeViewWrapper>
  );
}
