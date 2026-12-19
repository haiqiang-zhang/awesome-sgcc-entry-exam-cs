import { FileText } from "lucide-react";
import { PAST_BANK, pastLabel } from "../../shared/past-exams";
import { paperBankName, paperTitle } from "../../shared/paper-titles";
import type {
  Question,
  QuestionDetail,
  QuestionPaper,
} from "../../shared/types";
import {
  paperAnswerReference,
  questionSourceGroups,
  type SourceEntry,
} from "../../shared/question-sources";
import "./QuestionSources.css";

export function PaperAnswerReference({
  question,
  paper,
  canGrade,
}: {
  question: Question;
  paper: QuestionPaper;
  canGrade: boolean;
}) {
  const ref = paperAnswerReference(question, paper, canGrade);
  if (!ref) return null;
  return (
    <p className="muted paper-answer-reference" data-paper-answer-reference="">
      {paper.name}第 {ref.number} 题原卷答案 {ref.answer}
      {ref.mapped && `（对应本题 ${ref.mapped}）`}
    </p>
  );
}

/** All editions remain inspectable without repeating the primary source. */
export function QuestionSources({ question: q }: { question: QuestionDetail }) {
  const groups = questionSourceGroups(q);
  return (
    <section className="question-sources" aria-label="题目来源">
      <div className="question-sources-heading">
        <FileText size={17} aria-hidden="true" />
        <h3>题目来源</h3>
      </div>
      {groups.map(({ bank, entries }) => {
        const name = bank ? paperBankName(bank) : "其他来源";
        return (
          <div
            key={bank?.id ?? "unattributed"}
            className="question-source-group"
            role="group"
            aria-label={name}
            data-source-bank={bank?.id ?? ""}
          >
            <h4>{name}</h4>
            {entries.map((entry, index) => (
              <SourceRecord
                key={`${q.id}-${index}`}
                entry={entry}
                bankId={bank?.id}
                titles={q.simulationTitles}
                showFile={entries.length > 1 || bank?.id === PAST_BANK}
              />
            ))}
          </div>
        );
      })}
    </section>
  );
}

function SourceRecord({
  entry: { source },
  bankId,
  titles,
  showFile,
}: {
  entry: SourceEntry;
  bankId?: string;
  titles?: QuestionDetail["simulationTitles"];
  showFile: boolean;
}) {
  const paper = source.printedPaper ?? source.paper;
  const number = source.printedQuestionNumber ?? source.originalNumber;
  const title = source.simulationPaperId && titles?.[source.simulationPaperId];
  const file =
    bankId === PAST_BANK
      ? pastLabel(String(source.examYear ?? "unknown"), String(source.examBatch ?? ""))
      : source.paperScope === "mixed"
        ? paperTitle(bankId ?? "", source.file.replace(/\.pdf$/i, ""))
        : source.file;
  const showName =
    showFile || source.simulationPaperId || source.paperScope === "mixed";
  const parts = [
    title || (showName && !file.startsWith("SKM_") ? file : ""),
    paper && source.paperScope !== "mixed" ? `第 ${paper} 套` : "",
    number ? `第 ${number} 题` : "",
  ].filter(Boolean);
  if (!parts.length) return null;
  return <p className="source-edition-name">{parts.join(" · ")}</p>;
}
