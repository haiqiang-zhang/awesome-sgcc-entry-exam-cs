import { PastExamMark } from "./PastExamMark";
import { PAST_BANK, pastExamLabels } from "../../shared/past-exams";
import { paperBankName } from "../../shared/paper-titles";
import { questionBanks } from "../../shared/question-banks";
import { BookOpen, ChevronRight, FileText } from "lucide-react";
import { Badge } from "./ui/badge";
import type { Question, QuestionListItem, QuestionState } from "../../shared/types";
import { learningOutcome } from "../../shared/learning-status";
import { LearningStatusChip } from "./LearningStatusChip";
import { QuestionTypeBadge } from "./QuestionTypeBadge";
import "./QuestionLabels.css";

export function AnswerStatusBadge({ status }: { status: Question["answerStatus"] }) {
  const answerLabel =
    status === "provisional"
      ? "答案待验证"
      : status === "conflict"
        ? "答案有争议"
        : status === "missing"
          ? "缺少答案"
          : null;
  return answerLabel ? (
    <Badge variant="outline" className="text-[var(--warning)]">
      {answerLabel}
    </Badge>
  ) : null;
}

/** These labels describe source content, never the learner's performance. */
export function QuestionAttributes({
  question: q,
  summary = false,
}: {
  question: Pick<
    QuestionListItem,
    "type" | "banks" | "subject" | "chapter" | "answerStatus" | "quality" | "review" | "pastExamLabels"
  >;
  summary?: boolean;
}) {
  const needsProofread =
    q.quality === "needs-review" && !q.review?.sourceChecked;
  return (
    <div className="question-attributes" role="group" aria-label="题目属性">
      <div className="question-meta">
        <QuestionTypeBadge type={q.type} compact={summary} />
        {summary && (
          <>
            <span>{q.subject}</span>
            {(q.chapter || !q.pastExamLabels?.length) && <span>{q.chapter ?? "不分章节"}</span>}
          </>
        )}
        <AnswerStatusBadge status={q.answerStatus} />
        {needsProofread && <Badge variant="outline">原文待校对</Badge>}
      </div>
      {summary && <QuestionBankLabels question={q} />}
    </div>
  );
}

/** Every question surface shows its complete membership, independently of scope. */
export function QuestionBankLabels({
  question,
}: {
  question: Question | Pick<QuestionListItem, "banks" | "pastExamLabels">;
}) {
  const dates = "source" in question ? pastExamLabels(question) : question.pastExamLabels;
  return (
    <div
      className="question-meta question-bank-membership"
      role="group"
      aria-label="所属题库"
    >
      <span className="label-group-title">所属题库</span>
      <div className="question-bank-chips">
        {questionBanks(question).map((bank) => (
          <Badge
            key={bank.id}
            data-bank-id={bank.id}
            variant="outline"
            className="max-w-full whitespace-normal"
          >
            {bank.id === PAST_BANK && <PastExamMark />}
            {paperBankName(bank)}
          </Badge>
        ))}
        {dates?.map((label) => (
          <Badge key={label} variant="secondary">{label}</Badge>
        ))}
      </div>
    </div>
  );
}

/** Learning state comes only from SQLite, separately from question metadata. */
export function LearningLabels({ state, reading, recitationRead }: {
  state: QuestionState;
  reading?: string;
  recitationRead?: boolean;
}) {
  return (
    <div
      className="question-meta learning-labels"
      role="group"
      aria-label="我的学习"
    >
      <span className="label-group-title">我的学习</span>
      {reading ? <Badge variant="outline">{reading}</Badge> : <LearningStatusChip status={learningOutcome(state)} />}
      {recitationRead && <Badge variant="outline"><BookOpen aria-hidden="true" />已背诵</Badge>}
      {state.reviewSources?.includes("mock") && (
        <Badge variant="outline">模考错题</Badge>
      )}
      {state.simulationAnswer && !state.reviewSources?.includes("mock") && (
        <Badge variant="outline">模考已作答</Badge>
      )}
      {state.favorite && <Badge variant="outline">已收藏</Badge>}
      {state.note?.trim() && <Badge variant="outline">有笔记</Badge>}
      {state.attempts > 0 && <span>已作答 {state.attempts} 次</span>}
    </div>
  );
}

export function SimulationSourceLinks({
  state,
  runId,
}: {
  state: QuestionState;
  runId?: string;
}) {
  const sources = state.simulationSources?.filter(
    (s) => !runId || s.runId === runId,
  );
  if (!sources?.length) return null;
  return (
    <div
      className="simulation-source-links"
      role="group"
      aria-label="在线模考错题来源"
    >
      {sources.map((s) => (
        <a
          key={s.runId + "-" + s.number}
          href={`#/exams?run=${encodeURIComponent(s.runId)}&question=${s.number}`}
        >
          <span className="simulation-source-target">
            <FileText size={14} aria-hidden="true" />
            <span>
              {s.title} · 第 {s.number} 题
            </span>
            <ChevronRight size={13} aria-hidden="true" />
          </span>
          <span className="simulation-source-context">
            {s.subject} ·{" "}
            <time dateTime={new Date(s.submittedAt).toISOString()}>
              {new Date(s.submittedAt).toLocaleString("zh-CN", {
                timeZone: "Asia/Shanghai",
                hour12: false,
              })}
            </time>
          </span>
        </a>
      ))}
    </div>
  );
}
