/**
 * Vabo friend palette sampled from the approved Add Friends design reference.
 * Background fills are muted pastels; accent is used for initials and calendar dots.
 * One person gets the same color on every screen, independent of list/filter order.
 */
export type FriendColors = Readonly<{ background: string; accent: string }>;

export const FRIEND_COLORS: readonly FriendColors[] = [
  { background: '#E7EEF3', accent: '#526D82' }, // soft blue — Maya, Lynn
  { background: '#F3EBE6', accent: '#9D6951' }, // peach — Leo
  { background: '#E7EFEB', accent: '#537562' }, // sage — Priya
  { background: '#F2E8EB', accent: '#915C6A' }, // dusty rose — Sarah
  { background: '#F2EEE3', accent: '#947645' }, // sand — Daniel
  { background: '#E5EFF0', accent: '#527F83' }, // aqua — Emily
  { background: '#E7EEF3', accent: '#54728C' }, // blue grey — Alex
  { background: '#F3EBE6', accent: '#9B694F' }, // warm peach — Michelle
  { background: '#EFECF3', accent: '#746389' }, // lilac
  { background: '#EAF0E5', accent: '#6D845D' }, // olive
] as const;

const REFERENCE_NAMES: Record<string, number> = {
  'maya chen': 0,
  'lynn chung': 0,
  'leo martinez': 1,
  'priya shah': 2,
  'sarah lee': 3,
  'daniel park': 4,
  'emily chen': 5,
  'alex kim': 6,
  'michelle wang': 7,
};

export function getFriendColors(name: string): FriendColors {
  const normalized = name.trim().toLowerCase().replace(/\s+/g, ' ');
  const knownIndex = REFERENCE_NAMES[normalized];
  if (knownIndex !== undefined) return FRIEND_COLORS[knownIndex];
  // Deterministic fallback. Do not derive from array position: search and sorting
  // must not change a person's avatar color or their date-dot color.
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (Math.imul(hash, 31) + normalized.charCodeAt(i)) | 0;
  }
  return FRIEND_COLORS[(hash >>> 0) % FRIEND_COLORS.length];
}
