/** Small, short-lived read cache. Never used for answers, drafts or writes. */
type Cached = { value: unknown; expires: number; bytes: number };
type Pending = {
  controller: AbortController;
  promise: Promise<unknown>;
  readers: number;
  settled: boolean;
};

export class ReadCache {
  private values = new Map<string, Cached>();
  private pending = new Map<string, Pending>();
  private bytes = 0;

  constructor(
    private maxEntries = 32,
    private maxBytes = 2 * 1024 * 1024,
    private clock = Date.now,
  ) {}

  clear(matches: (key: string) => boolean = () => true) {
    for (const key of this.values.keys()) if (matches(key)) this.remove(key);
    for (const key of this.pending.keys())
      if (matches(key)) this.pending.delete(key);
  }

  read<T>(
    key: string,
    load: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
    ttlMs = 15_000,
  ): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const cached = this.values.get(key);
    if (cached && cached.expires > this.clock()) {
      this.values.delete(key);
      this.values.set(key, cached);
      return Promise.resolve(structuredClone(cached.value) as T);
    }
    if (cached) this.remove(key);
    let pending = this.pending.get(key);
    if (!pending || pending.controller.signal.aborted) {
      const entry: Pending = {
        controller: new AbortController(),
        promise: Promise.resolve(),
        readers: 0,
        settled: false,
      };
      this.pending.set(key, entry);
      entry.promise = Promise.resolve()
        .then(() => {
          entry.controller.signal.throwIfAborted();
          return load(entry.controller.signal);
        })
        .then((value) => {
          if (
            this.pending.get(key) === entry &&
            !entry.controller.signal.aborted
          ) {
            // Bound retained data, including large user notes and analytics.
            const bytes = JSON.stringify(value).length * 2;
            if (ttlMs > 0 && bytes <= this.maxBytes) {
              this.remove(key);
              this.values.set(key, {
                value: structuredClone(value),
                expires: this.clock() + ttlMs,
                bytes,
              });
              this.bytes += bytes;
              while (
                this.values.size > this.maxEntries ||
                this.bytes > this.maxBytes
              )
                this.remove(this.values.keys().next().value!);
            }
          }
          return value;
        })
        .finally(() => {
          entry.settled = true;
          if (this.pending.get(key) === entry) this.pending.delete(key);
        });
      pending = entry;
    }
    const entry = pending;
    entry.readers++;
    return new Promise<T>((resolve, reject) => {
      let finished = false;
      const finish = () => {
        if (finished) return false;
        finished = true;
        signal?.removeEventListener("abort", cancel);
        entry.readers--;
        if (!entry.readers && !entry.settled) entry.controller.abort();
        return true;
      };
      const cancel = () => {
        if (finish()) reject(signal?.reason);
      };
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) cancel();
      entry.promise.then(
        (value) => {
          if (finish()) resolve(structuredClone(value) as T);
        },
        (error) => {
          if (finish()) reject(error);
        },
      );
    });
  }

  private remove(key: string) {
    const cached = this.values.get(key);
    if (cached) this.bytes -= cached.bytes;
    this.values.delete(key);
  }
}

export const readingCache = new ReadCache();
export type ReadDomain =
  "all" | "content" | "learning" | "rounds" | "settings" | "analytics" | "recitation";
const listeners = new Set<(domain: ReadDomain, refresh: boolean, external: boolean) => void>();
let epoch = 0;
export const readEpoch = () => epoch;
export function onReadInvalidation(
  listener: (domain: ReadDomain, refresh: boolean, external: boolean) => void,
) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function affected(domain: ReadDomain, key: string) {
  if (domain === "all" || domain === "content") return true;
  if (domain === "rounds") return key.startsWith("/practice/rounds");
  if (domain === "analytics")
    return /\/?(?:stats|analytics|mock-exams)/.test(key);
  if (domain === "recitation" || domain === "settings") {
    if (/^\/(?:question-papers|questions(?:\/scope-stats)?|analytics)(?:\?|$)/.test(key)) return true;
    return domain === "settings" && /preferences|settings|analytics|^\/stats$/.test(key);
  }
  return key !== "/catalog" && !/preferences|\/settings/.test(key);
}
let updates: BroadcastChannel | undefined;
if (typeof window !== "undefined") {
  if (typeof BroadcastChannel !== "undefined") {
    try {
      updates = new BroadcastChannel("sgcc-read-updates-v1");
      updates.onmessage = (event) => {
        const domain = event.data?.domain;
        invalidateReads(
          false,
          ["content", "learning", "rounds", "settings", "analytics", "recitation"].includes(
            domain,
          )
            ? domain
            : "all",
          event.data?.refresh !== false,
          true,
        );
      };
    } catch {
      // Restricted webviews still use expiry and local write invalidation.
    }
  }
}
export function invalidateReads(
  broadcast = false,
  domain: ReadDomain = "all",
  refresh = true,
  external = false,
) {
  epoch++;
  readingCache.clear((key) => affected(domain, key));
  for (const listener of listeners) listener(domain, refresh, external);
  if (broadcast) updates?.postMessage({ domain, refresh });
}
