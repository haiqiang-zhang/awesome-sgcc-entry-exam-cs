import type { MockExamInput } from "../shared/analytics.ts";
import type { Repository } from "./repository.ts";
import { transaction } from "./db.ts";

/** External errors are evidence, never fabricated answers or local attempt counts. */
export function syncExamErrorLinks(
  repo: Repository,
  examId: string,
  exam: MockExamInput,
): void {
  const expected = new Map(
    exam.wrongQuestions.flatMap((wrong) => {
      if (!wrong.questionId) return [];
      const questionId = repo.canonicalId(wrong.questionId);
      if (
        !repo.db.prepare("SELECT 1 FROM questions WHERE id=?").get(questionId)
      )
        return [];
      return [[wrong.id, questionId] as const];
    }),
  );
  const existing = repo.db
    .prepare(
      "SELECT wrong_id,question_id,exam_date FROM external_error_links WHERE exam_id=?",
    )
    .all(examId) as {
    wrong_id: string;
    question_id: string;
    exam_date: string;
  }[];
  for (const link of existing)
    if (!expected.has(link.wrong_id))
      repo.db
        .prepare(
          "DELETE FROM external_error_links WHERE exam_id=? AND wrong_id=?",
        )
        .run(examId, link.wrong_id);
  const upsert = repo.db
    .prepare(`INSERT INTO external_error_links(exam_id,wrong_id,question_id,exam_date,linked_at) VALUES(?,?,?,?,?)
    ON CONFLICT(exam_id,wrong_id) DO UPDATE SET question_id=excluded.question_id,exam_date=excluded.exam_date,linked_at=excluded.linked_at
    WHERE question_id<>excluded.question_id OR exam_date<>excluded.exam_date`);
  const linkedAt = new Date().toISOString();
  for (const [wrongId, questionId] of expected)
    upsert.run(examId, wrongId, questionId, exam.date, linkedAt);
}

/** Reconcile links after content import; unchanged links retain their correction time anchor. */
export function synchronizeExternalErrors(repo: Repository): void {
  transaction(repo.db, () => {
    repo.db
      .prepare(
        "DELETE FROM external_error_links WHERE exam_id IN (SELECT id FROM mock_exams WHERE deleted=1)",
      )
      .run();
    const exams = repo.db
      .prepare("SELECT id,body FROM mock_exams WHERE deleted=0")
      .all() as { id: string; body: string }[];
    for (const exam of exams)
      syncExamErrorLinks(repo, exam.id, JSON.parse(exam.body));
  });
}
