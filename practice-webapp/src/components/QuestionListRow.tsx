import { memo } from "react";
import { ChevronRight, Star } from "lucide-react";
import type { QuestionListItem } from "../../shared/types";
import { plain } from "../api";
import {
  LearningLabels,
  QuestionAttributes,
  SimulationSourceLinks,
} from "./QuestionLabels";

/** Rows are unchanged while the search field or unrelated page controls update. */
export const QuestionListRow = memo(function QuestionListRow({
  question,
  index,
  showSources,
  runId,
  onOpen,
}: {
  question: QuestionListItem;
  index: number;
  showSources?: boolean;
  runId?: string;
  onOpen: (id: string) => void;
}) {
  return (
    <li className="question-list-item">
      <button className="question-row" onClick={() => onOpen(question.id)}>
        <span className="question-index">{String(index).padStart(2, "0")}</span>
        <div className="question-info">
          <QuestionAttributes question={question} summary />
          <p>{plain(question.stem) || "图片题，点击查看原题"}</p>
          <LearningLabels state={question.state} recitationRead={question.recitationRead} />
          <div className="question-bottom">
            <code data-question-id={question.id}>{question.id}</code>
          </div>
        </div>
        <span className="question-row-icons" aria-hidden="true">
          {question.state.favorite && (
            <Star size={17} fill="#c9a15a" color="#c9a15a" />
          )}
          <ChevronRight size={18} />
        </span>
      </button>
      {showSources && (
        <SimulationSourceLinks state={question.state} runId={runId} />
      )}
    </li>
  );
});
