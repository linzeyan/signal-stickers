import { placement, type Rect, type Size } from "./geometry";

export function createCanvas({ width, height }: Size, readback = false) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: readback })!;
  context.imageSmoothingQuality = "high";
  return { canvas, context };
}

type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export function drawArea(context: Context, image: CanvasImageSource, crop: Rect, to: Rect): void {
  let from = image;
  let area = crop;
  while (area.width > to.width * 2 && area.height > to.height * 2) {
    const half = { width: Math.ceil(area.width / 2), height: Math.ceil(area.height / 2) };
    const step = createCanvas(half);
    step.context.drawImage(
      from,
      area.x,
      area.y,
      area.width,
      area.height,
      0,
      0,
      half.width,
      half.height,
    );
    from = step.canvas;
    area = { x: 0, y: 0, ...half };
  }
  context.drawImage(from, area.x, area.y, area.width, area.height, to.x, to.y, to.width, to.height);
}

export function drawSticker(
  context: Context,
  image: CanvasImageSource,
  crop: Rect,
  side: number,
  margin: number,
): void {
  context.clearRect(0, 0, side, side);
  drawArea(context, image, crop, placement(crop, side, margin));
}
