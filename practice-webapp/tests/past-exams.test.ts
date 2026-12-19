import { strict as assert } from "node:assert";
import { test } from "node:test";
import { parseQuestion, renderQuestion } from "../shared/question-markdown.ts";
import { indexQuestionPapers } from "../server/question-papers.ts";
import { sourceInPaper } from "../shared/question-sources.ts";
import { parseQuestionFilters } from "../server/question-filters.ts";
import { pastExamLabels, pastId } from "../shared/past-exams.ts";
import { openDatabase } from "../server/db.ts";
import { Repository } from "../server/repository.ts";

const make = (id: number, years: (number | null)[], batch?: number) =>
  parseQuestion(
    `---
${JSON.stringify({
  id: "q-90000" + id,
  banks: ["past-exams"],
  subject: "ds",
  type: "single",
  number: id,
  sources: years.map((year) => ({
    file: String(year ?? "未注明"),
    pages: [1],
    number: id,
    examYear: year ?? undefined,
    examBatch: batch,
  })),
})}
---

# q-90000${id}

## 题目

示例

## 选项

- A. 甲
- B. 乙

## 答案

A

## 解析

示例
`,
    `questions/ds/q-90000${id}.md`,
  );
test("past papers retain dates across editing and index each question once per scope", () => {
  const q = make(1, [2021, 2023]);
  const second = make(2, [2026], 2);
  const parsed = parseQuestion(renderQuestion(q), q.markdownPath);
  assert.deepEqual(pastExamLabels(parsed), ["2021年", "2023年"]);
  assert.equal(
    parseQuestion(renderQuestion(second), second.markdownPath).source.examBatch,
    2,
  );
  const index = indexQuestionPapers([
    second,
    parsed,
    make(3, [2026], 1),
    make(4, [null]),
  ]);
  const period = (y: string, b = "") => index.get(pastId(y, b))!;
  assert.equal(period("", "unknown").paper.count, 2);
  assert.equal(period("unknown", "unknown").paper.count, 1);
  assert.equal(period("2026").paper.count, 2);
  assert.equal(period("2026", "2").paper.count, 1);
  assert.equal(sourceInPaper(q, period("2023").paper)?.examYear, 2023);
  assert.equal(sourceInPaper(q, period("2026").paper), undefined);
  assert.deepEqual(
    period("2026").questions.map((q) => q.number),
    [2, 3],
  );
});

test("period filters match the practice queue and respect the requested subject", () => {
  const db = openDatabase(":memory:");
  try {
    const repo = new Repository(db);
    const regular = {
      ...make(1, [null]),
      banks: [{ id: "regular", name: "练习" }],
    };
    const first = make(2, [2026], 1);
    const second = make(3, [2026], 2);
    const net = {
      ...make(4, [2026], 2),
      subjectId: "net",
      subject: "计算机网络",
    };
    const scope = { bankId: "past-exams", subjectId: "ds" };

    repo.importQuestions([regular]);
    assert.ok(!repo.catalog().banks.some((b) => b.id === scope.bankId));
    repo.importQuestions([regular, first, second, net]);
    assert.equal(repo.catalog().banks[0]?.id, scope.bankId);
    assert.deepEqual(repo.papers(), []);
    assert.deepEqual(
      repo.queue({ ...scope, paperId: pastId("2026", "2") }).ids,
      [second.id],
    );
    for (const paper of repo.papers(scope)) {
      assert.equal(
        repo.queue({ ...scope, paperId: paper.id }).ids.length,
        paper.count,
      );
    }
    const list = repo.listSummaries({
      ...scope,
      paperId: pastId("2026", "1"),
      page: 1,
      pageSize: 10,
    });
    assert.deepEqual(
      list.items.map((q) => q.pastExamLabels),
      [["2026年一批"]],
    );
  } finally {
    db.close();
  }
});

test("only well formed dated scopes are accepted", () => {
  for (const paperId of [
    "past-2025-1",
    "past-2026-all",
    "past-unknown-unknown",
    "past-all-2",
  ])
    assert.equal(parseQuestionFilters({ paperId }).paperId, paperId);
  for (const paperId of [
    "past-all-all",
    "past-2026-3",
    "past-26-2",
    "past-2026-1x",
  ])
    assert.throws(() => parseQuestionFilters({ paperId }));
});
