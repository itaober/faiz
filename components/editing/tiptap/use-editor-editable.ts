import type { Editor } from '@tiptap/core';
import { useCallback, useSyncExternalStore } from 'react';

// setEditable emits an update without dispatching a document transaction.
export const useEditorEditable = (editor: Editor) => {
  const subscribe = useCallback(
    (changed: () => void) => {
      editor.on('update', changed);
      return () => {
        editor.off('update', changed);
      };
    },
    [editor],
  );
  return useSyncExternalStore(
    subscribe,
    () => editor.isEditable,
    () => false,
  );
};
