'use client';

import { usePathname } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';

import { useEditSession } from '@/hooks/use-edit-session';

import { EditModeContext } from './edit-mode-context';

const EDIT_MODE_STORAGE_KEY = 'FAIZ_EDIT_MODE';

export function EditModeProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [storedEditMode, setStoredEditMode] = useState(false);
  const [isEditModeLoaded, setIsEditModeLoaded] = useState(false);
  const isEditMode = storedEditMode || pathname === '/posts/new';
  const { isSignedIn, isSessionLoaded, signIn, signOut, markSignedOut } =
    useEditSession(isEditMode);

  useEffect(() => {
    const stored = localStorage.getItem(EDIT_MODE_STORAGE_KEY);
    setStoredEditMode(stored === 'true');
    setIsEditModeLoaded(true);

    const handleStorage = (event: StorageEvent) => {
      if (event.key === EDIT_MODE_STORAGE_KEY) {
        setStoredEditMode(event.newValue === 'true');
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const setEditMode = useCallback((value: boolean) => {
    localStorage.setItem(EDIT_MODE_STORAGE_KEY, String(value));
    setStoredEditMode(value);
  }, []);

  const toggleEditMode = useCallback(() => {
    setStoredEditMode(prev => {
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
