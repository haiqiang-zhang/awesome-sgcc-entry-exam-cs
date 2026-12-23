import assert from "node:assert/strict";
import { test } from "node:test";
import {
  recommendationWeight,
  type RecommendationPreferences,
} from "../shared/recommendations.ts";
import {
  accumulationState,
  filterScopes,
  scopeChapters,
  setAccumulation,
  setFrequency,
  type ScopeBank,
} from "../src/components/recommendation-scope.ts";

const bank: ScopeBank = {
  id: "practice",
  name: "练习题库",
  count: 12,
  subjects: [
    {
      id: "os",
      name: "操作系统",
      count: 9,
      chapters: [{ id: "memory", name: "存储管理", count: 7 }],
      unchapteredCount: 2,
    },
    {
      id: "db",
      name: "数据库",
      count: 3,
      chapters: [{ id: "sql", name: "SQL", count: 3 }],
      unchapteredCount: 0,
    },
  ],
};
const os = { bankId: bank.id, subjectId: "os" };
const db = { bankId: bank.id, subjectId: "db" };
const memory = { ...os, chapterId: "memory" };
const unchaptered = { ...os, chapterId: null };
const other = { ...os, bankId: "other" };
const prefs: RecommendationPreferences = {
  engine: "codex",
  accumulation: [other],
  weights: [{ ...other, weight: 0 }],
};

test("chapter list distinguishes unchaptered questions from a whole subject", () => {
  assert.deepEqual(scopeChapters(bank.subjects[0]), [
    { id: "memory", name: "存储管理", count: 7 },
    { id: null, name: "不分章节", count: 2 },
  ]);
  assert.deepEqual(scopeChapters(bank.subjects[1]), bank.subjects[1].chapters);
});

test("chapter order is numeric, leaves the catalog intact and puts unchaptered questions last", () => {
  const chapters = [10, 2, 1].map((n) => ({
    id: String(n),
    name: `第${n}章`,
    count: 1,
  }));
  assert.deepEqual(
    scopeChapters({ ...bank.subjects[0], chapters }).map((c) => c.id),
    ["1", "2", "10", null],
  );
  assert.deepEqual(
    chapters.map((c) => c.id),
    ["10", "2", "1"],
  );
});

test("papers without chapter divisions have one row unless a chapter exception exists", () => {
  const paper = {
    ...bank,
    subjects: [{ ...bank.subjects[0], chapters: [], unchapteredCount: 9 }],
  };
  const rows = (p: RecommendationPreferences) =>
    filterScopes([paper], p, "", false)[0].subjects[0].chapters;
  assert.deepEqual(rows(prefs), []);
  assert.equal(rows(setFrequency(prefs, unchaptered, 0))[0].id, null);
});

test("selecting chapters gives three-state parents without promoting them to subject rules", () => {
  assert.equal(accumulationState(prefs, bank), false);
  const partial = setAccumulation(prefs, bank, true, memory);
  assert.equal(accumulationState(partial, bank, os), "indeterminate");
  assert.equal(accumulationState(partial, bank), "indeterminate");
  assert.equal(accumulationState(partial, bank, unchaptered), false);
  const full = setAccumulation(partial, bank, true, unchaptered);
  assert.equal(accumulationState(full, bank, os), true);
  assert.equal(accumulationState(full, bank), "indeterminate");
  assert.deepEqual(full.accumulation, [other, memory, unchaptered]);
  assert.deepEqual(setAccumulation(full, bank, false, unchaptered), partial);
  assert.deepEqual(setAccumulation(full, bank, false, os), prefs);
  assert.deepEqual(setAccumulation(full, bank, true, os).accumulation, [
    other,
    os,
  ]);
});

test("deselecting a chapter splits whole-subject recitation without losing sibling chapters", () => {
  const full = setAccumulation(prefs, bank, true);
  assert.equal(accumulationState(full, bank), true);
  assert.equal(accumulationState(full, bank, memory), true);
  assert.deepEqual(full.accumulation, [other, os, db]);
  assert.deepEqual(setAccumulation(full, bank, true, memory), full);
  const partial = setAccumulation(full, bank, false, memory);
  assert.equal(accumulationState(partial, bank), "indeterminate");
  assert.equal(accumulationState(partial, bank, memory), false);
  assert.equal(accumulationState(partial, bank, unchaptered), true);
  assert.equal(accumulationState(partial, bank, db), true);
  assert.deepEqual(setAccumulation(partial, bank, false), prefs);
  assert.deepEqual(setAccumulation(partial, bank, true), full);
  assert.deepEqual(
    setAccumulation(full, bank, false, unchaptered).accumulation,
    [other, db, memory],
  );
});

