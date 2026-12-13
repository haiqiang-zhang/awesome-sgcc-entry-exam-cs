import assert from "node:assert/strict";
import { test } from "node:test";
import { ReadCache, readingCache } from "../src/read-cache.ts";
import { request } from "../src/http.ts";

test("repeated reads share one load, return independent values, expire and respect LRU bounds", async () => {
  let now = 0,
    loads = 0;
  const cache = new ReadCache(2, 1024, () => now);
  const load = async () => ({ rows: [++loads] });
  const [first, second] = await Promise.all([
    cache.read("a", load),
    cache.read("a", load),
  ]);
  assert.equal(loads, 1);
  first.rows.push(999);
  assert.deepEqual(second.rows, [1]);
  assert.deepEqual((await cache.read("a", load)).rows, [1]);
  await cache.read("b", load);
  await cache.read("a", load);
  await cache.read("c", load);
  await cache.read("b", load);
  assert.equal(loads, 4, "least recently used b was evicted");
  now = 15_001;
  await cache.read("c", load);
  assert.equal(loads, 5);
});

test("large responses are not retained and failed reads are retried", async () => {
  const cache = new ReadCache(2, 32);
  let calls = 0;
  const load = async () => {
    calls++;
    return "x".repeat(40);
  };
  await cache.read("large", load);
  await cache.read("large", load);
  assert.equal(calls, 2);
  await assert.rejects(
    cache.read("error", async () => {
      throw Error("offline");
    }),
    /offline/,
  );
  assert.equal(await cache.read("error", async () => "online"), "online");
});

test("canceling one consumer preserves another; abandoning the last aborts its fetch", async () => {
  const cache = new ReadCache();
  let complete!: (value: number) => void;
  let fetchSignal!: AbortSignal;
  const load = (signal: AbortSignal) => {
    fetchSignal = signal;
    return new Promise<number>((resolve) => {
      complete = resolve;
    });
  };
  const a = new AbortController(),
    b = new AbortController();
  const first = cache.read("a", load, a.signal);
  const second = cache.read("a", load, b.signal);
  await Promise.resolve();
  a.abort();
  await assert.rejects(first, (error) => error === a.signal.reason);
  assert.equal(fetchSignal.aborted, false);
  complete(7);
  assert.equal(await second, 7);
  const final = new AbortController();
  const pending = cache.read("b", load, final.signal);
  await Promise.resolve();
  final.abort();
  await assert.rejects(pending, (error) => error === final.signal.reason);
  assert.equal(fetchSignal.aborted, true);
  complete(8);
  assert.equal(await cache.read("b", async () => 9), 9);
});

test("invalidation prevents a late pre-write read from repopulating the cache", async () => {
  const cache = new ReadCache();
  let complete!: (value: number) => void;
  const old = cache.read(
    "a",
    () =>
      new Promise<number>((resolve) => {
        complete = resolve;
      }),
  );
  await Promise.resolve();
  cache.clear();
  assert.equal(await cache.read("a", async () => 2), 2);
  complete(1);
  assert.equal(await old, 1);
  assert.equal(await cache.read("a", async () => 3), 2);
});

test("successful writes invalidate cached learning views before and after the mutation", async (t) => {
  readingCache.clear();
  let state = "before";
  const papers = "/question-papers?bankId=vivi";
  const read = (key = "/stats") => readingCache.read(key, async () => state);
  assert.equal(await read(), "before");
  assert.equal(await read(papers), "before");
  t.mock.method(globalThis, "fetch", async () => {
    state = "writing";
    assert.equal(await read(), "writing");
    assert.equal(await read(papers), "writing");
    state = "after";
    return Response.json({ saved: true });
  });
  await request("/questions/q-000001/state", { method: "PATCH", body: "{}" });
  assert.equal(await read(), "after");
  assert.equal(await read(papers), "after");
  readingCache.clear();
});

test("a lost write response also invalidates reads made while the save was pending", async (t) => {
  readingCache.clear();
  let state = "before";
  const read = () => readingCache.read("stats", async () => state);
  t.mock.method(globalThis, "fetch", async () => {
    assert.equal(await read(), "before");
    state = "committed";
    throw new TypeError("response lost");
  });
  await assert.rejects(
    request("/questions/q-000001/state", { method: "PATCH", body: "{}" }),
    /无法连接服务器/,
  );
  assert.equal(await read(), "committed");
  readingCache.clear();
});
