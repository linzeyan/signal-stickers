import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import gifenc from "gifenc";
import { animationOf } from "../tests/png.ts";

const { GIFEncoder } = gifenc;
const LIMIT = 300 * 1024;
const fixture = (name: string) => `e2e/fixtures/${name}`;

async function choose(page: Page, ...files: Parameters<Page["setInputFiles"]>[1][]) {
  await page.setInputFiles("#files", files.flat() as string[]);
}

async function download(page: Page) {
  const button = page.locator("#action");
  await expect(button).toBeEnabled({ timeout: 15_000 });
  const [saved] = await Promise.all([page.waitForEvent("download"), button.click()]);
  const bytes = new Uint8Array(await readFile(await saved.path()));
  return { name: saved.suggestedFilename(), bytes };
}

async function stickers(page: Page) {
  const { name, bytes } = await download(page);
  return { name, files: unzipSync(bytes) };
}

const look = (page: Page, bytes: Uint8Array) =>
  page.evaluate(
    async (data) => {
      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(data)], { type: "image/png" }),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      const { data: rgba } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      const box = { left: bitmap.width, top: bitmap.height, right: 0, bottom: 0 };
      for (let i = 0; i < rgba.length / 4; i++) {
        if (rgba[i * 4 + 3]! < 8) continue;
        const x = i % bitmap.width;
        const y = Math.floor(i / bitmap.width);
        box.left = Math.min(box.left, x);
        box.top = Math.min(box.top, y);
        box.right = Math.max(box.right, x + 1);
        box.bottom = Math.max(box.bottom, y + 1);
      }
      const middle = ((bitmap.height >> 1) * bitmap.width + (bitmap.width >> 1)) * 4;
      return {
        width: bitmap.width,
        height: bitmap.height,
        box,
        middle: [...rgba.slice(middle, middle + 4)],
      };
    },
    [...bytes],
  );

test.beforeEach(({ page }) => page.goto("/"));

test("a mixed batch becomes files Signal Desktop accepts, without sending anything out", async ({
  page,
}) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    const { protocol, host } = new URL(request.url());
    if (protocol.startsWith("http") && host !== "localhost:5298") outside.push(request.url());
  });
  await choose(page, [fixture("photo.jpg"), fixture("badge.png"), fixture("ball.gif")]);
  const { name, files } = await stickers(page);
  expect(name).toBe("signal-stickers.zip");
  expect(Object.keys(files)).toEqual(["1-photo.png", "2-badge.png", "3-ball.png"]);
  for (const bytes of Object.values(files)) expect(bytes.length).toBeLessThanOrEqual(LIMIT);

  const photo = await look(page, files["1-photo.png"]!);
  expect(photo).toMatchObject({ width: 512, height: 512 });
  expect(photo.box).toEqual({ left: 16, top: 96, right: 496, bottom: 416 });
  expect(animationOf(files["1-photo.png"]!).plays).toBeNull();

  const ball = animationOf(files["3-ball.png"]!);
  expect(ball.width).toBe(ball.height);
  expect(ball.width).toBeLessThanOrEqual(512);
  expect(ball.plays).toBe(0);
  expect(ball.frames).toBeGreaterThan(5);
  expect(ball.seconds).toBeCloseTo(2, 1);
  expect(outside).toEqual([]);
});

test("cropping everything to squares and dropping the margin fills the sticker", async ({
  page,
}) => {
  await choose(page, fixture("photo.jpg"), fixture("badge.png"));
  await page.getByRole("button", { name: "正方形" }).click();
  await page.getByText("四邊留白").click();
  const { files } = await stickers(page);
  const { box } = await look(page, files["1-photo.png"]!);
  expect(box).toEqual({ left: 0, top: 0, right: 512, bottom: 512 });
});

test("trimming clear edges makes the drawing as big as it can be", async ({ page }) => {
  await choose(page, fixture("badge.png"));
  await page.getByRole("button", { name: "去透明邊" }).click();
  const { name, bytes } = await download(page);
  expect(name).toBe("badge.png");
  const { box } = await look(page, bytes);
  expect(Math.max(box.right - box.left, box.bottom - box.top)).toBeGreaterThanOrEqual(470);
});

test("fb20261225a: cropping everything also reaches stickers that are still coming in", async ({
  page,
}) => {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  await page.route("**/files/**", async (route) => {
    await arrived;
    await route.continue();
  });
  await page.getByLabel("轉 Telegram 貼圖包").fill("TestPack");
  await page.getByRole("button", { name: "讀取" }).click();
  await expect(page.locator("#sheet li")).toHaveCount(3);
  await page.getByRole("button", { name: "去透明邊" }).click();
  arrive();
  const { files } = await stickers(page);
  const { box } = await look(page, files["1-😂.png"]!);
  expect(Math.max(box.right - box.left, box.bottom - box.top)).toBeGreaterThanOrEqual(470);
});

test("one picture can be cropped by keyboard, and a GIF trimmed to a moment", async ({ page }) => {
  await choose(page, fixture("photo.jpg"), fixture("ball.gif"));
  await expect(page.locator("#action")).toBeEnabled();
  await page.getByRole("button", { name: "裁切 photo.jpg" }).click();
  const frame = page.getByRole("group", { name: /裁切範圍/ });
  await expect(frame).toBeFocused();
  await page.getByRole("radio", { name: "自由" }).check();
  await frame.focus();
  for (let i = 0; i < 40; i++) await page.keyboard.press("Shift+ArrowLeft");
  await page.getByRole("button", { name: "下一張" }).click();
  await page.getByRole("slider", { name: /長度/ }).fill("0.5");
  await page.getByRole("slider", { name: /秒開始/ }).fill("1");
  await page.getByRole("button", { name: "完成" }).click();
  const { files } = await stickers(page);
  const { box } = await look(page, files["1-photo.png"]!);
  expect(box.bottom - box.top).toBeGreaterThan(box.right - box.left);
  expect(animationOf(files["2-ball.png"]!).seconds).toBeCloseTo(0.5, 1);
});

