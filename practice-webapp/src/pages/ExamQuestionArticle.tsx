import type { QuestionState } from "../../shared/types";
import { NoteEditor } from "../collections/NoteEditor";
import { memo, useState } from "react";
import { Alert } from "@/components/controls";
import { Button } from "@/components/ui/button";
import { Star, FilePenLine } from "lucide-react";
import type {
  ExamCheckpoint,
  ExamResult,
  ExamReviewState,
  ExamPublicQuestion,
} from "../../shared/simulation";
import { QuestionLinkActions } from "../components/QuestionLinkActions";
import { AnswerStatusBadge } from "../components/QuestionLabels";
import { LearningStatusChip } from "../components/LearningStatusChip";
import { QuestionTypeBadge } from "../components/QuestionTypeBadge";
import { Markdown } from "../components/Markdown";
import "../components/AnswerChoice.css";

export const reviewLabels = {
  correct: "答对",
  wrong: "答错",
  ungraded: "待判分",
  unknown: "判分未记录",
} as const;

const emptySelection: string[] = [];
export const ExamQuestionArticle = memo(function ExamQuestionArticle({
  q,
  index,
  count,
  selected = emptySelection,
  starred,
  active,
  disabled,
  outcome,
  grade,
  patch,
  saveReview,
}: {
  q: ExamPublicQuestion;
  index: number;
  count: number;
  selected?: string[];
  starred: boolean;
  active: boolean;
  disabled: boolean;
  outcome?: keyof typeof reviewLabels;
  grade?: ExamResult["items"][number];
  saveReview: (
    number: number,
    patch: Partial<ExamReviewState>,
  ) => Promise<QuestionState>;
  patch: (data: Omit<ExamCheckpoint, "version">) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const pending = outcome === "ungraded";
  const showSourceAnswer = q.answerStatus === "conflict" && !!q.originalAnswer?.length;
  const useSourceAnswer = showSourceAnswer && !q.answer?.length;
  const displayedAnswer = useSourceAnswer ? q.originalAnswer : q.answer;
  const select = (key: string) => {
    patch({
      current: index,
      question: q.number,
      selected:
        q.type !== "multiple"
          ? [key]
          : selected.includes(key)
            ? selected.filter((k) => k !== key)
            : [...selected, key],
    });
  };
  return (
    <article
      id={`exam-question-${index}`}
      data-index={index}
      tabIndex={-1}
      className="exam-question"
      aria-label={`第 ${q.number} 题`}
    >
      <div className="exam-question-heading">
        <div>
          <span className="exam-eyebrow">
            {q.subject} · {q.points} 分
            {q.questionId && (
              <>
                {" "}
                · <code>{q.questionId}</code>
              </>
            )}
          </span>
          {pending && selected.some(Boolean) && grade?.answerKnown !== false ? (
            <LearningStatusChip status="ungraded" />
          ) : outcome && (
            <span className={`exam-outcome ${outcome}`}>
              {reviewLabels[outcome]}
            </span>
          )}
          <h2>
            第 {q.number} 题 <small>/ {count}</small>
          </h2>
        </div>
        {(active || starred) && (
          <Button
            variant="ghost"
            aria-label={starred ? "取消本题星标" : "为本题加星标"}
            aria-pressed={starred}
            disabled={!active || disabled}
            onClick={() =>
              patch({
                current: index,
                question: q.number,
                starred: !starred,
              })
            }
          >
            <Star
              size={19}
              color={starred ? "var(--favorite)" : "currentColor"}
            />

            {starred ? "已加星标" : "加星标"}
          </Button>
        )}
      </div>
      <div className="exam-question-stem">
        <div className="flex flex-wrap items-center gap-2">
          <QuestionTypeBadge type={q.type} />
          {!active && <AnswerStatusBadge status={q.answerStatus} />}
        </div>
        <Markdown>{q.stem}</Markdown>
      </div>
      {q.fullCredit && (
        <p className="exam-full-credit">本卷企业文化题按满分计，已自动选入正确答案。</p>
      )}
      <div
        className="exam-options"
        role={q.type === "multiple" ? "group" : "radiogroup"}
        aria-label="答案选项"
      >
        {q.options.map((o) => {
          const chosen = selected.includes(o.key);
          let mark = chosen ? "selected" : "";
          if (!active && chosen) mark = "review-selected";
          if (
            (outcome === "correct" || outcome === "wrong") &&
            q.type !== "ordered"
          ) {
            if (q.answer?.includes(o.key)) mark = "review-correct";
            else if (chosen && !(grade?.adjustment && grade.correct))
              mark = "review-wrong";
          }
          return (
            <Button
              variant="ghost"
              key={o.key}
              className={`exam-option answer-choice ${mark}`}
              disabled={!active || disabled || q.fullCredit || q.type === "ordered"}
              onClick={() => select(o.key)}
              role={q.type === "multiple" ? "checkbox" : "radio"}
              aria-checked={selected.includes(o.key)}
            >
              <span
                className={`choice-letter ${q.type === "multiple" ? "multiple" : ""}`}
              >
                {o.key}
              </span>
              <div className="choice-content">
                {/[\n`]|!\[|\*\*|\$[^$]+\$/.test(o.text) ? (
                  <Markdown>{o.text}</Markdown>
                ) : (
                  o.text
                )}
              </div>
              {mark === "review-wrong" && (
                <small className="choice-result">错选</small>
              )}
              {mark === "review-correct" && (
                <small className="choice-result">正确选项</small>
              )}
            </Button>
          );
        })}
      </div>
      {q.type === "ordered" && (
        <div className="exam-blanks">
          {[0, 1, 2].map((i) => (
            <label key={i}>
              第 {i + 1} 空
              <select
                aria-label={`第 ${i + 1} 空`}
                disabled={!active || disabled || q.fullCredit}
                value={selected[i] ?? ""}
                onChange={(e) => {
                  const values = [
                    selected[0] ?? "",
                    selected[1] ?? "",
                    selected[2] ?? "",
                  ];
                  values[i] = e.target.value;
                  patch({
                    current: index,
                    question: q.number,
                    selected: values,
                  });
                }}
              >
                <option value="">请选择</option>
                {q.options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.key}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <p className="exam-muted">
            原卷 A、B 选项文字相同，按每个空分别作答。
          </p>
        </div>
      )}
      {active && (
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled || q.fullCredit || !selected.length}
          onClick={() =>
            patch({
              current: index,
              question: q.number,
              selected: q.type === "ordered" ? ["", "", ""] : [],
            })
          }
        >
          清空本题答案
        </Button>
      )}
      {!active && (
        <section className="exam-explanation">
          <h3 className={outcome}>
            {outcome &&
              {
                correct: "回答正确",
                wrong: "回答错误",
                ungraded: "暂不计分",
                unknown: "判分未记录",
              }[outcome]}
          </h3>
          <p className="exam-answer-comparison">
            <span>
              {q.fullCredit ? "计分作答：" : "你的答案："}
              <strong>
                {grade?.answerKnown === false
                  ? "原作答未记录"
                  : (q.type === "ordered" && selected.some(Boolean)
                      ? selected.map((value) => value || "未填").join("、")
                      : selected.join("")) || "未作答"}
              </strong>
            </span>
            <span>
              {useSourceAnswer ? "原书答案" : q.answerStatus === "matched" ? "答案" : "参考答案"}：
              <strong>
                {displayedAnswer?.join(q.type === "ordered" ? "、" : "") || "无法确定"}
              </strong>
            </span>
            {grade?.originalSelected && (
              <span>原卷作答：<strong>{grade.originalSelected.join("、") || "未作答"}</strong></span>
            )}
            {grade && grade.correct !== null && (
              <span>
                本题得分：
                <strong>
                  {grade.earned} / {q.points} 分
                </strong>
              </span>
            )}
          </p>
          {grade?.adjustment && <p>{grade.adjustment}</p>}
          {showSourceAnswer && !useSourceAnswer && (
            <p>原书答案：{q.originalAnswer?.join("、")}（存在争议）</p>
          )}
          <Markdown>{q.explanation ?? ""}</Markdown>
          {q.issues?.filter((issue) => !q.explanation?.includes(issue)).map((issue, i) => (
            <Alert severity="warning" key={i}>
              {issue}
            </Alert>
          ))}
          {q.references?.map((r) => (
            <p key={r.url}>
              <a href={r.url} target="_blank" rel="noreferrer">
                {r.title}
              </a>
            </p>
          ))}
        </section>
      )}
      {!active && q.questionId && q.review && (
        <>
          <div className="exam-review-actions">
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              aria-pressed={q.review.favorite}
              onClick={async () => {
                setSaving(true);
                setSaveError("");
                try {
                  await saveReview(q.number, { favorite: !q.review!.favorite });
                } catch (e) {
                  setSaveError((e as Error).message);
                } finally {
                  setSaving(false);
                }
              }}
            >
              <Star
                size={16}
                color={q.review.favorite ? "var(--favorite)" : "currentColor"}
                fill={q.review.favorite ? "var(--favorite)" : "none"}
              />
              {q.review.favorite ? "取消收藏" : "收藏题目"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => setEditing(true)}
            >
              <FilePenLine size={16} />
              {q.review.note.trim() ? "编辑笔记" : "添加笔记"}
            </Button>
          </div>
          {saveError && <Alert severity="error">{saveError}</Alert>}
          {q.review.note.trim() && (
            <details className="exam-source">
              <summary>我的笔记</summary>
              <Markdown>{q.review.note}</Markdown>
            </details>
          )}
          {editing && (
            <NoteEditor
              question={{
                id: q.questionId,
                subject: q.subject,
                stem: q.stem,
                state: q.review,
              }}
              onClose={() => setEditing(false)}
              saveNote={(note) => saveReview(q.number, { note })}
            />
          )}
          <QuestionLinkActions id={q.questionId} />
        </>
      )}
    </article>
  );
});
