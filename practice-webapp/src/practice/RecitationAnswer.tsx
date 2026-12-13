import { Markdown } from "../components/Markdown";
import { BookOpen } from "lucide-react";
import type { Question } from "../../shared/types";
import type { ReactNode } from "react";

/** Answer disclosure without a synthetic attempt or a correctness result. */
export function RecitationAnswer({
  question: q,
  children,
}: {
  question: Question;
  children?: ReactNode;
}) {
  const uncertain = q.answerStatus && q.answerStatus !== "matched";
  return (
    <div
      className={`answer-feedback recitation-answer ${uncertain ? "feedback-pending" : "feedback-neutral"}`}
      aria-label="背诵答案与解析"
    >
      <div className="feedback-title">
        <BookOpen size={21} />
        <strong>{uncertain ? "参考资料" : "答案与解析"}</strong>
      </div>
      {q.answer.length > 0 ? (
        <p>
          {uncertain ? "参考答案" : "答案"}：<b>{q.answer.join("、")}</b>
        </p>
      ) : (
        <p>本题暂无已确认答案，请对照原题资料。</p>
      )}
      {uncertain && (
        <p className="muted">
          {q.answerStatus === "conflict"
            ? "答案存在冲突，请对照原始资料。"
            : q.answerStatus === "missing"
              ? "答案资料缺失。"
              : "参考答案待验证。"}
        </p>
      )}
      {children}
      {q.explanation ? (
        <>
          <div className="explanation-label">
            {uncertain ? "参考解析" : "答案解析"}
          </div>
          <Markdown path={q.markdownPath}>{q.explanation}</Markdown>
        </>
      ) : (
        <p className="muted">本题暂无文字解析。</p>
      )}
    </div>
  );
}
