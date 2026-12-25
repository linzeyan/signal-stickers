export interface Size {
  width: number;
  height: number;
}
export interface Rect extends Size {
  x: number;
  y: number;
}
export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const MIN_CROP = 16;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const rounded = (r: Rect): Rect => ({
  x: Math.round(r.x),
  y: Math.round(r.y),
  width: Math.round(r.width),
  height: Math.round(r.height),
});

export const fullRect = ({ width, height }: Size): Rect => ({ x: 0, y: 0, width, height });

export function centeredRatio(bounds: Size, ratio: number): Rect {
  const width = Math.min(bounds.width, bounds.height * ratio);
  const height = width / ratio;
  return rounded({ x: (bounds.width - width) / 2, y: (bounds.height - height) / 2, width, height });
}

export function placement(crop: Size, side: number, margin: number): Rect {
  const room = side - 2 * margin;
  const scale = room / Math.max(crop.width, crop.height);
  const width = Math.max(1, Math.round(crop.width * scale));
  const height = Math.max(1, Math.round(crop.height * scale));
  return { x: (side - width) >> 1, y: (side - height) >> 1, width, height };
}

export function moveBy(r: Rect, dx: number, dy: number, bounds: Size): Rect {
  return rounded({
    ...r,
    x: clamp(r.x + dx, 0, bounds.width - r.width),
    y: clamp(r.y + dy, 0, bounds.height - r.height),
  });
}

export function resize(
  r: Rect,
  handle: Handle,
  dx: number,
  dy: number,
  bounds: Size,
  ratio: number | null,
): Rect {
  const west = handle.includes("w");
  const north = handle.includes("n");
  const horizontal = west || handle.includes("e");
  const vertical = north || handle.includes("s");
  const right = r.x + r.width;
  const bottom = r.y + r.height;
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  const roomX = !horizontal
    ? 2 * Math.min(cx, bounds.width - cx)
    : west
      ? right
      : bounds.width - r.x;
  const roomY = !vertical
    ? 2 * Math.min(cy, bounds.height - cy)
    : north
      ? bottom
      : bounds.height - r.y;
  let width = r.width + (horizontal ? (west ? -dx : dx) : 0);
  let height = r.height + (vertical ? (north ? -dy : dy) : 0);
  if (ratio) {
    if (!horizontal) width = height * ratio;
    else if (vertical) width = Math.max(width, height * ratio);
    const max = Math.min(roomX, roomY * ratio);
    width = clamp(width, Math.min(max, MIN_CROP * Math.max(1, ratio)), max);
    height = width / ratio;
  } else {
    if (horizontal) width = clamp(width, Math.min(MIN_CROP, roomX), roomX);
    if (vertical) height = clamp(height, Math.min(MIN_CROP, roomY), roomY);
  }
  return rounded({
    x: horizontal ? (west ? right - width : r.x) : ratio ? cx - width / 2 : r.x,
    y: vertical ? (north ? bottom - height : r.y) : ratio ? cy - height / 2 : r.y,
    width,
    height,
  });
}

export function rescale(r: Rect, from: Size, to: Size): Rect {
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  const x = Math.floor(r.x * sx);
  const y = Math.floor(r.y * sy);
  return {
    x,
    y,
    width: Math.max(1, Math.min(to.width, Math.ceil((r.x + r.width) * sx)) - x),
    height: Math.max(1, Math.min(to.height, Math.ceil((r.y + r.height) * sy)) - y),
  };
}

export function contentBounds(rgba: Uint8ClampedArray, { width, height }: Size): Rect | null {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3]! <= 8) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}
