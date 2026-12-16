import { createContext } from 'react';
import type { EditViewMode } from '../action-bar';

export const EditorViewModeContext = createContext<EditViewMode>('preview');
