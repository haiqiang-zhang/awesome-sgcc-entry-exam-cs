import { ArrowRight } from "lucide-react";
import type { LearningAnalytics } from "../../shared/analytics";
import { startPractice } from "../api";
import { Panel } from "../components/Common";
import { Chip } from "../components/controls";
import { Button } from "../components/ui/button";
import { percent } from "./AnalyticsCharts";

type Segment = ["graded" | "ungraded" | "recited", number];

function CoverageMeter({
  label,
  count,
  total,
  segments,
}: {
  label: string;
  count: number;
  total: number;
  segments: Segment[];
}) {
  return (
    <div
      className="analytics-meter large"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={total ? Math.round((100 * count) / total) : 0}
      aria-valuetext={`${count} / ${total} 道`}
    >
      {segments.map(([kind, value]) => (
        <span key={kind} data-coverage={kind} style={{ flexGrow: value }} />
      ))}
      <span data-coverage="unseen" style={{ flexGrow: total - count }} />
    </div>
  );
}

export function BankProgress({
  data,
  bank,
}: {
  data: LearningAnalytics;
  bank?: { id: string; name: string };
}) {
  const { total, attempted, ungraded, unseen } = data.overview;
  const { covered, recited, recitationTotal } = data.coverage;
  const onlyRecited = covered - attempted;
  const graded = attempted - ungraded;
  const progress = (count: number, size: number) =>
    percent(size ? count / size : null);

  return (
    <Panel
      className="analytics-progress"
      title="当前总进度"
      subtitle={bank?.name ?? "全部题库"}
      action={
        <Chip variant="outlined" label={`${total.toLocaleString()} 道题目`} />
      }
    >
      <div className="analytics-progress-main">
        <strong>{progress(covered, total)}</strong>
        <div>
          <b>
            已作答或已背诵 {covered.toLocaleString()} / {total.toLocaleString()}{" "}
            道
          </b>
          <span className="analytics-coverage-legend">
            <span>
              <i data-coverage="graded" />
              已作答 {attempted.toLocaleString()} 道
            </span>
            <span>
              <i data-coverage="recited" />
              仅背诵 {onlyRecited.toLocaleString()} 道
            </span>
            <span>
              <i data-coverage="unseen" />
              未开始 {(total - covered).toLocaleString()} 道
            </span>
          </span>
        </div>
        <Button
          variant="ghost"
          disabled={!unseen}
          onClick={() =>
            startPractice({
              ...(bank ? { bank: bank.id } : {}),
              filter: "unattempted",
            })
          }
        >
          练习未做题目 <ArrowRight size={16} />
        </Button>
      </div>
      <CoverageMeter
        label="总进度"
        count={covered}
        total={total}
        segments={[
          ["graded", attempted],
          ["recited", onlyRecited],
        ]}
      />
      <div className="analytics-progress-details">
        <section>
          <h3>
            作答进度 <strong>{progress(attempted, total)}</strong>
          </h3>
          <p>
            已作答 {attempted.toLocaleString()} / {total.toLocaleString()} 道
          </p>
          <CoverageMeter
            label="作答进度"
            count={attempted}
            total={total}
            segments={[
              ["graded", graded],
              ["ungraded", ungraded],
            ]}
          />
          <p className="analytics-coverage-legend">
            <span>
              <i data-coverage="graded" />
              已判分 {graded.toLocaleString()} 道
            </span>
            <span>
              <i data-coverage="ungraded" />
              待判分 {ungraded.toLocaleString()} 道
            </span>
            <span>
              <i data-coverage="unseen" />
              未作答 {unseen.toLocaleString()} 道
            </span>
          </p>
        </section>
        <section>
          <h3>
            背诵进度 <strong>{progress(recited, recitationTotal)}</strong>
          </h3>
          {recitationTotal ? (
            <>
              <p>
                已背诵 {recited.toLocaleString()} /{" "}
                {recitationTotal.toLocaleString()} 道背诵题
              </p>
              <CoverageMeter
                label="背诵进度"
                count={recited}
                total={recitationTotal}
                segments={[["recited", recited]]}
              />
              <p>看过答案、答对或订正成功的题目均计入。</p>
            </>
          ) : (
            <p>当前范围未设置背诵题目</p>
          )}
        </section>
      </div>
    </Panel>
  );
}