test("a whole Telegram pack comes over: still, vector and video stickers, emoji in the names", async ({
  page,
}) => {
  await page.getByLabel("轉 Telegram 貼圖包").fill("https://t.me/addstickers/TestPack");
  await page.getByRole("button", { name: "讀取" }).click();
  const { name, files } = await stickers(page);
  expect(name).toBe("測試包 _ 一.zip");
  expect(Object.keys(files)).toEqual(["1-😂.png", "2-🌀.png", "3-🐱.png"]);
  const [still, vector, video] = Object.values(files) as [Uint8Array, Uint8Array, Uint8Array];
  expect(await look(page, still)).toMatchObject({ width: 512, height: 512 });
  for (const moving of [vector, video]) {
    expect(moving.length).toBeLessThanOrEqual(LIMIT);
    expect(animationOf(moving)).toMatchObject({ plays: 0 });
    expect(animationOf(moving).frames).toBeGreaterThan(8);
    const { box, width } = await look(page, moving);
    expect(box.left).toBeGreaterThan(width * 0.1);
  }
  expect(animationOf(vector).seconds).toBeCloseTo(1.5, 1);
  const [red, green, blue, alpha] = (await look(page, vector)).middle as number[];
  expect([red! < 80, green! < 90, blue! > 170, alpha]).toEqual([true, true, true, 255]);
  const [pink, , , solid] = (await look(page, video)).middle as number[];
  expect([pink! > 180, solid]).toEqual([true, 255]);
});

test("when the vector player does not load, it says so and does not fetch it from elsewhere", async ({
  page,
}) => {
  const outside: string[] = [];
  await page.context().route(/\.wasm$/, (route) => {
    const { host } = new URL(route.request().url());
    if (host !== "localhost:5298") outside.push(host);
    return route.abort();
  });
  await choose(page, fixture("spin.tgs"));
  await expect(page.locator("#sheet")).toContainText("網頁沒有載入完");
  expect(outside).toEqual([]);
});

test("a wrong link says what a right one looks like, and a missing pack says so", async ({
  page,
}) => {
  const link = page.getByLabel("轉 Telegram 貼圖包");
  await link.fill("https://t.me/durov");
  await link.press("Enter");
  await expect(page.locator("#pack-note")).toContainText("t.me/addstickers/名稱");
  await expect(link).toBeFocused();
  await link.fill("t.me/addstickers/NoSuchPack");
  await link.press("Enter");
  await expect(page.locator("#pack-note")).toContainText("找不到這個貼圖包");
  await expect(page.getByRole("button", { name: "讀取" })).toBeEnabled();
});

test("fb20261226b: pictures that were cleared do not hold up the next one", async ({ page }) => {
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(4000, 3000);
    canvas.getContext("2d")!.fillRect(0, 0, 2000, 3000);
    const photo = await canvas.convertToBlob({ type: "image/jpeg" });
    const transfer = new DataTransfer();
    for (let i = 0; i < 80; i++) transfer.items.add(new File([photo], `${i}.jpg`));
    const input = document.querySelector<HTMLInputElement>("#files")!;
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.getByRole("button", { name: "全部清掉" }).click();
  await choose(page, fixture("badge.png"));
  await expect(page.locator('#sheet li[data-status="done"]')).toHaveCount(1, { timeout: 2500 });
});

test("an animated WebP keeps its length, or says which browser to use", async ({ page }) => {
  await choose(page, fixture("ball.webp"));
  if (await page.evaluate(() => "ImageDecoder" in window)) {
    const { bytes } = await download(page);
    expect(animationOf(bytes).seconds).toBeCloseTo(2, 1);
    expect(animationOf(bytes).frames).toBeGreaterThan(5);
  } else await expect(page.locator("#sheet")).toContainText("這個瀏覽器只會讀 GIF 動畫");
});

test("one broken file does not hold up the rest", async ({ page }) => {
  await choose(
    page,
    { name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not a picture") } as never,
    { name: "broken.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") } as never,
    {
      name: "ok.jpg",
      mimeType: "image/jpeg",
      buffer: await readFile(fixture("photo.jpg")),
    } as never,
  );
  const { name } = await download(page);
  expect(name).toBe("ok.png");
  await expect(page.getByText("打不開這個檔案")).toHaveCount(2);
  await expect(page.locator("#status")).toContainText("2 張做不出來");
});

test("three seconds of pure noise, the hardest thing to compress, still fits", async ({ page }) => {
  const side = 480;
  const gif = GIFEncoder();
  let seed = 1;
  const next = () => (seed = (seed * 48271) % 2147483647);
  const palette = Array.from({ length: 256 }, () => [next() & 255, next() & 255, next() & 255]);
  for (let frame = 0; frame < 45; frame++) {
    const pixels = Uint8Array.from({ length: side * side }, () => next() & 255);
    gif.writeFrame(pixels, side, side, { palette, delay: 70 });
  }
  gif.finish();
  await choose(page, {
    name: "noise.gif",
    mimeType: "image/gif",
    buffer: Buffer.from(gif.bytes()),
  } as never);
  const { bytes } = await download(page);
  expect(bytes.length).toBeLessThanOrEqual(LIMIT);
  expect(animationOf(bytes)).toMatchObject({ plays: 0 });
  await expect(page.locator("#sheet")).toContainText("畫質降低");
});
