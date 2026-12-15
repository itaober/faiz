'use client';

import { useLayoutEffect, useRef } from 'react';

interface PhotoCaptionInputProps {
  className: string;
  value: string;
  onCommit: (value: string) => void;
}

export function PhotoCaptionInput({
  className,
  value,
  onCommit,
}: Readonly<PhotoCaptionInputProps>) {
  const input = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const committed = useRef(value);

  // NodeView props arrive after the input event. Let the IME own the marked text until it commits.
  useLayoutEffect(() => {
    committed.current = value;
    if (!composing.current && input.current && input.current.value !== value) {
      input.current.value = value;
    }
  }, [value]);

  const commit = (text: string) => {
    if (text === committed.current) return;
    committed.current = text;
    onCommit(text);
  };

  return (
    <input
      ref={input}
      data-gallery-interactive
      className={className}
      defaultValue={value}
      placeholder="Add a caption…"
      aria-label="Image caption"
      onMouseDown={event => event.stopPropagation()}
      onKeyDown={event => {
        if (composing.current || event.nativeEvent.isComposing) event.stopPropagation();
      }}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={event => {
        composing.current = false;
        commit(event.currentTarget.value);
      }}
      onChange={event => {
        if (!composing.current) commit(event.currentTarget.value);
      }}
    />
  );
}
