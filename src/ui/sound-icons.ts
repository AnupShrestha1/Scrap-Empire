// The Sound and Music switches' icons, on and off (crossed out), shared by the settings window and the
// main menu's settings panel. Shapes take the panel's fill and ink; `.line` is a stroke only, `.cross` is red.

const SPEAKER = '<path d="M3 9h4l5-4v14l-5-4H3z"/>';
const NOTE = '<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.8"/><circle cx="16.5" cy="15.5" r="2.8"/>';

const svg = (inner: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;

export const SOUND_ICON = {
  sound: {
    on: svg(`${SPEAKER}<path class="line" d="M15.5 9.2a4 4 0 0 1 0 5.6M18.2 6.6a7.6 7.6 0 0 1 0 10.8"/>`),
    off: svg(`${SPEAKER}<path class="cross" d="M15.5 9.2l5.6 5.6M21.1 9.2l-5.6 5.6"/>`),
  },
  music: {
    on: svg(NOTE),
    off: svg(`${NOTE}<path class="cross" d="M3.5 3.5l17 17"/>`),
  },
} as const;

export type SoundSwitch = keyof typeof SOUND_ICON;
