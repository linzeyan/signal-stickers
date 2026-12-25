interface Env {
  BOT_TOKEN: string;
  ALLOWED_ORIGIN: string;
  TELEGRAM_API: string;
  LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

interface Sticker {
  file_id: string;
  emoji?: string;
}

const MAX_BYTES = 1_000_000;
const TYPES: Record<string, string> = {
  webp: "image/webp",
  webm: "video/webm",
  tgs: "application/gzip",
};

class HttpError extends Error {
  status: number;
  retryAfter: number;
  constructor(status: number, message: string, retryAfter = 0) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function telegram<T>(env: Env, method: string, query: Record<string, string>): Promise<T> {
  const url = `${env.TELEGRAM_API}/bot${env.BOT_TOKEN}/${method}?${new URLSearchParams(query)}`;
  const response = await fetch(url).catch(() => null);
  const reply: {
    ok: boolean;
    result: T;
    error_code: number;
    parameters?: { retry_after?: number };
  } | null = await response?.json().catch(() => null);
  if (reply?.ok) return reply.result;
  if (reply?.error_code === 400) throw new HttpError(404, "NOT_FOUND");
  if (reply?.error_code === 429)
    throw new HttpError(429, "RATE_LIMITED", reply.parameters?.retry_after ?? 5);
  throw new HttpError(502, "TELEGRAM_UNREACHABLE");
}

async function pack(env: Env, name: string): Promise<Response> {
  const set = await telegram<{ title: string; stickers: Sticker[] }>(env, "getStickerSet", {
    name,
  });
  const stickers = set.stickers.map(({ file_id, emoji = "" }) => ({ id: file_id, emoji }));
  return Response.json(
    { title: set.title, stickers },
    { headers: { "cache-control": "public, max-age=300" } },
  );
}

async function file(env: Env, id: string): Promise<Response> {
  const found = await telegram<{ file_path?: string; file_size?: number }>(env, "getFile", {
    file_id: id,
  });
  const path = found.file_path ?? "";
  const type = TYPES[path.slice(path.lastIndexOf(".") + 1)];
  if (!type || (found.file_size ?? 0) > MAX_BYTES) throw new HttpError(404, "NOT_FOUND");
  const response = await fetch(`${env.TELEGRAM_API}/file/bot${env.BOT_TOKEN}/${path}`).catch(
    () => null,
  );
  if (!response?.ok) throw new HttpError(502, "TELEGRAM_UNREACHABLE");
  return new Response(response.body, {
    headers: { "content-type": type, "cache-control": "public, max-age=86400" },
  });
}

async function route(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  const [, kind, id] = /^\/(packs|files)\/([\w-]{1,200})$/.exec(pathname) ?? [];
  if (request.method !== "GET" || !id) throw new HttpError(404, "NOT_FOUND");
  const key = request.headers.get("cf-connecting-ip") ?? "local";
  if (!(await env.LIMITER.limit({ key })).success) throw new HttpError(429, "RATE_LIMITED", 20);
  return kind === "packs" ? pack(env, id) : file(env, id);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let response: Response;
    try {
      response = await route(request, env);
    } catch (error) {
      const known = error instanceof HttpError ? error : new HttpError(500, "FAILED");
      if (known !== error) console.error(error instanceof Error ? error.name : "unknown error");
      response = Response.json({ error: known.message }, { status: known.status });
      if (known.retryAfter) response.headers.set("retry-after", String(known.retryAfter));
    }
    response.headers.set("access-control-allow-origin", env.ALLOWED_ORIGIN);
    response.headers.set("access-control-expose-headers", "retry-after");
    return response;
  },
};
