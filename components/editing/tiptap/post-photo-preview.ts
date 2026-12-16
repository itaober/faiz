import { detectScrollIntent } from '@dnd-kit/dom/utilities';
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
  const distance = Math.abs(to - from);
  for (let offset = 1; offset <= distance; offset++) {
    const neighbor = slots[from + offset * step];
    offsets.set(neighbor.element, shift(span));
  }
  const align = step > 0 ? end : start;
  offsets.set(source.element, shift(slots[to].rect[align] - source.rect[align]));
  return offsets;
}

export function thumbnailDestination(rects: DOMRect[], from: number, x: number, previous = from) {
  const held = rects[previous];
  if (x >= held.left - 3 && x <= held.right + 3) return previous;
  for (const [i, rect] of rects.entries()) {
    if (x < rect.left) return from < i ? i - 1 : i;
    if (x <= rect.right) return i;
  }
  return rects.length - 1;
}

export function thumbnailRowIntent(grab: Point, bounds: Pick<DOMRect, 'top' | 'bottom'>) {
  let inRow = true;
  let alongRow = false;
  let anchor = grab;
  return (point: Point) => {
    if (!inRow) {
      inRow = point.y >= bounds.top && point.y <= bounds.bottom;
      anchor = point;
      alongRow = false;
      return inRow;
    }
    const dx = Math.abs(point.x - anchor.x);
    const dy = Math.abs(point.y - anchor.y);
    if (Math.max(dx, dy) >= 16) {
      alongRow = dx >= 3 * dy;
      anchor = point;
    }
    inRow = Math.abs(point.y - grab.y) < (alongRow ? 96 : 64);
    return inRow;
  };
}

export function photoScroll(viewport: Window, advance: (pixels: number) => boolean) {
  let frame = 0;
  let speed = 0;
  let last = 0;
  let fraction = 0;

  function tick(now: number) {
    const travel = fraction + (speed * Math.max(0, Math.min(50, now - last))) / 1000;
    const pixels = Math.trunc(travel);
    fraction = travel - pixels;
    last = now;
    const canContinue = !pixels || advance(pixels);
    frame = canContinue ? viewport.requestAnimationFrame(tick) : 0;
  }

  return (pixelsPerSecond: number) => {
    if (Math.sign(speed) !== Math.sign(pixelsPerSecond)) fraction = 0;
    speed = pixelsPerSecond;
    if (!speed) {
      viewport.cancelAnimationFrame(frame);
      frame = 0;
    } else if (!frame) {
      last = viewport.performance.now();
      frame = viewport.requestAnimationFrame(tick);
    }
  };
}

