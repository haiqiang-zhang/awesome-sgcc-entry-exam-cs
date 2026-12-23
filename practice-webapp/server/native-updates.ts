import { createHash, verify } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Express } from "express";
import type { UpdateState, UpdateTarget } from "../shared/app-update.ts";
import { HttpError } from "./errors.ts";

const repo = "haiqiang-zhang/awesome-sgcc-entry-exam-cs";
const releasePage = "https://github.com/" + repo + "/releases/";
const releases = releasePage + "download/v";
const maxSize = 512 * 1024 * 1024;
const interval = 6 * 60 * 60 * 1000;
const retryDelay = 15 * 60 * 1000;
const checksums = "SHA256SUMS.txt";
const allowedOrigins = new Set([
  "https://github.com",
  "https://release-assets.githubusercontent.com",
  "https://objects.githubusercontent.com",
]);
const unverifiable = "无法验证安装包，请重新检查更新。";
const unreachable = "暂时无法连接 GitHub，请检查网络后重试。";

export interface UpdateOptions {
  target: UpdateTarget;
  directory: string;
  // Android starts its own system installer from a user-initiated navigation.
  install?: (file: string, version: string) => Promise<string | void>;
}
interface Build {
  version: string;
  key: string;
}
interface Offer {
  version: string;
  name: string;
  size: number;
}

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new HttpError(422, unverifiable);
}

// Same three base-1000 fields as Android's versionCode.
function versionNumber(version: string) {
  requireValid(/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){2}$/.test(version));
  return version.split(".").reduce((n, part) => n * 1000 + Number(part), 0);
}

function installerName(version: string, target: UpdateTarget) {
  return "SGCC-Practice-" + version + "-" + target;
}

function offerFor(version: string, target: UpdateTarget, size: number): Offer {
  requireValid(Number.isSafeInteger(size) && size > 0 && size <= maxSize);
  return { version, name: installerName(version, target), size };
}

class RateLimit extends HttpError {
  constructor(readonly retryAt: number) {
    super(429, "GitHub 暂时限制了请求。");
  }
}

function retryTime(headers: Headers) {
  const after = headers.get("retry-after");
  const delay =
    after && /^\d+$/.test(after)
      ? Date.now() + Number(after) * 1000
      : Date.parse(after ?? "");
  const reset =
    headers.get("x-ratelimit-remaining") === "0"
      ? Number(headers.get("x-ratelimit-reset")) * 1000
      : 0;
  const time = Math.max(delay || 0, reset || 0);
  return Number.isSafeInteger(time) && time > Date.now()
    ? time
    : Date.now() + retryDelay;
}

const redirects = new Set([301, 302, 303, 307, 308]);

// Some proxies reject HEAD. Only ask for the first byte in that case, and
// cancel the body even if a server ignores Range. Do not retry rate limits.
async function requestGithub(
  url: string,
  signal: AbortSignal,
  network: typeof fetch,
  probe: boolean,
) {
  const headers = {
    "User-Agent": "SGCC-Practice",
    "Accept-Encoding": "identity",
  };
  const init = { signal, redirect: "manual", headers } as const;
  let response = await network(url, {
    ...init,
    method: probe ? "HEAD" : "GET",
  });
  if (
    probe &&
    (response.status === 405 ||
      response.status === 501 ||
      (response.status === 200 && !response.headers.has("content-length")))
  ) {
    await response.body?.cancel();
    response = await network(url, {
      ...init,
      method: "GET",
      headers: { ...headers, Range: "bytes=0-0" },
    });
  }
  if (response.status !== 200 || probe) await response.body?.cancel();
  if (response.status === 403 || response.status === 429) {
    const h = response.headers;
    if (
      response.status === 429 ||
      h.has("retry-after") ||
      h.get("x-ratelimit-remaining") === "0"
    )
      throw new RateLimit(retryTime(h));
    throw new HttpError(403, "GitHub 拒绝了请求，请检查网络或代理设置。");
  }
  return response;
}

// Only follow asset redirects to trusted origins, never URLs from the renderer.
async function github(
  url: string,
  signal: AbortSignal,
  network: typeof fetch,
  probe = false,
) {
  for (let i = 0; i < 4; i++) {
    const response = await requestGithub(url, signal, network, probe);
    if (response.status === 200 && (probe || response.body)) return response;
    if (probe && response.status === 206) return response;
    if (!redirects.has(response.status))
      throw new HttpError(
        502,
        probe ? "新版安装包尚未就绪，请稍后再试。" : "下载失败，请稍后重试。",
      );
    const location = response.headers.get("location");
    const next = location && URL.parse(location, url);
    if (
      !next ||
      !allowedOrigins.has(next.origin) ||
      next.username ||
      next.password
    )
      throw new HttpError(422, unverifiable);
    url = next.href;
  }
  throw new HttpError(502, unreachable);
}

