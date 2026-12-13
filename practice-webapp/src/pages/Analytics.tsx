import {
  LinearProgress,
  MenuItem,
  Tab,
  Tabs,
  TextField,
} from "@/components/controls";
import { BookOpen, Layers, Target } from "lucide-react";
import type { Catalog } from "../../shared/types";
import { formatScorePoints } from "../../shared/practice";
import { api, navigate, useResource } from "../api";
import { ErrorState, Loading, Metric } from "../components/Common";
import { BankProgress } from "../analytics/BankProgress";
import { MockExamRecords } from "../analytics/MockExamRecords";
import { percent, PracticeTrend } from "../analytics/AnalyticsCharts";
import "../analytics/analytics.css";
import { ReviewAnalysis, SubjectAnalysis } from "../analytics/ReviewAnalysis";
import { CorrectionAnalysis } from "../analytics/CorrectionAnalysis";
import {
  reviewFocusLabels,
  type ReviewFocus,
} from "../analytics/review-analysis";
import { useAnalyticsChoice } from "../analytics/use-analytics-choice";

export function Analytics({
  revision,
  catalog,
  changed,
  params,
}: {
  revision: number;
  catalog: Catalog;
  changed: () => void;
  params?: URLSearchParams;
}) {
  const [savedTab, setTab] = useAnalyticsChoice("tab", "learning");
  const initialExamId = params?.get("exam") || undefined;
  const tab = initialExamId || savedTab === "exams" ? "exams" : "learning";
  const chooseTab = (next: string) => {
    setTab(next);
    if (initialExamId) navigate("analytics");
  };
  return (
    <div className="analytics-page">
      <Tabs
        value={tab}
        onChange={(_, v) => chooseTab(v)}
        aria-label="统计页面"
        className="analytics-tabs"
      >
        <Tab value="learning" label="学习题库分析" />
        <Tab value="exams" label="模考记录" />
      </Tabs>
      {tab === "exams" ? (
        <MockExamRecords
          key={initialExamId}
          catalog={catalog}
          revision={revision}
          changed={changed}
          initialExamId={initialExamId}
        />
      ) : (
        <QuestionBankAnalysis
          catalog={catalog}
          revision={revision}
        />
      )}
    </div>
  );
}

function QuestionBankAnalysis({
  catalog,
  revision,
}: {
  catalog: Catalog;
  revision: number;
}) {
  const [savedBank, setBank] = useAnalyticsChoice("bank", "");
  const [savedSubject, setSubject] = useAnalyticsChoice("review-subject", "");
  const [savedFocus, setReviewFocus] = useAnalyticsChoice(
    "review-focus",
    "pending",
  );
  const selectedBank = catalog.banks.find((b) => b.id === savedBank);
  const bank = selectedBank?.id ?? "";
  const reviewFocus: ReviewFocus = Object.hasOwn(reviewFocusLabels, savedFocus)
    ? (savedFocus as ReviewFocus)
    : "pending";
  const resource = useResource(
    (signal) => api.practiceAnalytics(bank, "0", signal),
    [bank, revision],
    { domains: ["learning", "content", "analytics", "settings", "recitation"] },
  );
  const data = resource.data;
  const subject = data?.subjects.some(
    (s) => s.id === savedSubject && s.total > 0,
  )
    ? savedSubject
    : "";
  return (
    <>
      <div className="analytics-filters">
        <TextField
          size="small"
          select
          label="题库"
          value={bank}
          onChange={(e) => {
            setBank(e.target.value);
            setSubject("");
          }}
          slotProps={{
            inputLabel: { shrink: true },
            select: { displayEmpty: true },
          }}
        >
          <MenuItem value="">全部题库</MenuItem>
          {catalog.banks.map((b) => (
            <MenuItem key={b.id} value={b.id}>
              {b.name}
            </MenuItem>
          ))}
        </TextField>
      </div>
      {resource.error ? (
        <ErrorState message={resource.error} retry={resource.reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="analytics-body" aria-busy={resource.loading}>
          <div className="analytics-loading">
            {resource.loading && <LinearProgress />}
          </div>
          <BankProgress data={data} bank={selectedBank} />
          <section
            className="metrics-grid analytics-metrics"
            aria-label="学习指标"
          >
            <Metric
              label="首次判分正确率"
              value={percent(data.overview.firstAccuracy)}
              note={
                data.overview.firstPossiblePoints
                  ? `得分 ${formatScorePoints(data.overview.firstEarnedPoints ?? 0)} / ${formatScorePoints(data.overview.firstPossiblePoints)} 分（${data.overview.firstCorrect} / ${data.overview.firstGraded} 题）`
                  : `${data.overview.firstCorrect} / ${data.overview.firstGraded} 道已判分题目`
              }
              icon={<Target size={19} />}
              tone="correct"
            />
            {data.recitationPractice && (
              <Metric
                label="背诵科目练习正确率"
                value={percent(data.recitationPractice.recentAccuracy)}
                note={data.recitationPractice.recentGraded
                  ? `独立统计 · 已判分 ${data.recitationPractice.recentGraded} 次`
                  : "完成一次可判分练习后显示"}
                icon={<BookOpen size={19} />}
              />
            )}
            <Metric
              label="待订正题目"
              value={data.overview.pending}
              suffix="道"
              note={`另有 ${data.overview.corrected} 道已订正`}
              icon={<BookOpen size={19} />}
              tone="wrong"
            />
            <Metric
              label="累计练习"
              value={data.overview.attempts}
              suffix="次"
              note={
                data.overview.recentPossiblePoints
                  ? `常规练习已判分 ${data.overview.recentGraded} 次（${formatScorePoints(data.overview.recentEarnedPoints ?? 0)} / ${formatScorePoints(data.overview.recentPossiblePoints)} 分）· 正确率 ${percent(data.overview.recentAccuracy)}`
                  : "尚无已判分的常规练习"
              }
              icon={<Layers size={19} />}
              tone="progress"
            />
          </section>
          <CorrectionAnalysis
            data={data.overview.correction}
            period="全部时间"
            onReview={() => {
              setSubject("");
              setReviewFocus("repeat");
              document
                .getElementById("chapter-analysis")
                ?.scrollIntoView({ block: "start", behavior: "smooth" });
            }}
          />
          <SubjectAnalysis
            bank={bank}
            revision={revision}
            data={data}
            onSubject={(id) => {
              setSubject(id);
              document
                .getElementById("chapter-analysis")
                ?.scrollIntoView({ block: "start", behavior: "smooth" });
            }}
          />
          <ReviewAnalysis
            focus={reviewFocus}
            onFocus={setReviewFocus}
            data={data}
            subject={subject}
            onSubject={setSubject}
          />
          <PracticeTrend daily={data.daily} />
        </div>
      )}
    </>
  );
}
