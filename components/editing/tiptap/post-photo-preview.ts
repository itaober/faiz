import type { EditorView } from '@tiptap/pm/view';
import { flushSync } from 'react-dom';

import type { PhotoSource, PhotoTarget } from './photo-move';

type Slot = { element: HTMLElement; rect: DOMRect };
type Block = Slot & { pos: number; end: number; frame: Slot | null };
type Point = { x: number; y: number };

const measure = (element: HTMLElement): Slot => ({
  element,
  rect: element.getBoundingClientRect(),
});

export function reorderOffsets(slots: Slot[], from: number, to: number, horizontal: boolean) {
  const offsets = new Map<HTMLElement, string>();
  if (to < 0 || from === to) return offsets;
  const start = horizontal ? 'left' : 'top';
  const end = horizontal ? 'right' : 'bottom';
  const step = Math.sign(to - from);
  const source = slots[from];
  const edge = step > 0 ? start : end;
  const span = source.rect[edge] - slots[from + step].rect[edge];
  const shift = horizontal ? (n: number) => `${n}px 0px` : (n: number) => `0px ${n}px`;
  for (let index = from + step; index !== to + step; index += step) {
    offsets.set(slots[index].element, shift(span));
  }
  const align = step > 0 ? end : start;
  offsets.set(source.element, shift(slots[to].rect[align] - source.rect[align]));
  return offsets;
}

export function thumbnailDestination(rects: DOMRect[], from: number, x: number) {
  for (const [i, rect] of rects.entries()) {
    if (x < rect.left) return from < i ? i - 1 : i;
    if (x <= rect.right) return i;
  }
  return rects.length - 1;
}

export function cssMilliseconds(time: string) {
  const value = time.trim();
  return Number.parseFloat(value) * (value.endsWith('ms') ? 1 : 1000);
}

export class PhotoMotion {
  private animations = new Map<HTMLElement, { translate: string; animation: Animation }>();
  private reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private timing: KeyframeAnimationOptions;

  constructor(dom: HTMLElement) {
    const style = getComputedStyle(dom);
    this.timing = {
      duration: cssMilliseconds(style.getPropertyValue('--fz-dur-normal') || '160ms'),
      easing: style.getPropertyValue('--ease-out').trim() || 'ease-out',
    };
  }

  private slide(element: HTMLElement, from: string, translate: string) {
    this.animations.get(element)?.animation.cancel();
    const animation = element.animate([{ translate: from }, { translate }], {
      ...this.timing,
      duration: this.reduceMotion.matches ? 0 : this.timing.duration,
      fill: 'forwards',
    });
    this.animations.set(element, { translate, animation });
    if (translate === 'none')
      animation.onfinish = () => {
        if (this.animations.get(element)?.animation !== animation) return;
        animation.cancel();
        this.animations.delete(element);
      };
  }

  displace(offsets: Map<HTMLElement, string>) {
    for (const el of new Set([...this.animations.keys(), ...offsets.keys()])) {
      const to = offsets.get(el) ?? 'none';
      if (this.animations.get(el)?.translate !== to)
        this.slide(el, getComputedStyle(el).translate, to);
    }
  }

  capture(extra: HTMLElement[] = []) {
    const slots = Array.from(new Set([...this.animations.keys(), ...extra]), measure);
    this.clear();
    return slots;
  }

  restore(slots: Slot[], replacements = new Map<HTMLElement, HTMLElement>()) {
    if (this.reduceMotion.matches) return;
    for (const slot of slots) {
      const el = replacements.get(slot.element) ?? slot.element;
      if (!el.isConnected) continue;
      const rect = el.getBoundingClientRect();
      const x = slot.rect.left - rect.left;
      const y = slot.rect.top - rect.top;
      if (Math.abs(x) > 0.5 || Math.abs(y) > 0.5) this.slide(el, `${x}px ${y}px`, 'none');
    }
  }

  clear() {
    for (const { animation } of this.animations.values()) animation.cancel();
    this.animations.clear();
  }
}

