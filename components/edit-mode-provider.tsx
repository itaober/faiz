'use client';

import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';

import { useEditSession } from '@/hooks/use-edit-session';

import { EditModeContext } from './edit-mode-context';

const EDIT_MODE_STORAGE_KEY = 'FAIZ_EDIT_MODE';

export function EditModeProvider({ children }: { children: ReactNode }) {
  const { isSignedIn, isSessionLoaded, signIn, signOut, markSignedOut } = useEditSession();
  const [isEditMode, setIsEditMode] = useState(false);
  const [isEditModeLoaded, setIsEditModeLoaded] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem(EDIT_MODE_STORAGE_KEY);
    setIsEditMode(stored === 'true');
    setIsEditModeLoaded(true);

    const handleStorage = (event: StorageEvent) => {
      if (event.key === EDIT_MODE_STORAGE_KEY) {
        setIsEditMode(event.newValue === 'true');
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const setEditMode = useCallback((value: boolean) => {
    localStorage.setItem(EDIT_MODE_STORAGE_KEY, String(value));
    setIsEditMode(value);
  }, []);

  const toggleEditMode = useCallback(() => {
    setIsEditMode(prev => {
      const next = !prev;
      localStorage.setItem(EDIT_MODE_STORAGE_KEY, String(next));
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      isEditMode,
      isEditModeLoaded,
      toggleEditMode,
      setEditMode,
      isSignedIn,
      isSessionLoaded,
      signIn,
      signOut,
      markSignedOut,
    }),
    [
      isEditMode,
      isEditModeLoaded,
      isSessionLoaded,
      isSignedIn,
      markSignedOut,
      setEditMode,
      signIn,
      signOut,
      toggleEditMode,
    ],
  );

  return <EditModeContext.Provider value={value}>{children}</EditModeContext.Provider>;
}
