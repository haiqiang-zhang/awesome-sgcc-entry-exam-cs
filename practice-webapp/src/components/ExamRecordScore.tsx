import type { MockExamSummary } from "../../shared/mock-exams";

export const scorePercent = new Intl.NumberFormat("zh-CN", {
  style: "percent",
  maximumFractionDigits: 1,
});

export function ExamRecordScore({
  score,
  maxScore,
}: Pick<MockExamSummary, "score" | "maxScore">) {
  return (
    <span className="mock-score inline-flex shrink-0 flex-col items-end gap-1 whitespace-nowrap tabular-nums">
      <span className="sr-only">得分率</span>
      <strong className="text-[22px] leading-none font-semibold md:text-[25px]">
        {maxScore > 0 ? scorePercent.format(score / maxScore) : "—"}
      </strong>
      <small className="text-xs leading-tight text-muted-foreground">
        {score} / {maxScore}
      </small>
    </span>
  );
}
