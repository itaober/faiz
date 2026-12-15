import type { Editor } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import { dropPoint } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';

export function photoDropPosition(view: EditorView, event: DragEvent) {
  const { doc, schema } = view.state;
  const body = view.dom.getBoundingClientRect();
  const hit = view.posAtCoords({
    left: Math.max(body.left + 1, Math.min(event.clientX, body.right - 1)),
    top: event.clientY,
  });
  if (!hit) return event.clientY < body.top ? 0 : doc.content.size;
  return dropPoint(doc, hit.pos, new Slice(Fragment.from(schema.nodes.image.create()), 0, 0));
}

export function bindPostPhotoDrag(
  editor: Editor,
  surface: HTMLElement,
  insertFiles: (files: File[], position: number) => Promise<unknown>,
) {
  const { view } = editor;
  const external = (event: DragEvent) => {
    if (
      !editor.isEditable ||
      !event.dataTransfer?.types.includes('Files') ||
      !(event.target instanceof Element)
    )
      return;
    const inside = surface.contains(event.target);
    if (
      document.querySelector('[aria-modal="true"], dialog[open]') ||
      (!inside &&
        (event.target.closest(
          'a,button,input,textarea,select,nav,header,[role="dialog"],[contenteditable]',
        ) ||
          !event.target.matches('html,body,main,article,section,div')))
    )
      return;
    event.preventDefault();
    if (event.type !== 'drop') {
      event.dataTransfer.dropEffect = 'copy';
      return;
    }
    // The drop cursor clears on drop. preventDefault already skips ProseMirror insertion.
    const pos = photoDropPosition(view, event);
    if (pos !== null) insertFiles(Array.from(event.dataTransfer.files), pos).catch(() => undefined);
  };
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  window.addEventListener('dragover', external, options);
  window.addEventListener('drop', external, options);
  let unbindPointer: (() => void) | undefined;
  void import('./post-photo-pointer').then(({ bindPhotoPointer }) => {
    if (!controller.signal.aborted) unbindPointer = bindPhotoPointer(editor, surface);
  });
  return () => {
    controller.abort();
    unbindPointer?.();
  };
}
