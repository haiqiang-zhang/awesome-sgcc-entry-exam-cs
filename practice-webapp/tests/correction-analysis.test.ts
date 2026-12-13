import assert from "node:assert/strict";
import { test } from "node:test";
import {
  correctionEvidence,
  correctionMetrics,
  correctionPressure,
  assessWeakness,
  type CorrectionAnswer,
} from "../shared/correction-analysis.ts";
import { openDatabase } from "../server/db.ts";
import { Repository } from "../server/repository.ts";
import { learningAnalytics } from "../server/learning-analytics.ts";
import { recommendPractice } from "../server/recommendations.ts";
import type { Attempt, Question } from "../shared/types.ts";

const answer = (
  id: number,
  questionId: string,
  correct: boolean | null,
  day: string,
  mode = "correction",
): CorrectionAnswer => ({
  id,
  questionId,
  correct,
  mode,
  createdAt: `${day}T01:00:00Z`,
});
const question = (id: string, subject = "ds"): Question => ({
  id,
  banks: [
    { id: "test", name: "测试题库" },
    { id: "shared", name: "共享题库" },
  ],
  subjectId: subject,
  subject,
  chapterId: `${subject}-c01`,
  chapter: "第1章",
  type: "single",
  number: 1,
  stem: `选择正确答案 ${id}`,
  options: [
    { key: "A", text: "正确" },
    { key: "B", text: "错误" },
  ],
  answer: ["A"],
  answerStatus: "matched",
  explanation: "",
  quality: "verified",
  issues: [],
  source: { file: "test.pdf", pages: [1] },
  markdownPath: `${id}.md`,
});

test("correction rates distinguish failed corrections from relapse, exclude ungraded answers and unrechecked successes", () => {
  const answers = [
    answer(1, "q1", false, "2026-09-01", "practice"),
    answer(2, "q1", false, "2026-10-01"),
    answer(3, "q1", true, "2026-10-02"),
    answer(4, "q1", false, "2026-10-03", "practice"),
    answer(5, "q1", null, "2026-10-04"),
    answer(6, "q1", false, "2026-10-05"),
    answer(7, "q2", true, "2026-10-01"), // Imported mock error: no prior local answer.
    answer(8, "q3", null, "2026-10-04"),
    answer(9, "q4", true, "2026-10-01", "practice"),
    answer(10, "q4", true, "2026-10-03", "practice"),
    answer(11, "q5", true, "2026-10-01"),
    answer(12, "q5", false, "2026-10-03", "practice"),
    answer(13, "q2", false, "2026-10-04", "recitation"),
  ];
  const evidence = correctionEvidence(answers);
  const ids = ["q1", "q2", "q3", "q4", "q5", "q1"];
  const all = correctionMetrics(ids, evidence);
  assert.equal(all.attempts, 5);
  assert.equal(all.errors, 2);
  assert.equal(all.errorRate, 2 / 5);
  assert.equal(all.questions, 3);
  assert.equal(all.rechecked, 2);
  assert.equal(all.relapsed, 2);
  assert.equal(all.pendingFailed, 1);
  assert.equal(all.pendingRelapsed, 2);
  assert.equal(all.unstable, 2); // Overlapping categories are not added together.
  const recent = correctionMetrics(
    ids,
    evidence,
    undefined,
    (at) => at >= "2026-10-03",
  );
  assert.equal(recent.attempts, 1);
  assert.equal(recent.errorRate, 1);
  assert.equal(recent.rechecked, 2);
  assert.equal(recent.relapseRate, 1);
  const empty = correctionMetrics(["q3", "q4"], evidence);
  assert.equal(empty.errorRate, null);
  assert.equal(empty.relapseRate, null);
  const recovered = correctionMetrics(
    ids,
    correctionEvidence([...answers, answer(14, "q1", true, "2026-10-06")]),
  );
  assert.equal(recovered.unstable, 1);
  assert.equal(recovered.pendingFailed, 0);
  assert.ok(correctionPressure(recovered) < correctionPressure(all));
});

test("weakness uses unique latest corrections, not repeat-attempt volume or unsupported small samples", () => {
  const original = [answer(1, "q1", false, "2026-10-01")];
  const repeated = [
    ...original,
    ...Array.from({ length: 100 }, (_, i) =>
      answer(i + 2, "q1", false, "2026-10-02"),
    ),
  ];
  const a = correctionMetrics(["q1"], correctionEvidence(original));
  const b = correctionMetrics(["q1"], correctionEvidence(repeated));
  assert.equal(correctionPressure(a), correctionPressure(b));
  assert.deepEqual(assessWeakness(1, 0, a), assessWeakness(1, 0, b));
  assert.equal(assessWeakness(1, 0, b).weak, false);
  const enough = correctionMetrics(
    ["q1", "q2", "q3"],
    correctionEvidence([
      ...original,
      answer(2, "q2", false, "2026-10-01"),
      answer(3, "q3", false, "2026-10-01"),
    ]),
  );
  const weak = assessWeakness(10, 0.9, enough);
  assert.equal(weak.weak, true);
  assert.ok(weak.reasons.includes("订正仍有错误"));
});