// The canonical latest link identifies the stable release without a REST
// request. Read only the redirect, never fetch or parse the release page.
async function latestOffer(
  current: string,
  target: UpdateTarget,
  signal: AbortSignal,
  network: typeof fetch,
) {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const url = releasePage + "latest";
  const response = await requestGithub(url, timeout, network, true);
  if (!redirects.has(response.status)) throw new HttpError(502, unreachable);
  const prefix = releasePage + "tag/v";
  const tag = URL.parse(response.headers.get("location") ?? "", url)?.href;
  if (!tag?.startsWith(prefix))
    throw new HttpError(422, "无法确认 GitHub 发布版本。");
  const version = tag.slice(prefix.length);
  if (versionNumber(version) <= versionNumber(current)) return;
  const asset = releases + version + "/" + installerName(version, target);
  const head = await github(asset, timeout, network, true);
  const size =
    head.status === 206
      ? head.headers.get("content-range")?.match(/^bytes 0-0\/(\d+)$/)?.[1]
      : head.headers.get("content-length");
  return offerFor(version, target, Number(size));
}

async function smallFile(response: Response, limit: number) {
  const parts: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of response.body!) {
    bytes += chunk.length;
    requireValid(bytes <= limit);
    parts.push(Buffer.from(chunk));
  }
  return Buffer.concat(parts);
}

