// The player's head as a small icon, for the HUD's profile button: skin, hair, hat and glasses in the HUD
// icons' style (flat colours with an ink outline). Redrawn whenever the look is saved.
import type { Look } from '../data/looks';

const INK = '#1d2238';
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** What each hat looks like from the front, drawn over the head (the head spans x 6..22, y 12..26). */
function hatShape(look: Look): string {
  const c = hex(look.hatColor);
  const s = `stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"`;
  switch (look.hat) {
    case 'hardhat':
      return `<path d="M6.5 14a7.5 7.5 0 0 1 15 0z" fill="${c}" ${s}/><path d="M4 14.2h20" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/><path d="M14 6.6v7.4" stroke="${INK}" stroke-width="1.2" opacity=".5"/>`;
    case 'cap':
      return `<path d="M6 14v-3a8 6 0 0 1 16 0v3z" fill="${c}" ${s}/><path d="M14 14h11" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/><path d="M14 14h10" stroke="${c}" stroke-width="1.2" stroke-linecap="round"/>`;
    case 'beanie':
      return `<path d="M6.5 14a7.5 7.5 0 0 1 15 0z" fill="${c}" ${s}/><rect x="5.5" y="12.5" width="17" height="3" rx="1.5" fill="#fff" ${s}/><circle cx="14" cy="5.6" r="2" fill="#fff" ${s}/>`;
    case 'propeller':
      return `<path d="M6.5 14a7.5 7.5 0 0 1 15 0z" fill="${c}" ${s}/><path d="M14 6.5V3.6" stroke="${INK}" stroke-width="1.4"/><path d="M9 3.4h10" stroke="#ff4d5e" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'tophat':
      return `<rect x="9" y="3" width="10" height="10" rx="1" fill="#24263a" ${s}/><rect x="9" y="9.5" width="10" height="2.2" fill="${c}"/><path d="M5 13.4h18" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`;
    case 'cowboy':
      return `<path d="M9 13V7.5c0-1.4 2-2.3 5-2.3s5 .9 5 2.3V13z" fill="${c}" ${s}/><path d="M3 13.2q11 3 22 0" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/><path d="M3.6 13.2q10.4 2.6 20.8 0" fill="none" stroke="${c}" stroke-width="1.4" stroke-linecap="round"/>`;
    case 'crown':
      return `<path d="M7.5 13.5V7l3.2 3 3.3-4.4 3.3 4.4 3.2-3v6.5z" fill="#ffc84a" ${s}/><circle cx="14" cy="11.2" r="1.3" fill="${c}"/>`;
    case 'party':
      return `<path d="M9.5 13.5 14 2.8l4.5 10.7z" fill="${c}" ${s}/><circle cx="14" cy="2.8" r="1.5" fill="#fff" ${s}/>`;
    case 'laurel':
      // A victor's wreath of gold leaves round the head, open at the front.
      return `<path d="M7 15.5q-1.4-5 3-8.6M21 15.5q1.4-5-3-8.6" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/><path d="M7 15.5q-1.4-5 3-8.6M21 15.5q1.4-5-3-8.6" fill="none" stroke="#ffc84a" stroke-width="1.8" stroke-linecap="round"/><circle cx="7.2" cy="11" r="1.3" fill="#ffc84a" ${s}/><circle cx="20.8" cy="11" r="1.3" fill="#ffc84a" ${s}/>`;
    case 'none':
      return '';
  }
}

function glassesShape(look: Look): string {
  switch (look.glasses) {
    case 'round':
      return `<circle cx="10.6" cy="19" r="2.4" fill="#cfefff" fill-opacity=".5" stroke="${INK}" stroke-width="1.2"/><circle cx="17.4" cy="19" r="2.4" fill="#cfefff" fill-opacity=".5" stroke="${INK}" stroke-width="1.2"/><path d="M13 18.6h2" stroke="${INK}" stroke-width="1.2"/>`;
    case 'shades':
      return `<rect x="7.6" y="17.4" width="5.4" height="3.4" rx="1.2" fill="${INK}"/><rect x="15" y="17.4" width="5.4" height="3.4" rx="1.2" fill="${INK}"/><path d="M12.6 18.2h2.8" stroke="${INK}" stroke-width="1.2"/>`;
    case 'goggles':
      return `<path d="M6 19h16" stroke="${INK}" stroke-width="2"/><circle cx="10.6" cy="19" r="2.6" fill="#bfe8ff" stroke="#ff7a1a" stroke-width="1.6"/><circle cx="17.4" cy="19" r="2.6" fill="#bfe8ff" stroke="#ff7a1a" stroke-width="1.6"/>`;
    case 'monocle':
      return `<circle cx="10.8" cy="19" r="1.2" fill="${INK}"/><circle cx="17.4" cy="19" r="2.6" fill="#cfefff" fill-opacity=".5" stroke="#ffc84a" stroke-width="1.3"/><circle cx="17.4" cy="19" r="1.1" fill="${INK}"/><path d="M19.6 20.6q1.2 3-1 5" fill="none" stroke="#ffc84a" stroke-width=".8"/>`;
    case 'none':
      return `<circle cx="10.8" cy="19" r="1.2" fill="${INK}"/><circle cx="17.2" cy="19" r="1.2" fill="${INK}"/>`;
  }
}

/** How high each hat reaches (its outline included), so the drawing can be centred in the button. */
const HAT_TOP: Record<Look['hat'], number> = {
  none: 10,
  hardhat: 5.7,
  cap: 4.2,
  beanie: 2.8,
  propeller: 2.3,
  tophat: 2.2,
  cowboy: 4.4,
  crown: 4.8,
  party: 0.5,
  laurel: 5.4,
};
/** The bottom of the head, outline included. */
const CHIN = 26.8;

export function avatarSvg(look: Look): string {
  // Centred top to bottom: a bare head would otherwise sit low, below the room left for tall hats.
  const dy = (14 - (HAT_TOP[look.hat] + CHIN) / 2).toFixed(2);
  return (
    `<svg viewBox="0 0 28 28" aria-hidden="true"><g transform="translate(0 ${dy})">` +
    `<rect x="6" y="11.5" width="16" height="14.5" rx="3.5" fill="${hex(look.skin)}" stroke="${INK}" stroke-width="1.6"/>` +
    `<path d="M6.8 16v-2.6A2.6 2.6 0 0 1 9.4 10.8h9.2a2.6 2.6 0 0 1 2.6 2.6V16c-1.8-1.3-4-2-7.2-2s-5.4.7-7.2 2z" fill="${hex(look.hair)}" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/>` +
    glassesShape(look) +
    `<path d="M11.6 23.1q2.4 1.3 4.8 0" fill="none" stroke="${INK}" stroke-width="1.2" stroke-linecap="round"/>` +
    hatShape(look) +
    '</g></svg>'
  );
}
