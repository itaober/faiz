'use client';

import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { useEffect } from 'react';

import { isIOS, keepPageSize } from '@/lib/call-keyboard';

const FIELDS =
  'textarea, input:not([type="checkbox"], [type="date"], [type="file"]), .tiptap[contenteditable="true"]';
const STORAGE_KEY = 'fz-keyboard-room';
const STILL_PX = 8;
const LONG_PRESS_MS = 400;
const SETTLES_MS = 800;
/** With a hardware keyboard iOS shows only a short bar, which is no height to go by. */
const BAR_PX = 100;
/** The formatting pill, its gap to the keyboard, and room to see the line above it. */
export const TOOLBAR_CLEARANCE = 76;
const FIELD_CLEARANCE = 16;

let users = 0;
let stop: (() => void) | undefined;
let settling = 0;
let isSoftKeyboard = true;

const root = () => document.documentElement;
const editorOf = (field: Element) => (field as Partial<TiptapEditorHTMLElement>).editor;
const inDialog = (field: Element) => Boolean(field.closest('[role="dialog"]'));
const isWriting = () => Boolean(document.activeElement?.matches(FIELDS));
/** How vaul and lib/scroll-lock.ts hold the page behind an open panel. */
const isPageFixed = () => document.body.style.position === 'fixed';
const roomKey = () => `${STORAGE_KEY}:${window.innerWidth}`;
/**
 * The height left above the keyboard. iOS tells it only once the keyboard moves, so a rise goes by
 * the last one seen at this width. Unlike the keyboard's own height, it does not change with
 * Safari's address bar.
 */
const room = () =>
  isSoftKeyboard
    ? Number(localStorage.getItem(roomKey())) || window.innerHeight - 336
    : window.innerHeight;
/** A phone on its side has no room for both the line and the toolbar, so iOS is left to place it. */
const movesPage = () => window.innerHeight > 480;
const keyboardHeight = () =>
  Math.max(0, window.innerHeight - Math.round(window.visualViewport?.height ?? window.innerHeight));
const setHeight = (height: number) => root().style.setProperty('--fz-keyboard', `${height}px`);

function writingBottom(field: Element) {
  const editor = editorOf(field);
  return editor
    ? editor.view.coordsAtPos(editor.state.selection.head).bottom
    : field.getBoundingClientRect().bottom;
}

/** Scrolls the page so the line being written clears the keyboard that is on its way up. */
function revealOnPage(field: Element) {
  // Only iOS knows where the caret is in a textarea, which can be far taller than the screen.
  if (field instanceof HTMLTextAreaElement || !movesPage()) return;
  const clearance = editorOf(field) ? TOOLBAR_CLEARANCE : FIELD_CLEARANCE;
  const hidden = writingBottom(field) - (room() - clearance);
  // iOS animates this off the main thread, which mounting the toolbar keeps busy. scrollBy would add
  // up with a scroll still under way.
  if (hidden > 0) window.scrollTo({ top: window.scrollY + hidden, behavior: 'smooth' });
}

function settle() {
  const field = isWriting() ? document.activeElement : null;
  const height = field ? keyboardHeight() : 0;
  setHeight(height);
  if (!field || height <= BAR_PX) return;
  const left = window.innerHeight - height;
  if (left === room()) return;
  isSoftKeyboard = true;
  localStorage.setItem(roomKey(), String(left));
  // Keyboards differ in height, by language or for emoji, and this one is not the one expected.
  if (!inDialog(field)) revealOnPage(field);
}

/** A panel shrinks as the keyboard rises, so its field is kept in view for as long as it does. */
function keepInPanel(field: Element) {
  let box = field.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  if (!box) return;
  const panel = box;
  const resizing = new ResizeObserver(() => {
    const view = panel.getBoundingClientRect();
    const { top, bottom } = field.getBoundingClientRect();
    const below = bottom + FIELD_CLEARANCE - view.bottom;
    const above = view.top + FIELD_CLEARANCE - top;
    if (below > 0) panel.scrollTop += below;
    else if (above > 0) panel.scrollTop -= above;
  });
  resizing.observe(panel);
  field.addEventListener('blur', () => resizing.disconnect(), { once: true });
}

/** Focuses a field without letting iOS pan the page to it. Elsewhere it is a plain focus. */
export function writeIn(field: HTMLElement) {
  if (stop && !movesPage()) field.focus();
  const editor = editorOf(field);
  if (editor) editor.view.focus();
  else field.focus({ preventScroll: true });
  if (!stop) return;
  window.clearTimeout(settling);
  settling = window.setTimeout(() => {
    settle();
    if (isWriting() && keyboardHeight() <= BAR_PX) isSoftKeyboard = false;
  }, SETTLES_MS);
  if (!movesPage()) return;
  setHeight(window.innerHeight - room());
  if (!inDialog(field)) revealOnPage(field);
}