async function checksum(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

export class NativeUpdates {
  readonly state: UpdateState;
  private offer?: Offer;
  private verified?: string;
  private active?: AbortController;
  private nextCheck = 0;
  private readonly cleanup: Promise<void>;

  constructor(
    private options: UpdateOptions,
    private build: Build,
    private network = fetch,
  ) {
    this.state = {
      current: build.version,
      target: options.target,
      phase: "idle",
      received: 0,
    };
    this.cleanup = this.clean().catch(() => {});
  }

  private async clean() {
    const dir = this.options.directory;
    for (const name of await readdir(dir)) {
      const match = /^SGCC-Practice-(\d+\.\d+\.\d+)-/.exec(name);
      if (
        !match ||
        (!name.endsWith(this.options.target) &&
          !name.endsWith(this.options.target + ".part"))
      )
        continue;
      if (
        name.endsWith(".part") ||
        versionNumber(match[1]) <= versionNumber(this.build.version)
      )
        await rm(join(dir, name), { force: true });
    }
  }

  close() {
    this.active?.abort();
  }

  // Only cache update metadata. Neither paths nor verification results are
  // restored from disk. A cached installer must still pass signedChecksum.
  private async readCheck() {
    try {
      const data = JSON.parse(
        await readFile(join(this.options.directory, "check.json"), "utf8"),
      );
      if (
        data.current !== this.build.version ||
        data.target !== this.options.target
      )
        return;
      const now = Date.now();
      if (
        Number.isSafeInteger(data.retryAt) &&
        data.retryAt > now &&
        data.retryAt <= now + 86400000
      )
        throw new RateLimit(data.retryAt);
      if (
        !Number.isSafeInteger(data.checkedAt) ||
        data.checkedAt > now ||
        data.checkedAt + interval <= now
      )
        return;
      let offer: Offer | undefined;
      if (data.version !== undefined) {
        if (
          typeof data.version !== "string" ||
          versionNumber(data.version) <= versionNumber(this.build.version)
        )
          return;
        offer = offerFor(data.version, this.options.target, data.size);
      }
      return { checkedAt: data.checkedAt as number, offer };
    } catch (error) {
      if (error instanceof RateLimit) throw error;
      // Missing or invalid cache: fetch fresh metadata.
    }
  }

  private async saveCheck(retryAt?: number) {
    const { directory, target } = this.options;
    const data = retryAt
      ? { retryAt }
      : {
          checkedAt: this.state.checkedAt,
          version: this.offer?.version,
          size: this.offer?.size,
        };
    try {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await writeFile(
        join(directory, "check.json"),
        JSON.stringify({
          current: this.build.version,
          target,
          ...data,
        }),
        { mode: 0o600 },
      );
    } catch {
      // The in-memory schedule still works on a read-only filesystem.
    }
  }

  private async check(signal: AbortSignal, automatic: boolean) {
    const cache = await this.readCheck();
    const cached = automatic ? cache : undefined;
    const found = cached
      ? cached.offer
      : await latestOffer(
          this.build.version,
          this.options.target,
          signal,
          this.network,
        );
    await this.cleanup;
    // Recheck a completed download after restarting. Never trust a cached flag
    // or reuse a partial installer when the release metadata changes.
    let verified: string | undefined;
    if (found) {
      const installer = join(this.options.directory, found.name);
      const info = await lstat(installer).catch(() => undefined);
      if (info?.isFile() && info.size === found.size) {
        const expected = await this.signedChecksum(found, signal);
        if ((await checksum(installer).catch(() => "")) === expected)
          verified = expected;
      }
    }
    this.verified = verified;
    this.state.received = verified && found ? found.size : 0;
    this.offer = found;
    this.state.version = found?.version;
    this.state.size = found?.size;
    this.state.checkedAt = cached?.checkedAt ?? Date.now();
    this.nextCheck = this.state.checkedAt + interval;
    if (!cached) await this.saveCheck();
  }

  private async signedChecksum(offer: Offer, signal: AbortSignal) {
    const base = releases + offer.version + "/";
    const small = async (name: string) =>
      smallFile(
        await github(
          base + name,
          AbortSignal.any([signal, AbortSignal.timeout(20000)]),
          this.network,
        ),
        8192,
      );
    const manifest = await small(checksums);
    const signature = await small(checksums + ".sig");
    requireValid(verify("sha256", manifest, this.build.key, signature));
    const entries = manifest
      .toString()
      .split("\n")
      .filter((line) => line.slice(64) === "  " + offer.name);
    requireValid(entries.length === 1);
    const expected = entries[0].slice(0, 64);
    requireValid(/^[a-f0-9]{64}$/.test(expected));
    return expected;
  }

  private async download(offer: Offer, cancel: AbortSignal) {
    const { directory } = this.options;
    const base = releases + offer.version + "/";
    const signal = AbortSignal.any([
      cancel,
      AbortSignal.timeout(20 * 60 * 1000),
    ]);
    const expected = await this.signedChecksum(offer, signal);
    signal.throwIfAborted();
    await this.cleanup;
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const file = join(directory, offer.name);
    const partial = file + ".part";
    // Only retain one installer. A cancelled download never becomes installable.
    for (const name of await readdir(directory)) {
      if (
        name.startsWith("SGCC-Practice-") &&
        name.endsWith(this.options.target)
      )
        await rm(join(directory, name), { force: true });
    }
    await rm(partial, { force: true });
    const response = await github(base + offer.name, signal, this.network);
    const hash = createHash("sha256");
    try {
      const state = this.state;
      await pipeline(
        async function* () {
          for await (const chunk of response.body!) {
            signal.throwIfAborted();
            state.received += chunk.length;
            requireValid(state.received <= offer.size);
            hash.update(chunk);
            yield chunk;
          }
        },
        createWriteStream(partial, { flags: "wx", mode: 0o600 }),
        { signal },
      );
      signal.throwIfAborted();
      requireValid(
        state.received === offer.size && hash.digest("hex") === expected,
      );
      await rename(partial, file);
      this.verified = expected;
    } finally {
      await rm(partial, { force: true });
    }
  }

  private async install(offer: Offer) {
    const file = join(this.options.directory, offer.name);
    if (
      !this.verified ||
      (await checksum(file).catch(() => "")) !== this.verified
    ) {
      this.verified = undefined;
      throw new HttpError(422, unverifiable);
    }
    this.state.notice =
      (await this.options.install!(file, offer.version)) || undefined;
  }

  // Commands start work in the native process. Navigating away does not stop a download.
  command(action: string, version?: string) {
    const state = this.state;
    if (action === "cancel" && state.phase === "downloading") this.close();
    if (this.active || action === "cancel") return;
    const offer = this.offer;
    const check = action === "auto" || action === "check";
    if (action === "auto" && Date.now() < this.nextCheck) return;
    if (
      (check || action === "download") &&
      state.retryAt &&
      Date.now() < state.retryAt
    )
      return;
    if (!check) {
      if (!offer || version !== offer.version)
        throw new HttpError(409, "请先检查更新。");
      if (action === "download" && this.verified) return;
      if (
        action !== "download" &&
        !(action === "install" && this.verified && this.options.install)
      )
        throw new HttpError(400, "无法执行此更新操作。");
    }
    state.phase = check
      ? "checking"
      : action === "download"
        ? "downloading"
        : "installing";
    state.retryAt = undefined;
    state.error = state.notice = undefined;
    if (action === "download") state.received = 0;
    const controller = (this.active = new AbortController());
    const work = check
      ? this.check(controller.signal, action === "auto")
      : action === "download"
        ? this.download(offer!, controller.signal)
        : this.install(offer!);
    void work
      .catch(async (error) => {
        if (error instanceof RateLimit) {
          this.nextCheck = state.retryAt = error.retryAt;
          await this.saveCheck(error.retryAt);
        } else if (check) this.nextCheck = Date.now() + retryDelay;
        if (!controller.signal.aborted)
          state.error =
            error instanceof HttpError
              ? error.message
              : check
                ? unreachable
                : action === "download"
                  ? "下载失败，请检查网络和可用空间后重试。"
                  : "未能启动安装程序，请重试。";
      })
      .finally(() => {
        if (!this.verified) state.received = 0;
        state.phase = this.verified ? "ready" : "idle";
        this.active = undefined;
      });
  }
}

export function mountUpdates(
  app: Express,
  options: UpdateOptions,
  build: Build,
) {
  const updates = new NativeUpdates(options, build);
  app.get("/api/app-update", (_req, res) => res.json(updates.state));
  app.post("/api/app-update", (req, res) => {
    if (
      !req.is("application/json") ||
      req.get("origin") !== "http://" + req.get("host")
    )
      throw new HttpError(403, "请在应用内检查更新。");
    updates.command(req.body?.action, req.body?.version);
    res.json(updates.state);
  });
  return updates;
}
