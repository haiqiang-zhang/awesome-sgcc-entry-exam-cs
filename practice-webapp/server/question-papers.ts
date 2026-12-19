import { PAST_BANK, pastPeriods } from "../shared/past-exams.ts";
import { paperTitle } from "../shared/paper-titles.ts";
import { isSimulationBank } from "../shared/question-banks.ts";
import { createHash } from "node:crypto";
import {
  editionClassification,
  questionSourceGroups,
} from "../shared/question-sources.ts";
import type { Question, QuestionPaper } from "../shared/types.ts";

export interface IndexedPaper {
  paper: QuestionPaper;
  questions: Question[];
  positions: Map<string, number>;
}

/** Never infer a merged question's paper from its canonical section or bank order. */
export function indexQuestionPapers(
  questions: Question[],
): Map<string, IndexedPaper> {
  const entries = new Map<
    string,
    {
      paper: QuestionPaper;
      members: Map<string, { question: Question; number: number }>;
    }
  >();
  for (const question of questions) {
    for (const { bank, entries: sources } of questionSourceGroups(question)) {
      if (!bank || isSimulationBank(bank.id)) continue;
      for (const { source } of sources) {
        if (bank.id === PAST_BANK) {
          for (const { id, name, number } of pastPeriods(source)) {
            let entry = entries.get(id);
            if (!entry) {
              entry = {
                paper: {
                  id,
                  name,
                  number,
                  bankId: bank.id,
                  bank: bank.name,
                  subjectId: "",
                  subject: "",
                  file: name,
                  count: 0,
                },
                members: new Map(),
              };
              entries.set(id, entry);
            }
            // A recalled question can belong to several years. Deduplicate
            // within each selection, including the batch across all years.
            entry.members.set(question.id, { question, number: question.number });
          }
          continue;
        }
        if (!Number.isSafeInteger(source.paper) || source.paper! < 1) continue;
        const mixed = source.paperScope === "mixed";
        const { subjectId, subject } = mixed
          ? { subjectId: "", subject: "综合" }
          : editionClassification(question, source.paperSubject);
        const id = `paper-${createHash("sha256")
          .update(
            JSON.stringify([bank.id, subjectId, source.file, source.paper]),
          )
          .digest("hex")
          .slice(0, 24)}`;
        let entry = entries.get(id);
        if (!entry) {
          entry = {
            paper: {
              id,
              name: mixed
                ? paperTitle(bank.id, source.file.replace(/\.pdf$/i, ""))
                : `第 ${source.paper} 套`,
              bankId: bank.id,
              bank: bank.name,
              subjectId,
              subject,
              number: source.paper!,
              file: source.file,
              count: 0,
            },
            members: new Map(),
          };
          entries.set(id, entry);
        }
        const number =
          source.originalNumber ??
          source.printedQuestionNumber ??
          question.number;
        const prior = entry.members.get(question.id);
        if (!prior || number < prior.number)
          entry.members.set(question.id, { question, number });
      }
    }
  }
  const result = new Map<string, IndexedPaper>();
  for (const { paper, members } of entries.values()) {
    const ordered = [...members.values()]
      .sort(
        (a, b) =>
          a.number - b.number || a.question.id.localeCompare(b.question.id),
      )
      .map((item) => item.question);
    result.set(paper.id, {
      paper: { ...paper, count: ordered.length },
      questions: ordered,
      positions: new Map(ordered.map((q, index) => [q.id, index])),
    });
  }
  return result;
}
