import { binOf, type Palette } from "./palette";

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const SOURCE = 0;
const OVER = 1;

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

function chunk(type: string, ...parts: (Uint8Array | number[])[]): Uint8Array {
  const length = parts.reduce((total, part) => total + part.length, 0);
  const bytes = new Uint8Array(length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, length);
  for (let i = 0; i < 4; i++) bytes[4 + i] = type.charCodeAt(i);
  let offset = 8;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  let crc = 0xffffffff;
  for (let i = 4; i < offset; i++) crc = CRC[(crc ^ bytes[i]!) & 255]! ^ (crc >>> 8);
  view.setUint32(offset, (crc ^ 0xffffffff) >>> 0);
  return bytes;
}

const u32 = (value: number) => [
  value >>> 24,
  (value >>> 16) & 255,
  (value >>> 8) & 255,
  value & 255,
];
const u16 = (value: number) => [(value >>> 8) & 255, value & 255];

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
  blend: number;
  delay: number;
  data: Uint8Array;
}

export class ApngEncoder {
  #side: number;
  #palette: Palette;
  #tolerance: number;
  #shown: Uint8Array;
  #next: Uint8Array;
  #regions: Region[] = [];
  bytes = 0;

  constructor(side: number, palette: Palette, tolerance: number) {
    this.#side = side;
    this.#palette = palette;
    this.#tolerance = tolerance * tolerance;
    this.#shown = new Uint8Array(side * side);
    this.#next = new Uint8Array(side * side);
    this.bytes = 8 + 25 + 20 + 12 + palette.size * 4 + 12 + 12;
  }

  async add(rgba: Uint8ClampedArray, delay: number): Promise<void> {
    const side = this.#side;
    const { colors } = this.#palette;
    const shown = this.#shown;
    const next = this.#next;
    const first = this.#regions.length === 0;
    let left = side;
    let right = -1;
    let top = side;
    let bottom = -1;
    let solid = true;
    for (let i = 0, at = 0; i < next.length; i++, at += 4) {
      const a = rgba[at + 3]!;
      const r = rgba[at]!;
      const g = rgba[at + 1]!;
      const b = rgba[at + 2]!;
      const before = shown[i]!;
      let index = 0;
      if (a >= 8) {
        const near = (candidate: number) => {
          const c = candidate * 4;
          const distance =
            (r - colors[c]!) ** 2 +
            (g - colors[c + 1]!) ** 2 +
            (b - colors[c + 2]!) ** 2 +
            (a - colors[c + 3]!) ** 2;
          return candidate !== 0 && distance < this.#tolerance;
        };
        const beside = i % side ? next[i - 1]! : 0;
        const above = i >= side ? next[i - side]! : 0;
        index = near(before)
          ? before
          : near(beside)
            ? beside
            : near(above)
              ? above
              : this.#palette.indexOf(binOf(r, g, b, a));
      }
      next[i] = index;
      if (index === before && !first) continue;
      const x = i % side;
      const y = (i / side) | 0;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      if (solid && colors[index * 4 + 3] !== 255) solid = false;
    }
    if (right < 0) {
      this.#regions.at(-1)!.delay += delay;
      return;
    }
    const width = right - left + 1;
    const height = bottom - top + 1;
    const blend = solid && !first ? OVER : SOURCE;
    const rows = new Uint8Array((width + 1) * height);
    for (let y = 0; y < height; y++) {
      const from = (top + y) * side + left;
      const to = y * (width + 1) + 1;
      for (let x = 0; x < width; x++) {
        const index = next[from + x]!;
        rows[to + x] = blend === OVER && index === shown[from + x] ? 0 : index;
      }
    }
    const data = await deflate(rows);
    this.#regions.push({ x: left, y: top, width, height, blend, delay, data });
    this.bytes += data.length + 54;
    [this.#shown, this.#next] = [next, shown];
  }

  finish(): Uint8Array<ArrayBuffer> {
    const side = this.#side;
    const { colors, size } = this.#palette;
    const rgb = new Uint8Array(size * 3);
    const alpha = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      rgb.set(colors.subarray(i * 4, i * 4 + 3), i * 3);
      alpha[i] = colors[i * 4 + 3]!;
    }
    const parts = [
      Uint8Array.from(SIGNATURE),
      chunk("IHDR", u32(side), u32(side), [8, 3, 0, 0, 0]),
      chunk("acTL", u32(this.#regions.length), u32(0)),
      chunk("PLTE", rgb),
      chunk("tRNS", alpha),
    ];
    let sequence = 0;
    let played = 0;
    let told = 0;
    this.#regions.forEach(({ x, y, width, height, blend, delay, data }, index) => {
      played += delay;
      const wait = Math.round(played) - told;
      told += wait;
      parts.push(
        chunk(
          "fcTL",
          u32(sequence++),
          u32(width),
          u32(height),
          u32(x),
          u32(y),
          u16(wait),
          u16(1000),
          [0, blend],
        ),
      );
      if (index === 0) parts.push(chunk("IDAT", data));
      else parts.push(chunk("fdAT", u32(sequence++), data));
    });
    parts.push(chunk("IEND"));
    const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.length;
    }
    return bytes;
  }
}
