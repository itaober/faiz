const HOLDER = 'data-keyboard-holder';
const HOLDS_MS = 1500;

/** iOS is the only place that knows this property, whatever browser wraps WebKit there. */
export const isIOS = () => CSS.supports('-webkit-touch-callout', 'none');

export const isKeyboardHolder = (element: Element | null) => Boolean(element?.hasAttribute(HOLDER));

/**
 * From Safari 27.3 on, iOS shrinks the page for the keyboard as Android does (`interactiveWidget` in
 * app/layout.tsx), on top of the room hooks/use-ios-keyboard.ts makes. Next puts the tag back on
 * every navigation, so this runs each time the keyboard is about to be needed.
 */
export function keepPageSize() {
  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (viewport) viewport.content = viewport.content.replace('resizes-content', 'resizes-visual');
}

/**
 * iOS raises the keyboard only for a focus given inside the tap. Call this in the tap when the
 * field to write in mounts a moment later: a stand-in keeps the keyboard up until that field
 * takes the focus.
 */
export function callKeyboard() {
  if (!isIOS()) return;
  keepPageSize();
  const holder = document.createElement('textarea');
  holder.setAttribute(HOLDER, '');
  holder.setAttribute('aria-hidden', 'true');
  holder.tabIndex = -1;
  // Under 16px iOS would zoom in on it.
  holder.style.cssText =
    'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;';
  document.body.append(holder);
  holder.focus({ preventScroll: true });
  holder.addEventListener('blur', () => holder.remove());
  window.setTimeout(() => holder.remove(), HOLDS_MS);
}
