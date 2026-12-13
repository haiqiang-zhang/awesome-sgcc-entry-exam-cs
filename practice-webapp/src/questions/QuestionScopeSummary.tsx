import { api, useResource } from "../api";
import { ErrorState } from "../components/Common";

export function QuestionScopeSummary({
  scope,
  label,
  revision,
}: {
  scope: Record<string, string>;
  label: string;
  revision: number;
}) {
  // Deliberately excludes list status and pagination. Changing them must not
  // refetch, flash, or narrow the denominator of the score.
  const key = JSON.stringify(scope);
  const resource = useResource(
    async (signal) => ({
      key,
      stats: await api.questionScopeStats(scope, signal),
    }),
    [key, revision],
    { domains: ["learning", "content", "settings", "recitation"] },
  );
  const stats = resource.data?.key === key ? resource.data.stats : undefined;
  const reading = stats?.recitationPractice;
  const onlyReading = !!reading && reading.total === stats?.total;
  const rate = onlyReading ? reading.accuracy : stats?.firstAccuracy;
  const graded = onlyReading ? reading.gradedAttempts : stats?.firstGraded;
  const correct = onlyReading ? reading.correct : stats?.firstCorrect;
  const wrong = graded === undefined || correct === undefined ? undefined : graded - correct;
  const accuracy =
    rate == null
      ? "—"
      : `${Math.round(rate * 1000) / 10}%`;
  return (
    <section
      className="question-scope-summary"
      aria-label="学习范围统计"
      aria-busy={resource.loading}
    >
      <div className="scope-summary-title">
        <strong>当前范围成绩</strong>
        <span title={label}>{label}</span>
      </div>
      {resource.error ? (
        <ErrorState message={resource.error} retry={resource.reload} />
      ) : (
        <>
          <div className="scope-summary-metrics">
            <div className="scope-accuracy">
              <span>{onlyReading ? "背诵科目练习首次正确率" : "首次正确率"}</span>
              <strong
                data-testid="scope-accuracy"
                data-metric-tone={
                  rate == null ? undefined : "correct"
                }
              >
                {accuracy}
              </strong>
              <small>
                {stats
                  ? graded
                    ? `首次答对 ${correct} / 已判分 ${graded} 题`
                    : "尚无可判分的首次作答"
                  : "正在读取成绩…"}
              </small>
              {reading && !onlyReading && <small>背诵科目练习首次正确率 {reading.accuracy === null ? "—" : `${Math.round(reading.accuracy * 1000) / 10}%`}（已判分 {reading.gradedAttempts} 题）</small>}
            </div>
            <div className="scope-progress">
              {stats?.recited !== undefined && <ScopeProgress label="背诵进度" value={stats.recited} total={stats.total} />}
              <ScopeProgress label="作答进度" value={stats?.attempted} total={stats?.total} />
              <div className="scope-progress-detail">
                <span>
                  首次答错{" "}
                  <b data-metric-tone={wrong ? "wrong" : undefined}>
                    {wrong ?? "—"}
                  </b>
                </span>
                <span>
                  未作答 <b>{stats?.unattempted ?? "—"}</b>
                </span>
                <span>
                  待判分{" "}
                  <b
                    data-metric-tone={stats?.ungraded ? "ungraded" : undefined}
                  >
                    {stats?.ungraded ?? "—"}
                  </b>
                </span>
              </div>
            </div>
          </div>
          <p className="scope-score-note">
            每题取首次可判分作答，按单选/判断 0.5 分、多选 1 分加权计算正确率；订正、重做不改写首次成绩。
          </p>
        </>
      )}
    </section>
  );
}

function ScopeProgress({ label, value, total }: { label: string; value?: number; total?: number }) {
  return <>
    <div className="scope-progress-heading">
      <span>{label}</span>
      <strong>{total === undefined ? "—" : `${value} / ${total} 题`}</strong>
    </div>
    <div className="scope-progress-track" data-reading={label === "背诵进度"}
      role="progressbar" aria-label={label} aria-valuemin={0}
      aria-valuemax={total || 1} aria-valuenow={value ?? 0}>
      <span style={{ width: `${total && value ? (value / total) * 100 : 0}%` }} />
    </div>
  </>;
}
