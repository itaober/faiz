'use client';

import { type Editor, type EditorEvents, isNodeEmpty } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { closeHistory } from '@tiptap/pm/history';
import { Selection } from '@tiptap/pm/state';
import type { EditorProps } from '@tiptap/pm/view';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { AnimatePresence } from 'motion/react';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';

import { TOOLBAR_CLEARANCE, useIOSKeyboard, writeIn } from '@/hooks/use-ios-keyboard';
import { useIsMobile } from '@/hooks/use-is-mobile';
import { isSaveShortcut } from '@/hooks/use-save-shortcut';
import { isIOS, isKeyboardHolder } from '@/lib/call-keyboard';
import { getLinkCardTarget } from '@/lib/link-card';
import { parsePostBlock } from '@/lib/mdx-block';
import { mdxImagesToMarkdown } from '@/lib/post-images';
import { cn } from '@/lib/utils';
import {
  buildAssetKey,
  type EditorImageScope,
  generateEditorImageId,
  getImageCaptionFromFilename,
  type StagedEditorImage,
} from '@/lib/utils/editor-image';
import {
  compressImage,
  IMAGE_FILE_ACCEPT,
  isSupportedImageFile,
  MAX_SOURCE_IMAGE_SIZE,
} from '@/lib/utils/image';

import type { EditViewMode } from './action-bar';
import { useSetMobileEditing } from './edit-session';
import { MobileFormatToolbar, SelectionBubble, selectToolbarState } from './tiptap/editor-toolbar';
import { EditorViewModeContext } from './tiptap/editor-view-mode';
import {
  groupAdjacentImages,
  ImageGallery,
  PostImage,
  PostImageGallery,
  registerGalleryStaging,
  registerImagePreview,
  releaseImagePreviews,
  SlashCommand,
  StagedImage,
} from './tiptap/extensions';
import { EditorLinkCard } from './tiptap/link-card-extension';
import { MdxBlock } from './tiptap/mdx-block-extension';

import { bindPostPhotoDrag, photoDropPosition } from './tiptap/post-photo-drag';

const PostMdxBlock = MdxBlock.extend({ parseMarkdown: parsePostBlock });
const MAX_IMAGES_PER_BATCH = 20;
// ProseMirror scrolls the caret clear of these edges; the pill floats over the bottom one.
const CARET_EDGES = { top: 5, right: 0, bottom: TOOLBAR_CLEARANCE, left: 0 };

function moveCaretToEnd({ state, view }: Editor) {
  view.dispatch(state.tr.setSelection(Selection.atEnd(state.doc)));
}

function selectImageBatch(files: File[], isPost: boolean) {
  const valid = files.filter(file => {
    if (!isSupportedImageFile(file)) {
      toast.error(`Unsupported format: ${file.name}`);
      return false;
    }
    if (file.size > MAX_SOURCE_IMAGE_SIZE) {
      toast.error(`File too large (max ${MAX_SOURCE_IMAGE_SIZE / 1024 / 1024}MB): ${file.name}`);
      return false;
    }
    return true;
  });
  if (!isPost && valid.length > MAX_IMAGES_PER_BATCH) {
    toast.error(`Up to ${MAX_IMAGES_PER_BATCH} images at a time; the rest were skipped`);
  }
  return isPost ? valid : valid.slice(0, MAX_IMAGES_PER_BATCH);
}

function imageStagingMessage(skipped: number) {
  if (!skipped) return 'Image ready · uploads on save';
  const noun = skipped === 1 ? 'image' : 'images';
  return `Skipped ${skipped} unreadable ${noun} · the others upload on save`;
}

interface ITiptapEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** Rich-text changes can be read on demand; the textarea still emits raw Markdown via onChange. */
  onDocumentChange?: (readMarkdown: () => string, hasContent: boolean) => void;
  placeholder?: string;
  uploadScope: EditorImageScope;
  uploadEntityId: string;
  className?: string;
  editorClassName?: string;
  minHeightClassName?: string;
  /** View mode, controlled by the ActionBar. preview = read-only, wysiwyg = editable. */
  mode?: EditViewMode;
  /** Whether staged images are inserted into the document (false for memos). */
  insertUploadedImages?: boolean;
  /** Increment to trigger the file picker from an external "attach image" control. */
  imageUploadRequestId?: number;
  /** Called with images staged in-memory; the parent uploads them on save. */
  onImagesStaged?: (images: StagedEditorImage[]) => void;
  editorFooter?: ReactNode;
  autoFocus?: boolean;
  readOnly?: boolean;
  onProcessingChange?: (busy: boolean) => void;
}

