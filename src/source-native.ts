import { UserError, type Source } from "./source";

export async function openAnimatedImage(data: ArrayBuffer, type: string): Promise<Source> {
  if (!("ImageDecoder" in globalThis))
    throw new UserError("這個瀏覽器只會讀 GIF 動畫。請改用 Chrome，或先轉成 GIF。");
  const decoder = new ImageDecoder({ data, type });
  await decoder.tracks.ready;
  await decoder.completed;
  const track = decoder.tracks.selectedTrack!;
  const starts: number[] = [];
  let duration = 0;
  let size = { width: 0, height: 0 };
  for (let frameIndex = 0; frameIndex < track.frameCount; frameIndex++) {
    const { image } = await decoder.decode({ frameIndex });
    size = { width: image.displayWidth, height: image.displayHeight };
    starts.push(duration);
    duration += (image.duration || 100_000) / 1e6;
    image.close();
  }
  return {
    ...size,
    animated: track.frameCount > 1,
    duration,
    fps: track.frameCount / duration,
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
