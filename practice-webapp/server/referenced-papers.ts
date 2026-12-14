import { paperTitle } from "../shared/paper-titles.ts";
import { createHash } from "node:crypto";
import { dirname } from "node:path/posix";
import type { ExamPaper, ExamQuestion } from "../shared/simulation.ts";
import type { Question } from "../shared/types.ts";
import { validateExamPaper } from "./simulation.ts";

// Each volume reuses the question's text, except when the printed edition differs.
export function loadReferencedPapers(questions: Question[]): ExamPaper[] {
  const papers = new Map<string, ExamPaper>();
  for (const q of questions) {
    // A legacy source list can repeat its primary entry.
    const seen = new Set<string>();
    for (const source of [q.source, ...(q.sources ?? [])]) {
      const {
        exam,
        simulationPaperId: id,
        absoluteQuestionNumber: sourceId,
      } = source;
      if (!exam || !id || !sourceId || seen.has(id + "/" + sourceId)) continue;
      seen.add(id + "/" + sourceId);
      const p: ExamPaper = papers.get(id) ?? {
        id,
        title: id,
        description: "",
        revision: "",
        defaultMinutes: 180,
        questions: [],
      };
      if (exam.title) p.title = paperTitle(id, exam.title);
      if (exam.minutes) p.defaultMinutes = exam.minutes;
      const v = exam.printed;
      const type = v?.type ?? q.type;
      if (type === "short")
        throw new Error(`${id} 第 ${exam.number} 题需要指定卷内题型`);
      // Simulation snapshots are self-contained and rendered without a Markdown path.
      const render = (s: string) =>
        s.replace(
          /(!\[[^\]]*\]\()assets\//g,
          `$1/content/${dirname(q.markdownPath)}/assets/`,
        );
      const item: ExamQuestion = {
        number: exam.number,
        points: exam.points,
        questionId: q.id,
        sourceId,
        ...(exam.fullCredit ? { fullCredit: true } : {}),
        type,
        subjectId: v?.subjectId ?? q.subjectId,
        subject: v?.subject ?? q.subject,
        stem: render(v?.stem ?? q.stem),
        options: (v?.options ?? q.options).map(({ key, text }) => ({
          key,
          text: render(text),
        })),
        answer: v?.answer ?? q.answer,
        answerStatus: v?.answerStatus ?? q.answerStatus ?? "matched",
        originalAnswer: v?.originalAnswer,
        explanation: render(v?.explanation ?? q.explanation),
        references: v?.references,
        issues: [],
        sourcePages: [],
        sourceImages: [],
        answerPages: [],
      };
      p.questions.push(item);
      papers.set(id, p);
    }
  }
  for (const p of papers.values()) {
    p.questions.sort((a, b) => a.number - b.number);
    validateExamPaper(p);
    p.revision = createHash("sha256")
      .update(JSON.stringify(p.questions))
      .digest("hex")
      .slice(0, 16);
  }
  return [...papers.values()].sort((a, b) =>
    a.id.localeCompare(b.id, "en", { numeric: true }),
  );
}
