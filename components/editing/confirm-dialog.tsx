'use client';

import { useEffect, useId, useRef } from 'react';

import Overlay from '@/components/overlay';

const STRAY_TAP_MS = 450;

interface IConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  isLoading?: boolean;
  onConfirm: () => void;
}

/** Confirm for a destructive action: the sign-in sheet's look on desktop, a bottom sheet on a phone. */
export default function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  isLoading = false,
  onConfirm,
}: IConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const openedAt = useRef(0);
  const descriptionId = useId();

  // Focus starts on Cancel, the safe default when Enter is pressed by habit. Deferred like the
  // other overlays' initial focus, so it lands once the overlay's focus scope has mounted.
  useEffect(() => {
    if (!open) {
      return;
    }
    openedAt.current = performance.now();
    const id = window.setTimeout(() => cancelRef.current?.focus(), 30);
    return () => window.clearTimeout(id);
  }, [open]);

  // Escape and the backdrop cancel too, but not while the delete is in flight.
  const cancel = () => {
    if (!isLoading) {
      onOpenChange(false);
    }
  };

  return (
    <Overlay
      open={open}
      onClose={cancel}
      ariaLabel={title}
      ariaDescribedBy={description ? descriptionId : undefined}
      returnFocus
      className="fz-sheet-overlay fz-confirm-overlay"
    >
      <div className="fz-sheet fz-confirm">
        <h3>{title}</h3>
        {description && <p id={descriptionId}>{description}</p>}
        <div className="fz-confirm-actions">
          <button
            ref={cancelRef}
            type="button"
            className="fz-btn fz-btn-ghost"
            onClick={cancel}
            disabled={isLoading}
          >
            Cancel
          </button>
          <button
            type="button"
            className="fz-btn fz-btn-danger"
            onClick={event => {
              // On a phone this comes up under the finger, where the second tap of a double tap lands.
              // A key press has no detail.
              const isTap = event.detail > 0;
              if (isTap && performance.now() - openedAt.current < STRAY_TAP_MS) return;
              onConfirm();
            }}
            disabled={isLoading}
          >
            {isLoading ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
