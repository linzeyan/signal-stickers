import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import worker from "../worker/index.ts";

const BOT_TOKEN = "123456:TEST-token";
const STICKERS = [
  { file: "badge.webp", emoji: "😂" },
  { file: "spin.tgs", emoji: "🌀" },
  { file: "clip.webm", emoji: "🐱" },
];

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const fail = (code: number, description: string) =>
  Response.json({ ok: false, error_code: code, description }, { status: code });

let busy = 1;

function telegram(url: URL): Response {
  const file = /^\/file\/bot([^/]+)\/stickers\/([\w.]+)$/.exec(url.pathname);
  if (file) return file[1] === BOT_TOKEN ? new Response(fixture(file[2]!)) : fail(404, "Not Found");
  const [, token, method] = /^\/bot([^/]+)\/(\w+)$/.exec(url.pathname) ?? [];
  if (token !== BOT_TOKEN) return fail(401, "Unauthorized");
  if (method === "getStickerSet") {
    if (url.searchParams.get("name") !== "TestPack")
      return fail(400, "Bad Request: STICKERSET_INVALID");
    const stickers = STICKERS.map(({ file, emoji }) => ({ file_id: `id-${file}`, emoji }));
    stickers.forEach((sticker) => (sticker.file_id = sticker.file_id.replace(".", "_")));
    return Response.json({ ok: true, result: { title: "測試包 / 一", stickers } });
  }
  const id = url.searchParams.get("file_id") ?? "";
  if (busy-- > 0)
    return Response.json(
      {
        ok: false,
        error_code: 429,
        description: "Too Many Requests",
        parameters: { retry_after: 1 },
      },
      { status: 429 },
    );
  const name = id.replace("id-", "").replace("_", ".");
  return Response.json({
    ok: true,
    result: { file_path: `stickers/${name}`, file_size: fixture(name).length },
  });
}

const env = {
  BOT_TOKEN,
  ALLOWED_ORIGIN: "*",
  TELEGRAM_API: "http://localhost:5296",
  LIMITER: { limit: async () => ({ success: true }) },
};

async function send(res: ServerResponse, response: Response) {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

const listen = (port: number, handle: (req: IncomingMessage, url: URL) => Promise<Response>) =>
  createServer(async (req, res) =>
    send(res, await handle(req, new URL(req.url!, `http://localhost:${port}`))),
  ).listen(port);

listen(5296, async (_, url) => telegram(url));
listen(5297, (req, url) => worker.fetch(new Request(url, { method: req.method! }), env));
