import { useEffectEvent, useLayoutEffect } from 'react';

export function isSaveShortcut(event: KeyboardEvent) {
  return !event.isComposing && (event.metaKey || event.ctrlKey) && event.key === 'Enter';
}

export function useSaveShortcut(enabled: boolean, onSave: () => void) {
  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (enabled && isSaveShortcut(event)) {
      event.preventDefault();
      onSave();
    }
  });

  useLayoutEffect(() => {
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, []);
}
