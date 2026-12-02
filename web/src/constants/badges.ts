// Redeemable profile badges. IDs MUST match BADGE_IDS in web-backend game.service.
// Rendered from the SVG art in web-frontend/public/badges/ (source: assets/badges).

export interface Badge {
  id: string;
  name: string;
  img: string;   // path under /public
  color: string; // accent used for borders/glow
  cost: number;  // coins to unlock — rises with rank (MUST match BADGE_COSTS in web-backend)
}

// Legacy default (kept for anything still referencing it); real prices are per-badge below.
export const BADGE_COST = 1000;

export const BADGES: Badge[] = [
  { id: 'bronze-byte',      name: 'Bronze Byte',      img: '/badges/01-bronze-byte.svg',      color: '#c1732f', cost: 500 },
  { id: 'silver-syntax',    name: 'Silver Syntax',    img: '/badges/02-silver-syntax.svg',    color: '#9aa3ad', cost: 1000 },
  { id: 'gold-gauntlet',    name: 'Gold Gauntlet',    img: '/badges/03-gold-gauntlet.svg',    color: '#e0a01e', cost: 2000 },
  { id: 'platinum-pointer', name: 'Platinum Pointer', img: '/badges/04-platinum-pointer.svg', color: '#7fb0c4', cost: 3500 },
  { id: 'diamond-debugger', name: 'Diamond Debugger', img: '/badges/05-diamond-debugger.svg', color: '#22b8de', cost: 5000 },
  { id: 'emerald-engine',   name: 'Emerald Engine',   img: '/badges/06-emerald-engine.svg',   color: '#1e9e5a', cost: 7500 },
  { id: 'master-coder',     name: 'Master Coder',     img: '/badges/07-master-coder.svg',     color: '#d33a2c', cost: 12000 },
  // id kept for saved selections; the art and name are Overlay's top badge.
  { id: 'vault-legend',     name: 'Overlay Legend',   img: '/badges/08-overlay-legend.svg',   color: '#2b45d4', cost: 25000 },
  { id: 'github-verified',  name: 'GitHub Verified',  img: '/badges/09-github-verified.svg',  color: '#475569', cost: 1500 },
  { id: 'multiplatform',    name: 'Multiplatform',    img: '/badges/10-multiplatform.svg',    color: '#3b7bea', cost: 3000 },
  { id: 'first-blood',      name: 'First Blood',      img: '/badges/11-first-blood.svg',      color: '#d42a2a', cost: 2000 },
  { id: 'arena-champion',   name: 'Arena Champion',   img: '/badges/12-arena-champion.svg',   color: '#e2b007', cost: 6000 },
  { id: 'streak-keeper',    name: 'Streak Keeper',    img: '/badges/13-streak-keeper.svg',    color: '#f07818', cost: 4000 },
  { id: 'century-club',     name: 'Century Club',     img: '/badges/14-century-club.svg',     color: '#0e9bd8', cost: 8000 },
  { id: 'social-butterfly', name: 'Social Butterfly', img: '/badges/15-social-butterfly.svg', color: '#e0458f', cost: 3000 },
];

export const badgeById = (id: string | null | undefined): Badge | undefined =>
  id ? BADGES.find((b) => b.id === id) : undefined;
