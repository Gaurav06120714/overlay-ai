import { test } from "node:test";
import assert from "node:assert/strict";
import { keepOnScreen, clampPopupSize } from "../electron/geometry";

const laptop = { x: 0, y: 25, width: 1512, height: 920 };
const external = { x: 1512, y: 0, width: 2560, height: 1415 };
const size = { width: 560, height: 500 };
const fallback = { x: 476, y: 65 };

test("a position on a connected screen is kept", () => {
  assert.deepEqual(keepOnScreen({ x: 300, y: 100 }, size, [laptop], fallback), { x: 300, y: 100 });
  assert.deepEqual(keepOnScreen({ x: 2000, y: 200 }, size, [laptop, external], fallback), { x: 2000, y: 200 });
});

test("a position on an unplugged monitor falls back to the main screen", () => {
  assert.deepEqual(keepOnScreen({ x: 2000, y: 200 }, size, [laptop], fallback), fallback);
  assert.deepEqual(keepOnScreen({ x: -6000, y: -4000 }, size, [laptop], fallback), fallback);
});

test("mostly off-screen is fine as long as enough of the top bar shows to drag it back", () => {
  assert.deepEqual(keepOnScreen({ x: 1300, y: 100 }, size, [laptop], fallback), { x: 1300, y: 100 }); // 212 px visible
  assert.deepEqual(keepOnScreen({ x: 1450, y: 100 }, size, [laptop], fallback), fallback);             // only 62 px
  assert.deepEqual(keepOnScreen({ x: 300, y: 930 }, size, [laptop], fallback), fallback);              // bar below the screen
});

test("no saved position uses the default", () => {
  assert.deepEqual(keepOnScreen(undefined, size, [laptop], fallback), fallback);
});

test("a resized popup stays usable: wide enough for its buttons, never bigger than the screen", () => {
  assert.deepEqual(clampPopupSize({ width: 760, height: 620 }, laptop), { width: 760, height: 620 });
  assert.deepEqual(clampPopupSize({ width: 100, height: 40 }, laptop), { width: 440, height: 220 });
  assert.deepEqual(clampPopupSize({ width: 5000, height: 5000 }, laptop), { width: 1100, height: 920 });
  assert.deepEqual(clampPopupSize({ width: 900, height: 900 }, { x: 0, y: 0, width: 800, height: 600 }), { width: 800, height: 600 });
});
