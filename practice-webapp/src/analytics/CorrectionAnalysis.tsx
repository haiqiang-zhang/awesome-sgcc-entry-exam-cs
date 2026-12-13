import { Button, LinearProgress } from "@/components/controls";
import { ArrowRight } from "lucide-react";
import type { CorrectionMetrics } from "../../shared/correction-analysis";
import { Panel } from "../components/Common";
import { percent } from "./AnalyticsCharts";

export function CorrectionAnalysis({
  data,
  period,
  onReview,
}: {
  data: CorrectionMetrics;
  period: string;
  onReview: () => void;
}) {
  return (
    <Panel
      title="订正效果"
      subtitle={`${period} · 已判分作答`}
      className="correction-analysis"
    >
      <div className="correction-analysis-rates">
        {[
          {
            kind: "error",
            label: "订正错误率",
            value: data.errorRate,
            sample: `${data.errors} / ${data.attempts} 次订正答错`,
            note: `${data.questions} 道题${data.questions > 0 && data.questions < 3 ? " · 样本较少" : ""}`,
          },
          {
            kind: "relapse",
            label: "订正后再错率",
            value: data.relapseRate,
            sample: `${data.relapsed} / ${data.rechecked} 道复查题目再次答错`,
            note: data.rechecked
              ? `按题目去重${data.rechecked < 3 ? " · 样本较少" : ""}`
              : "订正后尚无有效复查",
          },
        ].map((m) => (
          <div
            key={m.label}
            className="correction-analysis-rate"
            data-kind={m.kind}
            role="group"
            aria-label={m.label}
          >
            <span>{m.label}</span>
            <strong>{percent(m.value)}</strong>
            <LinearProgress
              variant="determinate"
              value={(m.value ?? 0) * 100}
              aria-label={m.label}
            />
            <span>{m.sample}</span>
            <small>{m.note}</small>
          </div>
        ))}
      </div>
      <div className="correction-analysis-current">
        <div>
          <strong>当前反复错题 {data.unstable} 道</strong>
          <span>
            订正仍错 {data.pendingFailed} · 订正后再错 {data.pendingRelapsed}
          </span>
        </div>
        <Button
          size="small"
          endIcon={<ArrowRight size={16} />}
          disabled={!data.unstable}
          onClick={onReview}
        >
          查看复习范围
        </Button>
      </div>
      <details className="analytics-method">
        <summary>统计口径</summary>
        <p>
          订正错误率＝所选时间内答错的订正次数 ÷
          已判分订正次数。订正后再错率＝订正成功后再次答错的题目数 ÷
          再次作答且已判分的题目数；同题只计一次，尚未复查不算答对。
        </p>
        <p>
          仅统计所选题库中实际提交并判分的练习与订正。当前反复错题按全部练习历史统计，同一题同时属于两个类别时只计一次。
        </p>
      </details>
    </Panel>
  );
}