test("analytics aggregates correction evidence by canonical question, bank, subject and chapter without learning writes", () => {
  const db = openDatabase(":memory:"),
    repo = new Repository(db);
  try {
    repo.importQuestions([
      question("q-900001"),
      question("q-900002"),
      question("q-900003", "os"),
    ]);
    let i = 0;
    const submit = (
      id: string,
      selected: string,
      mode: "practice" | "correction",
      at: string,
    ) => {
      const a = repo.attempt(id, {
        selected: [selected],
        mode,
        requestId: `analysis-${++i}`,
        durationMs: 1,
      }).attempt;
      db.prepare("UPDATE attempts SET created_at=? WHERE id=?").run(at, a.id);
    };
    submit("q-900001", "B", "practice", "2026-09-01T00:00:00Z");
    submit("q-900001", "A", "correction", "2026-09-02T00:00:00Z");
    submit("q-900001", "B", "correction", "2026-10-12T00:00:00Z");
    submit("q-900002", "A", "practice", "2026-10-12T00:00:00Z");
    submit("q-900003", "B", "practice", "2026-10-12T00:00:00Z");
    const before = db.prepare("SELECT * FROM attempts").all();
    const now = new Date("2026-10-13T08:00:00Z");
    const lifetime = learningAnalytics(repo, {}, now);
    assert.equal(lifetime.overview.correction.attempts, 2);
    assert.equal(lifetime.overview.correction.errorRate, 0.5);
    const all = learningAnalytics(repo, { days: "7" }, now);
    assert.equal(all.overview.total, 3);
    assert.equal(all.overview.correction.attempts, 1);
    assert.equal(all.overview.correction.rechecked, 1); // Recovery predates the window.
    assert.equal(all.overview.correction.relapseRate, 1);
    assert.deepEqual(
      all.overview.correction,
      all.subjects.find((s) => s.id === "ds")!.correction,
    );
    assert.equal(
      all.subjects.find((s) => s.id === "os")!.correction.errorRate,
      null,
    );
    assert.equal(
      all.chapters.reduce((n, c) => n + c.correction.unstable, 0),
      1,
    );
    assert.deepEqual(
      learningAnalytics(repo, { bank: "shared", days: "7" }, now).overview
        .correction,
      all.overview.correction,
    );
    assert.equal(
      repo.count({ filter: "correction-failed" }),
      all.overview.correction.pendingFailed,
    );
    assert.deepEqual(db.prepare("SELECT * FROM attempts").all(), before);
  } finally {
    db.close();
  }
});

test("correction instability boosts recommendation rotation moderately while preserving frequency reductions", () => {
  const qs = ["ds", "os"].flatMap((s) => [
    ...Array.from({ length: 5 }, (_, i) => question(`${s}-${i}`, s)),
    question(`${s}-new`, s),
  ]);
  let id = 0;
  const history: Attempt[] = qs
    .filter((q) => !q.id.endsWith("new"))
    .flatMap((q) =>
      [false, q.subjectId !== "ds"].map((correct, i) => ({
        ...answer(
          ++id,
          q.id,
          correct,
          "2026-10-01",
          i ? "correction" : "practice",
        ),
        mode: i ? ("correction" as const) : ("practice" as const),
        selected: ["A"],
        durationMs: 1,
        questionRevision: "test",
        answerSnapshot: ["A"],
      })),
    );
  const count = (weight: 1 | 0.25) => {
    let ds = 0;
    for (let turn = 0; turn < 100; turn++) {
      const extra: Attempt[] = Array.from({ length: turn }, (_, i) => ({
        ...history.at(-1)!,
        id: id + i + 1,
        questionId: "os-0",
        correct: true,
        mode: "practice",
      }));
      const selected = recommendPractice(
        qs,
        [...history, ...extra],
        [],
        new Date("2026-10-15T00:00:00Z"),
        {
          kind: "unseen",
          preferences: {
            weights: [{ bankId: "test", subjectId: "ds", weight }],
            accumulation: [],
          },
        },
      ).recommendation!;
      if (selected.question.id === "ds-new") ds++;
    }
    return ds;
  };
  assert.ok(count(1) > 50 && count(1) <= 60);
  assert.ok(count(0.25) > 0 && count(0.25) < 30);
});
