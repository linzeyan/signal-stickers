import { decompressFrame, parseGIF } from "gifuct-js";
import { createCanvas } from "./canvas";
import { UserError, type Source } from "./source";

type Parsed = ReturnType<typeof parseGIF>;
type ImageFrame = Extract<Parsed["frames"][number], { image: unknown }>;

const seconds = (frame: ImageFrame) => {
  const delay = frame.gce?.delay ?? 0;
  return delay <= 1 ? 0.1 : delay / 100;
};

export function openGif(buffer: ArrayBuffer): Source {
  let gif: Parsed;
  try {
    gif = parseGIF(buffer);
  } catch {
    throw new UserError("這個 GIF 檔案壞了，打不開。");
  }
  const size = { width: gif.lsd.width, height: gif.lsd.height };
  const images = gif.frames.filter((f): f is ImageFrame => "image" in f);
  const ends: number[] = [];
  for (const frame of images) ends.push((ends.at(-1) ?? 0) + seconds(frame));
  const duration = ends.at(-1) ?? 0;

  async function* frames(times: number[]) {
    const { canvas, context } = createCanvas(size, true);
    const patch = createCanvas(size, true);
    let index = -1;
    let undo = () => {};
    for (const time of times) {
      const next = ends.findIndex((end) => time < end - 1e-6);
      const target = next < 0 ? images.length - 1 : next;
      if (target < index) {
        context.clearRect(0, 0, size.width, size.height);
        index = -1;
        undo = () => {};
      }
      while (index < target) {
        undo();
        const frame = decompressFrame(images[++index]!, gif.gct, true);
        const { left, top, width, height } = frame.dims;
        const before =
          frame.disposalType === 3 ? context.getImageData(0, 0, size.width, size.height) : null;
        undo = () => {
          if (before) context.putImageData(before, 0, 0);
          else if (frame.disposalType === 2) context.clearRect(left, top, width, height);
        };
        const pixels = patch.context.createImageData(width, height);
        pixels.data.set(frame.patch);
        patch.context.clearRect(0, 0, size.width, size.height);
        patch.context.putImageData(pixels, 0, 0);
        context.drawImage(patch.canvas, 0, 0, width, height, left, top, width, height);
      }
      yield canvas;
    }
  }

  return {
    ...size,
    animated: images.length > 1,
    duration,
    fps: images.length / duration,
    frames,
    close() {},
  };
}
