import { createCanvas, drawSticker } from "./canvas";
import type { Encoded } from "./encode";
import { contentBounds, fullRect, rescale, type Rect, type Size } from "./geometry";
import { MARGIN, MAX_SECONDS, SIDE } from "./limits";
import { UserError } from "./source";
import { convert, open } from "./threads";

export type Status = "loading" | "ready" | "working" | "done" | "failed";
export type RatioMode = "free" | "square" | "original";

export interface Item extends Size {
  id: number;
  name: string;
  emoji: string;
  file: Blob | null;
  animated: boolean;
  duration: number;
  crop: Rect;
  ratio: RatioMode;
  onLoad: string;
  start: number;
  length: number;
  poster: ImageBitmap | null;
  status: Status;
  error: string;
  result: (Encoded & { url: string }) | null;
  making: AbortController | null;
}

const POSTER_SIDE = 512;
let nextId = 1;

export const createItem = (name: string, emoji = ""): Item => ({
  id: nextId++,
  name,
  emoji,
  file: null,
  width: 0,
  height: 0,
  animated: false,
  duration: 0,
  crop: { x: 0, y: 0, width: 0, height: 0 },
  ratio: "free",
  onLoad: "",
  start: 0,
  length: 0,
  poster: null,
  status: "loading",
  error: "",
  result: null,
  making: null,
});

export const messageOf = (error: unknown) => {
  if (error instanceof UserError) return error.message;
  console.error(error);
  return "處理失敗，請換一個檔案試試。";
};

function fail(item: Item, error: unknown): void {
  item.status = "failed";
  item.error = messageOf(error);
}

function finish(item: Item, encoded: Encoded): void {
  item.result = { ...encoded, url: URL.createObjectURL(encoded.blob) };
  item.status = "done";
}

export async function loadItem(
  item: Item,
  file: Blob | Promise<Blob>,
  margin: boolean,
): Promise<void> {
  const { signal } = (item.making = new AbortController());
  try {
    item.file = await file;
    const { still, ...opened } = await open(item.file, POSTER_SIDE, margin, signal);
    Object.assign(item, opened);
    item.length = Math.min(opened.duration, MAX_SECONDS);
    item.crop = fullRect(opened);
    item.status = "ready";
    if (still) finish(item, still);
  } catch (error) {
    if (!signal.aborted) fail(item, error);
  }
}

export function discard(item: Item): void {
  item.making?.abort();
  item.making = null;
  if (item.result) URL.revokeObjectURL(item.result.url);
  item.result = null;
}

export function remove(item: Item): void {
  discard(item);
  item.poster?.close();
  item.poster = null;
}

export function invalidate(item: Item): void {
  if (!item.poster) return;
  discard(item);
  item.error = "";
  item.status = "ready";
}

export function setCrop(item: Item, crop: Rect, ratio: RatioMode): void {
  const same = (["x", "y", "width", "height"] as const).every((k) => crop[k] === item.crop[k]);
  item.crop = crop;
  item.ratio = ratio;
  if (!same) invalidate(item);
}

export function contentCrop(item: Item): Rect | null {
  if (item.animated || !item.poster) return null;
  const { width, height } = item.poster;
  const { context } = createCanvas(item.poster, true);
  context.drawImage(item.poster, 0, 0);
  const found = contentBounds(context.getImageData(0, 0, width, height).data, { width, height });
  if (!found || (found.width === width && found.height === height)) return null;
  return rescale(found, item.poster, item);
}

export function drawThumb(
  canvas: HTMLCanvasElement,
  item: Item,
  image: CanvasImageSource & Size,
  margin: boolean,
): void {
  const side = canvas.width;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  const inset = margin ? (MARGIN * side) / SIDE : 0;
  drawSticker(context, image, rescale(item.crop, item, image), side, inset);
}

export async function make(item: Item, margin: boolean): Promise<void> {
  const making = (item.making = new AbortController());
  const { crop, start, length } = item;
  item.status = "working";
  try {
    const encoded = await convert(item.file!, { crop, start, length, margin }, making.signal);
    if (item.making !== making) return;
    finish(item, encoded);
  } catch (error) {
    if (item.making === making) fail(item, error);
  }
}
