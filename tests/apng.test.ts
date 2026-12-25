import { crc32 } from "node:zlib";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { ApngEncoder } from "../src/apng";
import { Histogram } from "../src/palette";
import { frameSeconds } from "../src/source-native";
import { decodeIndexed } from "./png";

const SIDE = 24;
type Color = [number, number, number, number];
const CLEAR: Color = [0, 0, 0, 0];
const RED: Color = [200, 40, 40, 255];
const GLASS: Color = [40, 40, 200, 128];

function picture(paint: (x: number, y: number) => Color): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) rgba.set(paint(x, y), (y * SIDE + x) * 4);
  return rgba;
}

const square = (left: number, color: Color) =>
  picture((x, y) => (x >= left && x < left + 8 && y >= 4 && y < 12 ? color : CLEAR));

async function encode(frames: Uint8ClampedArray[], tolerance = 0, delay = 100) {
  const histogram = new Histogram();
  frames.forEach((frame) => histogram.add(frame));
  const encoder = new ApngEncoder(SIDE, histogram.palette(16), tolerance);
  for (const frame of frames) await encoder.add(frame, delay);
  return { bytes: encoder.finish(), counted: encoder.bytes };
}

test.each([
  ["a square that leaves clear pixels behind", [0, 5, 10].map((x) => square(x, RED))],
  ["see-through pixels", [square(0, GLASS), square(3, GLASS)]],
  ["a square that appears on an empty picture", [picture(() => CLEAR), square(2, RED)]],
  ["a square changing colour in place", [square(2, RED), square(2, GLASS), square(2, RED)]],
])("plays back every frame unchanged: %s", async (_, frames) => {
  const { bytes } = await encode(frames);
  const decoded = decodeIndexed(bytes);
  expect(decoded.frames).toHaveLength(frames.length);
  decoded.frames.forEach(({ rgba }, index) => expect([...rgba]).toEqual([...frames[index]!]));
});

test("loops forever, or Signal refuses the file", async () => {
  const { bytes } = await encode([square(0, RED), square(4, RED)]);
  expect(decodeIndexed(bytes).plays).toBe(0);
});

test("a held picture keeps its time without costing another frame", async () => {
  const { bytes } = await encode([square(0, RED), square(0, RED), square(0, RED), square(4, RED)]);
  expect(decodeIndexed(bytes).frames.map(({ delay }) => delay)).toEqual([0.3, 0.1]);
});

test("fb20261225b: three seconds stay three seconds when a frame is not a whole millisecond", async () => {
  const frames = Array.from({ length: 45 }, (_, i) => square(i % 16, RED));
  const { bytes } = await encode(frames, 0, 3000 / 45);
  const played = decodeIndexed(bytes).frames.reduce((total, { delay }) => total + delay, 0);
  expect(played).toBeCloseTo(3, 6);
});

test("the running size is the real size, because it decides what fits 300 KB", async () => {
  const { bytes, counted } = await encode([square(0, RED), square(4, GLASS), square(9, RED)]);
  expect(Math.abs(bytes.length - counted)).toBeLessThan(8);
});

test("every chunk has a valid checksum", async () => {
  const { bytes } = await encode([square(0, RED), square(4, RED)]);
  const view = new DataView(bytes.buffer);
  for (let at = 8; at < bytes.length;) {
    const end = at + 8 + view.getUint32(at);
    expect(view.getUint32(end)).toBe(crc32(bytes.subarray(at + 4, end)));
    at = end + 4;
  }
});

test("the length of every frame is read from the file, without decoding the pictures", async () => {
  const { bytes } = await encode([0, 5, 10].map((x) => square(x, RED)));
  expect(frameSeconds(bytes.buffer, "image/png")).toEqual([0.1, 0.1, 0.1]);
  const webp = Uint8Array.from(readFileSync("e2e/fixtures/ball.webp"));
  const seconds = frameSeconds(webp.buffer, "image/webp");
  expect(seconds.length).toBeGreaterThan(5);
  expect(seconds.reduce((sum, value) => sum + value)).toBeCloseTo(2, 5);
});