/**
 * iOS lays its keyboard over the page and, on focus, pans the whole page by its own guess: it
 * cannot know about our toolbar, and nothing in the page can react in time. So a tap on something
 * the keyboard is about to cover takes the focus first, and the page moves itself. Any other tap
 * is left to iOS, which does not pan for it. Android resizes the page (see `interactiveWidget` in
 * app/layout.tsx) and needs none of this.
 */
function follow(viewport: VisualViewport) {
  const listening = new AbortController();
  const { signal } = listening;
  let tap: { x: number; y: number; at: number } | undefined;
  /** Where the page stays while a dialog over it is written in. A page held in place stays at 0. */
  let pageTop: number | undefined;

  const onTouchStart = ({ touches, timeStamp }: TouchEvent) => {
    const touch = touches.length === 1 ? touches[0] : undefined;
    tap = touch && { x: touch.clientX, y: touch.clientY, at: timeStamp };
  };
  const onTouchEnd = (event: TouchEvent) => {
    const { target, timeStamp } = event;
    const touch = event.changedTouches[0];
    const field = target instanceof Element ? target.closest<HTMLElement>(FIELDS) : null;
    if (
      !(tap && touch && field && target instanceof Element && event.cancelable && movesPage()) ||
      field === document.activeElement ||
      timeStamp - tap.at > LONG_PRESS_MS ||
      Math.hypot(touch.clientX - tap.x, touch.clientY - tap.y) > STILL_PX ||
      touch.clientY < room() - TOOLBAR_CLEARANCE
    ) {
      return;
    }
    // A focus from here would lose the spot that was tapped in the text, unless there is none yet.
    if (field instanceof HTMLTextAreaElement && (field.value || !inDialog(field))) return;
    const editor = editorOf(field);
    if (editor) {
      const hit = editor.view.posAtCoords({ left: touch.clientX, top: touch.clientY });
      const isText = !hit || editor.state.doc.resolve(hit.pos).parent.inlineContent;
      if (!isText || target.closest('[contenteditable]') !== field) {
        // Photos, cards, checkboxes and the gaps between them answer their own taps.
        const onRisen = () => field.contains(document.activeElement) && revealOnPage(field);
        viewport.addEventListener('resize', onRisen, { once: true, signal });
        return;
      }
      if (hit) editor.commands.setTextSelection(hit.pos);
    }
    event.preventDefault();
    writeIn(field);
  };
  const onPan = () => {
    const field = isWriting() ? document.activeElement : null;
    if (!(field && inDialog(field))) {
      root().style.setProperty('--fz-keyboard-pan', `${viewport.offsetTop}px`);
      return;
    }
    const top = isPageFixed() ? 0 : pageTop;
    if (top !== undefined && window.scrollY !== top) window.scrollTo({ top, behavior: 'instant' });
  };
  const onFocusIn = ({ target }: FocusEvent) => {
    if (!(target instanceof Element && target.matches(FIELDS))) return;
    keepPageSize();
    if (!inDialog(target)) {
      pageTop = undefined;
      return;
    }
    if (!isPageFixed()) pageTop ??= window.scrollY;
    keepInPanel(target);
  };
  const onFocusOut = () => {
    // Moving between two fields blurs the first before it focuses the second.
    window.setTimeout(() => {
      if (isWriting()) return;
      pageTop = undefined;
      setHeight(0);
    }, 60);
  };

  document.addEventListener('touchstart', onTouchStart, { passive: true, signal });
  document.addEventListener('touchend', onTouchEnd, { passive: false, signal });
  document.addEventListener('focusin', onFocusIn, { signal });
  document.addEventListener('focusout', onFocusOut, { signal });
  viewport.addEventListener('resize', settle, { signal });
  viewport.addEventListener('scroll', onPan, { signal });
  keepPageSize();
  settle();

  return () => {
    listening.abort();
    window.clearTimeout(settling);
    root().style.removeProperty('--fz-keyboard');
    root().style.removeProperty('--fz-keyboard-pan');
  };
}

/** Keeps --fz-keyboard on the page while something that can be written in is mounted. */
export function useIOSKeyboard(enabled = true) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!enabled || !viewport || !isIOS()) return;
    users += 1;
    stop ??= follow(viewport);
    return () => {
      users -= 1;
      if (users > 0) return;
      stop?.();
      stop = undefined;
    };
  }, [enabled]);
}
