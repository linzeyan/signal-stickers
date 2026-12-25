import { decompressFrame, parseGIF } from "gifuct-js";
import { createCanvas } from "./canvas";
import { UserError, type Source } from "./source";

type Parsed = ReturnType<typeof parseGIF>;
type ImageFrame = Extract<Parsed["frames"][number], { image: unknown }>;

const MAX_MARK_BYTES = 64 << 20;

const seconds = (frame: ImageFrame) => {
  const delay = frame.gce?.delay ?? 0;
  return delay <= 1 ? 0.1 : delay / 100;
};

export function openGif(buffer: ArrayBuffer): Source | null {
  let gif: Parsed;
  try {
    gif = parseGIF(buffer);
  } catch {
    throw new UserError("這個 GIF 檔案壞了，打不開。");
  }
  const size = { width: gif.lsd.width, height: gif.lsd.height };
  const images = gif.frames.filter((f): f is ImageFrame => "image" in f);
  if (images.length < 2) return null;
  const ends: number[] = [];
  for (const frame of images) ends.push((ends.at(-1) ?? 0) + seconds(frame));
  const duration = ends.at(-1) ?? 0;

  const screen = createCanvas(size, true);
  const patch = createCanvas(size, true);
  const every = Math.max(
    10,
    Math.ceil((images.length * size.width * size.height * 4) / MAX_MARK_BYTES),
  );
  const marks: { index: number; pixels: ImageData; undo: () => void }[] = [];
  let index = -1;
  let undo = () => {};

  function drawNext() {
    const { context } = screen;
    undo();
    const frame = decompressFrame(images[++index]!, gif.gct, true);
    const { left, top, width, height } = frame.dims;
    const before =
      frame.disposalType === 3 ? context.getImageData(0, 0, size.width, size.height) : null;
    undo = () => {
      if (before) context.putImageData(before, 0, 0);
      else if (frame.disposalType === 2) context.clearRect(left, top, width, height);
    };
    const pixels = new ImageData(frame.patch as Uint8ClampedArray<ArrayBuffer>, width, height);
    patch.context.clearRect(0, 0, size.width, size.height);
    patch.context.putImageData(pixels, 0, 0);
    context.drawImage(patch.canvas, 0, 0, width, height, left, top, width, height);
    if (index && index % every === 0 && index > (marks.at(-1)?.index ?? 0))
      marks.push({ index, undo, pixels: context.getImageData(0, 0, size.width, size.height) });
  }

  function jumpTo(mark: (typeof marks)[number] | undefined) {
    index = mark?.index ?? -1;
    undo = mark?.undo ?? (() => {});
    if (mark) screen.context.putImageData(mark.pixels, 0, 0);
    else screen.context.clearRect(0, 0, size.width, size.height);
  }

  async function* frames(times: number[]) {
    for (const time of times) {
      const next = ends.findIndex((end) => time < end - 1e-6);
      const target = next < 0 ? images.length - 1 : next;
      const mark = marks.findLast((mark) => mark.index <= target);
      if (target < index || (mark && mark.index > index)) jumpTo(mark);
      while (index < target) drawNext();
      yield screen.canvas;
    }
  }

  return {
    ...size,
    animated: true,
    duration,
    fps: images.length / duration,
    frames,
    close() {},
  };
}
