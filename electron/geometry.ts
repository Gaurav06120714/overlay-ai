// Keeps a window where you can reach it, e.g. after an external monitor is unplugged.
export interface Rect { x: number; y: number; width: number; height: number }

/** Clamps a requested popup size to what's usable: wide enough for the buttons, never larger than the screen. */
export function clampPopupSize(size: { width: number; height: number }, workArea: Rect): { width: number; height: number } {
  const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(Math.max(v, lo), Math.max(lo, hi)));
  return { width: clamp(size.width, 440, Math.min(1100, workArea.width)), height: clamp(size.height, 220, workArea.height) };
}

/** Returns `pos` if the window's top bar (where its buttons are) is at least partly on some screen, else `fallback`. */
export function keepOnScreen(pos: { x: number; y: number } | undefined, size: { width: number; height: number },
  workAreas: Rect[], fallback: { x: number; y: number }): { x: number; y: number } {
  if (!pos) return fallback;
  const bar = { x: pos.x, y: pos.y, width: size.width, height: 60 };
  const visible = workAreas.some(a => {
    const w = Math.min(bar.x + bar.width, a.x + a.width) - Math.max(bar.x, a.x);
    const h = Math.min(bar.y + bar.height, a.y + a.height) - Math.max(bar.y, a.y);
    return w >= 120 && h >= 30; // enough of the bar to see it and drag it back
  });
  return visible ? pos : fallback;
}