export function photoPreview(view: EditorView, handle: HTMLElement, motion: PhotoMotion) {
  const settling = motion.capture();
  const origin = view.dom.getBoundingClientRect();
  const doc = view.state.doc;
  const blocks: Block[] = [];
  doc.forEach((node, pos) => {
    const element = view.nodeDOM(pos);
    if (!(element instanceof HTMLElement)) return;
    const frame =
      node.type.name === 'image' || node.type.name === 'imageGallery'
        ? element.querySelector<HTMLElement>('[data-photo-frame]')
        : null;
    blocks.push({
      ...measure(element),
      pos,
      end: pos + node.nodeSize,
      frame: frame && measure(frame),
    });
  });
  const from = blocks.findIndex(block => block.element.contains(handle));
  const block = blocks[from];
  const node = block && doc.nodeAt(block.pos);
  const img = handle.querySelector('img');
  if (!node || !img || !['image', 'imageGallery'].includes(node.type.name)) return null;
  const thumb = handle.closest<HTMLElement>('[data-photo-thumb]');
  const thumbs = Array.from(
    block.element.querySelectorAll<HTMLElement>('[data-photo-thumb]'),
    measure,
  );
  const strip = thumb?.parentElement;
  const stripRect = strip?.getBoundingClientRect();
  const scrollLeft = strip?.scrollLeft ?? 0;
  const thumbRects = thumbs.map(item => item.rect);
  const index = thumb ? thumbs.findIndex(item => item.element === thumb) : undefined;
  const source: PhotoSource = {
    pos: block.pos,
    node,
    index: node.type.name === 'image' ? 0 : index,
  };
  const group = node.type.name === 'imageGallery' && !thumb;
  const dragged = thumb ?? block.element;
  dragged.dataset.photoLifted = '';

  const ghost = new Image();
  ghost.className = 'fz-photo-ghost';
  ghost.alt = '';
  ghost.src = img.currentSrc || img.src;
  document.body.append(ghost);
  motion.restore(settling);
  let hint: HTMLElement | undefined;

  function locate(point: Point): PhotoTarget | null {
    // Compare against the original slots even while their contents slide into place.
    const current = view.dom.getBoundingClientRect();
    const x = point.x + origin.left - current.left;
    const y = point.y + origin.top - current.top;
    const over = blocks.find(item => item.rect.bottom >= y) ?? blocks[blocks.length - 1];
    if (
      index !== undefined &&
      stripRect &&
      over === block &&
      y >= stripRect.top &&
      y <= stripRect.bottom &&
      x >= stripRect.left &&
      x <= stripRect.right
    ) {
      const localX = x + (strip?.scrollLeft ?? 0) - scrollLeft;
      return {
        kind: 'join',
        pos: over.pos,
        index: thumbnailDestination(thumbRects, index, localX),
      };
    }
    const rect = over.frame?.rect ?? over.rect;
    const edge = Math.min(rect.height * 0.24, 64);
    const middle = over.frame && y >= rect.top + edge && y <= rect.bottom - edge;
    if (!group && middle && x >= rect.left && x <= rect.right) {
      return over === block ? null : { kind: 'join', pos: over.pos };
    }
    const before =
      middle && (x < rect.left || x > rect.right) ? x < rect.left : y < rect.top + rect.height / 2;
    return { kind: 'insert', pos: before ? over.pos : over.end };
  }

  const gapAt = (pos: number) => blocks.filter(item => item.pos < pos).length;
  const blockIndexAt = (pos: number) => gapAt(pos) - Number(pos > block.pos);

  function paint(target: PhotoTarget | null) {
    let offsets = new Map<HTMLElement, string>();
    let nextHint: HTMLElement | undefined;
    if (target?.kind === 'join') {
      if (target.index !== undefined && index !== undefined) {
        offsets = reorderOffsets(thumbs, index, target.index, true);
      } else {
        nextHint = blocks.find(item => item.pos === target.pos)?.frame?.element;
      }
    } else if (target?.kind === 'insert') {
      if (thumb) {
        // Extraction adds a new block while its source gallery keeps its place.
        for (const item of blocks.slice(gapAt(target.pos))) offsets.set(item.element, '0px 14px');
      } else {
        offsets = reorderOffsets(blocks, from, blockIndexAt(target.pos), false);
      }
    }
    if (hint !== nextHint) {
      if (hint) delete hint.dataset.photoJoin;
      hint = nextHint;
      ghost.hidden = Boolean(hint);
      if (hint) hint.dataset.photoJoin = hint.closest('.node-imageGallery') ? 'append' : 'merge';
    }
    motion.displace(offsets);
  }

  let lastTarget: PhotoTarget | null = null;
  return {
    doc,
    source,
    locate,
    update(point: Point, overSurface: boolean) {
      const left = point.x + 84 < window.innerWidth ? point.x + 14 : point.x - 78;
      ghost.style.translate = `${left}px ${Math.max(4, Math.min(point.y + 12, window.innerHeight - 68))}px`;
      const target = overSurface ? locate(point) : null;
      if (
        target?.kind !== lastTarget?.kind ||
        target?.pos !== lastTarget?.pos ||
        (target?.kind === 'join' &&
          lastTarget?.kind === 'join' &&
          target.index !== lastTarget.index)
      ) {
        paint(target);
        lastTarget = target;
      }
    },
    finish(target: PhotoTarget | null, commit?: () => void) {
      const rows = !thumb && target?.kind === 'insert';
      const order = rows
        ? blocks.map(item => item.element)
        : target?.kind === 'join' && target.index !== undefined
          ? thumbs.map(item => item.element)
          : [];
      const start = rows ? from : (index ?? 0);
      const end = target?.kind === 'insert' ? blockIndexAt(target.pos) : (target?.index ?? start);
      const positions = motion.capture(order.slice(Math.min(start, end), Math.max(start, end) + 1));
      if (hint) delete hint.dataset.photoJoin;
      delete dragged.dataset.photoLifted;
      ghost.remove();
      if (commit) flushSync(commit);
      if (!order.length) {
        if (!commit && doc === view.state.doc) motion.restore(positions);
        return;
      }

      order.splice(end, 0, ...order.splice(start, 1));
      const next: HTMLElement[] = [];
      if (rows) {
        view.state.doc.forEach((_, pos) => {
          const el = view.nodeDOM(pos);
          if (el instanceof HTMLElement) next.push(el);
        });
      } else {
        const el = view.nodeDOM(block.pos);
        if (el instanceof HTMLElement)
          next.push(...el.querySelectorAll<HTMLElement>('[data-photo-thumb]'));
      }
      motion.restore(positions, new Map(order.map((el, i) => [el, next[i]])));
    },
  };
}
