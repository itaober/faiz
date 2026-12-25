'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { useEditMode } from '@/components/edit-mode-context';
import { useConsecutiveClicks } from '@/hooks/use-consecutive-clicks';
import { useMounted } from '@/hooks/use-mounted';
import { callKeyboard } from '@/lib/call-keyboard';
import { formatTime } from '@/lib/dayjs';

import { useMemosContext } from '../_context/memos-context-value';
import { loadMemoEditorSurface, memoEditorPreloader } from './memo-editor-loader';

const PageEditBar = dynamic(() => import('@/components/editing/page-edit-bar'), { ssr: false });
const MemoEditorSurface = dynamic(loadMemoEditorSurface, { ssr: false });

const COMPOSE_ID = 'compose';

export default function MemosTitle() {
  const { isEditMode, toggleEditMode } = useEditMode();
  const { editingId, setEditingId } = useMemosContext();
  const mounted = useMounted();
  const [draftCreatedTime, setDraftCreatedTime] = useState('');
  const preloadEditor = useCallback(() => {
    memoEditorPreloader.preload().catch(() => undefined);
  }, []);
  const openComposer = useCallback(() => {
    callKeyboard();
    setDraftCreatedTime(formatTime());
    memoEditorPreloader
      .openAfterPreload(() => setEditingId(COMPOSE_ID))
      .catch(() => toast.error('Failed to open editor'));
  }, [setEditingId]);

  const handleClick = useConsecutiveClicks({ threshold: 5, onTrigger: toggleEditMode });

  const canEdit = mounted && isEditMode;
  const isComposing = canEdit && editingId === COMPOSE_ID;

  useEffect(() => {
    if (canEdit) {
      preloadEditor();
    }
  }, [canEdit, preloadEditor]);

  return (
    <>
      <div className="mb-8">
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: hidden owner-only gesture (consecutive clicks open the composer); exposing it to the keyboard would put it in every reader's tab order */}
        <h1
          className="cursor-default text-3xl leading-tight font-bold tracking-[-0.01em] select-none md:text-4xl md:leading-10"
          onClick={handleClick}
        >
          Memos
        </h1>
      </div>

      {isComposing && (
        <div className="mb-8">
          <header className="flex items-center gap-2 md:gap-4">
            <div className="border-accent size-3 rounded-full border" />
            <time
              dateTime={draftCreatedTime}
              className="text-muted-foreground font-sans text-sm font-medium"
            >
              {draftCreatedTime.slice(0, 16)} · now
            </time>
          </header>
          <div className="flex w-full gap-2 md:gap-4">
            <div className="flex h-auto w-3 shrink-0 justify-center">
              <div className="border-border h-full border-l" />
            </div>
            <div className="min-w-0 flex-1">
              <MemoEditorSurface onCancel={() => setEditingId(null)} />
            </div>
          </div>
        </div>
      )}

      {canEdit && editingId === null && (
        <PageEditBar context="Memos" addLabel="New memo" onAdd={openComposer} />
      )}
    </>
  );
}
