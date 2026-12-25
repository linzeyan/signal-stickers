import { createCanvas, drawArea } from "./canvas";
import { encode, type Options } from "./encode";
import { fullRect, type Size } from "./geometry";
import { openSource, UserError, type Source } from "./source";

export type Request =
  | { type: "open"; file: Blob; side: number }
  | { type: "frame"; file: Blob; side: number; time: number }
  | { type: "convert"; file: Blob; options: Options };

export type Incoming = { id: number; request: Request } | { id: number; cancel: true };
export type Outgoing = { id: number; value: unknown } | { id: number; error: string };

export interface Opened extends Size {
  animated: boolean;
  duration: number;
  poster: ImageBitmap;
}

const scope = globalThis as unknown as {
  postMessage(message: Outgoing, transfer?: Transferable[]): void;
  onmessage: (event: MessageEvent<Incoming>) => void;
};

const running = new Map<number, AbortController>();

async function shot(source: Source, time: number, side: number): Promise<ImageBitmap> {
  const scale = Math.min(1, side / Math.max(source.width, source.height));
  const size = {
    width: Math.max(1, Math.round(source.width * scale)),
    height: Math.max(1, Math.round(source.height * scale)),
  };
  for await (const frame of source.frames([time + 1e-4])) {
    const { canvas, context } = createCanvas(size);
    drawArea(context, frame, fullRect(source), fullRect(size));
    return canvas.transferToImageBitmap();
  }
  throw new UserError("這個檔案裡沒有畫面。");
}

async function answer(request: Request, signal: AbortSignal) {
  const source = await openSource(request.file);
  try {
    if (request.type === "convert") return await encode(source, request.options, signal);
    if (request.type === "frame") return await shot(source, request.time, request.side);
    const { width, height, animated, duration } = source;
    return { width, height, animated, duration, poster: await shot(source, 0, request.side) };
  } finally {
    source.close();
  }
}

scope.onmessage = async ({ data }) => {
  if ("cancel" in data) return running.get(data.id)?.abort();
  const { id, request } = data;
  const controller = new AbortController();
  running.set(id, controller);
  try {
    scope.postMessage({ id, value: await answer(request, controller.signal) });
  } catch (error) {
    if (!(error instanceof UserError) && !controller.signal.aborted) console.error(error);
    const message = error instanceof UserError ? error.message : "處理失敗，請換一個檔案試試。";
    scope.postMessage({ id, error: message });
  }
  running.delete(id);
};
