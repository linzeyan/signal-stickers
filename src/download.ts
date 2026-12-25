import type { Item } from "./item";
import { PACK_SIZE } from "./limits";
import { loadPart } from "./source";

const safe = (name: string) => name.replace(/[\\/:*?"<>|\p{Cc}]/gu, "_").trim();
const stem = (name: string) => name.replace(/\.[^.]+$/, "");

export function fileNames(items: Pick<Item, "name" | "emoji">[]): string[] {
  const digits = String(Math.min(items.length, PACK_SIZE)).length;
  return items.map(({ name, emoji }, index) => {
    const number = String((index % PACK_SIZE) + 1).padStart(digits, "0");
    const folder = items.length > PACK_SIZE ? `第 ${Math.floor(index / PACK_SIZE) + 1} 包/` : "";
    return `${folder}${number}-${safe(emoji || stem(name))}.png`;
  });
}

function save(blob: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export async function download(items: Item[], title: string): Promise<void> {
  if (items.length === 1) return save(items[0]!.result!.blob, `${safe(stem(items[0]!.name))}.png`);
  const { zipSync } = await loadPart(import("fflate"));
  const names = fileNames(items);
  const entries: Record<string, Uint8Array> = {};
  for (const [index, item] of items.entries())
    entries[names[index]!] = new Uint8Array(await item.result!.blob.arrayBuffer());
  const zip = zipSync(entries, { level: 0 }) as Uint8Array<ArrayBuffer>;
  save(new Blob([zip], { type: "application/zip" }), `${safe(title) || "signal-stickers"}.zip`);
}
