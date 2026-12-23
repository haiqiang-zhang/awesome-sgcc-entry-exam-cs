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
import { NativeUpdates } from "../server/native-updates.ts";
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
}));
const repo = "haiqiang-zhang/awesome-sgcc-entry-exam-cs";
const web = `https://github.com/${repo}/releases`;
const latestHead = `HEAD ${web}/latest`;
const latestGet = `GET ${web}/latest`;
const download = `${web}/download/v${version}/`;
const assetHead = (target: UpdateTarget) =>
  `HEAD ${download}SGCC-Practice-${version}-${target}`;
const assetGet = (name: string) => `GET ${download}${name}`;
const cdn = "https://release-assets.githubusercontent.com/download";
const cdnHead = `HEAD ${cdn}`;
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
    [latestHead, () => Response.redirect(`${web}/tag/v${version}`)],
    [latestGet, () => Response.redirect(`${web}/tag/v${version}`)],
    [assetHead(target), () => Response.redirect(cdn)],
    [
      cdnHead,
      () =>
        new Response(null, {
          headers: { "Content-Length": String(bytes.length) },
        }),
    ],
    [assetGet("SHA256SUMS.txt"), () => new Response(manifest)],
    [
      assetGet("SHA256SUMS.txt.sig"),
      () => new Response(Uint8Array.from(signature)),
    ],
    [assetGet(`SGCC-Practice-${version}-${target}`), () => new Response(bytes)],
    [`GET ${cdn}`, () => new Response(bytes)],
  ]);
  const network: typeof fetch = async (url, init) => {
    assert.ok(init?.signal);
    assert.equal(init.redirect, "manual");
    const request = `${init.method ?? "GET"} ${url}`;
    calls.push(request);
    const respond = responses.get(request);
    if (!respond) throw new Error("Unexpected update request: " + request);
    return respond(init.signal);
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
  return { updates, calls, launched, responses, directory, network };
}
test("numeric versions never downgrade or request a different platform", async (t) => {
  for (const old of ["1.9.8", "1.9.9", "0.99.0"]) {
    const { updates, calls, responses } = mock(t);
    responses.set(latestHead, () => Response.redirect(`${web}/tag/v${old}`));
    updates.command("check");
    await done(updates);
    assert.equal(updates.state.error, undefined);
    assert.equal(updates.state.version, undefined);
    assert.deepEqual(calls, [latestHead]);
  }
});
test("release checks use only HEAD for the latest tag and this platform's installer", async (t) => {
  for (const target of targets) {
    const { updates: u, calls } = mock(t, target);
    u.command("check");
    await done(u);
    assert.equal(u.state.error, undefined);
    assert.equal(u.state.version, version);
    assert.equal(u.state.size, bytes.length);
    assert.deepEqual(calls, [latestHead, assetHead(target), cdnHead]);
  }
});
test("an up-to-date client needs just one HEAD and no API quota", async (t) => {
  const { updates: u, calls, responses } = mock(t);
  responses.set(latestHead, () =>
    Response.redirect(`${web}/tag/v${u.state.current}`),
  );
  u.command("auto");
  await done(u);
  assert.deepEqual(calls, [latestHead]);
  assert.ok(u.state.checkedAt);
  assert.equal(u.state.version, undefined);
  assert.equal(u.state.error, undefined);
});
test("reject unrelated release redirects, invalid versions and untrusted asset hosts", async (t) => {
  for (const location of [
    `https://untrusted.example/${repo}/releases/tag/v${version}`,
    `https://github.com/other/project/releases/tag/v${version}`,
    `${web}/tag/v1.10.0-beta`,
    `${web}/tag/v1.10.0/extra`,
    `${web}/tag/v1.1000.0`,
  ]) {
    const { updates: u, calls, responses } = mock(t);
    responses.set(latestHead, () => Response.redirect(location));
    u.command("check");
    await done(u);
    assert.deepEqual(calls, [latestHead]);
    assert.equal(u.state.version, undefined);
    assert.ok(u.state.error);
  }
  const { updates: u, calls, responses } = mock(t);
  responses.set(assetHead(targets[0]), () =>
    Response.redirect("https://untrusted.example/file"),
  );
  u.command("check");
  await done(u);
  assert.deepEqual(calls, [latestHead, assetHead(targets[0])]);
  assert.equal(u.state.version, undefined);
  assert.ok(u.state.error);
});
test("proxies that reject HEAD or omit the size only get a one-byte probe", async (t) => {
  const { updates: u, calls, responses, network, directory } = mock(t);
  responses.set(latestHead, () => new Response(null, { status: 405 }));
  responses.set(cdnHead, () => new Response(null));
  responses.set(
    `GET ${cdn}`,
    () =>
      new Response("x", {
        status: 206,
        headers: { "Content-Range": `bytes 0-0/${bytes.length}` },
      }),
  );
  const client = new NativeUpdates(
    { directory, target: targets[0] },
    { version: u.state.current, key },
    async (url, init) => {
      if (init?.method === "GET")
        assert.equal(new Headers(init.headers).get("range"), "bytes=0-0");
      return network(url, init);
    },
  );
  client.command("check");
  await done(client);
  assert.deepEqual(calls, [
    latestHead,
    latestGet,
    assetHead(targets[0]),
    cdnHead,
    `GET ${cdn}`,
  ]);
  assert.equal(client.state.error, undefined);
  assert.equal(client.state.version, version);
  assert.equal(client.state.size, bytes.length);
});
test("a generic 403 is not reported as a rate limit", async (t) => {
  const { updates, calls, responses } = mock(t);
  responses.set(latestHead, () => new Response(null, { status: 403 }));
  updates.command("check");
  await done(updates);
  assert.deepEqual(calls, [latestHead]);
  assert.match(updates.state.error!, /拒绝/);
  assert.equal(updates.state.retryAt, undefined);
});
test("automatic checks coalesce, throttle for six hours and never install without consent", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
  const { updates: u, calls, launched } = mock(t);
  u.command("auto");
  u.command("auto");
  await done(u);
  t.mock.timers.tick(6 * 3600 * 1000 - 1);
  u.command("auto");
  const probe = [latestHead, assetHead(targets[0]), cdnHead];
  assert.deepEqual(calls, probe);
  t.mock.timers.tick(1);
  u.command("auto");
  await done(u);
  u.command("check");
  await done(u);
  assert.deepEqual(calls, [...probe, ...probe, ...probe]);
  assert.deepEqual(launched, []);
  assert.throws(() => u.command("install", version));
  assert.throws(() => u.command("download", "2.0.0"));
});
test("verify signed checksums, restricted redirects and the downloaded bytes before handing off", async (t) => {
  const { updates: u, launched, responses, directory } = mock(t);
  responses.set(assetGet(assets[0].name), () => Response.redirect(cdn));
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
    responses.set(assetGet(name), reply);
    u.command("check");
    await done(u);
    u.command("download", version);
    await done(u);
    assert.equal(u.state.phase, "idle");
    assert.ok(u.state.error);
    assert.deepEqual(
      readdirSync(directory).filter((name) => name !== "check.json"),
      [],
    );
  }
});
test("offline check recovers manually and cancelled streaming downloads leave no partial file", async (t) => {
  const { updates: u, directory, responses } = mock(t);
  const restore = responses.get(latestHead)!;
  const offline = () => {
    throw new Error("offline");
  };
  responses.set(latestHead, offline);
  u.command("check");
  await done(u);
  assert.match(u.state.error!, /网络/);
  responses.set(latestHead, restore);
  u.command("check");
  await done(u);
  responses.set(
    assetGet(assets[0].name),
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
  assert.deepEqual(
    readdirSync(directory).filter((name) => name !== "check.json"),
    [],
  );
});
test("restart re-verifies the saved file without fetching the installer again", async (t) => {
  const { updates: u, directory, calls, network } = mock(t);
  u.command("check");
  await done(u);
  u.command("download", version);
  await done(u);
  calls.length = 0;
  const restart = () =>
    new NativeUpdates(
      { directory, target: targets[0] },
      { version: "1.3.3", key },
      network,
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
  assert.equal(calls.includes(assetGet(assets[0].name)), false);
});

test("six-hour automatic check interval survives relaunch without sliding or overriding manual checks", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
  for (const upToDate of [true, false]) {
    const { updates, directory, calls, responses, network } = mock(t);
    const current = updates.state.current;
    const restart = () =>
      new NativeUpdates(
        { directory, target: targets[0] },
        { version: current, key },
        network,
      );
    if (upToDate)
      responses.set(latestHead, () =>
        Response.redirect(web + "/tag/v" + current),
      );
    updates.command("auto");
    await done(updates);
    const checkedAt = updates.state.checkedAt;
    const expected = [...calls];
    calls.length = 0;
    t.mock.timers.tick(6 * 3600 * 1000 - 1);
    const warm = restart();
    warm.command("auto");
    await done(warm);
    assert.equal(warm.state.version, upToDate ? undefined : version);
    assert.equal(warm.state.checkedAt, checkedAt);
    assert.deepEqual(calls, []);
    t.mock.timers.tick(1);
    warm.command("auto");
    await done(warm);
    assert.deepEqual(calls, expected);
    const fresh = restart();
    fresh.command("check");
    await done(fresh);
    assert.deepEqual(calls, [...expected, ...expected]);
  }
});

test("rate limits block repeat requests across launches and expire at the server's deadline", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
  for (const status of [403, 429]) {
    const { updates, directory, calls, responses, network } = mock(t);
    const reset = Date.now() + 3600000;
    const headers = new Headers({ "retry-after": "90" });
    if (status === 403) {
      headers.set("x-ratelimit-remaining", "0");
      headers.set("x-ratelimit-reset", String(reset / 1000));
    }
    const retryAt = status === 403 ? reset : Date.now() + 90000;
    responses.set(latestHead, () => new Response(null, { status, headers }));
    updates.command("auto");
    await done(updates);
    assert.equal(updates.state.retryAt, retryAt);
    assert.equal(updates.state.checkedAt, undefined);
    updates.command("check");
    await done(updates);
    const client = new NativeUpdates(
      { directory, target: targets[0] },
      { version: updates.state.current, key },
      network,
    );
    client.command("check");
    await done(client);
    assert.equal(client.state.retryAt, retryAt);
    t.mock.timers.tick(retryAt - Date.now() - 1);
    client.command("auto");
    await done(client);
    assert.deepEqual(calls, [latestHead]);
    t.mock.timers.tick(1);
    responses.set(latestHead, () =>
      Response.redirect(web + "/tag/v" + client.state.current),
    );
    client.command("check");
    await done(client);
    assert.equal(client.state.checkedAt, retryAt);
    assert.equal(client.state.retryAt, undefined);
    assert.equal(client.state.error, undefined);
    assert.deepEqual(calls, [latestHead, latestHead]);
  }
});

test("invalid metadata and malformed or out-of-range sizes never yield an installer", async (t) => {
  for (const size of ["0", "999999999", "NaN", "-1"]) {
    const { updates, directory, calls, responses } = mock(t);
    writeFileSync(join(directory, "check.json"), '{"bad":');
    responses.set(
      cdnHead,
      () => new Response(null, { headers: { "content-length": size } }),
    );
    updates.command("auto");
    await done(updates);
    assert.deepEqual(calls, [latestHead, assetHead(targets[0]), cdnHead]);
    assert.equal(updates.state.version, undefined);
    assert.ok(updates.state.error);
    assert.throws(() => updates.command("download", version));
  }
});
