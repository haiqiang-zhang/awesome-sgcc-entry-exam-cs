import { useMemo, useState } from "react";
import { Button } from "@/components/controls";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ArrowRight,
  BookOpen,
  ClipboardList,
  Plus,
  Target,
} from "lucide-react";
import type { Catalog } from "../../shared/types";
import { api, useResource } from "../api";
import {
  Empty,
  ErrorState,
  Loading,
  Metric,
  Panel,
} from "../components/Common";
import { percent } from "./AnalyticsCharts";
import { MockTrend } from "./MockTrend";
import { buildMockTrend } from "./mock-trend";
import { MockSubjectComparison } from "./MockSubjectComparison";
import { ExamRecordScore } from "../components/ExamRecordScore";
import { MockExamEditor } from "./MockExamEditor";
import { MockExamDetail } from "./MockExamDetail";

export function MockExamRecords({
  catalog,
  revision,
  changed,
  initialExamId,
}: {
  catalog: Catalog;
  revision: number;
  changed: () => void;
  initialExamId?: string;
}) {
  const [localRevision, setLocalRevision] = useState(0);
  const resource = useResource(
    api.mockExamSummaries,
    [revision, localRevision],
    { domains: ["learning", "content", "analytics"] },
  );
  const analytics = useResource(
    (signal) => api.mockAnalytics("0", signal),
    [revision, localRevision],
    { domains: ["learning", "content", "analytics"] },
  );
  const data = analytics.data;
  const exams = data?.exams;
  const trend = useMemo(
    () => exams && buildMockTrend(exams, catalog),
    [exams, catalog],
  );
  const periodLabel = "全部时间";
  const activeDays =
    data?.daily.filter((day) => day.examAttempts > 0).reverse() ?? [];
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<string | undefined>(initialExamId);
  const update = () => {
    setLocalRevision((value) => value + 1);
    changed();
  };
  return (
    <>
      {analytics.error ? (
        <ErrorState message={analytics.error} retry={analytics.reload} />
      ) : !data || !trend ? (
        <Loading />
      ) : (
        <div aria-busy={analytics.loading}>
          <section
            className="metrics-grid analytics-metrics"
            aria-label="模考指标"
          >
            <Metric
              label="模考场次"
              value={data.mock.count}
              suffix="场"
              note={periodLabel}
              icon={<ClipboardList size={19} />}
            />
            <Metric
              label="平均得分率"
              value={percent(data.mock.averageScore)}
              note="各场得分率的平均值"
              icon={<Target size={19} />}
              tone="progress"
            />
            <Metric
              label="模考待订正题目"
              value={data.mock.pending}
              suffix="道"
              note="同一题号跨场去重"
              icon={<BookOpen size={19} />}
              tone="wrong"
            />
          </section>
          <Panel title="模考成绩趋势" subtitle={periodLabel}>
            <MockTrend model={trend} onOpenExam={setSelected} />
            <details className="analytics-method">
              <summary>
                模考每日作答量 · {data.period ? periodLabel : "近 90 天"}
              </summary>
              {activeDays.length ? (
                <Table aria-label="模考每日作答量">
                  <TableHeader>
                    <TableRow>
                      <TableHead>交卷日期</TableHead>
                      <TableHead className="text-right">已作答题次</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeDays.map((day) => (
                      <TableRow key={day.date}>
                        <TableCell>{day.date}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {day.examAttempts}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p>这段时间没有已交卷的站内模考作答。</p>
              )}
            </details>
          </Panel>
          <MockSubjectComparison series={trend.series} />
        </div>
      )}
      <Panel
        title="模考记录"
        subtitle="全部场次"
        action={
          <Button
            variant="contained"
            startIcon={<Plus size={16} />}
            onClick={() => setCreating(true)}
          >
            录入成绩
          </Button>
        }
      >
        {resource.error ? (
          <ErrorState message={resource.error} retry={resource.reload} />
        ) : !resource.data ? (
          <Loading />
        ) : !resource.data.length ? (
          <Empty title="暂无模考记录" detail="录入成绩、科目正确率和错题。" />
        ) : (
          <div className="mock-records">
            {resource.data.map((exam) => (
              <button
                key={exam.id}
                className="mock-record"
                onClick={() => setSelected(exam.id)}
              >
                <span className="mock-record-icon">
                  <ClipboardList size={21} />
                </span>
                <span className="mock-record-title">
                  <strong>{exam.title}</strong>
                  <small>
                    {exam.date} · {exam.platform || "未填写平台"} ·{" "}
                    {exam.wrongCount} 道错题 · {exam.pendingCount} 道待订正
                  </small>
                </span>
                <ExamRecordScore score={exam.score} maxScore={exam.maxScore} />
                <ArrowRight size={17} />
              </button>
            ))}
          </div>
        )}
      </Panel>
      {creating && (
        <MockExamEditor
          catalog={catalog}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            update();
          }}
        />
      )}
      {selected && (
        <MockExamDetail
          key={selected}
          examId={selected}
          catalog={catalog}
          revision={revision + localRevision}
          onClose={() => setSelected(undefined)}
          changed={update}
        />
      )}
    </>
  );
}
