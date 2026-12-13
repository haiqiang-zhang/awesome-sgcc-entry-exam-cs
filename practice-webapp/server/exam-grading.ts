import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { DatabaseSync } from "node:sqlite";
import type { ExamPaper, ExamQuestion } from "../shared/simulation.ts";

// Compare the actual printed question and key before applying a confirmation
// across revisions. Each revision keeps its own questions and their weights.
export function applyConfirmation(paper: ExamPaper, confirmed: ExamQuestion) {
  const q = paper.questions.find((item) => item.number === confirmed.number);
  if (!q || q.answerStatus === "matched") return false;
  const identity = [
    "sourceId",
    "type",
    "points",
    "stem",
    "options",
    "answer",
    "originalAnswer",
  ] as const;
  if (!identity.every((key) => isDeepStrictEqual(q[key], confirmed[key])))
    return false;
  q.answerStatus = "matched";
  q.explanation = confirmed.explanation;
  q.issues = [...confirmed.issues];
  paper.revision = createHash("sha256")
    .update(
      JSON.stringify(
        paper.questions.map(({ questionId, ...printed }) => printed),
      ),
    )
    .digest("hex")
    .slice(0, 16);
  return true;
}

export function confirmedPaper(db: DatabaseSync, paper: ExamPaper) {
  const rows = db
    .prepare(
      "SELECT question FROM simulation_grading_confirmations WHERE paper_id=? ORDER BY number",
    )
    .all(paper.id);
  if (!rows.length) return paper;
  const copy = structuredClone(paper);
  for (const row of rows)
    applyConfirmation(copy, JSON.parse(String(row.question)));
  return copy;
}
