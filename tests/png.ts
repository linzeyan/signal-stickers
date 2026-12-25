import { inflateSync } from "node:zlib";

export interface Png {
  width: number;
  height: number;
  plays: number | null;
  frames: { rgba: Uint8Array; delay: number }[];
}

export function chunksOf(bytes: Uint8Array): { type: string; data: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    chunks.push({ type, data: bytes.subarray(at + 8, at + 8 + length) });
    at += length + 12;
  }
  return chunks;
}

export function animationOf(bytes: Uint8Array) {
  const chunks = chunksOf(bytes);
  const read = (data: Uint8Array, at: number) =>
    new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(at);
  const header = chunks.find(({ type }) => type === "IHDR")!.data;
  const control = chunks.find(({ type }) => type === "acTL")?.data;
  const delays = chunks
    .filter(({ type }) => type === "fcTL")
    .map(({ data }) => (data[20]! * 256 + data[21]!) / (data[22]! * 256 + data[23]!));
  return {
    width: read(header, 0),
    height: read(header, 4),
    frames: control ? read(control, 0) : 1,
    plays: control ? read(control, 4) : null,
    seconds: delays.reduce((total, delay) => total + delay, 0),
  };
}

export function decodeIndexed(bytes: Uint8Array): Png {
  const chunks = chunksOf(bytes);
  const { width, height, plays } = animationOf(bytes);
  const palette = chunks.find(({ type }) => type === "PLTE")!.data;
  const alpha = chunks.find(({ type }) => type === "tRNS")!.data;
  const canvas = new Uint8Array(width * height * 4);
  const frames: Png["frames"] = [];
  let control: DataView = new DataView(new ArrayBuffer(26));
  for (const { type, data } of chunks) {
    if (type === "fcTL") control = new DataView(data.buffer, data.byteOffset, data.length);
    if (type !== "IDAT" && type !== "fdAT") continue;
    const rows = inflateSync(type === "IDAT" ? data : data.subarray(4));
    const [w, h, left, top] = [4, 8, 12, 16].map((at) => control.getUint32(at)) as number[];
    const over = control.getUint8(25) === 1;
    if (rows.length !== (w! + 1) * h!) throw new Error("wrong image data length");
    for (let y = 0; y < h!; y++)
      for (let x = 0; x < w!; x++) {
        const index = rows[y * (w! + 1) + 1 + x]!;
        if (over && alpha[index] === 0) continue;
        if (over && alpha[index] !== 255) throw new Error("blending is not expected here");
        const at = ((top! + y) * width + left! + x) * 4;
        canvas.set(palette.subarray(index * 3, index * 3 + 3), at);
        canvas[at + 3] = alpha[index]!;
      }
    frames.push({ rgba: canvas.slice(), delay: control.getUint16(20) / control.getUint16(22) });
  }
  return { width, height, plays, frames };
}