export function thumbnailScroll(strip: HTMLElement) {
  return photoScroll(strip.ownerDocument.defaultView ?? window, pixels => {
    strip.scrollLeft += pixels;
    return pixels < 0
      ? strip.scrollLeft > 0
      : strip.scrollLeft < strip.scrollWidth - strip.clientWidth;
  });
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

export function photoPreview(
  view: EditorView,
  handle: HTMLElement,
  motion: PhotoMotion,
  grab: Point,
) {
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
  const thumbRect = thumb?.getBoundingClientRect();
  const scrollStrip = strip && thumbnailScroll(strip);
  const stripLeft = strip?.getBoundingClientRect().left ?? 0;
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
  const staysInRow = thumbRect && thumbnailRowIntent(grab, thumbRect);
  let rowIndex = index;
  if (thumbRect) {
    ghost.style.setProperty('--thumb-width', `${thumbRect.width}px`);
    ghost.style.setProperty('--thumb-height', `${thumbRect.height}px`);
    view.dom.dataset.photoSorting = '';
  }

  function thumbnailAt(point: Point) {
    if (!strip || !thumbRect) return null;
    const rect = strip.getBoundingClientRect();
    const offset = rect.left - stripLeft - (strip.scrollLeft - scrollLeft);
    const first = Math.max(rect.left, thumbRects[0].left + offset);
    const last = Math.min(rect.right, thumbRects[thumbRects.length - 1].right + offset);
    const left = Math.max(
      first,
      Math.min(last - thumbRect.width, point.x - grab.x + thumbRect.left),
    );
    const top = rect.top + (rect.height - thumbRect.height) / 2;
    return { rect, left, top, slotCenter: left + thumbRect.width / 2 - offset };
  }

  function locate(point: Point, row = thumbnailAt(point)): PhotoTarget | null {
    // Compare against the original slots even while their contents slide into place.
    const current = view.dom.getBoundingClientRect();
    const x = point.x + origin.left - current.left;
    const y = point.y + origin.top - current.top;
    if (index !== undefined && row && staysInRow?.({ x, y })) {
      rowIndex = thumbnailDestination(thumbRects, index, row.slotCenter, rowIndex);
      return { kind: 'join', pos: block.pos, index: rowIndex };
    }
    const over = blocks.find(item => item.rect.bottom >= y) ?? blocks[blocks.length - 1];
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

  function offsetsFor(target: PhotoTarget | null) {
    if (target?.kind === 'join' && target.index !== undefined && index !== undefined)
      return reorderOffsets(thumbs, index, target.index, true);
    if (!thumb && target?.kind === 'insert')
      return reorderOffsets(blocks, from, blockIndexAt(target.pos), false);
    return new Map<HTMLElement, string>();
  }

  function paint(target: PhotoTarget | null) {
    if (thumb && target?.kind === 'insert') {
      const gap = gapAt(target.pos);
      const before = blocks[gap - 1]?.rect.bottom ?? origin.top;
      const after = blocks[gap]?.rect.top ?? origin.bottom;
      const y = Math.min(origin.height - 1, Math.round((before + after) / 2 - origin.top));
      view.dom.style.setProperty('--photo-drop-y', `${y}px`);
      view.dom.setAttribute('data-photo-drop', '');
    } else {
      view.dom.removeAttribute('data-photo-drop');
    }
    const joining = target?.kind === 'join' && (target.index === undefined || index === undefined);
    const nextHint = joining
      ? blocks.find(item => item.pos === target.pos)?.frame?.element
      : undefined;
    if (hint !== nextHint) {
      if (hint) delete hint.dataset.photoJoin;
      hint = nextHint;
      ghost.hidden = Boolean(hint);
      if (hint) hint.dataset.photoJoin = hint.closest('.node-imageGallery') ? 'append' : 'merge';
    }
    motion.displace(offsetsFor(target));
  }

  function reorderPlan(target: PhotoTarget | null) {
    if (!thumb && target?.kind === 'insert')
      return { rows: true, slots: blocks, start: from, end: blockIndexAt(target.pos) };
    if (target?.kind === 'join' && target.index !== undefined)
      return { rows: false, slots: thumbs, start: index ?? 0, end: target.index };
    return null;
  }

  let lastTarget: PhotoTarget | null = null;
  return {
    doc,
    source,
    locate,
    update(point: Point, overSurface: boolean) {
      const row = overSurface ? thumbnailAt(point) : null;
      const target = overSurface ? locate(point, row) : null;
      const sortingRow = target?.kind === 'join' && target.index !== undefined;
      ghost.toggleAttribute('data-photo-row', sortingRow);
      thumb?.toggleAttribute('data-photo-placeholder', sortingRow);
      let speed = 0;
      if (sortingRow && strip && row) {
        const { rect, left, top } = row;
        ghost.style.translate = `${left}px ${top}px`;
        if (strip.scrollWidth > strip.clientWidth) {
          // The page stays still while the pointer is latched to this horizontal strip.
          const x = Math.max(rect.left, Math.min(point.x, rect.right));
          const intent = detectScrollIntent(
            strip,
            { x, y: rect.top + rect.height / 2 },
            undefined,
            480,
            { x: 0.15, y: 0 },
          );
          speed = intent.direction.x * intent.speed.x;
        }
      } else {
        const left = point.x + 84 < window.innerWidth ? point.x + 14 : point.x - 78;
        ghost.style.translate = `${left}px ${Math.max(4, Math.min(point.y + 12, window.innerHeight - 68))}px`;
      }
      scrollStrip?.(speed);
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
      return sortingRow;
    },
    finish(target: PhotoTarget | null, commit?: () => void) {
      const plan = reorderPlan(target);
      const order = plan?.slots.map(item => item.element) ?? [];
      const affected =
        plan && order.slice(Math.min(plan.start, plan.end), Math.max(plan.start, plan.end) + 1);
      scrollStrip?.(0);
      const positions = motion.capture(affected ?? []);
      if (thumb?.hasAttribute('data-photo-placeholder')) {
        const held = positions.find(slot => slot.element === thumb);
        const rect = ghost.getBoundingClientRect();
        if (held) held.rect = rect;
        else positions.push({ element: thumb, rect });
        thumb.removeAttribute('data-photo-placeholder');
      }
      delete view.dom.dataset.photoSorting;
      view.dom.removeAttribute('data-photo-drop');
      view.dom.style.removeProperty('--photo-drop-y');
      if (hint) delete hint.dataset.photoJoin;
      delete dragged.dataset.photoLifted;
      ghost.remove();
      if (commit) flushSync(commit);
      if (!plan || !order.length) {
        if (!commit && doc === view.state.doc) motion.restore(positions);
        return;
      }

      order.splice(plan.end, 0, ...order.splice(plan.start, 1));
      const next: HTMLElement[] = [];
      if (plan.rows) {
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
