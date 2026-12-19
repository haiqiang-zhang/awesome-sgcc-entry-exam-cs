import { PAST_BANK } from "../../shared/past-exams";
import { PastExamMark } from "../components/PastExamMark";
import { PageHeaderContent } from "../components/PageHeaderContent";
import type { ReactNode } from "react";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Catalog } from "../../shared/types";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCheck,
  Flame,
  Play,
  Sparkles,
  Target,
} from "lucide-react";
import {
  api,
  formatDate,
  navigate,
  startPractice,
  plain,
  useResource,
} from "../api";
import {
  Activity,
  AnswerStatus,
  Empty,
  ErrorState,
  Loading,
  Metric,
  Panel,
  SubjectProgress,
} from "../components/Common";
import "./Overview.css";
import { PracticeResume } from "../practice/PracticeResume";

export function Overview({
  revision,
  catalog,
  accumulation,
}: {
  revision: number;
  catalog: Catalog;
  accumulation?: ReactNode;
}) {
  const { data, loading, error, reload } = useResource(api.stats, [revision], { domains: ["learning", "content", "settings", "analytics"] });
  if (loading) return <Loading />;
  if (error || !data) return <ErrorState message={error} retry={reload} />;
  const remaining = Math.max(0, data.total - data.attempted);
  const complete = data.total > 0 && remaining === 0;
  const canContinue = data.total > 0 && !complete;
  const reviewWrong = complete && data.wrong > 0;
  const progress =
    data.total > 0 ? Math.min(100, (data.attempted / data.total) * 100) : 0;
  return (
    <div className="study-overview">
      <PageHeaderContent>
        <div className="streak-pill">
          <Flame size={17} />
          连续学习 <strong>{data.streak}</strong> 天
        </div>
      </PageHeaderContent>
      <PracticeResume
        hero
        revision={revision}
        fallback={
          <section className="coverage-card" aria-label="题库整体进度">
            <div className="welcome-copy">
              <h2>当前总进度</h2>
              <p>
                {data.total === 0
                  ? "当前题库暂无题目。"
                  : complete
                    ? reviewWrong
                      ? "已全部作答，有错题待订正。"
                      : "已全部作答。"
                    : "按顺序练习未作答题目。"}
              </p>
              {data.total > 0 && (
                <div
                  className="coverage-progress"
                  data-testid="coverage-progress"
                >
                  <div className="coverage-progress-label" aria-live="polite">
                    <span>
                      已作答 <strong>{data.attempted.toLocaleString()}</strong>{" "}
                      / {data.total.toLocaleString()} 道
                    </span>{" "}
                    <span>
                      · 还剩 <strong>{remaining.toLocaleString()}</strong> 道
                    </span>
                  </div>
                  <Progress
                    value={progress}
                    aria-valuenow={Math.round(progress)}
                    aria-label="题库作答进度"
                    aria-valuetext={`${data.attempted} / ${data.total} 道已作答`}
                  />
                </div>
              )}
              <div className="hero-actions">
                <Button
                  variant="default"
                  onClick={() => {
                    if (canContinue)
                      startPractice({
                        mode: "coverage",
                        attemptStatus: "unattempted",
                      });
                    else navigate(reviewWrong ? "wrong" : "library");
                  }}
                >
                  {canContinue ? (
                    <Play size={16} fill="currentColor" />
                  ) : reviewWrong ? (
                    <CheckCheck size={16} />
                  ) : (
                    <BookOpen size={16} />
                  )}

                  {canContinue
                    ? data.attempted > 0
                      ? "继续练习"
                      : "开始练习"
                    : reviewWrong
                      ? "复习错题"
                      : "浏览题库"}
                </Button>
                {(canContinue || reviewWrong) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => navigate("library")}
                  >
                    浏览题库
                    <ArrowRight size={16} />
                  </Button>
                )}
              </div>
            </div>
            <div className="coverage-illustration" aria-hidden="true">
              <span className="book-star">✳</span>
              <div className="coverage-book">
                <BookOpen size={22} strokeWidth={1.3} />
                <span className="sgcc-book-label">
                  国家电网<small>SGCC</small>
                </span>
              </div>
            </div>
          </section>
        }
      />
      <section className="metrics-grid" aria-label="学习统计">
        <Metric
          label="累计练习题目"
          value={data.attempted.toLocaleString()}
          suffix="道"
          note={`题库共 ${data.total.toLocaleString()} 道题`}
          icon={<BookOpen size={19} />}
        />
        <Metric
          label="总体正确率"
          value={
            (data.gradedAttempts ?? data.attempts) > 0
              ? `${Math.round((data.accuracy ?? 0) * 100)}%`
              : "—"
          }
          note={
            (data.gradedAttempts ?? data.attempts) > 0
              ? `${data.gradedAttempts ?? data.attempts} 次判分 · ${data.correct} 次正确`
              : "完成可判分练习后显示"
          }
          icon={<Target size={19} />}
          tone="correct"
        />
        {data.recitationPractice && (
          <Metric
            label="背诵科目练习正确率"
            value={data.recitationPractice.accuracy === null ? "—" : `${Math.round(data.recitationPractice.accuracy * 100)}%`}
            note={data.recitationPractice.gradedAttempts
              ? `独立统计 · ${data.recitationPractice.gradedAttempts} 次判分 · ${data.recitationPractice.correct} 次正确`
              : "完成一次可判分练习后显示"}
            icon={<BookOpen size={19} />}
          />
        )}
        <Metric
          label="待订正错题"
          value={data.wrong}
          suffix="道"
          note={`已订正 ${data.corrected} 道错题`}
          icon={<CheckCheck size={19} />}
          tone="wrong"
        />
        <Metric
          label="今日练习"
          value={data.today}
          suffix="次"
          note="包含重复练习和订正"
          icon={<Sparkles size={19} />}
          tone="progress"
        />
      </section>
      <section className="overview-banks" aria-labelledby="my-banks-title">
        <h2 id="my-banks-title">我的题库</h2>
        <div className="overview-bank-index">
          {catalog.banks.filter((bank) => bank.count > 0).map((bank) => (
            <Button
              variant="outline"
              className="h-auto min-h-10 min-w-0 flex-wrap justify-start text-left"
              key={bank.id}
              onClick={() => navigate("library", { bank: bank.id })}
            >
              {bank.id === PAST_BANK ? <PastExamMark /> : <BookOpen size={14} />}
              <strong>{bank.name}</strong>
              <small>
                {bank.count.toLocaleString()} 道 · {bank.subjects.length} 科
              </small>
              <ArrowUpRight size={13} />
            </Button>
          ))}
        </div>
      </section>
      {accumulation}
      <div className="overview-columns">
        <Panel
          title="近七天作答"
          action={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("analytics")}
            >
              统计分析
              <ArrowUpRight size={15} />
            </Button>
          }
        >
          <Activity daily={data.daily} />
        </Panel>
        <Panel
          title="各科进度"
          subtitle="已作答题数占本科题库的比例"
          action={
            <Badge variant="outline">{`${data.subjects.length} 个科目`}</Badge>
          }
        >
          <SubjectProgress subjects={data.subjects} />
        </Panel>
      </div>
      <Panel
        title="最近作答"
        action={
          <Button variant="ghost" size="sm" onClick={() => navigate("library")}>
            前往题库
            <ArrowRight size={15} />
          </Button>
        }
      >
        {data.recent.length ? (
          <div className="recent-list">
            {data.recent.slice(0, 5).map((item, index) => (
              <button
                className="recent-row"
                key={`${item.questionId}-${index}`}
                onClick={() => navigate("practice", { id: item.questionId })}
              >
                <span className="recent-index">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="recent-main">
                  <span>{plain(item.stem)}</span>
                  <small>
                    {item.subject} · {formatDate(item.createdAt)}
                  </small>
                </span>
                <AnswerStatus correct={item.correct} />
                <ArrowUpRight size={16} />
              </button>
            ))}
          </div>
        ) : (
          <Empty title="暂无作答记录" detail="提交答案后显示最近记录。" />
        )}
      </Panel>
    </div>
  );
}
