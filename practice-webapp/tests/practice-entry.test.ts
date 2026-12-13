import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalizePracticeStart,
  practiceEntry,
} from "../src/practice/entry.ts";

test("viewing a question never starts a round, including legacy links and review scopes", () => {
  for (const query of [
    "id=q-000001",
    "id=q-000001&start=old-nonce",
    "id=q-000001&filter=wrong&random=true",
    "id=q-000001&collection=notes",
    "id=q-000001&activity=recitation",
  ]) {
    assert.equal(practiceEntry(new URLSearchParams(query)), "question");
  }
});

test("correction starts and legacy links retain content scope but discard local attempt restrictions", () => {
  const input = {
    filter: "correction-failed",
    source: "filtered",
    attemptStatus: "unattempted",
    sort: "review",
    reviewSource: "mock",
    exam: "test-exam-id",
    q: "页表",
    random: "false",
    verifiedOnly: "true",
  };
  const normalized = normalizePracticeStart(input);
  assert.deepEqual(normalized, {
    filter: "correction-failed",
    source: "correction",
    reviewSource: "mock",
    exam: "test-exam-id",
    q: "页表",
    random: "false",
    verifiedOnly: "true",
  });
  assert.equal(input.attemptStatus, "unattempted");
  for (const filter of ["wrong", "corrected", "all-wrong"]) {
    assert.equal(
      normalizePracticeStart({ filter, attemptStatus: "attempted" }).source,
      "correction",
    );
  }
});

test("normal practice, collections, recitation and custom sources retain their own selection rules", () => {
  const cases: Record<string, string>[] = [
    { filter: "all", random: "true", attemptStatus: "unattempted" },
    {
      filter: "wrong",
      collection: "notes",
      sort: "review",
      attemptStatus: "attempted",
    },
    { filter: "wrong", activity: "recitation" },
    { filter: "wrong", mode: "coverage" },
    { filter: "wrong", source: "custom" },
  ];
  for (const input of cases)
    assert.deepEqual(normalizePracticeStart(input), input);
});
test("explicit starts and existing round links have distinct lifecycles", () => {
  for (const query of [
    "intent=round&id=q-000001&filter=wrong",
    "intent=round&random=true",
    "subject=ds",
    "activity=recitation&bank=politics",
    "mode=coverage",
  ]) {
    assert.equal(practiceEntry(new URLSearchParams(query)), "start");
  }
  assert.equal(
    practiceEntry(
      new URLSearchParams("round=existing&id=q-000001&intent=round"),
    ),
    "resume",
  );
});
