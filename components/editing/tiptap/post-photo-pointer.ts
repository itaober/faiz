import './post-photo-drag.css';

import {
  Cursor,
  DragDropManager,
  Draggable,
  PointerActivationConstraints,
  PointerSensor,
} from '@dnd-kit/dom';
import {
  detectScrollIntent,
  getScrollableAncestors,
  getViewportBoundingRectangle,
} from '@dnd-kit/dom/utilities';
import type { Editor } from '@tiptap/core';

import { movePhoto } from './photo-move';
import { PhotoMotion, photoPreview, photoScroll } from './post-photo-preview';

export function bindPhotoPointer(editor: Editor, surface: HTMLElement) {
  const { view } = editor;
  const dom = view.dom;
  const motion = new PhotoMotion(dom);
  let handle: HTMLElement | null = null;
  let preview: ReturnType<typeof photoPreview> = null;
  let scrollParents: Element[] = [];
  let scrollTarget: { element: Element; limit: number } | null = null;
  let point = { x: 0, y: 0 };

  const manager = new DragDropManager({
    plugins: [Cursor],
    sensors: [
      PointerSensor.configure({
        activationConstraints: event =>
          event.pointerType === 'touch'
            ? [new PointerActivationConstraints.Delay({ value: 220, tolerance: 5 })]
            : [new PointerActivationConstraints.Distance({ value: 5 })],
        preventActivation(event) {
          if (!editor.isEditable || !(event.target instanceof Element)) return true;
          const frame = event.target.closest<HTMLElement>('[data-photo-frame], [data-photo-thumb]');
          const block = frame?.closest('.tiptap > *');
          if (
            !frame ||
            block?.parentElement !== dom ||
            !block.matches('.node-image, .node-imageGallery')
          )
            return true;
          if (
            frame.hasAttribute('data-photo-thumb') &&
            !frame.firstElementChild?.contains(event.target)
          )
            return true;
          handle = frame;
          point = { x: event.clientX, y: event.clientY };
          return false;
        },
      }),
    ],
  });
  const draggable = new Draggable({ id: 'post-photos', element: dom, register: false }, manager);
  draggable.register();

  const scrollArticle = photoScroll(dom.ownerDocument.defaultView ?? window, pixels => {
    if (!scrollTarget) return false;
    const { element, limit } = scrollTarget;
    const before = element.scrollTop;
    if (pixels < 0 ? before <= limit : before >= limit) return false;
    const next = before + pixels;
    element.scrollTop = pixels < 0 ? Math.max(limit, next) : Math.min(limit, next);
    return element.scrollTop !== before && Math.abs(limit - element.scrollTop) >= 1;
  });
  const cancel = () => {
    handle = null;
    manager.actions.stop({ canceled: true });
  };
  const dragBounds = ({ x, y }: typeof point) => {
    const rect = surface.getBoundingClientRect();
    let { top, bottom, left, right } = getViewportBoundingRectangle(surface);
    for (const parent of scrollParents) {
      if (parent === dom.ownerDocument.scrollingElement) continue;
      const clip = parent.getBoundingClientRect();
      top = Math.max(top, clip.top);
      bottom = Math.min(bottom, clip.bottom);
      left = Math.max(left, clip.left);
      right = Math.min(right, clip.right);
    }
    return {
      inside:
        x >= Math.max(left, rect.left) &&
        x < Math.min(right, rect.right) &&
        y >= Math.max(top, rect.top) &&
        y < Math.min(bottom, rect.bottom),
      above: Math.floor(top - rect.top),
      below: Math.floor(rect.bottom - bottom),
    };
  };
  const update = () => {
    if (!preview) return;
    if (preview.doc !== view.state.doc) {
      cancel();
      return;
    }
    const { inside, above, below } = dragBounds(point);
    const sortingRow = preview.update(point, inside);
    let speed = 0;
    if (inside && !sortingRow && (above > 0 || below > 0)) {
      for (const element of scrollParents) {
        const intent = detectScrollIntent(element, point, undefined, 480, { x: 0, y: 0.18 });
        const direction = intent.direction.y;
        const room = direction < 0 ? above : below;
        if (!direction || room <= 0) continue;
        scrollTarget = { element, limit: element.scrollTop + direction * room };
        speed = direction * intent.speed.y;
        break;
      }
    }
    scrollArticle(speed);
  };
  manager.monitor.addEventListener('beforedragstart', event => {
    if (!handle?.isConnected || !editor.isEditable) event.preventDefault();
  });
  manager.monitor.addEventListener('dragstart', ({ operation }) => {
    scrollParents = [...getScrollableAncestors(dom)];
    preview = handle && photoPreview(view, handle, motion, point);
    point = operation.position.current;
    if (preview) update();
    else cancel();
  });
  manager.monitor.addEventListener('dragmove', ({ to }) => {
    if (to) point = to;
    update();
  });
  manager.monitor.addEventListener('dragend', ({ canceled, nativeEvent }) => {
    scrollArticle(0);
    scrollTarget = null;
    const drop =
      nativeEvent instanceof PointerEvent
        ? { x: nativeEvent.clientX, y: nativeEvent.clientY }
        : point;
    const target =
      !canceled && editor.isEditable && preview?.doc === view.state.doc && dragBounds(drop).inside
        ? preview.locate(drop)
        : null;
    const tr = preview && target && movePhoto(view.state, preview.source, target);
    preview?.finish(tr ? target : null, tr ? () => view.dispatch(tr) : undefined);
    preview = null;
    handle = null;
  });
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  window.addEventListener('scroll', update, options);
  window.addEventListener('blur', cancel, { signal: controller.signal });
  let viewportWidth = window.innerWidth;
  window.addEventListener(
    'resize',
    () => {
      if (window.innerWidth === viewportWidth) return;
      viewportWidth = window.innerWidth;
      cancel();
    },
    options,
  );
  window.addEventListener(
    'pointerdown',
    () => {
      delete surface.dataset.photoKeyboard;
    },
    options,
  );
  window.addEventListener(
    'keydown',
    event => {
      if (event.key === 'Escape' && !manager.dragOperation.status.idle) {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      } else if (
        event.key === 'Tab' ||
        event.key.startsWith('Arrow') ||
        event.key === 'Home' ||
        event.key === 'End'
      ) {
        surface.dataset.photoKeyboard = '';
      }
    },
    options,
  );
  return () => {
    cancel();
    controller.abort();
    motion.clear();
    draggable.destroy();
    manager.destroy();
    delete surface.dataset.photoKeyboard;
  };
}
