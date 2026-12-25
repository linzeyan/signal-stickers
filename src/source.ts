import type { Size } from "./geometry";

export interface Source extends Size {
  animated: boolean;
  duration: number;
  fps: number;
  frames(times: number[]): AsyncGenerator<CanvasImageSource>;
  close(): void;
}

export class UserError extends Error {}

export const loadPart = <T>(part: Promise<T>): Promise<T> =>
  part.catch(() => {
    throw new UserError("網頁沒有載入完。檢查網路，重新整理後再試一次。");
  });

export type Kind = "gif" | "tgs" | "webm" | "animated-png" | "animated-webp" | "image";

const HEAD = 1 << 20;

const starts = (bytes: Uint8Array, text: string, at = 0) =>
  [...text].every((letter, i) => bytes[at + i] === letter.charCodeAt(0));

function hasChunk(bytes: Uint8Array, wanted: string, before: string): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at + 8 <= bytes.length; at += 12 + view.getUint32(at)) {
    if (starts(bytes, wanted, at + 4)) return true;
    if (starts(bytes, before, at + 4)) return false;
  }
  return false;
}

export function kindOf(bytes: Uint8Array): Kind {
  if (starts(bytes, "GIF8")) return "gif";
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return "tgs";
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3)
    return "webm";
  if (starts(bytes, "PNG", 1) && hasChunk(bytes, "acTL", "IDAT")) return "animated-png";
  if (starts(bytes, "RIFF") && starts(bytes, "WEBPVP8X", 8) && bytes[20]! & 2)
    return "animated-webp";
  return "image";
}

async function openImage(file: Blob): Promise<Source> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new UserError(
      /hei[cf]/.test(file.type)
        ? "這個瀏覽器打不開 HEIC，請用 Safari，或先轉成 JPG。"
        : "打不開這個檔案。請用 PNG、JPG、WebP 或 GIF。",
    );
  });
  return {
    width: bitmap.width,
    height: bitmap.height,
    animated: false,
    duration: 0,
    fps: 0,
    async *frames(times) {
      for (const _ of times) yield bitmap;
    },
    close: () => bitmap.close(),
  };
}

export async function openSource(file: Blob): Promise<Source> {
  const kind = kindOf(new Uint8Array(await file.slice(0, HEAD).arrayBuffer()));
  if (kind === "gif") {
    const { openGif } = await loadPart(import("./source-gif"));
    return openGif(await file.arrayBuffer()) ?? openImage(file);
  }
  if (kind === "tgs") {
    const { openTgs } = await loadPart(import("./source-tgs"));
    return openTgs(file);
  }
  if (kind === "webm") {
    const { openVideo } = await loadPart(import("./source-video"));
    return openVideo(file);
  }
  if (kind === "animated-png" || kind === "animated-webp") {
    const { openAnimatedImage } = await loadPart(import("./source-native"));
    const buffer = await file.arrayBuffer();
    return openAnimatedImage(buffer, kind === "animated-png" ? "image/png" : "image/webp");
  }
  return openImage(file);
}
