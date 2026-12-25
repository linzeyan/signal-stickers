import { download } from "./download";
import { createEditor } from "./editor";
import { centeredRatio, fullRect, rescale } from "./geometry";
import {
  contentCrop,
  createItem,
  drawThumb,
  invalidate,
  loadItem,
  make,
  messageOf,
  remove,
  setCrop,
  type Item,
} from "./item";
import { PACK_SIZE } from "./limits";
import { API_URL, fetchPack, fetchSticker, packName } from "./telegram";
import { MAKERS } from "./threads";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const drop = $("drop");
const files = $<HTMLInputElement>("files");
const telegram = $<HTMLFormElement>("telegram");
const packLink = $<HTMLInputElement>("pack-link");
const packRead = $<HTMLButtonElement>("pack-read");
const packNote = $("pack-note");
const margin = $<HTMLInputElement>("margin");
const work = $("work");
const sheet = $("sheet");
const bar = $("bar");
const status = $("status");
const progress = $<HTMLProgressElement>("progress");
const action = $<HTMLButtonElement>("action");

const THUMB = 288;
const DOWNLOADS = 6;
const PACK_NOTE = packNote.textContent!;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

let items: Item[] = [];
let tiles = new Map<number, HTMLElement>();
let making = 0;
let message = "";
let title = "";

const editable = () => items.filter((item) => item.poster);
const usable = () => items.filter((item) => item.status !== "failed");

function createTile(item: Item): HTMLElement {
  const tile = document.createElement("li");
  tile.innerHTML = `
    <button type="button" class="sticker"><canvas width="${THUMB}" height="${THUMB}"></canvas><img alt="" hidden /></button>
    <button type="button" class="icon-button remove">
      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
    <div class="strip"><p class="name"></p><p class="state"></p></div>`;
  tile.querySelector(".name")!.textContent = item.emoji || item.name;
  tile.querySelector(".sticker")!.setAttribute("aria-label", `裁切 ${item.name}`);
  tile.querySelector(".remove")!.setAttribute("aria-label", `移除 ${item.name}`);
  tile.querySelector(".sticker")!.addEventListener("click", () => editor.open(item));
  tile.querySelector(".remove")!.addEventListener("click", () => {
    remove(item);
    items = items.filter((other) => other !== item);
    tiles.delete(item.id);
    tile.remove();
    message = "";
    render();
  });
  return tile;
}

function describe({ status, error, result, animated, length }: Item): string {
  if (status === "failed") return error;
  if (status === "loading") return "讀取中";
  if (status !== "done") return animated ? "製作動畫中" : "製作中";
  if (!animated) return "靜態";
  const soft = result!.side < 256 ? "，畫質降低" : "";
  return `動態 ${length.toFixed(1)} 秒${soft}`;
}

function paint(item: Item) {
  const tile = tiles.get(item.id);
  if (!tile) return;
  tile.dataset.status = item.status;
  tile.querySelector(".state")!.textContent = describe(item);
  tile.querySelector<HTMLButtonElement>(".sticker")!.disabled = !item.poster;
  const image = tile.querySelector("img")!;
  const canvas = tile.querySelector("canvas")!;
  const moving = item.animated && item.result !== null && !still;
  image.hidden = !moving;
  canvas.hidden = moving;
  if (moving) image.src = item.result!.url;
  else if (item.poster) drawThumb(canvas, item, item.poster, margin.checked);
}

function summary(ready: number): string {
  const failed = items.length - usable().length;
  const packs = Math.ceil(ready / PACK_SIZE);
  const split = packs > 1 ? `一包最多 ${PACK_SIZE} 張，會分成 ${packs} 包。` : "";
  if (failed) return `${failed} 張做不出來${ready ? "，其他都好了" : ""}。${split}`;
  return `做好了。${split || "點圖片可以裁切。"}`;
}

function render() {
  const any = items.length > 0;
  document.body.classList.toggle("has-items", any);
  work.hidden = bar.hidden = !any;
  $("drop-title").textContent = any ? "再加圖片" : "選擇圖片或 GIF";
  const wanted = usable();
  const ready = wanted.filter((item) => item.result).length;
  const busy = ready < wanted.length;
  status.textContent = busy
    ? `正在製作，完成 ${ready} / ${wanted.length}`
    : message || summary(ready);
  progress.max = wanted.length || 1;
  progress.value = ready;
  progress.hidden = !busy;
  action.hidden = !wanted.length;
  action.disabled = busy;
  action.textContent = wanted.length > 1 ? `下載 ZIP（${wanted.length} 張）` : "下載 PNG";
}

