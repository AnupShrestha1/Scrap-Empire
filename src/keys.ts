// Whether the Esc key does anything. Playgama forbids it (on their site it leaves fullscreen), so its build
// turns it off and P alone opens the settings window; windows close with their buttons.
let escapeOn = true;

export function setEscapeKey(on: boolean): void {
  escapeOn = on;
}

/** Whether a key event is Esc and Esc is allowed here. */
export function isEscape(e: KeyboardEvent): boolean {
  return escapeOn && e.code === 'Escape';
}

/** Whether Esc is in use, for the key hints shown on screen. */
export function escapeKeyOn(): boolean {
  return escapeOn;
}
