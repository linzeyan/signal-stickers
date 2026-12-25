import { afterEach, expect, test, vi } from "vitest";
import worker from "../worker/index";

const env = {
  BOT_TOKEN: "123:SECRET",
  ALLOWED_ORIGIN: "https://site.example",
  TELEGRAM_API: "https://telegram.example",
  LIMITER: { limit: vi.fn(async () => ({ success: true })) },
};
const ok = (result: unknown) => Response.json({ ok: true, result });
const no = (error_code: number, extra = {}) =>
  Response.json(
    { ok: false, error_code, description: "123:SECRET", ...extra },
    { status: error_code },
  );
const call = (path: string, method = "GET") =>
  worker.fetch(new Request(`https://api.example${path}`, { method }), env);
const answers = (...responses: (Response | Error)[]) => {
  const fetch = vi.fn(async () => {
    const next = responses.shift()!;
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

afterEach(() => vi.unstubAllGlobals());

test("lists a pack with only what the page needs", async () => {
  answers(
    ok({
      title: "Cats",
      stickers: [{ file_id: "A-1", emoji: "🐱", set_name: "x" }, { file_id: "B" }],
    }),
  );
  const response = await call("/packs/Cats");
  expect(await response.json()).toEqual({
    title: "Cats",
    stickers: [
      { id: "A-1", emoji: "🐱" },
      { id: "B", emoji: "" },
    ],
  });
  expect(response.headers.get("access-control-allow-origin")).toBe(env.ALLOWED_ORIGIN);
});

test("passes a sticker file through with its type", async () => {
  answers(ok({ file_path: "stickers/file_1.tgs", file_size: 9 }), new Response("tgs-bytes"));
  const response = await call("/files/A-1");
  expect(response.headers.get("content-type")).toBe("application/gzip");
  expect(await response.text()).toBe("tgs-bytes");
});

test.each([
  ["a big file", { file_path: "stickers/a.webm", file_size: 5_000_000 }],
  ["a file that is not a sticker", { file_path: "documents/a.pdf", file_size: 9 }],
  ["a file Telegram gives no path for", { file_size: 9 }],
])("is not an open proxy: refuses %s before downloading it", async (_, result) => {
  const fetch = answers(ok(result));
  expect((await call("/files/A")).status).toBe(404);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each([
  ["unknown pack", no(400), 404],
  ["bad token", no(401), 502],
  ["Telegram down", new Error("123:SECRET"), 502],
  ["Telegram busy", no(429, { parameters: { retry_after: 7 } }), 429],
])("never shows the token: %s", async (_, answer, status) => {
  answers(answer);
  const response = await call("/packs/Cats");
  expect(response.status).toBe(status);
  expect((await response.text()) + JSON.stringify([...response.headers])).not.toContain("SECRET");
  if (status === 429) expect(response.headers.get("retry-after")).toBe("7");
});

test("limits each visitor", async () => {
  env.LIMITER.limit.mockResolvedValueOnce({ success: false });
  const fetch = answers();
  expect((await call("/packs/Cats")).status).toBe(429);
  expect(fetch).not.toHaveBeenCalled();
});

test.each(["/", "/packs/", "/packs/a.b", "/packs/a/b", "/files/../x"])(
  "has nothing at %s",
  async (path) => {
    answers();
    expect((await call(path)).status).toBe(404);
  },
);

test("only reads", async () => {
  answers();
  expect((await call("/packs/Cats", "POST")).status).toBe(404);
});