function pump() {
  for (const item of items) {
    if (making >= MAKERS || editor.isOpen()) break;
    if (item.status !== "ready") continue;
    making++;
    void make(item, margin.checked).then(() => {
      making--;
      paint(item);
      render();
      pump();
    });
    paint(item);
  }
  render();
}

function append(item: Item) {
  const tile = createTile(item);
  items.push(item);
  tiles.set(item.id, tile);
  sheet.append(tile);
  paint(item);
}

async function read(item: Item, file: Blob | Promise<Blob>) {
  const wanted = margin.checked;
  await loadItem(item, file, wanted);
  if (!tiles.has(item.id)) return remove(item);
  if (wanted !== margin.checked) invalidate(item);
  if (item.poster && item.onLoad) crops[item.onLoad]!(item);
  paint(item);
  pump();
}

function add(list: Iterable<File>) {
  const given = [...list];
  if (!given.length) return;
  message = "";
  for (const file of given) {
    const item = createItem(file.name);
    append(item);
    void read(item, file);
  }
  render();
}

async function importPack(name: string) {
  const pack = await fetchPack(name);
  title ||= pack.title;
  message = "";
  const queue = pack.stickers.map(({ id, emoji }, index) => {
    const item = createItem(`${pack.title} ${index + 1}`, emoji);
    append(item);
    return { id, item };
  });
  render();
  const lane = async () => {
    for (let next = queue.shift(); next; next = queue.shift())
      if (tiles.has(next.item.id)) await read(next.item, fetchSticker(next.id));
  };
  for (let i = 0; i < DOWNLOADS; i++) void lane();
}

const editor = createEditor({
  items: editable,
  margin: () => margin.checked,
  changed(item) {
    message = "";
    paint(item);
    render();
  },
  applyToAll(from) {
    for (const item of editable()) {
      if (item === from) continue;
      setCrop(item, rescale(from.crop, from, item), "free");
      paint(item);
    }
    message = `已套用到 ${editable().length} 張。`;
  },
  closed: pump,
});

const crops: Record<string, (item: Item) => boolean> = {
  full: (item) => (setCrop(item, fullRect(item), "free"), true),
  square: (item) => (setCrop(item, centeredRatio(item, 1), "square"), true),
  content(item) {
    const crop = contentCrop(item);
    if (crop) setCrop(item, crop, "free");
    return crop !== null;
  },
};

work.addEventListener("click", (event) => {
  const mode = (event.target as HTMLElement).closest<HTMLElement>("[data-crop]")?.dataset.crop;
  if (!mode) return;
  const loading = items.filter((item) => item.status === "loading");
  for (const item of loading) item.onLoad = mode;
  const cropped = editable().filter(crops[mode]!);
  cropped.forEach(paint);
  message =
    mode !== "content" || loading.length
      ? ""
      : cropped.length
        ? `去掉了 ${cropped.length} 張的透明邊。`
        : "沒有透明邊可以去掉。";
  pump();
});

margin.addEventListener("change", () => {
  for (const item of editable()) {
    invalidate(item);
    paint(item);
  }
  pump();
});

$("clear").addEventListener("click", () => {
  items.forEach(remove);
  items = [];
  tiles = new Map();
  sheet.replaceChildren();
  message = title = "";
  render();
  files.focus();
});

action.addEventListener("click", () => {
  download(usable(), title).catch((error) => {
    message = messageOf(error);
    render();
  });
  $<HTMLDetailsElement>("guide").open = true;
});

telegram.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = packName(packLink.value);
  packLink.setAttribute("aria-invalid", String(!name));
  if (!name) {
    packNote.textContent = "這不是貼圖包連結。連結長得像 t.me/addstickers/名稱。";
    return packLink.focus();
  }
  packRead.disabled = true;
  packNote.textContent = "正在讀取貼圖包";
  try {
    await importPack(name);
    packLink.value = "";
    packNote.textContent = PACK_NOTE;
  } catch (error) {
    packLink.setAttribute("aria-invalid", "true");
    packNote.textContent = messageOf(error);
  }
  packRead.disabled = false;
});

files.addEventListener("change", () => {
  add(files.files ?? []);
  files.value = "";
});
addEventListener("paste", (event) => add(event.clipboardData?.files ?? []));
addEventListener("dragover", (event) => {
  event.preventDefault();
  drop.classList.add("over");
});
addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) drop.classList.remove("over");
});
addEventListener("drop", (event) => {
  event.preventDefault();
  drop.classList.remove("over");
  add(event.dataTransfer?.files ?? []);
});

packNote.setAttribute("role", "status");
telegram.hidden = API_URL === "";
render();
