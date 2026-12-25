import { BlobSource, CanvasSink, Input, WEBM } from "mediabunny";
import { UserError, type Source } from "./source";

export async function openVideo(file: Blob): Promise<Source> {
  const input = new Input({ source: new BlobSource(file), formats: [WEBM] });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode()))
      throw new UserError("這個瀏覽器不能解這種動態貼圖，請用 Chrome 或 Safari。");
    const [width, height, first, end, stats] = await Promise.all([
      track.getDisplayWidth(),
      track.getDisplayHeight(),
      track.getFirstTimestamp(),
      track.computeDuration(),
      track.computePacketStats(120),
    ]);
    return {
      width,
      height,
      animated: true,
      duration: end - first,
      fps: stats.averagePacketRate,
      async *frames(times) {
        const sink = new CanvasSink(track, { alpha: true, poolSize: 1 });
        for await (const frame of sink.canvasesAtTimestamps(times.map((t) => first + t)))
          if (frame) yield frame.canvas;
      },
      close: () => input.dispose(),
    };
  } catch (error) {
    input.dispose();
    throw error instanceof UserError ? error : new UserError("這個動態貼圖檔壞了，打不開。");
  }
}
