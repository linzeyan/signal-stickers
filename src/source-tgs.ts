import { DotLottie } from "@lottiefiles/dotlottie-web";
import wasmUrl from "@lottiefiles/dotlottie-web/dotlottie-player.simd.wasm?url";
import { createCanvas } from "./canvas";
import { SIDE } from "./limits";
import { loadPart, UserError, type Source } from "./source";

async function fetchPlayer(): Promise<void> {
  const response = await fetch(new URL(wasmUrl, location.href));
  if (!response.ok) throw new Error(`player: ${response.status}`);
  DotLottie.setWasmUrl(URL.createObjectURL(await response.blob()));
}

let player: Promise<void> | undefined;

interface Lottie {
  fr: number;
  ip: number;
  op: number;
}

export async function openTgs(file: Blob): Promise<Source> {
  const broken = () => new UserError("這個動態貼圖檔壞了，打不開。");
  const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
  const data = await new Response(stream).text().catch(() => {
    throw broken();
  });
  let lottie: Lottie;
  try {
    lottie = JSON.parse(data);
  } catch {
    throw broken();
  }
  await (player ??= loadPart(fetchPlayer()));
  const size = { width: SIDE, height: SIDE };
  const { canvas } = createCanvas(size, true);
  const drawing = new DotLottie({ canvas, data, useFrameInterpolation: false });
  await new Promise<void>((resolve, reject) => {
    drawing.addEventListener("load", () => resolve());
    drawing.addEventListener("loadError", () => reject(broken()));
  }).catch((error) => {
    drawing.destroy();
    throw error;
  });
  const count = lottie.op - lottie.ip;
  return {
    ...size,
    animated: count > 1,
    duration: count / lottie.fr,
    fps: lottie.fr,
    async *frames(times) {
      for (const time of times) {
        drawing.setFrame(Math.min(count - 1, Math.floor(time * lottie.fr)));
        yield canvas;
      }
    },
    close: () => drawing.destroy(),
  };
}
