import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { NativeUpdates, selectRelease } from "../server/native-updates.ts";
import type { UpdateTarget } from "../shared/app-update.ts";

const version = "1.10.0";
const targets: UpdateTarget[] = [
  "Windows-x64.exe",
  "Android.apk",
  "macOS-x64.dmg",
  "macOS-arm64.dmg",
];
const bytes = "offline installer";
const sha = createHash("sha256").update(bytes).digest("hex");
const assets = targets.map((target) => ({
  name: "SGCC-Practice-" + version + "-" + target,
  state: "uploaded",
  size: bytes.length,
  digest: "sha256:" + sha,
}));
const release = {
  tag_name: "v" + version,
  prerelease: false,
  draft: false,
  assets,
};
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const key = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
const manifest = assets.map((a) => sha + "  " + a.name + "\n").join("");
const signature = sign("sha256", Buffer.from(manifest), keys.privateKey);
async function done(u: NativeUpdates) {
  for (let n = 0; n < 500; n++) {
    if (["ready", "idle"].includes(u.state.phase)) return;
    await sleep(5);
  }
  assert.fail("Update command timed out");
}
function mock(t: TestContext, target: UpdateTarget = "Windows-x64.exe") {
  const directory = mkdtempSync(join(tmpdir(), "sgcc-update-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const calls: string[] = [];
  const launched: string[] = [];
  const responses = new Map<string, (signal: AbortSignal) => Response>([
    ["latest", () => Response.json(release)],
    ["SHA256SUMS.txt", () => new Response(manifest)],
    ["SHA256SUMS.txt.sig", () => new Response(Uint8Array.from(signature))],
  ]);
  const network: typeof fetch = async (url, init) => {
    assert.equal(init?.redirect, "manual");
    const name = new URL(String(url)).pathname.split("/").at(-1)!;
    calls.push(name);
    return responses.get(name)?.(init!.signal!) ?? new Response(bytes);
  };
  const updates = new NativeUpdates(
    {
      directory,
      target,
      install: async (file) => {
        launched.push(file);
      },
    },
    { version: "1.9.9", key },
    network,
  );
  return { updates, calls, launched, responses, directory };
}
test("stable releases use numeric versions, only our exact target and no downgrades", () => {
  for (const [i, target] of targets.entries()) {
    assert.equal(selectRelease(release, "1.9.9", target)?.name, assets[i].name);
    assert.equal(selectRelease(release, version, target), undefined);
    assert.equal(selectRelease(release, "2.0.0", target), undefined);
  }
  for (const patch of [
    { prerelease: true },
    { draft: true },
    { tag_name: "v2.0.0-beta" },
    { tag_name: "v2.0.0/../" },
    { assets: [] },
    { assets: [assets[0], assets[0]] },
  ]) {
    assert.throws(() =>
      selectRelease({ ...release, ...patch }, "1.0.0", targets[0]),
    );
  }
});
test("automatic checks coalesce, throttle for six hours and never install without consent", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
  const { updates: u, calls, launched } = mock(t);
  u.command("auto");
  u.command("auto");
  await done(u);
  t.mock.timers.tick(6 * 3600 * 1000 - 1);
  u.command("auto");
  assert.deepEqual(calls, ["latest"]);
  t.mock.timers.tick(1);
  u.command("auto");
  await done(u);
  u.command("check");
  await done(u);
  assert.deepEqual(calls, ["latest", "latest", "latest"]);
  assert.deepEqual(launched, []);
  assert.throws(() => u.command("install", version));
  assert.throws(() => u.command("download", "2.0.0"));
});
test("verify signed checksums, restricted redirects and the downloaded bytes before handing off", async (t) => {
  const { updates: u, launched, responses, directory } = mock(t);
  responses.set(assets[0].name, () =>
    Response.redirect("https://release-assets.githubusercontent.com/download"),
  );
  u.command("check");
  await done(u);
  u.command("download", version);
  await done(u);
  assert.equal(
    u.state.phase,
    "ready",
    u.state.error ?? "download did not finish",
  );
  const file = join(directory, assets[0].name);
  assert.equal(readFileSync(file, "utf8"), bytes);
  assert.deepEqual(launched, []);
  u.command("install", version);
  await done(u);
  assert.deepEqual(launched, [file]);
  writeFileSync(file, "modified");
  u.command("install", version);
  await done(u);
  assert.deepEqual(launched, [file]);
  assert.match(u.state.error!, /验证/);
});
test("reject a different signing key, tampered/truncated installers and non-GitHub redirects", async (t) => {
  for (const [name, reply] of [
    ["SHA256SUMS.txt.sig", () => new Response("invalid")],
    ["SHA256SUMS.txt", () => new Response(manifest + "tampered")],
    [assets[0].name, () => new Response(bytes.toUpperCase())],
    [assets[0].name, () => new Response(bytes.slice(0, -1))],
    [assets[0].name, () => new Response(bytes + "extra")],
    [assets[0].name, () => Response.redirect("https://untrusted.example/file")],
    [assets[0].name, () => Response.redirect("http://github.com/file")],
  ] as const) {
    const { updates: u, directory, responses } = mock(t);
    responses.set(name, reply);
    u.command("check");
    await done(u);
    u.command("download", version);
    await done(u);
    assert.equal(u.state.phase, "idle");
    assert.ok(u.state.error);
    assert.deepEqual(readdirSync(directory), []);
  }
});
test("offline check recovers manually and cancelled streaming downloads leave no partial file", async (t) => {
  const { updates: u, directory, responses } = mock(t);
  const restore = responses.get("latest")!;
  responses.set("latest", () => {
    throw new Error("offline");
  });
  u.command("check");
  await done(u);
  assert.match(u.state.error!, /网络/);
  responses.set("latest", restore);
  u.command("check");
  await done(u);
  responses.set(
    assets[0].name,
    (signal) =>
      new Response(
        new ReadableStream({
          start(stream) {
            stream.enqueue(new Uint8Array([12]));
            signal.addEventListener("abort", () => stream.error(signal.reason));
          },
        }),
      ),
  );
  u.command("download", version);
  for (let n = 0; n < 100 && u.state.received === 0; n++) await sleep(5);
  assert.equal(u.state.received, 1);
  u.command("cancel");
  await done(u);
  assert.equal(u.state.error, undefined);
  assert.deepEqual(readdirSync(directory), []);
});
test("restart re-verifies the saved file without fetching the installer again", async (t) => {
  const { updates: u, directory, responses } = mock(t);
  u.command("check");
  await done(u);
  u.command("download", version);
  await done(u);
  const restart = () =>
    new NativeUpdates(
      { directory, target: targets[0] },
      { version: "1.3.3", key },
      async (url, init) => {
        const name = new URL(String(url)).pathname.split("/").at(-1)!;
        return responses.get(name)!(init!.signal!);
      },
    );
  const cached = restart();
  cached.command("auto");
  await done(cached);
  assert.equal(cached.state.phase, "ready");
  writeFileSync(join(directory, assets[0].name), bytes.toUpperCase());
  const changed = restart();
  changed.command("auto");
  await done(changed);
  assert.equal(changed.state.phase, "idle");
  assert.equal(changed.state.version, version);
});
