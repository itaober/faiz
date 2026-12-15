'use client';

import type { NodeViewProps } from '@tiptap/react';
import { NodeViewWrapper } from '@tiptap/react';
import { useEffect, useState } from 'react';
import { photoLabels } from '@/lib/utils/editor-image';
import { resolveEditorImageSrc } from './image-preview-store';
import { useEditorEditable } from './use-editor-editable';

export function ImageNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const src = typeof node.attrs.src === 'string' ? node.attrs.src : '';
  const alt = typeof node.attrs.alt === 'string' ? node.attrs.alt : '';
  const label = node.attrs.caption ?? alt;
  const displayed = photoLabels(alt, node.attrs.caption);
  const editable = useEditorEditable(editor);

  // Decouple the input from the node attr so per-keystroke updates don't reset
  // the caret; resync when the attr changes externally (undo, mode switch).
  const [caption, setCaption] = useState(label);
  useEffect(() => {
    setCaption(label);
  }, [label]);

  return (
    <NodeViewWrapper as="figure" className="fz-editor-figure">
      <span data-photo-frame className="relative block max-w-full">
        {/* biome-ignore lint/performance/noImgElement: editor node view; src may be a local blob: URL */}
        <img src={resolveEditorImageSrc(src)} alt={displayed.alt} draggable={false} />
      </span>
      {editable && (
        <input
          className="fz-editor-figcaption"
          value={caption}
          placeholder="Add a caption…"
          aria-label="Image caption"
          onMouseDown={event => event.stopPropagation()}
          onChange={event => {
            setCaption(event.target.value);
            updateAttributes({
              ['caption' in node.attrs ? 'caption' : 'alt']: event.target.value,
            });
          }}
        />
      )}
      {!editable && displayed.caption && (
        <figcaption className="fz-editor-figcaption">{displayed.caption}</figcaption>
      )}
    </NodeViewWrapper>
  );
}
