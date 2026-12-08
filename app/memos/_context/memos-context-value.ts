'use client';

import { createContext, useContext } from 'react';

export interface IMemosContext {
  /** The single open memo editor: `'compose'` for a new memo, or a memo id. */
  editingId: string | null;
  setEditingId: (id: string | null) => void;
}

export const MemosContext = createContext<IMemosContext>({
  editingId: null,
  setEditingId: () => {},
});

export const useMemosContext = () => useContext(MemosContext);
