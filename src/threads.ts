import type { Encoded, Options } from "./encode";
import { UserError } from "./source";
import type { Incoming, Opened, Outgoing, Request } from "./thread";

interface Job {
  id: number;
  request: Request;
  signal?: AbortSignal;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

const REST = 5000;
let nextId = 1;

class Lane {
  #waiting: Job[] = [];
  #idle: Worker[] = [];
  #room: number;
  #rest = 0;

  constructor(size: number) {
    this.#room = size;
  }

  run<T>(request: Request, signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const job = { id: nextId++, request, signal, resolve: resolve as Job["resolve"], reject };
      const at = this.#waiting.findIndex((other) => other.request.type === "convert");
      this.#waiting.splice(request.type === "open" && at >= 0 ? at : this.#waiting.length, 0, job);
      this.#next();
    });
  }

  #worker(): Worker | undefined {
    const idle = this.#idle.pop();
    if (idle || !this.#room) return idle;
    this.#room--;
    return new Worker(new URL("./thread.ts", import.meta.url), { type: "module" });
  }

  #sleep(): void {
    this.#room += this.#idle.length;
    for (const worker of this.#idle.splice(0)) worker.terminate();
  }

  #next(): void {
    clearTimeout(this.#rest);
    this.#rest = window.setTimeout(() => this.#sleep(), REST);
    while (this.#waiting[0]?.signal?.aborted) {
      const { signal, reject } = this.#waiting.shift()!;
      reject(signal!.reason);
    }
    if (!this.#waiting.length) return;
    const worker = this.#worker();
    if (!worker) return;
    const { id, request, signal, resolve, reject } = this.#waiting.shift()!;
    const cancel = () => worker.postMessage({ id, cancel: true } satisfies Incoming);
    const release = () => {
      signal?.removeEventListener("abort", cancel);
      worker.onmessage = worker.onerror = null;
    };
    worker.onmessage = ({ data }: MessageEvent<Outgoing>) => {
      release();
      this.#idle.push(worker);
      if (signal?.aborted) reject(signal.reason);
      else if ("error" in data) reject(new UserError(data.error));
      else resolve(data.value);
      this.#next();
    };
    worker.onerror = () => {
      release();
      worker.terminate();
      this.#room++;
      reject(new UserError("網頁沒有載入完。檢查網路，重新整理後再試一次。"));
      this.#next();
    };
    signal?.addEventListener("abort", cancel);
    worker.postMessage({ id, request } satisfies Incoming);
  }
}

export const MAKERS = Math.min(4, Math.max(1, navigator.hardwareConcurrency - 1));

const desk = new Lane(1);
const makers = new Lane(MAKERS);

export const open = (file: Blob, side: number, margin: boolean, signal: AbortSignal) =>
  makers.run<Opened>({ type: "open", file, side, margin }, signal);

export const frameAt = (id: number, file: Blob, time: number, side: number) =>
  desk.run<ImageBitmap>({ type: "frame", id, file, time, side });

export const convert = (file: Blob, options: Options, signal: AbortSignal) =>
  makers.run<Encoded>({ type: "convert", file, options }, signal);
