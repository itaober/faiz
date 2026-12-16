'use client';

import { DismissableLayer } from '@radix-ui/react-dismissable-layer';
import { CheckIcon, PlusIcon, SearchIcon } from 'lucide-react';
import { type KeyboardEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addPostTags, postTagChoices } from '@/lib/post-tags';
import { cn } from '@/lib/utils';
import { markEditingOverlayClosed, markEditingOverlayOpen } from './editing-overlays';

interface ITagPickerProps {
  value: string[];
  options: string[];
  onChange: (tags: string[]) => void;
  disabled: boolean;
}

function positionMenu(button: HTMLElement, menu: HTMLElement) {
  const anchor = button.getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = (viewport?.offsetTop ?? 0) + 8;
  const left = (viewport?.offsetLeft ?? 0) + 8;
  const right = left + (viewport?.width ?? window.innerWidth) - 16;
  const bottom = top + (viewport?.height ?? window.innerHeight) - 16;
  const below = Math.max(
    top,
    anchor.bottom + (window.matchMedia('(width < 40rem)').matches ? 34 : 6),
  );
  const above = Math.min(bottom, anchor.top - 6);
  const flip = bottom - below < Math.min(240, above - top);
  menu.style.maxWidth = `${right - left}px`;
  menu.style.left = `${Math.max(left, Math.min(anchor.left, right - menu.offsetWidth))}px`;
  menu.style.maxHeight = `${flip ? above - top : bottom - below}px`;
  menu.style.top = flip ? 'auto' : `${below}px`;
  menu.style.bottom = flip ? `${window.innerHeight - above}px` : 'auto';
}

export function TagPicker({ value, options, onChange, disabled }: Readonly<ITagPickerProps>) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const label = value.join(', ');
  const visible = open && !disabled;
  const choices = useMemo(
    () => (visible ? postTagChoices(value, options, query) : []),
    [value, options, query, visible],
  );

  useLayoutEffect(() => {
    if (!visible) return;
    const trigger = button.current;
    const panel = menu.current;
    if (!trigger || !panel) return;
    const update = () => positionMenu(trigger, panel);
    markEditingOverlayOpen();
    update();
    input.current?.focus({ preventScroll: true });
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      markEditingOverlayClosed();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, [visible]);

  const reset = () => {
    setQuery('');
    setActive(-1);
    composing.current = false;
    list.current?.scrollTo({ top: 0 });
  };

  const select = (index: number) => {
    const choice = choices[index];
    if (!choice) return;
    onChange(
      choice.selected ? value.filter(name => name !== choice.name) : [...value, choice.name],
    );
    reset();
    input.current?.focus({ preventScroll: true });
  };

  const search = (text: string) => {
    if (!composing.current && /[,，]/.test(text)) {
      const tags = addPostTags(value, options, text);
      if (tags !== value) onChange(tags);
      reset();
      return;
    }
    setQuery(text);
    setActive(-1);
  };

  const handleKey = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
    const count = choices.length;
    if (!count) return;
    let next = 0;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.repeat || event.metaKey || event.ctrlKey) return;
      if (active >= 0 || count === 1 || (count === 2 && choices[1].create)) {
        select(Math.max(0, active));
        return;
      }
    } else if (event.key === 'ArrowDown') {
      next = (active + 1) % count;
    } else if (event.key === 'ArrowUp') {
      next = active <= 0 ? count - 1 : active - 1;
    } else return;
    event.preventDefault();
    setActive(next);
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        name="post-tags-inline"
        disabled={disabled}
        aria-label="Post tags"
        aria-haspopup="dialog"
        aria-expanded={visible}
        aria-controls={visible ? id : undefined}
        title={label || undefined}
        onMouseDown={event => {
          if (visible) event.preventDefault();
        }}
        onClick={() => {
          reset();
          setOpen(!visible);
        }}
        className={cn(
          'border-border hover:bg-muted/65 hover:text-foreground focus-visible:border-foreground h-6 min-w-14 truncate rounded-md border px-1.5 text-xs font-medium outline-none transition-colors sm:max-w-72 sm:px-2',
          !label && 'text-muted-foreground/70',
        )}
      >
        {label || 'tags'}
      </button>
      {visible && (
        <DismissableLayer
          ref={menu}
          id={id}
          role="dialog"
          aria-label="Select tags"
          onPointerDownOutside={event => {
            if (event.target !== button.current) setOpen(false);
          }}
          onFocusOutside={() => setOpen(false)}
          onEscapeKeyDown={event => {
            event.stopPropagation();
            if (composing.current || event.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            setOpen(false);
            button.current?.focus({ preventScroll: true });
          }}
          className="bg-surface border-border text-foreground fixed z-50 flex w-64 flex-col overflow-hidden rounded-xl border text-sm shadow-(--fz-shadow-md)"
        >
          <label className="border-border text-muted-foreground flex h-10 shrink-0 items-center gap-2 border-b px-3">
            <SearchIcon className="size-3.5 shrink-0" />
            <input
              ref={input}
              role="combobox"
              aria-label="Search or create a tag"
              placeholder="Search or create a tag"
              aria-controls={`${id}-list`}
              aria-expanded="true"
              aria-autocomplete="list"
              aria-activedescendant={choices[active] ? `${id}-${active}` : undefined}
              value={query}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={event => search(event.target.value)}
              onCompositionStart={() => {
                composing.current = true;
              }}
              onCompositionEnd={event => {
                composing.current = false;
                search(event.currentTarget.value);
              }}
              onKeyDown={handleKey}
              className="text-foreground placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm"
            />
          </label>
          <div
            ref={list}
            id={`${id}-list`}
            role="listbox"
            tabIndex={-1}
            aria-label="Tags"
            aria-multiselectable="true"
            className="max-h-60 overflow-y-auto overscroll-contain p-1"
          >
            {!choices.length && (
              <div className="text-muted-foreground px-2 py-1.5">No tags yet</div>
            )}
            {choices.map((choice, index) => (
              <button
                key={choice.name}
                id={`${id}-${index}`}
                type="button"
                role="option"
                aria-selected={choice.selected}
                tabIndex={-1}
                title={choice.name}
                className={cn(
                  'flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1.5 text-left sm:min-h-8',
                  index === active && 'bg-muted',
                  !choice.selected &&
                    choices[index - 1]?.selected &&
                    'relative mt-2 before:pointer-events-none before:absolute before:inset-x-1 before:-top-1 before:h-px before:bg-border',
                )}
                onMouseDown={event => event.preventDefault()}
                onMouseMove={() => setActive(index)}
                onClick={() => select(index)}
              >
                <span className="min-w-0 flex-1 truncate">
                  {choice.create ? `Create “${choice.name}”` : choice.name}
                </span>
                {choice.selected && <CheckIcon className="size-3.5" />}
                {choice.create && <PlusIcon className="size-3.5" />}
              </button>
            ))}
          </div>
        </DismissableLayer>
      )}
    </>
  );
}
