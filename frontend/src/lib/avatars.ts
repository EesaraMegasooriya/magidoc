/*
 * MagiDoc's illustrated profile pictures. A picture is stored as a short code, "v1:<seed>"; the seed only picks parts
 * from the fixed palettes and shapes below, so the same code always draws the same person and no user text ever
 * reaches the SVG. Original artwork (no third-party assets).
 */

export const AVATAR_CODE = /^v1:[a-z0-9]{6,16}$/;

export const isAvatarCode = (code: string | null | undefined): code is string => !!code && AVATAR_CODE.test(code);

/** A new random code, like the server's Avatars.random(). */
export function randomAvatarCode(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return 'v1:' + Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

const BACKGROUNDS: [string, string][] = [
  ['#22D3EE', '#2563FF'],
  ['#A855F7', '#6366F1'],
  ['#F472B6', '#A855F7'],
  ['#34D399', '#0EA5E9'],
  ['#FBBF24', '#F97316'],
  ['#60A5FA', '#A78BFA'],
  ['#FB7185', '#F59E0B'],
  ['#2DD4BF', '#22C55E'],
  ['#818CF8', '#C084FC'],
  ['#38BDF8', '#086BFF'],
];
const SKIN = ['#FDE2CE', '#F6C9A6', '#EBB48C', '#D79B6C', '#BB7F52', '#93603E', '#6E452B', '#F2D3B6'];
const HAIR_COLORS = ['#1F2937', '#3B2A24', '#6B3E26', '#A0522D', '#D6A55B', '#EAD7A4', '#BFC3CF', '#B91C1C', '#7C3AED', '#2563EB'];
const SHIRTS = ['#F8FAFF', '#1E293B', '#086BFF', '#20D9F5', '#8054F6', '#F472B6', '#FBBF24', '#34D399'];
const INK = '#1F2937';

type Hair = 'none' | 'short' | 'side' | 'curly' | 'bun' | 'long' | 'afro' | 'spiky' | 'ponytail' | 'beanie' | 'bob';
const HAIRS: Hair[] = ['short', 'side', 'curly', 'bun', 'long', 'afro', 'spiky', 'ponytail', 'beanie', 'bob', 'none'];
type Eyes = 'dots' | 'happy' | 'wink' | 'wide' | 'sleepy';
const EYES: Eyes[] = ['dots', 'happy', 'wink', 'wide', 'dots', 'sleepy'];
type Mouth = 'smile' | 'grin' | 'o' | 'smirk' | 'soft';
const MOUTHS: Mouth[] = ['smile', 'grin', 'o', 'smirk', 'soft', 'smile'];
type Extra = 'none' | 'glasses' | 'square' | 'shades' | 'headphones' | 'earring' | 'freckles';
const EXTRAS: Extra[] = ['none', 'none', 'none', 'glasses', 'square', 'shades', 'headphones', 'earring', 'freckles'];
type Collar = 'crew' | 'vneck' | 'hoodie';
const COLLARS: Collar[] = ['crew', 'vneck', 'hoodie'];

export interface AvatarTraits {
  bg: [string, string];
  skin: string;
  hair: Hair;
  hairColor: string;
  eyes: Eyes;
  mouth: Mouth;
  blush: boolean;
  extra: Extra;
  shirt: string;
  collar: Collar;
}

/** FNV-1a: a stable 32-bit number from the seed. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: a small deterministic random generator. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function avatarTraits(code: string): AvatarTraits {
  const next = rng(hash(code));
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
  return {
    bg: pick(BACKGROUNDS),
    skin: pick(SKIN),
    hair: pick(HAIRS),
    hairColor: pick(HAIR_COLORS),
    eyes: pick(EYES),
    mouth: pick(MOUTHS),
    blush: next() < 0.5,
    extra: pick(EXTRAS),
    shirt: pick(SHIRTS),
    collar: pick(COLLARS),
  };
}

// ---------- drawing (viewBox 0 0 64 64) ----------

const EYE_L = 26.5;
const EYE_R = 37.5;
const EYE_Y = 29;

function hairBack(t: AvatarTraits): string {
  const c = t.hairColor;
  switch (t.hair) {
    case 'long':
      return `<path d="M17 27C17 14 25 10 32 10s15 4 15 17v20c-4 2-26 2-30 0Z" fill="${c}"/>`;
    case 'afro':
      return `<circle cx="32" cy="23" r="17" fill="${c}"/>`;
    case 'bob':
      return `<path d="M17 27C17 14 25 10 32 10s15 4 15 17v11c-3 2-6 1-7 0V27H24v11c-1 1-4 2-7 0Z" fill="${c}"/>`;
    case 'ponytail':
      return `<ellipse cx="45.5" cy="33" rx="4" ry="9" fill="${c}" transform="rotate(-12 45.5 33)"/>`;
    default:
      return '';
  }
}

function hairFront(t: AvatarTraits): string {
  const c = t.hairColor;
  const short = `<path d="M19 26C19 14 27 11 32 11s13 3 13 15c-3-6-8-8-13-8s-10 3-13 8Z" fill="${c}"/>`;
  switch (t.hair) {
    case 'short':
      return short;
    case 'side':
      return `<path d="M19 27C18 15 26 11 33 11s13 5 12 16c-2-5-5-8-9-9-3 3-10 4-17 9Z" fill="${c}"/>`;
    case 'curly':
      return `<g fill="${c}"><circle cx="21" cy="22" r="5"/><circle cx="25" cy="16" r="5.5"/><circle cx="32" cy="13" r="6"/><circle cx="39" cy="16" r="5.5"/><circle cx="43" cy="22" r="5"/><circle cx="19.5" cy="27" r="3.3"/><circle cx="44.5" cy="27" r="3.3"/></g>`;
    case 'bun':
      return `<circle cx="32" cy="9.5" r="5.5" fill="${c}"/>${short}`;
    case 'long':
    case 'bob':
      return `<path d="M19 25c1-10 7-13 13-13s12 3 13 13c-5-4-21-4-26 0Z" fill="${c}"/>`;
    case 'afro':
      return `<path d="M20 24c2-7 7-9 12-9s10 2 12 9c-5-3-19-3-24 0Z" fill="${c}"/>`;
    case 'spiky':
      return `<path d="M19 24l2-11 4 5 3-9 4 7 4-7 3 9 4-5 2 11c-5-5-21-5-26 0Z" fill="${c}"/>`;
    case 'ponytail':
      return short;
    case 'beanie':
      return `<path d="M18 25C18 13 25 9 32 9s14 4 14 16Z" fill="${t.bg[1]}"/><rect x="17" y="21" width="30" height="5.5" rx="2.75" fill="${t.bg[0]}"/><circle cx="32" cy="8" r="3.5" fill="#F8FAFF"/>`;
    default:
      return '';
  }
}

function eyes(t: AvatarTraits): string {
  const arc = (x: number) => `<path d="M${x - 2} ${EYE_Y + 0.6}q2-2.6 4 0" stroke="${INK}" stroke-width="1.5" stroke-linecap="round" fill="none"/>`;
  const dot = (x: number) => `<circle cx="${x}" cy="${EYE_Y}" r="1.7" fill="${INK}"/>`;
  switch (t.eyes) {
    case 'happy':
      return arc(EYE_L) + arc(EYE_R);
    case 'wink':
      return dot(EYE_L) + arc(EYE_R);
    case 'wide':
      return [EYE_L, EYE_R]
        .map((x) => `<circle cx="${x}" cy="${EYE_Y}" r="2.9" fill="#fff"/><circle cx="${x + 0.3}" cy="${EYE_Y + 0.3}" r="1.6" fill="${INK}"/><circle cx="${x + 0.9}" cy="${EYE_Y - 0.5}" r=".55" fill="#fff"/>`)
        .join('');
    case 'sleepy':
      return [EYE_L, EYE_R].map((x) => `<path d="M${x - 2} ${EYE_Y}h4" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>`).join('');
    default:
      return dot(EYE_L) + dot(EYE_R);
  }
}

function mouth(t: AvatarTraits): string {
  const line = (d: string) => `<path d="${d}" stroke="${INK}" stroke-width="1.5" stroke-linecap="round" fill="none"/>`;
  switch (t.mouth) {
    case 'grin':
      return `<path d="M28 34.5h8c0 3-1.8 4.6-4 4.6s-4-1.6-4-4.6Z" fill="#7F1D1D"/><path d="M28.6 34.5h6.8v1.3h-6.8Z" fill="#fff"/>`;
    case 'o':
      return `<ellipse cx="32" cy="36.2" rx="1.6" ry="1.9" fill="#7F1D1D"/>`;
    case 'smirk':
      return line('M29 36q3.5 1.6 6.4-1.2');
    case 'soft':
      return line('M29.5 36q2.5 1.2 5 0');
    default:
      return line('M28.5 35.4q3.5 3 7 0');
  }
}

function extra(t: AvatarTraits): string {
  const frame = '#111827';
  switch (t.extra) {
    case 'glasses':
      return `<g stroke="${frame}" stroke-width="1.2" fill="#fff" fill-opacity=".12"><circle cx="${EYE_L}" cy="${EYE_Y}" r="3.7"/><circle cx="${EYE_R}" cy="${EYE_Y}" r="3.7"/><path d="M30.2 ${EYE_Y}h3.6" fill="none"/></g>`;
    case 'square':
      return `<g stroke="${frame}" stroke-width="1.2" fill="#fff" fill-opacity=".12"><rect x="${EYE_L - 3.8}" y="${EYE_Y - 3}" width="7.6" height="6" rx="1.6"/><rect x="${EYE_R - 3.8}" y="${EYE_Y - 3}" width="7.6" height="6" rx="1.6"/><path d="M30.3 ${EYE_Y}h3.4" fill="none"/></g>`;
    case 'shades':
      return `<g fill="${frame}"><rect x="${EYE_L - 4}" y="${EYE_Y - 2.6}" width="8" height="5.2" rx="2.2"/><rect x="${EYE_R - 4}" y="${EYE_Y - 2.6}" width="8" height="5.2" rx="2.2"/><rect x="30" y="${EYE_Y - 1.4}" width="4" height="1.2"/></g><path d="M${EYE_L - 2.4} ${EYE_Y - 1}l2-1" stroke="#fff" stroke-opacity=".5" stroke-linecap="round"/>`;
    case 'headphones':
      return `<path d="M17.5 29C17.5 13 46.5 13 46.5 29" stroke="${frame}" stroke-width="2.6" fill="none"/><rect x="14.5" y="25.5" width="6" height="9" rx="3" fill="${t.bg[1]}" stroke="${frame}" stroke-width="1.2"/><rect x="43.5" y="25.5" width="6" height="9" rx="3" fill="${t.bg[1]}" stroke="${frame}" stroke-width="1.2"/>`;
    case 'earring':
      return `<circle cx="19" cy="33.6" r="1.3" fill="#FBBF24"/>`;
    case 'freckles':
      return `<g fill="#9A5B3C" fill-opacity=".55"><circle cx="23.8" cy="32.6" r=".55"/><circle cx="25.6" cy="33.4" r=".55"/><circle cx="24.3" cy="34.4" r=".55"/><circle cx="40.2" cy="32.6" r=".55"/><circle cx="38.4" cy="33.4" r=".55"/><circle cx="39.7" cy="34.4" r=".55"/></g>`;
    default:
      return '';
  }
}

function collar(t: AvatarTraits): string {
  switch (t.collar) {
    case 'vneck':
      return `<path d="M28 44.5l4 5 4-5Z" fill="${t.skin}"/>`;
    case 'hoodie':
      return `<path d="M25 45.5c2 3 4 4 7 4s5-1 7-4" stroke="#000" stroke-opacity=".18" stroke-width="1.6" fill="none"/><path d="M29.5 48v6M34.5 48v6" stroke="#fff" stroke-opacity=".7" stroke-width="1.1" stroke-linecap="round"/>`;
    default:
      return `<path d="M27 44.8c1.5 1.6 3 2.2 5 2.2s3.5-.6 5-2.2" stroke="#000" stroke-opacity=".15" stroke-width="1.4" fill="none"/>`;
  }
}

/**
 * The picture as SVG markup. `uid` must be unique on the page (it names the gradient and clip path).
 * Everything in the markup comes from the constants above — never from user input.
 */
export function avatarSvg(code: string, uid: string): string {
  const t = avatarTraits(code);
  const id = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  const blush = t.blush
    ? `<ellipse cx="23" cy="33.2" rx="2.3" ry="1.3" fill="#F87171" fill-opacity=".38"/><ellipse cx="41" cy="33.2" rx="2.3" ry="1.3" fill="#F87171" fill-opacity=".38"/>`
    : '';
  return (
    `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">` +
    `<defs><linearGradient id="${id}-bg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${t.bg[0]}"/><stop offset="1" stop-color="${t.bg[1]}"/></linearGradient>` +
    `<clipPath id="${id}-c"><circle cx="32" cy="32" r="32"/></clipPath></defs>` +
    `<g clip-path="url(#${id}-c)">` +
    `<rect width="64" height="64" fill="url(#${id}-bg)"/>` +
    hairBack(t) +
    `<path d="M9 64c0-13 10-20 23-20s23 7 23 20Z" fill="${t.shirt}"/>` +
    `<rect x="27.5" y="36" width="9" height="10" rx="4" fill="${t.skin}"/><rect x="27.5" y="38" width="9" height="4" fill="#000" fill-opacity=".08"/>` +
    collar(t) +
    `<circle cx="19.2" cy="29.5" r="3" fill="${t.skin}"/><circle cx="44.8" cy="29.5" r="3" fill="${t.skin}"/>` +
    `<ellipse cx="32" cy="28" rx="13" ry="14" fill="${t.skin}"/>` +
    hairFront(t) +
    eyes(t) +
    blush +
    mouth(t) +
    extra(t) +
    `</g></svg>`
  );
}
