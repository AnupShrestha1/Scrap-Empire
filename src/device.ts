// Whether this is a phone or tablet. CrazyGames asks games not to guess that from touch support, so its
// SDK's answer is used once it has started (main.ts); until then, and on other sites, the browser's
// primary pointer stands in.

let touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** A phone or tablet: touch controls, a lighter canvas, no keyboard hints. */
export function isTouchDevice(): boolean {
  return touch;
}

/** Settles the answer (from the portal's device info), and marks the page for the stylesheet. */
export function setTouchDevice(value: boolean): void {
  touch = value;
  document.documentElement.classList.toggle('touch', value);
}
