import { ApngEncoder } from "./apng";
import { createCanvas, drawSticker } from "./canvas";
import type { Rect } from "./geometry";
import { MARGIN, MAX_BYTES, SIDE } from "./limits";
import { Histogram, type Palette } from "./palette";
import { UserError, type Source } from "./source";

export interface Options {
  crop: Rect;
  margin: boolean;
  start: number;
  length: number;
}

export interface Encoded {
  blob: Blob;
  side: number;
  fps: number;
}

type Step = readonly [side: number, fps: number, colors: number, tolerance: number];

const LADDER: Step[] = [
  [512, 30, 256, 4],
  [512, 25, 256, 6],
  [512, 20, 256, 8],
  [512, 20, 128, 10],
  [512, 15, 128, 10],
  [400, 20, 128, 10],
  [400, 15, 128, 10],
  [320, 20, 128, 10],
  [320, 15, 96, 10],
  [320, 15, 64, 14],
  [288, 15, 64, 16],
  [256, 15, 64, 18],
  [256, 12, 64, 24],
  [256, 10, 64, 26],
  [224, 10, 64, 28],
  [200, 10, 64, 30],
  [200, 8, 64, 32],
  [176, 8, 48, 34],
  [160, 8, 32, 40],
  [128, 8, 32, 48],
  [128, 5, 16, 48],
];

const SAMPLE = { side: 128, fps: 12 };

async function* pixels(source: Source, options: Options, side: number, times: number[]) {
  const { context } = createCanvas({ width: side, height: side }, true);
  const margin = options.margin ? Math.round((MARGIN * side) / SIDE) : 0;
  for await (const frame of source.frames(times)) {
    drawSticker(context, frame, options.crop, side, margin);
    yield context.getImageData(0, 0, side, side).data;
  }
}

function timesAt(fps: number, { start, length }: Options): number[] {
  const count = Math.max(1, Math.round(length * fps));
  return Array.from({ length: count }, (_, i) => start + (i * length) / count + 1e-4);
}

async function encodeStill(source: Source, options: Options): Promise<Encoded> {
  const { canvas, context } = createCanvas({ width: SIDE, height: SIDE });
  for await (const frame of source.frames([0]))
    drawSticker(context, frame, options.crop, SIDE, options.margin ? MARGIN : 0);
  return { blob: await canvas.convertToBlob({ type: "image/png" }), side: SIDE, fps: 0 };
}

async function encodeAnimated(
  source: Source,
  options: Options,
  signal: AbortSignal,
): Promise<Encoded> {
  const histogram = new Histogram();
  const sampled = timesAt(Math.min(SAMPLE.fps, source.fps), options);
  for await (const rgba of pixels(source, options, SAMPLE.side, sampled)) {
    signal.throwIfAborted();
    histogram.add(rgba);
  }
  const palettes = new Map<number, Palette>();

  async function attempt([side, wanted, colors, tolerance]: Step): Promise<Encoded | null> {
    const fps = Math.min(wanted, source.fps);
    const times = timesAt(fps, options);
    const palette = palettes.get(colors) ?? histogram.palette(colors);
    palettes.set(colors, palette);
    const encoder = new ApngEncoder(side, palette, tolerance);
    for await (const rgba of pixels(source, options, side, times)) {
      signal.throwIfAborted();
      await encoder.add(rgba, (options.length * 1000) / times.length);
      if (encoder.bytes > MAX_BYTES) return null;
    }
    return { blob: new Blob([encoder.finish()], { type: "image/png" }), side, fps };
  }

  let best: Encoded | null = null;
  let low = 0;
  let high = LADDER.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const encoded = await attempt(LADDER[middle]!);
    if (encoded) {
      best = encoded;
      high = middle - 1;
    } else low = middle + 1;
  }
  if (!best) throw new UserError("壓不到 300 KB。把片段縮短，或裁小一點再試。");
  return best;
}

export const encode = (source: Source, options: Options, signal: AbortSignal) =>
  source.animated ? encodeAnimated(source, options, signal) : encodeStill(source, options);
