import { UserError } from "./source";

export const API_URL = import.meta.env.VITE_API_URL ?? "";

export interface PackSticker {
  id: string;
  emoji: string;
}

export interface Pack {
  title: string;
  stickers: PackSticker[];
}

const TRIES = 3;

export function packName(text: string): string | null {
  const link = /add(?:stickers|emoji)(?:\/|\?set=)([a-z]\w{0,63})/i.exec(text);
  return (link ?? /^\s*([a-z]\w{0,63})\s*$/i.exec(text))?.[1] ?? null;
}

const pause = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

async function get(path: string): Promise<Response> {
  for (let tries = 1; ; tries++) {
    const response = await fetch(API_URL + path).catch(() => null);
    if (response?.ok) return response;
    if (response?.status === 404) throw new UserError("找不到這個貼圖包。檢查連結有沒有打錯。");
    if (tries === TRIES) throw new UserError("連不上 Telegram，過一會兒再試。");
    const wait = Number(response?.headers.get("retry-after"));
    await pause(wait || tries);
  }
}

export const fetchPack = async (name: string): Promise<Pack> =>
  (await get(`/packs/${name}`)).json();

export const fetchSticker = async (id: string): Promise<Blob> => (await get(`/files/${id}`)).blob();
