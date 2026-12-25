import { centeredRatio, fullRect, moveBy, resize, type Handle, type Rect } from "./geometry";
import { drawThumb, invalidate, setCrop, type Item, type RatioMode } from "./item";
import { MAX_SECONDS } from "./limits";
import { frameAt } from "./threads";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const dialog = $<HTMLDialogElement>("editor");
const stage = $("stage");
const stageCanvas = $<HTMLCanvasElement>("stage-canvas");
const frame = $("frame");
const startInput = $<HTMLInputElement>("start");
const lengthInput = $<HTMLInputElement>("length");
const preview = $<HTMLCanvasElement>("preview");
const previous = $<HTMLButtonElement>("previous");
const next = $<HTMLButtonElement>("next");
const ratios = [...dialog.querySelectorAll<HTMLInputElement>("input[name=ratio]")];

const STAGE_PIXELS = 1400;

interface Host {
  items(): Item[];
  margin(): boolean;
  changed(item: Item): void;
  applyToAll(from: Item): void;
  closed(): void;
}

export function createEditor(host: Host) {
  let item: Item;
  let seeking = false;
  let wanted = -1;

  const ratioOf = (mode: RatioMode) =>
    mode === "square" ? 1 : mode === "original" ? item.width / item.height : null;

  function show() {
    const { crop } = item;
    const percent = (value: number, total: number) => `${(value / total) * 100}%`;
    frame.style.left = percent(crop.x, item.width);
    frame.style.top = percent(crop.y, item.height);
    frame.style.width = percent(crop.width, item.width);
    frame.style.height = percent(crop.height, item.height);
    for (const radio of ratios) radio.checked = radio.value === item.ratio;
    $("start-value").textContent = item.start.toFixed(1);
    $("length-value").textContent = item.length.toFixed(1);
    drawThumb(preview, item, stageCanvas, host.margin());
  }

  function update(crop: Rect, ratio = item.ratio) {
    setCrop(item, crop, ratio);
    show();
    host.changed(item);
  }

  function drawStage(image: ImageBitmap) {
    stageCanvas.width = image.width;
    stageCanvas.height = image.height;
    stageCanvas.getContext("2d")!.drawImage(image, 0, 0);
  }

  async function seek() {
    if (seeking) return;
    seeking = true;
    for (let time = -1; dialog.open && time !== wanted;) {
      const target = item;
      time = wanted;
      const image = await frameAt(target.id, target.file!, time, STAGE_PIXELS).catch(() => null);
      if (item !== target) time = -1;
      else if (image) {
        drawStage(image);
        show();
      }
      image?.close();
    }
    seeking = false;
  }

  function load(target: Item) {
    item = target;
    const all = host.items();
    const index = all.indexOf(item);
    $("editor-name").textContent = item.name;
    $("position").textContent = `${index + 1} / ${all.length}`;
    previous.disabled = index === 0;
    next.disabled = index === all.length - 1;
    $("apply-all").hidden = all.length < 2;
    $("clip").hidden = !item.animated;
    lengthInput.max = String(Math.min(MAX_SECONDS, item.duration));
    lengthInput.value = String(item.length);
    startInput.max = String(Math.max(0, item.duration - item.length));
    startInput.value = String(item.start);
    startInput.disabled = item.duration - item.length < 0.1;
    stage.style.aspectRatio = `${item.width} / ${item.height}`;
    stage.style.setProperty("--ratio", String(item.width / item.height));
    drawStage(item.poster!);
    show();
    stage.closest(".editor-body")!.scrollTop = 0;
    wanted = item.start;
    void seek();
  }

  const step = (offset: number) => {
    const all = host.items();
    const target = all[all.indexOf(item) + offset];
    if (target) load(target);
  };

  frame.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    frame.focus({ preventScroll: true });
    frame.setPointerCapture(event.pointerId);
    const handle = (event.target as HTMLElement).dataset.handle as Handle | undefined;
    const origin = item.crop;
    const scale = item.width / stage.clientWidth;
    const drag = (move: PointerEvent) => {
      const dx = (move.clientX - event.clientX) * scale;
      const dy = (move.clientY - event.clientY) * scale;
      update(
        handle
          ? resize(origin, handle, dx, dy, item, ratioOf(item.ratio))
          : moveBy(origin, dx, dy, item),
      );
    };
    const end = () => {
      frame.removeEventListener("pointermove", drag);
      frame.removeEventListener("pointerup", end);
      frame.removeEventListener("pointercancel", end);
    };
    frame.addEventListener("pointermove", drag);
    frame.addEventListener("pointerup", end);
    frame.addEventListener("pointercancel", end);
  });

  frame.addEventListener("keydown", (event) => {
    const direction = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key];
    if (!direction) return;
    event.preventDefault();
    const amount = Math.max(1, Math.round(Math.max(item.width, item.height) / 100));
    const [dx, dy] = direction.map((d) => d * amount) as [number, number];
    if (!event.shiftKey) return update(moveBy(item.crop, dx, dy, item));
    update(resize(item.crop, dx ? "e" : "s", dx, dy, item, ratioOf(item.ratio)));
  });

  for (const radio of ratios)
    radio.addEventListener("change", () => {
      const mode = radio.value as RatioMode;
      if (mode === "free") return update(item.crop, mode);
      update(mode === "square" ? centeredRatio(item, 1) : fullRect(item), mode);
    });

  function trim() {
    item.length = lengthInput.valueAsNumber;
    startInput.max = String(Math.max(0, item.duration - item.length));
    startInput.disabled = item.duration - item.length < 0.1;
    item.start = wanted = startInput.valueAsNumber;
    invalidate(item);
    show();
    host.changed(item);
    void seek();
  }
  startInput.addEventListener("input", trim);
  lengthInput.addEventListener("input", trim);

  previous.addEventListener("click", () => step(-1));
  next.addEventListener("click", () => step(1));
  $("apply-all").addEventListener("click", () => {
    host.applyToAll(item);
    dialog.close();
  });
  $("finish").addEventListener("click", () => dialog.close());
  $("editor-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => host.closed());

  return {
    isOpen: () => dialog.open,
    open(target: Item) {
      dialog.showModal();
      load(target);
    },
  };
}
