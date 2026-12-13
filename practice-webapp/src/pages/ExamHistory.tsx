import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import type { Catalog } from "../../shared/types";
import type { ExamPaperSummary, ExamSessionSummary } from "../../shared/simulation";
import { api, navigate, request, useResource } from "../api";
import { Chip } from "@/components/controls";
import { Button } from "@/components/ui/button";
import { ErrorState, Loading } from "../components/Common";
import { ExamRecordScore } from "../components/ExamRecordScore";
import { MockExamDetail } from "../analytics/MockExamDetail";
import { MockExamEditor } from "../analytics/MockExamEditor";

export function ExamHistory({
  catalog,
  revision,
  changed,
  recordId,
  paperId,
}: {
  catalog: Catalog;
  revision: number;
  changed: () => void;
  recordId: string | null;
  paperId: string | null;
}) {
  const [creating, setCreating] = useState(false);
  const history = useResource(
    async (signal) => {
      const [sessions, records, papers] = await Promise.all([
        request<ExamSessionSummary[]>("/simulations/sessions", { signal }),
        api.mockExamSummaries(signal),
        paperId ? request<ExamPaperSummary[]>("/simulations/papers", { signal }) : Promise.resolve([]),
      ]);
      // Every submitted run appears in the same record list used by analytics.
      return {
        ongoing: sessions.filter((s) => s.status !== "submitted" && (!paperId || s.paperId === paperId)),
        records: records.filter((r) => !paperId || r.paperId === paperId),
        paper: papers.find((p) => p.id === paperId),
      };
    },
    [revision, paperId],
    { domains: ["learning", "content", "analytics"] },
  );
  const { ongoing = [], records = [], paper } = history.data ?? {};
  const historyParams: Record<string, string> = paperId ? { tab: "history", paper: paperId } : { tab: "history" };
  return (
    <section className="exam-history" aria-label="考试记录">
      <header className="exam-history-heading">
        <h2>
          {paper ? `${paper.title} · 考试记录` : "考试记录"}{" "}
          {history.data && <span>{ongoing.length + records.length} 场</span>}
        </h2>
        <div className="exam-history-action exam-history-heading-actions">
          {paperId && <Button variant="ghost" size="sm" asChild>
            <a href="#/exams?tab=history">全部记录</a>
          </Button>}
          {(!paperId || paper) && <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
            <Plus size={16} />
            录入成绩
          </Button>}
        </div>
      </header>
      {history.error ? (
        <ErrorState message={history.error} retry={history.reload} />
      ) : !history.data ? (
        <Loading />
      ) : (
        <>
          {ongoing.map((s) => (
            <div className="exam-history-row" key={s.id}>
              <div>
                <strong>{s.title}</strong>
                <p>
                  {new Date(s.startedAt).toLocaleString("zh-CN", {
                    timeZone: "Asia/Shanghai",
                    hour12: false,
                  })}{" "}
                  · {s.minutes} 分钟 · 已答 {s.answered}/{s.count}
                </p>
              </div>
              <div className="exam-history-action">
                <Chip
                  label={s.status === "paused" ? "已暂停" : "进行中"}
                  color="primary"
                  size="small"
                />
                <Button variant="ghost" asChild>
                  <a href={`#/exams?run=${encodeURIComponent(s.id)}`}>
                    继续考试
                  </a>
                </Button>
              </div>
            </div>
          ))}
          {records.map((record) => (
            <a
              className="exam-history-row exam-history-record"
              key={record.id}
              href={`#/exams?${new URLSearchParams({ ...historyParams, record: record.id })}`}
            >
              <div>
                <strong>{record.title}</strong>
                <p>
                  {[record.date, record.platform, `${record.wrongCount} 道错题`]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <span className="exam-history-action">
                <ExamRecordScore score={record.score} maxScore={record.maxScore} />
                <ChevronRight size={16} aria-hidden="true" />
              </span>
            </a>
          ))}
          {!ongoing.length && !records.length && (
            <p className="exam-muted">{paperId ? "这套试卷暂无考试记录。" : "暂无考试记录。"}</p>
          )}
        </>
      )}
      {recordId && (!paperId || records.some((record) => record.id === recordId)) && (
        <MockExamDetail
          key={recordId}
          examId={recordId}
          catalog={catalog}
          revision={revision}
          onClose={() => navigate("exams", historyParams)}
          changed={changed}
        />
      )}
      {creating && (
        <MockExamEditor
          catalog={catalog}
          paper={paper}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            changed();
          }}
        />
      )}
    </section>
  );
}
