import { expect, test } from "vitest";
import { contentBounds, moveBy, placement, rescale, resize } from "../src/geometry";

test.each([
  [
    { width: 1200, height: 800 },
    { x: 16, y: 96, width: 480, height: 320 },
  ],
  [
    { width: 50, height: 100 },
    { x: 136, y: 16, width: 240, height: 480 },
  ],
  [
    { width: 4000, height: 1 },
    { x: 16, y: 255, width: 480, height: 1 },
  ],
])("fits %o inside Signal's 16 px margin, centred", (crop, expected) =>
  expect(placement(crop, 512, 16)).toEqual(expected),
);

test("without the margin the long side touches both edges", () =>
  expect(placement({ width: 300, height: 300 }, 512, 0)).toEqual({
    x: 0,
    y: 0,
    width: 512,
    height: 512,
  }));

test("a locked ratio survives dragging past the picture", () => {
  const box = resize(
    { x: 0, y: 0, width: 100, height: 100 },
    "se",
    900,
    900,
    { width: 400, height: 300 },
    1,
  );
  expect(box).toEqual({ x: 0, y: 0, width: 300, height: 300 });
});

test("a crop found on the small preview never loses a pixel of the full picture", () => {
  const found = rescale(
    { x: 1, y: 1, width: 2, height: 2 },
    { width: 10, height: 10 },
    { width: 95, height: 95 },
  );
  expect(found).toEqual({ x: 9, y: 9, width: 20, height: 20 });
});

test("an empty picture has no content to crop to", () =>
  expect(contentBounds(new Uint8ClampedArray(64), { width: 4, height: 4 })).toBeNull());

const bounds = { width: 1000, height: 600 };
const crop = { x: 100, y: 100, width: 400, height: 200 };

test.each(["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const)(
  "dragging the %s edge never leaves the picture, however far the pointer goes",
  (handle) => {
    for (const ratio of [null, 1, 16 / 9])
      for (const [dx, dy] of [
        [5000, 5000],
        [-5000, -5000],
        [5000, -5000],
        [37, -12],
      ] as const) {
        const r = resize(crop, handle, dx, dy, bounds, ratio);
        expect(Math.min(r.x, r.y)).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(bounds.width);
        expect(r.y + r.height).toBeLessThanOrEqual(bounds.height);
        expect(Math.min(r.width, r.height)).toBeGreaterThan(0);
      }
  },
);

test("moving stops at the edge, and the opposite corner stays still while resizing", () => {
  expect(moveBy(crop, 9999, 9999, bounds)).toEqual({ ...crop, x: 600, y: 400 });
  expect(resize(crop, "nw", 50, 30, bounds, null)).toEqual({
    x: 150,
    y: 130,
    width: 350,
    height: 170,
  });
});
