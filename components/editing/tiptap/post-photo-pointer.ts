import './post-photo-drag.css';

import {
  AutoScroller,
  Cursor,
  DragDropManager,
  Draggable,
  PointerActivationConstraints,
  PointerSensor,
} from '@dnd-kit/dom';
import type { Editor } from '@tiptap/core';

import { movePhoto } from './photo-move';
import { PhotoMotion, photoPreview } from './post-photo-preview';

export function bindPhotoPointer(editor: Editor, surface: HTMLElement) {
  const { view } = editor;
  const dom = view.dom;
  const motion = new PhotoMotion(dom);
  let handle: HTMLElement | null = null;
  let preview: ReturnType<typeof photoPreview> = null;
  let point = { x: 0, y: 0 };

  const manager = new DragDropManager({
    plugins: [AutoScroller.configure({ threshold: { x: 0, y: 0.18 }, acceleration: 8 }), Cursor],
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

  const autoScroll = manager.registry.plugins.get(AutoScroller);
  const cancel = () => {
    handle = null;
    manager.actions.stop({ canceled: true });
  };
  const inside = ({ x, y }: typeof point) => {
    const rect = surface.getBoundingClientRect();
    return (
      x >= Math.max(0, rect.left) &&
      x < Math.min(innerWidth, rect.right) &&
      y >= Math.max(0, rect.top) &&
      y < Math.min(innerHeight, rect.bottom)
    );
  };
  const update = () => {
    if (!preview) return;
    if (preview.doc !== view.state.doc) {
      cancel();
      return;
    }
    const overSurface = inside(point);
    const sortingRow = preview.update(point, overSurface);
    if (autoScroll) autoScroll.disabled = !overSurface || sortingRow;
  };
  manager.monitor.addEventListener('beforedragstart', event => {
    if (!handle?.isConnected || !editor.isEditable) event.preventDefault();
  });
  manager.monitor.addEventListener('dragstart', ({ operation }) => {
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
    const drop =
      nativeEvent instanceof PointerEvent
        ? { x: nativeEvent.clientX, y: nativeEvent.clientY }
        : point;
    const target =
      !canceled && editor.isEditable && preview?.doc === view.state.doc && inside(drop)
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
