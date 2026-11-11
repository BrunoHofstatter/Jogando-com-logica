import { expect, it } from "vitest";
import { arrowPath, popupSides, type Rect } from "./pointerGeometry";

it("stops outside source and destination edges rather than crossing their symbols", () => {
  const from = { left: 0, top: 0, width: 40, height: 40 };
  expect(arrowPath(from, { ...from, left: 100 }, 4)).toBe("M 44 20 L 96 20");
  expect(arrowPath(from, { ...from, top: 100 }, 4)).toBe("M 20 44 L 20 96");
});

it.each([[1000, 600], [600, 1000], [1600, 500]])("uses undistorted scene units on a %s by %s scene", (width, height) => {
  const from: Rect = { left: width * .1, top: height * .1, width: width * .1, height: height * .1 };
  const to: Rect = { left: width * .6, top: height * .6, width: width * .2, height: height * .2 };
  const path = arrowPath(from, to, 3)!;
  const [sx, sy, ex, ey] = path.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  expect(sx).toBeGreaterThan(from.left); expect(sy).toBeGreaterThan(from.top);
  expect(ex).toBeLessThan(to.left + to.width); expect(ey).toBeLessThan(to.top + to.height);
  // Collinear endpoints in scene units; stretching a 100x100 canvas would change this angle.
  expect((ey - sy) / (ex - sx)).toBeCloseTo(height / width, 2);
});

it("renders a self-send as an outside loop instead of an invisible zero-length arrow", () => {
  const board = { left: 100, top: 100, width: 180, height: 180 };
  const path = arrowPath({ left: 165, top: 165, width: 50, height: 50 }, board, 3)!;
  expect(path).toContain(" C ");
  const coords = path.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  expect(coords[2]).toBeGreaterThan(280);
  expect(coords[6]).toBe(283);
  expect(path).not.toMatch(/NaN|Infinity/);
});

it("omits unmeasurable and overlapping non-nested targets", () => {
  expect(arrowPath({ left: 0, top: 0, width: 0, height: 10 }, { left: 50, top: 50, width: 10, height: 10 }, 2)).toBeNull();
  expect(arrowPath({ left: 0, top: 0, width: 40, height: 40 }, { left: 30, top: 0, width: 40, height: 40 }, 2)).toBeNull();
});

it.each(Array.from({ length: 9 }, (_, i) => i))("places popups by board %s on both axes", board => {
  const primary = popupSides(board), secondary = popupSides(board, true);
  expect(primary[0]).toBe(board % 3 === 2 ? "right" : "left");
  expect(primary[1]).toBe(board >= 6 ? "below" : "above");
  expect(secondary[0]).not.toBe(primary[0]); expect(secondary[1]).not.toBe(primary[1]);
});
