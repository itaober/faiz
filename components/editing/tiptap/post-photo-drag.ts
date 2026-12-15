import type { Editor } from '@tiptap/core';

export function bindPostPhotoDrag(
  editor: Editor,
  surface: HTMLElement,
  insertFiles: (files: File[], position: number) => Promise<unknown>,
) {
  const { view } = editor;
  const dom = view.dom;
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
    const body = dom.getBoundingClientRect();
    const pos =
      view.posAtCoords({
        left: Math.max(body.left + 1, Math.min(event.clientX, body.right - 1)),
        top: event.clientY,
      })?.pos ?? (event.clientY < body.top ? 0 : view.state.doc.content.size);
    insertFiles(Array.from(event.dataTransfer.files), pos).catch(() => undefined);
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
