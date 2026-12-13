import { Button, Chip } from "@/components/controls";
import { ArrowRight } from "lucide-react";
import type { MockWrong } from "../../shared/analytics";
import { startPractice } from "../api";
import { QuestionLinkActions } from "../components/QuestionLinkActions";
import { Markdown } from "../components/Markdown";
import { LearningStatusChip } from "../components/LearningStatusChip";

/** The exam keeps its submitted-answer snapshot; correction uses the canonical question. */
export function MockWrongCard({
  wrong,
  subjectName,
  exam,
  busy = false,
  practiceParams = {},
  onOpenExam,
  reviewSessionId,
}: {
  wrong: MockWrong;
  subjectName?: string;
  exam?: { id: string; title: string; date: string };
  busy?: boolean;
  practiceParams?: Record<string, string>;
  onOpenExam?: () => void;
  reviewSessionId?: string;
}) {
  return (
    <article className="mock-wrong-card">
      <div className="analytics-row">
        <div className="mock-wrong-meta">
          <span>{subjectName || wrong.subjectId}</span>
          {wrong.sourceNumber != null && (
            <span>试卷第 {wrong.sourceNumber} 题</span>
          )}
          {wrong.questionId && <span>题库题号 {wrong.questionId}</span>}
        </div>
        {wrong.questionId ? (
          <LearningStatusChip status={wrong.reviewed ? "corrected" : "wrong"} />
        ) : (
          <Chip size="small" label="需补全题目" variant="outlined" />
        )}
      </div>
      {exam && (
        <p className="analytics-caption mock-wrong-exam">
          {exam.date} · {exam.title}
        </p>
      )}
      <Markdown>{wrong.content || `关联题目：${wrong.questionId}`}</Markdown>
      <details>
        <summary>查看模考答案与解析</summary>
        <dl className="mock-answer-pair">
          <div>
            <dt>模考作答</dt>
            <dd>{wrong.yourAnswer || "未作答"}</dd>
          </div>
          <div>
            <dt>{exam ? "平台答案" : "参考答案"}</dt>
            <dd>{wrong.correctAnswer || "未提供"}</dd>
          </div>
        </dl>
        {wrong.explanation && <Markdown>{wrong.explanation}</Markdown>}
      </details>
      {wrong.questionId && <QuestionLinkActions id={wrong.questionId} />}
      <div className="mock-wrong-actions">
        {wrong.questionId ? (
          <Button
            size="small"
            disabled={busy}
            endIcon={<ArrowRight size={14} />}
            onClick={() =>
              startPractice({
                reviewSource: "mock",
                ...(exam ? { exam: exam.id } : {}),
                filter: wrong.reviewed ? "corrected" : "wrong",
                ...practiceParams,
                id: wrong.questionId!,
              })
            }
          >
            {wrong.reviewed ? "再练这道题" : "订正这道题"}
          </Button>
        ) : (
          <span className="analytics-caption">
            补全题目并关联题库题号后可订正。
          </span>
        )}
        {reviewSessionId && wrong.sourceNumber != null && (
          <Button
            size="small"
            component="a"
            href={`#/exams?run=${encodeURIComponent(reviewSessionId)}&question=${wrong.sourceNumber}`}
          >
            查看原题
          </Button>
        )}
        {onOpenExam && (
          <Button size="small" onClick={onOpenExam}>
            查看模考
          </Button>
        )}
      </div>
    </article>
  );
}