test("explicit chapter 100% overrides a reduction, following the subject removes the override", () => {
  const reduced = setFrequency(prefs, os, 0.25);
  const overridden = setFrequency(reduced, unchaptered, 1);
  assert.equal(recommendationWeight(unchaptered, overridden), 1);
  assert.equal(recommendationWeight(memory, overridden), 0.25);
  assert.deepEqual(setFrequency(overridden, unchaptered, undefined), reduced);
  assert.deepEqual(setFrequency(reduced, os, 1), prefs);
  assert.deepEqual(
    setFrequency(overridden, os, 1),
    setFrequency(prefs, unchaptered, 1),
  );
});

test("bank frequency changes replace subject and chapter rules in that bank only", () => {
  const old = setFrequency(setFrequency(prefs, os, 0), memory, 0.25);
  const next = setFrequency(old, bank, 0.5);
  assert.deepEqual(next.weights, [
    ...prefs.weights,
    { ...os, weight: 0.5 },
    { ...db, weight: 0.5 },
  ]);
  assert.deepEqual(setFrequency(next, bank, 1), prefs);
  assert.deepEqual(setFrequency(old, bank, undefined), prefs);
  assert.equal(recommendationWeight(memory, old), 0.25);
  assert.equal(recommendationWeight(unchaptered, old), 0);
});

test("scope search matches all terms on one path and reveals the matching chapter", () => {
  const banks = [bank, { ...bank, id: other.bankId, name: "历年真题" }];
  const results = filterScopes(banks, prefs, "  sQl   真题  数据库 ", false);
  assert.equal(results.length, 1);
  assert.equal(results[0].bank, banks[1]);
  const [row] = results[0].subjects;
  assert.deepEqual(row.target, {
    bankId: other.bankId,
    subjectId: db.subjectId,
  });
  assert.equal(row.reveal, true);
  assert.deepEqual(row.chapters, bank.subjects[1].chapters);
  assert.deepEqual(filterScopes(banks, prefs, "存储 SQL", false), []);
});

test("filtering chapters keeps the complete bank and subject available for edits", () => {
  const full = setAccumulation(prefs, bank, true, os);
  const [result] = filterScopes([bank], full, "不分章节", true);
  const [row] = result.subjects;
  assert.equal(result.subjects.length, 1);
  assert.equal(row.total, 2);
  assert.deepEqual(
    row.chapters.map((c) => c.id),
    [null],
  );
  assert.equal(row.reveal, true);
  assert.deepEqual(
    setAccumulation(full, result.bank, false, unchaptered).accumulation,
    [other, memory],
  );
  assert.deepEqual(setFrequency(full, result.bank, 0).weights.slice(1), [
    { ...os, weight: 0 },
    { ...db, weight: 0 },
  ]);
});

test("custom filter respects bank boundaries and includes explicit chapter overrides or recitation", () => {
  assert.deepEqual(filterScopes([bank], prefs, "", true), []);
  const explicit = setFrequency(prefs, memory, 1);
  const [result] = filterScopes([bank], explicit, "操作系统", true);
  const [row] = result.subjects;
  assert.equal(row.reveal, true);
  assert.deepEqual(
    row.chapters.map((c) => c.id),
    [memory.chapterId],
  );
  assert.deepEqual(filterScopes([bank], explicit, "不分章节", true), []);
  const both = setAccumulation(explicit, bank, true, unchaptered);
  const [combined] = filterScopes([bank], both, "", true);
  assert.equal(combined.subjects.length, 1);
  assert.deepEqual(
    combined.subjects[0].chapters.map((c) => c.id),
    ["memory", null],
  );
});

test("a whole-subject setting includes its inherited chapters without expanding every row", () => {
  const reduced = setFrequency(prefs, os, 0);
  const [result] = filterScopes([bank], reduced, "练习题库", true);
  assert.equal(result.subjects.length, 1);
  assert.equal(result.subjects[0].reveal, false);
  assert.deepEqual(
    result.subjects[0].chapters,
    scopeChapters(bank.subjects[0]),
  );
  assert.equal(
    filterScopes([bank], reduced, "  ", false)[0].subjects.length,
    2,
  );
});
