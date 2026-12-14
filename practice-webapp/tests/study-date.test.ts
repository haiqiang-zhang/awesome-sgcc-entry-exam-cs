import assert from "node:assert/strict";
import test from "node:test";
import { beijingDate, daysUntilExam } from "../src/lib/study-date.ts";

test("the exam countdown changes on the Beijing calendar boundary", () => {
  const before = beijingDate(Date.parse("2026-12-31T15:59:59.999Z"));
  const midnight = beijingDate(Date.parse("2026-12-31T16:00:00Z"));
  assert.equal(before, "2026-12-31");
  assert.equal(midnight, "2027-01-01");
  assert.equal(daysUntilExam("2027-01-01", before), 1);
  assert.equal(daysUntilExam("2027-01-01", midnight), 0);
  assert.equal(daysUntilExam("2026-12-31", midnight), -1);
  assert.equal(daysUntilExam("2028-03-01", "2028-02-28"), 2);
  assert.equal(daysUntilExam("", midnight), null);
});
