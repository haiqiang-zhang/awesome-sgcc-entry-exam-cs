import { strict as assert } from "node:assert";
import { test } from "node:test";
import { pastId } from "../shared/past-exams.ts";
import { pastFilters } from "../src/questions/past-filters.ts";

test("year and batch choices have distinct labels and hide empty periods", () => {
  const papers = [
    "past-2026-1", "past-2026-2", "past-2023-unknown",
    "past-2021-unknown", "past-unknown-unknown", "past-2023-all",
    "past-2021-all", "past-unknown-all", "past-all-1", "past-all-2",
  ].map((id) => ({ id, count: 1 }));
  papers.push(
    { id: "past-2026-all", count: 2 },
    { id: "past-all-unknown", count: 2 },
    { id: "past-2023-1", count: 0 },
  );
  const selection = pastFilters(papers, pastId("2026", "2"), 4);
  assert.equal(selection.available, pastId("2026", "2"));
  assert.deepEqual(
    selection.options.map(({ name, count }) => [name, count]),
    [
      ["全部年份与批次", 4],
      ["2026年一批", 1],
      ["2026年二批", 1],
      ["2023年（批次未注明）", 1],
      ["2021年（批次未注明）", 1],
      ["年份及批次未注明", 1],
      ["2026年（全部批次）", 2],
      ["历年一批", 1],
      ["历年二批", 1],
      ["历年（批次未注明）", 2],
    ],
  );
  for (const paper of papers.filter((p) => p.count > 0)) {
    const { available, options } = pastFilters(papers, paper.id, 4);
    assert.equal(available, paper.id);
    assert.equal(options.find((o) => o.id === available)?.count, paper.count);
    assert.equal(new Set(options.map((o) => o.name)).size, options.length);
  }
  assert.equal(
    pastFilters(papers, pastId("2023", "1")).available,
    pastId("2023"),
  );
});

test("batch choices stay in year order, preserving deep links while loading and resetting unavailable years", () => {
  const papers = [
    "past-2025-2", "past-2026-1", "past-2025-1", "past-2026-2", "past-2025-unknown",
  ].map((id) => ({ id, count: 1 }));
  papers.push({ id: "past-all-1", count: 2 });
  const id = pastId("2025", "1");
  const waiting = pastFilters(undefined, id);
  assert.equal(waiting.available, id);
  assert.equal(
    waiting.options.find((opt) => opt.id === id)?.name,
    "2025年一批",
  );
  assert.deepEqual(
    pastFilters(papers, id)
      .options.slice(1, 6)
      .map((o) => o.id),
    [
      "past-2026-1",
      "past-2026-2",
      "past-2025-1",
      "past-2025-2",
      "past-2025-unknown",
    ],
  );
  const scoped = papers.filter((p) => !p.id.includes("2025"));
  assert.equal(pastFilters(scoped, id).available, "");
  assert.equal(pastFilters(scoped, pastId("", "1")).available, pastId("", "1"));
  assert.equal(pastFilters([], id).available, "");
});
