import type { Editor } from '@tiptap/core';

type AppendFiles = (files: File[], getPos: () => number | undefined) => Promise<number | undefined>;

const registry = new WeakMap<Editor, AppendFiles>();
export const registerGalleryStaging = (editor: Editor, appendFiles: AppendFiles) => {
  registry.set(editor, appendFiles);
};
export const getGalleryStaging = (editor: Editor) => registry.get(editor);
