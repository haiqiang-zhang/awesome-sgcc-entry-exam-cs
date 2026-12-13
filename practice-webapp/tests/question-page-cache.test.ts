import assert from "node:assert/strict";
import { test } from "node:test";
import {
  QuestionPageCache,
  pageWindow,
  type PageParams,
} from "../src/questions/page-cache.ts";
import { mutationDomain } from "../src/http.ts";
import { invalidateReads, readingCache } from "../src/read-cache.ts";

const response = (p: PageParams) => ({
  items: [],
  total: 520,
  page: Number(p.page),
  pageSize: Number(p.pageSize),
});

test("window stays within ten nearby pages, including start and end", () => {
  assert.deepEqual(pageWindow(1, 26), { start: 1, end: 10 });
  assert.deepEqual(pageWindow(14, 26), { start: 10, end: 19 });
  assert.deepEqual(pageWindow(26, 26), { start: 17, end: 26 });
  assert.deepEqual(pageWindow(2, 3), { start: 1, end: 3 });
});

test("scopes share requests within a window, reuse cached tabs and never grow beyond limits", async () => {
  const calls: PageParams[] = [];
  const cache = new QuestionPageCache(async (p) => {
    calls.push(p);
    return response(p);
  });
  const base = { page: 1, pageSize: 20, filter: "all" };
  cache.activate(base);
  await Promise.all([cache.read(base), cache.read(base)]);
  const signal = new AbortController().signal;
  await cache.warm(base, 26, signal);
  assert.equal(calls.length, 10);
  assert.deepEqual(
    calls.map((p) => Number(p.page)),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  );
  assert.ok(calls.every((p) => p.pageSize === 20));
  await cache.read({ ...base, page: 2 });
  assert.equal(calls.length, 10, "cached page/tab needs no request");
  const chapter = { ...base, subjectId: "ds", chapterId: "ds-c01" };
  cache.activate(chapter);
  await cache.read(chapter);
  await cache.warm(chapter, 12, signal);
  assert.ok(
    calls
      .slice(10)
      .every((p) => p.chapterId === "ds-c01" && p.subjectId === "ds"),
  );
  const far = { ...base, page: 23 };
  cache.activate(far, 26);
  await cache.read(far);
  await cache.warm(far, 26, signal);
  assert.equal(
    cache.peek(base),
    undefined,
    "pages outside the current window are evicted",
  );
  for (let i = 0; i < 9; i++) {
    const p = { ...base, chapterId: `chapter-${i}` };
    cache.activate(p);
    await cache.read(p);
  }
  const snapshot = cache.inspect();
  assert.equal(snapshot.scopes.length, 6);
  assert.ok(snapshot.scopes.every((s) => s.pages.length <= 10));
  assert.ok(snapshot.bytes <= 4 * 1024 * 1024);
});

test("canceling an old chapter stops its remaining speculative requests", async () => {
  const controller = new AbortController();
  const calls: number[] = [];
  const cache = new QuestionPageCache(async (p) => {
    calls.push(Number(p.page));
    if (Number(p.page) === 2) controller.abort();
    return response(p);
  });
  const base = { page: 1, pageSize: 20, chapterId: "a" };
  cache.activate(base);
  await cache.read(base);
  await cache.warm(base, 20, controller.signal);
  assert.deepEqual(calls, [1, 2]);
});

test("expired and invalidated pages reload, while oversized pages can still be read", async () => {
  let now = 0,
    calls = 0;
  const cache = new QuestionPageCache(
    async (p) => {
      calls++;
      return response(p);
    },
    () => now,
  );
  const p = { page: 1, pageSize: 20 };
  cache.activate(p);
  await cache.read(p);
  now = 300_001;
  assert.equal(cache.peek(p), undefined);
  await cache.read(p);
  cache.clear();
  cache.activate(p);
  await cache.read(p);
  assert.equal(calls, 3);
  const tiny = new QuestionPageCache(async (p) => response(p), Date.now, 6, 1);
  tiny.activate(p);
  assert.equal((await tiny.read(p)).total, 520);
  assert.equal(tiny.inspect().bytes, 0);
});

test("drafts and recommendation calls do not invalidate question/learning reads", async () => {
  assert.equal(mutationDomain("/practice/rounds/example"), "rounds");
  assert.equal(mutationDomain("/practice/rounds/example/resume"), "rounds");
  assert.equal(mutationDomain("/practice/recommendation"), undefined);
  assert.equal(mutationDomain("/questions/q-000001/state"), "learning");
  assert.equal(mutationDomain("/mock-exams/example"), "learning");
  readingCache.clear();
  let loads = 0;
  const load = async () => ++loads;
  await readingCache.read("/catalog", load);
  await readingCache.read("/stats", load);
  invalidateReads(false, "rounds");
  assert.equal(await readingCache.read("/stats", load), 2);
  invalidateReads(false, "learning");
  assert.equal(await readingCache.read("/catalog", load), 1);
  assert.equal(await readingCache.read("/stats", load), 3);
  readingCache.clear();
});
