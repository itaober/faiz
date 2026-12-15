'use client';

import type { NodeViewProps } from '@tiptap/react';
import { NodeViewWrapper } from '@tiptap/react';
import { PlusIcon, XIcon } from 'lucide-react';
import { useContext, useId, useLayoutEffect, useRef, useState } from 'react';

import ImageGallery from '@/components/image-gallery';
import { cn } from '@/lib/utils';
import { type MdxImageGalleryItem, photoKeys, photoLabels } from '@/lib/utils/editor-image';
import { IMAGE_FILE_ACCEPT } from '@/lib/utils/image';

import { EditorViewModeContext } from './editor-view-mode';
import { galleryIndex, markGalleryChange } from './gallery-selection';
import { getGalleryStaging } from './gallery-staging-store';
import { parseGalleryImages } from './image-gallery-extension';
import { resolveEditorImageSrc, resolveEditorThumbnailSrc } from './image-preview-store';
import { PhotoCaptionInput } from './photo-caption-input';

/**
 * Editor view for the `imageGallery` node — a "large image + filmstrip" layout
 * with editing affordances (switch main, caption, add, remove, reorder).
 * Read-only (preview mode) renders the published strip itself, so preview
 * matches the read view exactly.
 */
export function ImageGalleryNodeView({
  node,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
}: NodeViewProps) {
  const images = parseGalleryImages(node.attrs.images);
  const count = images.length;

  const mode = useContext(EditorViewModeContext);
  const [selection, setSelection] = useState(() => ({ node, index: galleryIndex(node) }));
  const fileInputId = useId();
  const dragIndexRef = useRef<number | null>(null);

  const safeIndex = galleryIndex(node, selection);
  if (node !== selection.node) setSelection({ node, index: safeIndex });
  useLayoutEffect(() => {
    // Undo restores the previous immutable node and its last displayed photo.
    markGalleryChange(node, { selected: safeIndex });
  }, [node, safeIndex]);

  const showImage = (index: number) => {
    const pos = getPos();
    const live = pos === undefined ? null : editor.state.doc.nodeAt(pos);
    if (live?.type === node.type) setSelection({ node: live, index });
  };

  if (count === 0) {
    return null;
  }

  if (mode === 'preview') {
    return (
      <NodeViewWrapper className="my-4">
        <ImageGallery
          items={images.map(image => ({
            src: resolveEditorImageSrc(image.src),
            ...photoLabels(image.alt, image.caption),
          }))}
          layout="post"
        />
      </NodeViewWrapper>
    );
  }

  const keys = photoKeys(images);
  const pos = getPos();
  const nativeReorder =
    node.type.spec.draggable || (pos !== undefined && editor.state.doc.resolve(pos).depth > 0);
  const selected = images[safeIndex];
  const caption = selected.caption ?? selected.alt ?? '';

  const setImages = (next: MdxImageGalleryItem[]) => updateAttributes({ images: next });

  const captionAttribute =
    'caption' in (editor.schema.nodes.image.spec.attrs ?? {}) || selected.caption != null
      ? 'caption'
      : 'alt';
  const updateCaption = (value: string) =>
    setImages(
      images.map((image, index) =>
        index === safeIndex ? { ...image, [captionAttribute]: value } : image,
      ),
    );

  const collapseToImage = (image: MdxImageGalleryItem) => {
    const pos = getPos();
    if (typeof pos !== 'number') {
      return;
    }
    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: pos, to: pos + node.nodeSize },
        { type: 'image', attrs: { ...image, alt: image.alt ?? '' } },
      )
      .run();
  };

  const removeImage = (index: number) => {
    const next = images.filter((_, current) => current !== index);
    if (next.length === 0) {
      deleteNode();
      return;
    }
    // A single image is no longer a gallery — fall back to a plain image node.
    if (next.length === 1) {
      collapseToImage(next[0]);
      return;
    }
    setImages(next);
    showImage(Math.min(safeIndex > index ? safeIndex - 1 : safeIndex, next.length - 1));
  };

  const reorder = (from: number, to: number) => {
    if (from === to) {
      return;
    }
    const next = [...images];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setImages(next);
    showImage(to);
  };

  const addFiles = async (files: File[]) => {
    const firstAdded = await getGalleryStaging(editor)?.(files, getPos);
    if (firstAdded !== undefined) showImage(firstAdded);
  };

  return (
    <NodeViewWrapper className="fz-gallery not-prose my-4 flex flex-col items-center">
      <div
        data-photo-frame
        className="relative aspect-square w-full max-w-xl overflow-hidden rounded-md bg-[var(--fz-image-frame)] md:rounded-lg"
      >
        {/* biome-ignore lint/performance/noImgElement: editor node view; src may be a local blob: URL */}
        <img
          src={resolveEditorImageSrc(selected.src)}
          alt={photoLabels(selected.alt, selected.caption).alt}
          draggable={false}
          className="absolute inset-0 h-full w-full object-contain"
        />
      </div>

      <div className="relative mt-2 min-h-5 w-full max-w-xl">
        <PhotoCaptionInput
          key={keys[safeIndex]}
          className="text-muted-foreground focus:text-foreground placeholder:text-muted-foreground/55 w-full truncate border-none bg-transparent px-10 text-center text-sm outline-none"
          value={caption}
          onCommit={updateCaption}
        />
        <span className="text-muted-foreground/70 pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 font-mono text-xs">
          {safeIndex + 1}/{count}
        </span>
      </div>

      <div className="mt-1 flex w-full max-w-xl gap-2 overflow-x-auto p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {images.map((image, index) => (
          // biome-ignore lint/a11y/noStaticElementInteractions: drag-to-reorder is inherently pointer-only; the button inside handles selection
          <div
            key={keys[index]}
            data-gallery-interactive
            data-photo-thumb={index}
            draggable={nativeReorder}
            onDragStart={event => {
              if (!nativeReorder) return;
              dragIndexRef.current = index;
              event.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => {
              dragIndexRef.current = null;
            }}
            onDragOver={event => {
              if (dragIndexRef.current !== null) {
                event.preventDefault();
              }
            }}
            onDrop={event => {
              const from = dragIndexRef.current;
              dragIndexRef.current = null;
              if (from !== null) {
                event.preventDefault();
                reorder(from, index);
              }
            }}
            className="relative shrink-0"
          >
            <button
              type="button"
              onMouseDown={event => event.stopPropagation()}
              onClick={() => showImage(index)}
              className={cn(
                'focus-ring relative block size-12 overflow-hidden rounded-md bg-[var(--fz-image-frame)] transition md:size-14',
                index === safeIndex ? 'opacity-100' : 'opacity-50 hover:opacity-90',
              )}
              aria-label={`Show image ${index + 1}`}
              aria-current={index === safeIndex ? 'true' : undefined}
            >
              {/* biome-ignore lint/performance/noImgElement: editor thumbnail; src may be a local blob: URL */}
              <img
                src={resolveEditorThumbnailSrc(image.src)}
                alt=""
                draggable={false}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-contain"
              />
            </button>
            <button
              type="button"
              onMouseDown={event => event.stopPropagation()}
              onClick={() => removeImage(index)}
              className="bg-overlay-control text-overlay-control-foreground hover:bg-overlay-control-hover focus-ring absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full backdrop-blur transition"
              aria-label={`Remove image ${index + 1}`}
            >
              <XIcon className="size-3" />
            </button>
          </div>
        ))}

        <button
          type="button"
          data-gallery-interactive
          onMouseDown={event => event.stopPropagation()}
          onClick={() => document.getElementById(fileInputId)?.click()}
          className="border-border text-muted-foreground/70 hover:text-foreground hover:border-foreground/40 focus-ring flex size-12 shrink-0 items-center justify-center rounded-md border border-dashed transition md:size-14"
          aria-label="Add images to gallery"
        >
          <PlusIcon className="size-4.5" />
        </button>
        <input
          id={fileInputId}
          type="file"
          accept={IMAGE_FILE_ACCEPT}
          multiple
          className="hidden"
          aria-label="Add images to gallery"
          onChange={event => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            addFiles(files).catch(() => undefined);
          }}
        />
      </div>
    </NodeViewWrapper>
  );
}
