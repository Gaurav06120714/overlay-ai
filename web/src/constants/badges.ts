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
  { id: 'diamond-debugger', name: 'Diamond Debugger', img: '/badges/05-diamond-debugger.svg', color: '#22d3ee', cost: 5000 },
  { id: 'emerald-engine',   name: 'Emerald Engine',   img: '/badges/06-emerald-engine.svg',   color: '#f1543f', cost: 7500 },
  { id: 'master-coder',     name: 'Master Coder',     img: '/badges/07-master-coder.svg',     color: '#8b5cf6', cost: 12000 },
  { id: 'vault-legend',     name: 'Overlay Legend',    img: '/badges/08-vault-legend.svg',     color: '#f1543f', cost: 25000 },
  { id: 'github-verified',  name: 'GitHub Verified',  img: '/badges/09-github-verified.svg',  color: '#334155', cost: 1500 },
  { id: 'multiplatform',    name: 'Multiplatform',    img: '/badges/10-multiplatform.svg',    color: '#3b82f6', cost: 3000 },
  { id: 'first-blood',      name: 'First Blood',      img: '/badges/11-first-blood.svg',      color: '#dc2626', cost: 2000 },
  { id: 'arena-champion',   name: 'Arena Champion',   img: '/badges/12-arena-champion.svg',   color: '#eab308', cost: 6000 },
  { id: 'streak-keeper',    name: 'Streak Keeper',    img: '/badges/13-streak-keeper.svg',    color: '#f97316', cost: 4000 },
  { id: 'century-club',     name: 'Century Club',     img: '/badges/14-century-club.svg',     color: '#0ea5e9', cost: 8000 },
  { id: 'social-butterfly', name: 'Social Butterfly', img: '/badges/15-social-butterfly.svg', color: '#ec4899', cost: 3000 },
];

export const badgeById = (id: string | null | undefined): Badge | undefined =>
  id ? BADGES.find((b) => b.id === id) : undefined;
