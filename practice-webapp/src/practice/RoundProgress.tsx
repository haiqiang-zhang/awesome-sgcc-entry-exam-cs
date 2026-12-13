import { Button } from "@/components/ui/button";
import {
  roundCompletedCount,
  type PracticeRoundProgress,
} from "../../shared/practice-round";
import { RoundReport } from "./RoundReport";
import { navigate } from "../api";

export function RoundProgress({
  round,
  title,
  studied,
}: {
  round: PracticeRoundProgress;
  title: string;
  studied: number;
}) {
  const reciting = round.activity === "recitation";
  const completed = reciting ? studied : roundCompletedCount(round);
  const label = reciting ? "全局已学" : "本轮已作答";
  const count = completed.toLocaleString("zh-CN");
  const total = round.total.toLocaleString("zh-CN");

  return (
    <section className="round-progress-summary" aria-label="练习轮进度">
      <div
        className="round-progress-meter"
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={round.total}
        aria-valuenow={completed}
        aria-valuetext={`${label} ${count} / ${total} 道`}
      >
        <strong className="round-progress-title">
          {round.status === "completed" ? "本轮已完成" : title}
        </strong>
        <span className="round-progress-count">
          {label} <strong>{count}</strong> / {total} 道
        </span>
        <span className="round-progress-track" aria-hidden="true">
          <span
            className="round-progress-fill"
            style={{
              transform: `scaleX(${completed / Math.max(round.total, 1)})`,
            }}
          />
        </span>
      </div>
    </section>
  );
}

export function RoundDetails({
  round,
  coverage,
  celebrate,
}: {
  round: PracticeRoundProgress;
  coverage: boolean;
  celebrate: boolean;
}) {
  return (
    <>
      {coverage && (
        <div
          className="round-progress-detail"
          data-testid="practice-coverage-progress"
        >
          <span>全题库顺序练习 · 仅未作答</span>
          <span>
            还剩{" "}
            {(round.total - roundCompletedCount(round)).toLocaleString("zh-CN")}{" "}
            道
          </span>
          <small>提交后计入进度，跳过的题目会留待补齐。</small>
        </div>
      )}
      {round.unavailable > 0 && (
        <p className="round-progress-detail">
          {round.unavailable} 道题已不在题库中，本轮已跳过
        </p>
      )}
      {round.status === "completed" &&
        (round.resultGroups?.length ? (
          <RoundReport
            groups={round.resultGroups}
            reciting={round.activity === "recitation"}
            celebrate={celebrate}
          />
        ) : (
          <div className="round-progress-detail">
            <strong>本轮已完成</strong>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("overview")}
            >
              结束本轮
            </Button>
          </div>
        ))}
    </>
  );
}