export default function TiptapEditor({
  value,
  onChange,
  onDocumentChange,
  placeholder = 'Write something…',
  uploadScope,
  uploadEntityId,
  className,
  editorClassName,
  minHeightClassName = 'min-h-72',
  insertUploadedImages = true,
  imageUploadRequestId = 0,
  onImagesStaged,
  editorFooter,
  mode = 'wysiwyg',
  autoFocus = false,
  readOnly = false,
  onProcessingChange,
}: ITiptapEditorProps) {
  const isPost = uploadScope === 'posts';
  const surfaceRef = useRef<HTMLDivElement>(null);
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const isMobile = useIsMobile();
  const setMobileEditing = useSetMobileEditing();
  useIOSKeyboard();
  const [isFocused, setIsFocused] = useState(false);
  const fileInputId = useId();
  const galleryInputId = useId();
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);
  const markdownRef = useRef<HTMLTextAreaElement>(null);
  const markdownAtEntry = useRef(value);
  const previousModeRef = useRef<EditViewMode>(mode);
  // Latest props read inside the editor's stable callbacks (onUpdate, paste…).
  // Kept as raw refs (not a useLatest hook) so the React Compiler still
  // recognises them as stable and can optimise the callbacks below.
  const onChangeRef = useRef(onChange);
  const insertRef = useRef(insertUploadedImages);
  const onImagesStagedRef = useRef(onImagesStaged);
  const previewKeysRef = useRef<string[]>([]);

  useEffect(() => {
    onChangeRef.current = onChange;
    insertRef.current = insertUploadedImages;
    onImagesStagedRef.current = onImagesStaged;
  });

  const openFilePicker = useCallback(() => {
    (document.getElementById(fileInputId) as HTMLInputElement | null)?.click();
  }, [fileInputId]);

  const openGalleryPicker = useCallback(() => {
    (document.getElementById(galleryInputId) as HTMLInputElement | null)?.click();
  }, [galleryInputId]);

  // Stage files in-memory (compress + register preview) and hand the refs to the
  // parent for upload-on-save. Does NOT touch the document — callers decide how
  // to place the result (single image, new gallery, or append to one).
  const processFiles = useCallback(
    async (batch: File[]): Promise<StagedEditorImage[]> => {
      const notification = toast.loading('Processing image…');

      const owner = editorRef.current;
      const staged: StagedEditorImage[] = [];
      let firstError: unknown;
      for (const [index, file] of batch.entries()) {
        if (batch.length > 1)
          toast.loading(`Processing image ${index + 1}/${batch.length}…`, { id: notification });
        try {
          const compressed = await compressImage(file);
          if (owner?.isDestroyed) break;
          const imageId = generateEditorImageId();
          const key = buildAssetKey({ entityId: uploadEntityId, imageId, scope: uploadScope });
          registerImagePreview(key, URL.createObjectURL(compressed.blob));
          previewKeysRef.current.push(key);
          staged.push({
            ...compressed,
            alt: getImageCaptionFromFilename(file.name),
            imageId,
            key,
            scope: uploadScope,
            uploadEntityId,
          });
        } catch (error) {
          firstError ??= error;
        }
        if (owner?.isDestroyed) break;
      }
      if (owner?.isDestroyed) {
        toast.dismiss(notification);
        return [];
      }
      if (!staged.length) {
        toast.error(firstError instanceof Error ? firstError.message : 'Failed to process image', {
          id: notification,
        });
        throw firstError;
      }
      onImagesStagedRef.current?.(staged);
      const skipped = batch.length - staged.length;
      toast.success(imageStagingMessage(skipped), { id: notification });
      return staged;
    },
    [uploadEntityId, uploadScope],
  );

  const insertFiles = useCallback(
    async (
      files: File[],
      position?: number,
      kind: 'photos' | 'gallery' | 'append' = 'photos',
      galleryPos?: () => number | undefined,
    ) => {
      const editor = editorRef.current;
      if (!editor || readOnly || (isPost && !editor.isEditable) || editor.isDestroyed) return;
      const batch = selectImageBatch(files, isPost);
      if (!batch.length) return;
      let pos = position ?? editor.state.selection.to;
      const mapPosition = ({ transaction, appendedTransactions }: EditorEvents['transaction']) => {
        for (const tr of [transaction, ...appendedTransactions]) pos = tr.mapping.map(pos);
      };
      editor.on('transaction', mapPosition);
      const place = async () => {
        if (editor.isDestroyed) return;
        const staged = await processFiles(batch);
        if (!staged.length || !insertRef.current || editor.isDestroyed) return;
        const images = staged.map(image => ({ src: image.key, alt: image.alt }));
        if (kind === 'append') {
          const anchor = galleryPos?.();
          const gallery = anchor === undefined ? null : editor.state.doc.nodeAt(anchor);
          if (anchor !== undefined && gallery?.type.name === 'imageGallery') {
            const current = gallery.attrs.images;
            editor.view.dispatch(
              closeHistory(editor.state.tr).setNodeMarkup(anchor, undefined, {
                images: [...current, ...images],
              }),
            );
            return current.length as number;
          }
          if (!isPost) return;
        }
        const asGallery = kind === 'gallery' || (!isPost && images.length > 1);
        const nodes = asGallery
          ? [{ type: 'imageGallery', attrs: { images } }]
          : images.map(attrs => ({ type: 'image', attrs }));
        const $pos = editor.state.doc.resolve(pos);
        const insertion =
          $pos.parent.isTextblock && !$pos.parent.content.size ? $pos.before() : pos;
        editor
          .chain()
          .command(({ tr }) => {
            closeHistory(tr);
            return true;
          })
          .insertContentAt(insertion, nodes, { updateSelection: false })
          .run();
      };
      if (++pending.current === 1) onProcessingChange?.(true);
      try {
        const operation = queue.current.then(place);
        queue.current = operation.then(
          () => undefined,
          () => undefined,
        );
        return await operation;
      } finally {
        editor.off('transaction', mapPosition);
        if (--pending.current === 0) onProcessingChange?.(false);
      }
    },
    [isPost, onProcessingChange, processFiles, readOnly],
  );

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true },
      }),
      Placeholder.configure({ placeholder }),
      isPost ? PostImage : StagedImage,
      isPost ? PostImageGallery : ImageGallery,
      EditorLinkCard,
      isPost ? PostMdxBlock : MdxBlock,
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      // ponytail: @tiptap/markdown registers every tokenizer on marked's global instance again
      // for each editor it creates, so copies pile up per mount (a cost, not a bug). Upgrade
      // path: once the app runs one marked major, pass `Markdown.configure({ marked: new Marked() })`.
      Markdown,
      SlashCommand.configure({
        onImage: () => openFilePicker(),
        // Galleries only apply where inline images are inserted (posts/pages),
        // not memos — omit the command there.
        onImageGallery: insertUploadedImages ? () => openGalleryPicker() : undefined,
      }),
    ],
    [isPost, placeholder, openFilePicker, openGalleryPicker, insertUploadedImages],
  );

  // The editor reads its content only when it is created; parsing it on every render would
  // cost a full MDX parse per keystroke.
  const [initialContent] = useState(() => (isPost ? value : mdxImagesToMarkdown(value)));

  const insertFilesRef = useRef(insertFiles);
  useLayoutEffect(() => {
    insertFilesRef.current = insertFiles;
  }, [insertFiles]);

  const editorProps = useMemo<EditorProps>(
    () => ({
      attributes: { class: 'tiptap focus:outline-none' },
      ...(isMobile && { scrollMargin: CARET_EDGES, scrollThreshold: CARET_EDGES }),
      handleKeyDown: (_view, event) => isSaveShortcut(event),
      handlePaste: (_view, event) => {
        const pasted = Array.from(event.clipboardData?.files ?? []);
        const files = isPost ? pasted : pasted.filter(isSupportedImageFile);
        if (files.length) {
          event.preventDefault();
          insertFilesRef.current(files).catch(() => undefined);
          return true;
        }
        // A bare supported URL becomes a card; a URL inside prose stays a plain link.
        const text = event.clipboardData?.getData('text/plain').trim() ?? '';
        const current = editorRef.current;
        if (
          current &&
          getLinkCardTarget(text) &&
          !current.isActive('codeBlock') &&
          !current.isActive('code')
        ) {
          event.preventDefault();
          current.chain().focus().insertLinkCard(text).run();
          return true;
        }
        return false;
      },
      handleDrop: (view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? []).filter(isSupportedImageFile);
        if (files.length) {
          event.preventDefault();
          const position = insertUploadedImages ? photoDropPosition(view, event) : undefined;
          if (position !== null) insertFilesRef.current(files, position).catch(() => undefined);
          return true;
        }
        return false;
      },
    }),
    [isPost, insertUploadedImages, isMobile],
  );

  const editor = useEditor({
    extensions,
    content: initialContent,
    contentType: 'markdown',
    editable: mode === 'wysiwyg' && !readOnly,
    immediatelyRender: false,
    editorProps,
    onCreate: ({ editor: instance }) => {
      // Merge the consecutive images loaded from stored markdown into gallery
      // nodes before the editor first renders, so individual images never paint
      // and then collapse (no flash, no redundant node-view churn).
      if (insertUploadedImages && !isPost) {
        groupAdjacentImages(instance);
      }
    },
    onUpdate: ({ editor: instance, transaction, appendedTransactions }) => {
      if (!onDocumentChange) return onChangeRef.current(instance.getMarkdown());
      if (transaction.docChanged || appendedTransactions.some(tr => tr.docChanged)) {
        onDocumentChange(
          instance.getMarkdown,
          !isNodeEmpty(instance.state.doc, { ignoreWhitespace: true }),
        );
      }
    },
    onFocus: () => setIsFocused(true),
    onBlur: () => setIsFocused(false),
  });
  const toolbar = useEditorState({ editor, selector: selectToolbarState });
  const surfaceReady = Boolean(toolbar);

  useEffect(() => {
    editorRef.current = editor;
    const active = document.activeElement;
    const holdsKeyboard = isKeyboardHolder(active);
    // The button that opened this editor may still have the focus; a field someone types in keeps it.
    const isTaken = !holdsKeyboard && active?.matches('input, textarea, [contenteditable="true"]');
    if (
      autoFocus &&
      surfaceReady &&
      editor?.isEditable &&
      surfaceRef.current?.contains(editor.view.dom) &&
      !isTaken
    ) {
      moveCaretToEnd(editor);
      if (holdsKeyboard) writeIn(editor.view.dom);
      else editor.view.focus();
    }
  }, [editor, autoFocus, surfaceReady]);

  // Previews outlive a save on purpose (swapping to the public URL would flash), so they go with the editor.
  useEffect(() => {
    const previewKeys = previewKeysRef.current;
    return () => releaseImagePreviews(previewKeys);
  }, []);

  // Keep the gallery node's "add images" wired to the latest staging closure.
  useEffect(() => {
    if (editor) {
      registerGalleryStaging(editor, (files, getPos) =>
        insertFiles(files, getPos(), 'append', getPos),
      );
    }
  }, [editor, insertFiles]);

  const insertDroppedFiles = useEffectEvent((files: File[], pos: number) =>
    insertFiles(files, pos),
  );
  useEffect(() => {
    if (surfaceReady && isPost && editor && mode === 'wysiwyg' && surfaceRef.current && !readOnly) {
      return bindPostPhotoDrag(editor, surfaceRef.current, insertDroppedFiles);
    }
  }, [editor, isPost, mode, readOnly, surfaceReady]);

  // External "attach image" trigger.
  useEffect(() => {
    if (imageUploadRequestId > 0) {
      openFilePicker();
    }
  }, [imageUploadRequestId, openFilePicker]);

  // While the formatting pill is up on mobile, tell the dock to yield its slot so
  // the two pills cross-fade in place instead of overlapping. A selected card
  // keeps the pill up even without a caret, since its tools live there.
  const showMobileToolbar =
    isMobile && !readOnly && mode === 'wysiwyg' && (isFocused || Boolean(toolbar?.card));
  useEffect(() => {
    setMobileEditing(showMobileToolbar);
    return () => setMobileEditing(false);
  }, [showMobileToolbar, setMobileEditing]);

  // Auto-grow the markdown textarea to fit its content.
  // biome-ignore lint/correctness/useExhaustiveDependencies: value is the trigger — new content means a new scrollHeight to measure
  useEffect(() => {
    const textarea = markdownRef.current;
    if (mode === 'markdown' && textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = `${textarea.scrollHeight}px`;
    }
  }, [mode, value]);

  const syncMarkdown = useEffectEvent((instance: Editor, previous: EditViewMode) => {
    if (mode === 'markdown') {
      markdownAtEntry.current = value;
      return;
    }
    if (previous !== 'markdown' || (onDocumentChange && value === markdownAtEntry.current)) {
      return;
    }
    instance.commands.setContent(isPost ? value : mdxImagesToMarkdown(value), {
      contentType: 'markdown',
      emitUpdate: !onDocumentChange,
    });
    if (insertUploadedImages && !isPost) groupAdjacentImages(instance);
  });

  useEffect(() => {
    if (!editor) {
      return;
    }
    const previousMode = previousModeRef.current;
    previousModeRef.current = mode;
    if (previousMode !== mode) syncMarkdown(editor, previousMode);
    if (mode === 'markdown') {
      editor.setEditable(false, false);
      return;
    }
    editor.setEditable(mode === 'wysiwyg' && !readOnly);
    // Entering edit puts the caret in the doc so the user can type immediately.
    // Use 'end' only for fresh drafts (autoFocus); otherwise keep the position
    // (no scroll jump on long documents).
    if (mode === 'wysiwyg' && previousMode !== 'wysiwyg') {
      if (isIOS()) {
        if (autoFocus) moveCaretToEnd(editor);
        writeIn(editor.view.dom);
      } else {
        editor.commands.focus(autoFocus ? 'end' : undefined);
      }
    }
  }, [editor, mode, autoFocus, readOnly]);

  if (!editor || !toolbar) {
    return <div className={cn('text-muted-foreground/60 text-sm', minHeightClassName)} />;
  }

  return (
    <div className={cn('relative', className)} inert={mode === 'wysiwyg' && readOnly}>
      {mode === 'markdown' ? (
        <textarea
          ref={markdownRef}
          readOnly={readOnly}
          value={value}
          onChange={event => onChange(event.target.value)}
          placeholder={placeholder}
          spellCheck={false}
          className={cn(
            'placeholder:text-muted-foreground/70 w-full resize-none overflow-hidden bg-transparent font-mono text-sm leading-relaxed outline-none',
            minHeightClassName,
          )}
        />
      ) : (
        <>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: click-below-content is a pointer affordance for reaching the caret; the contenteditable inside owns keyboard input */}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: same — keyboard users are already inside the editable region */}
          <div
            ref={surfaceRef}
            data-post-photos={isPost ? '' : undefined}
            className={cn('prose max-w-none', editorClassName, minHeightClassName)}
            onClick={event => {
              // Only the empty area below the content jumps the caret to the end.
              // Clicks on content (or a caption input in a node view) must not, or
              // they'd steal focus and scroll the page to the bottom.
              if (event.target !== event.currentTarget) {
                return;
              }
              if (mode === 'wysiwyg' && !editor.isFocused) {
                moveCaretToEnd(editor);
                writeIn(editor.view.dom);
              }
            }}
          >
            <EditorViewModeContext.Provider value={mode}>
              <EditorContent editor={editor} />
            </EditorViewModeContext.Provider>
          </div>
          {!readOnly && <SelectionBubble editor={editor} state={toolbar} enabled={!isMobile} />}
          <AnimatePresence>
            {showMobileToolbar ? (
              <MobileFormatToolbar
                key="format-pill"
                editor={editor}
                state={toolbar}
                onImage={openFilePicker}
              />
            ) : null}
          </AnimatePresence>
        </>
      )}

      {editorFooter}

      <input
        id={fileInputId}
        type="file"
        accept={IMAGE_FILE_ACCEPT}
        multiple
        className="hidden"
        aria-label="Upload image"
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length) {
            insertFiles(files).catch(() => undefined);
          }
        }}
      />

      <input
        id={galleryInputId}
        type="file"
        accept={IMAGE_FILE_ACCEPT}
        multiple
        className="hidden"
        aria-label="Upload gallery images"
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length) {
            insertFiles(files, undefined, 'gallery').catch(() => undefined);
          }
        }}
      />
    </div>
  );
}

export type { ITiptapEditorProps };
