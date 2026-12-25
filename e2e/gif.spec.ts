import { expect, test, type Page } from "@playwright/test";
import gifenc from "gifenc";

const { GIFEncoder } = gifenc;
const palette = Array.from({ length: 256 }, (_, i) => [i, (i * 7) % 256, (i * 31) % 256]);

async function edit(page: Page, buffer: Buffer) {
  await page.goto("/");
  await page.setInputFiles("#files", { name: "long.gif", mimeType: "image/gif", buffer });
  await expect(page.locator("#action")).toBeEnabled({ timeout: 15_000 });
  await page.evaluate(() => {
    let drawn = 0;
    const stage = document.querySelector("#stage-canvas")!;
    new MutationObserver((records) => {
      document.body.dataset.drawn = String((drawn += records.length));
    }).observe(stage, { attributeFilter: ["width"] });
  });
  await page.getByRole("button", { name: "裁切 long.gif" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-drawn", "2");
}

const startAt = (page: Page, value: number) =>
  page.evaluate(async (value) => {
    const start = document.querySelector<HTMLInputElement>("#start")!;
    const stage = document.querySelector<HTMLCanvasElement>("#stage-canvas")!;
    const began = performance.now();
    const drawn = new Promise((resolve) =>
      new MutationObserver(resolve).observe(stage, { attributeFilter: ["width"] }),
    );
    start.value = String(value);
    start.dispatchEvent(new Event("input", { bubbles: true }));
    await drawn;
    const took = performance.now() - began;
    const { width, height } = stage;
    const { data } = stage.getContext("2d")!.getImageData(0, 0, width, height);
    return { took, reds: width > 100 ? [] : [...data].filter((_, i) => i % 4 === 0) };
  }, value);

test("fb20261226a: the picture follows the start of a long GIF as it is dragged", async ({
  page,
}) => {
  const [width, height, frames] = [640, 480, 400];
  const pixels = Uint8Array.from({ length: width * height }, (_, i) => (i * 2654435761) >>> 24);
  const gif = GIFEncoder();
  gif.writeFrame(pixels, width, height, { palette, delay: 50 });
  const first = gif.bytes().length;
  gif.writeFrame(pixels, width, height, { palette, delay: 50 });
  const bytes = Buffer.from(gif.bytes());
  const again = Array.from({ length: frames - 1 }, () => bytes.subarray(first));
  await edit(page, Buffer.concat([bytes.subarray(0, first), ...again, Buffer.from([0x3b])]));
  await startAt(page, 16);
  const took = [];
  for (const value of [15, 16, 14]) took.push((await startAt(page, value)).took);
  expect(Math.max(...took)).toBeLessThan(300);
});

test("a GIF shows the same picture whichever moment was shown before", async ({ page }) => {
  const side = 48;
  const gif = GIFEncoder();
  const shown: Uint8Array[] = [];
  let screen = new Uint8Array(side * side);
  for (let i = 0; i < 60; i++) {
    const pixels = new Uint8Array(side * side);
    for (let k = 0; k < side * 4; k++) pixels[(i * 97 + k * 13) % pixels.length] = i + 1;
    const dispose = (i % 3) + 1;
    const options = { palette, delay: 100, dispose, transparent: true, transparentIndex: 0 };
    gif.writeFrame(pixels, side, side, options);
    const before = screen;
    screen = before.map((old, at) => pixels[at] || old);
    shown.push(screen);
    if (dispose === 2) screen = new Uint8Array(side * side);
    if (dispose === 3) screen = before;
  }
  gif.finish();
  await edit(page, Buffer.from(gif.bytes()));
  await page.getByRole("slider", { name: /長度/ }).fill("0.5");
  await expect(page.locator("body")).toHaveAttribute("data-drawn", "3");
  for (const time of [5.4, 0.3, 2.5, 2.4, 3.1, 5.1, 1.2, 0, 4, 2, 1, 3, 2.9]) {
    const { reds } = await startAt(page, time);
    expect(reds, `at ${time} s`).toEqual([...shown[Math.round(time * 10)]!]);
  }
});
