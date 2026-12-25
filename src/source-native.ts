import { UserError, type Source } from "./source";

const ANMF = 0x414e4d46;
const FCTL = 0x6663544c;

export function frameSeconds(data: ArrayBuffer, type: string): number[] {
  const view = new DataView(data);
  const found: number[] = [];
  if (type === "image/webp")
    for (let at = 12, size = 0; at + 24 <= data.byteLength; at += 8 + size + (size & 1)) {
      size = view.getUint32(at + 4, true);
      if (view.getUint32(at) === ANMF)
        found.push((view.getUint32(at + 20, true) & 0xffffff) / 1000);
    }
  else
    for (let at = 8; at + 34 <= data.byteLength; at += 12 + view.getUint32(at))
      if (view.getUint32(at + 4) === FCTL)
        found.push(view.getUint16(at + 28) / (view.getUint16(at + 30) || 100));
  return found.map((seconds) => seconds || 0.1);
}

export async function openAnimatedImage(data: ArrayBuffer, type: string): Promise<Source> {
  if (!("ImageDecoder" in globalThis))
    throw new UserError("這個瀏覽器只會讀 GIF 動畫。請改用 Chrome，或先轉成 GIF。");
  const starts: number[] = [];
  let duration = 0;
  for (const seconds of frameSeconds(data, type)) {
    starts.push(duration);
    duration += seconds;
  }
  const decoder = new ImageDecoder({ data, type });
  const { image } = await decoder.decode();
  const size = { width: image.displayWidth, height: image.displayHeight };
  image.close();
  return {
    ...size,
    animated: starts.length > 1,
    duration,
    fps: starts.length / duration,
    async *frames(times) {
      for (const time of times) {
        const frameIndex = Math.max(
          0,
          starts.findLastIndex((start) => start <= time),
        );
        const { image } = await decoder.decode({ frameIndex });
        try {
          yield image;
        } finally {
          image.close();
        }
      }
    },
    close: () => decoder.close(),
  };
}
