import { createHash, verify } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Express } from "express";
import type { UpdateState, UpdateTarget } from "../shared/app-update.ts";
import { HttpError } from "./errors.ts";

const repo = "haiqiang-zhang/awesome-sgcc-entry-exam-cs";
const latest = "https://api.github.com/repos/" + repo + "/releases/latest";
const releases = "https://github.com/" + repo + "/releases/download/v";
const maxSize = 512 * 1024 * 1024;
const interval = 6 * 60 * 60 * 1000;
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
  digest?: string;
}

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new HttpError(422, unverifiable);
}

// Same three base-1000 fields as Android's versionCode.
function versionNumber(version: string) {
  requireValid(/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){2}$/.test(version));
  return version.split(".").reduce((n, part) => n * 1000 + Number(part), 0);
}

export function selectRelease(
  data: unknown,
  current: string,
  target: UpdateTarget,
): Offer | undefined {
  const release = data as {
    tag_name?: string;
    draft?: boolean;
    prerelease?: boolean;
    assets?: { name: string; size: number; digest?: string; state: string }[];
  };
  requireValid(
    release?.draft === false &&
      release.prerelease === false &&
      typeof release.tag_name === "string" &&
      release.tag_name.startsWith("v"),
  );
  const version = release.tag_name.slice(1);
  if (versionNumber(version) <= versionNumber(current)) return;
  const name = "SGCC-Practice-" + version + "-" + target;
  const assets = release.assets?.filter(
    (a) => a.name === name && a.state === "uploaded",
  );
  if (assets?.length !== 1)
    throw new HttpError(422, "新版安装包尚未就绪，请稍后再试。");
  const { size, digest } = assets[0];
  requireValid(Number.isSafeInteger(size) && size > 0 && size <= maxSize);
  return { version, name, size, digest };
}

// Build URLs here, never accept a download URL or a path from the renderer.
async function github(url: string, signal: AbortSignal, network: typeof fetch) {
  for (let i = 0; i < 4; i++) {
    const response = await network(url, {
      signal,
      redirect: "manual",
      headers: { "User-Agent": "SGCC-Practice", "Accept-Encoding": "identity" },
    });
    if (response.status === 200 && response.body) return response;
    await response.body?.cancel();
    if (response.status === 403 || response.status === 429)
      throw new HttpError(429, "GitHub 暂时限制了请求，请稍后再试。");
    if (![301, 302, 303, 307, 308].includes(response.status))
      throw new HttpError(
        502,
        url === latest ? unreachable : "下载失败，请稍后重试。",
      );
    const next = new URL(response.headers.get("location") ?? "", url);
    requireValid(
      allowedOrigins.has(next.origin) && !next.username && !next.password,
    );
    url = next.href;
  }
  throw new HttpError(502, unreachable);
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

  private async check(signal: AbortSignal) {
    const res = await github(
      latest,
      AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      this.network,
    );
    const found = selectRelease(
      JSON.parse((await smallFile(res, 1024 * 1024)).toString()),
      this.build.version,
      this.options.target,
    );
    await this.cleanup;
    // Recheck a completed download after restarting. Never trust a cached flag
    // or reuse a partial installer when the release metadata changes.
    let verified: string | undefined;
    if (found) {
      const cached = join(this.options.directory, found.name);
      const info = await lstat(cached).catch(() => undefined);
      if (info?.isFile() && info.size === found.size) {
        const expected = await this.signedChecksum(found, signal);
        if ((await checksum(cached).catch(() => "")) === expected)
          verified = expected;
      }
    }
    this.verified = verified;
    this.state.received = verified && found ? found.size : 0;
    this.offer = found;
    this.state.version = found?.version;
    this.state.size = found?.size;
    this.state.checkedAt = Date.now();
    this.nextCheck = Date.now() + interval;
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
    requireValid(
      /^[a-f0-9]{64}$/.test(expected) &&
        (!offer.digest || offer.digest === "sha256:" + expected),
    );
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
    state.error = state.notice = undefined;
    if (action === "download") state.received = 0;
    const controller = (this.active = new AbortController());
    const work = check
      ? this.check(controller.signal)
      : action === "download"
        ? this.download(offer!, controller.signal)
        : this.install(offer!);
    void work
      .catch((error) => {
        if (check) this.nextCheck = Date.now() + 15 * 60 * 1000;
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
