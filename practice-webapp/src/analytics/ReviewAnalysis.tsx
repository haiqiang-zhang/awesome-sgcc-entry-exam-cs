import { useEffect, useState } from "react";
import {
  Button,
  ButtonBase,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Pagination,
  Tabs,
  Tab,
  TextField,
  Tooltip,
} from "@/components/controls";
import { ArrowRight, ChevronRight, Info, X } from "lucide-react";
import type {
  ChapterInsight,
  LearningAnalytics,
  SubjectInsight,
} from "../../shared/analytics";
import { api, formatDate, navigate, startPractice, useResource } from "../api";
import { ErrorState, Panel } from "../components/Common";
import { formatScorePoints } from "../../shared/practice";
import { percent } from "./AnalyticsCharts";
import { useAnalyticsChoice } from "./use-analytics-choice";
import {
  chapterScope,
  reviewAction,
  reviewFocusLabels,
  reviewRows,
  weakMetric,
  type ReviewFocus,
} from "./review-analysis";

const pageSize = 6;
const chapterKey = (c: ChapterInsight) =>
  JSON.stringify([c.bankId, c.subjectId, c.chapterId]);
const focusNotes: Record<ReviewFocus, string> = {
  pending: "待订正题数 · 同一道题只计一次",
  repeat: "当前反复错题 · 订正仍错与订正后再错的去重合计",
  weak: "结合首次判分、末次订正和订正后复查 · 样本不足不判断",
  unseen: "未作答比例 · 按练习覆盖率排列",
};

export function ReviewAnalysis({
  data,
  subject,
  onSubject,
  focus,
  onFocus,
}: {
  data: LearningAnalytics;
  subject: string;
  onSubject: (id: string) => void;
  focus: ReviewFocus;
  onFocus: (focus: ReviewFocus) => void;
}) {
  const [page, setPage] = useState(1);
  const [selectedKey, setSelectedKey] = useState<string>();
  useEffect(() => setPage(1), [subject, focus]);
  const selected = data.chapters.find((c) => chapterKey(c) === selectedKey);
  const rows = reviewRows(data.chapters, focus, subject);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages);
  const subjects = data.subjects.filter((s) => s.total > 0);
  const maxPending = Math.max(1, ...rows.map((c) => c.pending));
  const maxRepeated = Math.max(1, ...rows.map((c) => c.correction.unstable));
  const action = selected ? reviewAction(selected, focus) : undefined;
  const scope =
    selected && action
      ? { ...chapterScope(selected), filter: action.filter }
      : undefined;
  return (
    <div id="chapter-analysis">
      <Panel
        title="复习重点"
        className="analytics-review"
        action={
          <Tooltip title="首次判分至少 5 道、订正或复查至少 3 道，才有足够样本判断对应的薄弱表现。每道题只统计末次订正结果。">
            <span
              tabIndex={0}
              className="analytics-info"
              aria-label="复习统计说明"
            >
              <Info size={17} />
            </span>
          </Tooltip>
        }
      >
        <div className="analytics-review-toolbar">
          <Tabs
            value={focus}
            onChange={(_, v: ReviewFocus) => {
              onFocus(v);
              setPage(1);
            }}
            aria-label="复习分类"
            variant="scrollable"
            scrollButtons="auto"
          >
            {(Object.keys(reviewFocusLabels) as ReviewFocus[]).map((key) => (
              <Tab key={key} value={key} label={reviewFocusLabels[key]} />
            ))}
          </Tabs>
          <TextField
            select
            size="small"
            label="科目"
            value={subject}
            onChange={(e) => onSubject(e.target.value)}
            slotProps={{
              inputLabel: { shrink: true },
              select: { displayEmpty: true },
            }}
          >
            <MenuItem value="">全部科目</MenuItem>
            {subjects.map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.name}
              </MenuItem>
            ))}
          </TextField>
        </div>
        <div className="analytics-review-summary">
          <span>{focusNotes[focus]}</span>
          <span>{rows.length} 个范围</span>
        </div>
        <div className="analytics-focus-chart" aria-label="复习范围图表">
          {rows.slice((current - 1) * pageSize, current * pageSize).map((c) => {
            const metric = weakMetric(c);
            const value =
              focus === "pending"
                ? c.pending / maxPending
                : focus === "repeat"
                  ? c.correction.unstable / maxRepeated
                  : focus === "weak"
                    ? metric.value
                    : c.unseen / c.total;
            const label =
              focus === "pending"
                ? `${c.pending} 道`
                : focus === "repeat"
                  ? `${c.correction.unstable} 道`
                  : focus === "weak"
                    ? `${metric.label} ${percent(value)}`
                    : percent(value);
            const note =
              focus === "pending"
                ? `已订正 ${c.corrected}`
                : focus === "repeat"
                  ? `订正仍错 ${c.correction.pendingFailed} · 再错 ${c.correction.pendingRelapsed}`
                  : focus === "weak"
                    ? metric.note
                    : `${c.unseen} / ${c.total} 道未作答`;
            return (
              <ButtonBase
                key={chapterKey(c)}
                className="analytics-focus-row"
                onClick={() => setSelectedKey(chapterKey(c))}
                aria-label={`查看${c.subject}${c.chapterId ? ` ${c.chapter}` : ""}，${reviewFocusLabels[focus]} ${label}，${c.bank}`}
              >
                <span className="analytics-focus-name">
                  <strong>{c.chapterId ? c.chapter : c.subject}</strong>
                  <small>
                    {c.chapterId
                      ? `${c.subject} · ${c.bank}`
                      : `${c.bank} · 未标注章节`}
                  </small>
                  {focus === "weak" && (
                    <small>{c.weakness.reasons.join(" · ")}</small>
                  )}
                </span>
                <span className="analytics-focus-value">
                  <span className="analytics-bar-caption">
                    <strong>{label}</strong>
                    <small>{note}</small>
                  </span>
                  <span
                    className={`analytics-comparison-track is-${focus}${focus === "weak" && metric.error ? " is-repeat" : ""}`}
                  >
                    <span style={{ width: `${value * 100}%` }} />
                  </span>
                </span>
                <ChevronRight size={17} />
              </ButtonBase>
            );
          })}
        </div>
        {!rows.length && (
          <div className="analytics-review-empty" role="status">
            <strong>
              {focus === "pending"
                ? "当前范围没有待订正题目"
                : focus === "repeat"
                  ? "当前范围没有反复错题"
                  : focus === "weak"
                    ? "暂无符合条件的薄弱章节"
                    : "当前范围没有未作答题目"}
            </strong>
            <span>
              {focus === "weak"
                ? "样本不足的章节不作薄弱判断。"
                : "可切换分类或科目查看。"}
            </span>
          </div>
        )}
        {pages > 1 && (
          <Pagination
            className="analytics-review-pagination"
            count={pages}
            page={current}
            onChange={(_, v) => setPage(v)}
            size="small"
            aria-label="复习范围分页"
          />
        )}
      </Panel>
      <Dialog
        open={!!selected}
        onClose={() => setSelectedKey(undefined)}
        maxWidth="sm"
        fullWidth
        className="analytics-scope-dialog"
        aria-labelledby="review-scope-title"
      >
        {selected && (
          <>
            <DialogTitle id="review-scope-heading" className="analytics-row">
              <span id="review-scope-title">
                {selected.chapterId ? selected.chapter : selected.subject}
              </span>
              <IconButton
                aria-label="关闭复习详情"
                onClick={() => setSelectedKey(undefined)}
              >
                <X size={20} />
              </IconButton>
            </DialogTitle>
            <DialogContent>
              <p className="analytics-caption">
                {selected.subject} · {selected.bank}
                {!selected.chapterId && " · 未标注章节"}
              </p>
              <div className="analytics-scope-metrics">
                <div>
                  <span>练习覆盖</span>
                  <strong>
                    {percent(selected.attempted / selected.total)}
                  </strong>
                  <small>
                    {selected.attempted} / {selected.total} 道
                  </small>
                </div>
                <div>
                  <span>首次正确率</span>
                  <strong>{percent(selected.firstAccuracy)}</strong>
                  <small>
                    {selected.firstPossiblePoints
                      ? `${formatScorePoints(selected.firstEarnedPoints ?? 0)} / ${formatScorePoints(selected.firstPossiblePoints)} 分 · ${selected.firstGraded} 道`
                      : `${selected.firstGraded} 道已判分`}
                    {selected.firstGraded > 0 && selected.firstGraded < 5
                      ? " · 样本较少"
                      : ""}
                  </small>
                </div>
                <div>
                  <span>待订正</span>
                  <strong>
                    {selected.pending}
                    <small> 道</small>
                  </strong>
                  <small
                    className={
                      selected.corrected
                        ? "analytics-corrected-count"
                        : undefined
                    }
                  >
                    已订正 {selected.corrected} 道
                  </small>
                </div>
                <div>
                  <span>订正错误率</span>
                  <strong>{percent(selected.correction.errorRate)}</strong>
                  <small>
                    {selected.correction.errors} /{" "}
                    {selected.correction.attempts} 次 ·{" "}
                    {selected.correction.questions} 道题
                  </small>
                </div>
                <div>
                  <span>订正后再错率</span>
                  <strong>{percent(selected.correction.relapseRate)}</strong>
                  <small>
                    {selected.correction.relapsed} /{" "}
                    {selected.correction.rechecked} 道复查题目
                  </small>
                </div>
                <div>
                  <span>未作答</span>
                  <strong>
                    {selected.unseen}
                    <small> 道</small>
                  </strong>
                  <small
                    className={
                      selected.ungraded ? "analytics-ungraded-count" : undefined
                    }
                  >
                    答案待判分 {selected.ungraded} 道
                  </small>
                </div>
              </div>
              <p className="analytics-caption">
                当前反复错题 {selected.correction.unstable} 道 · 订正仍错{" "}
                {selected.correction.pendingFailed} · 订正后再错{" "}
                {selected.correction.pendingRelapsed}
              </p>
              <p className="analytics-caption">
                {selected.lastAttemptAt
                  ? `最近练习 ${formatDate(selected.lastAttemptAt)}`
                  : "尚无练习作答记录"}
              </p>
            </DialogContent>
            <DialogActions>
              <Button
                onClick={() => {
                  if (!scope) return;
                  if (scope.filter === "unattempted")
                    navigate("library", scope);
                  else
                    navigate("wrong", {
                      ...scope,
                      source: "bank",
                      practiceOnly: "true",
                    });
                }}
              >
                查看题目
              </Button>
              <Button
                variant="contained"
                endIcon={<ArrowRight size={16} />}
                disabled={
                  !selected.pending && !selected.corrected && !selected.unseen
                }
                onClick={() =>
                  scope &&
                  startPractice(
                    scope.filter === "unattempted"
                      ? scope
                      : {
                          ...scope,
                          reviewSource: "bank",
                          practiceOnly: "true",
                        },
                  )
                }
              >
                {action?.label}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </div>
  );
}

type SubjectMetric = (subject: SubjectInsight) => number | null;
function rateOrders(label: string, metric: SubjectMetric, higherFirst = false) {
  return (higherFirst ? [-1, 1] : [1, -1]).map((direction) => ({
    label: `${label} · ${direction === 1 ? "从低到高" : "从高到低"}`,
    metric,
    direction,
  }));
}
const afterCorrectionErrorRate: SubjectMetric = (s) =>
  s.correction.questions ? s.correction.latestErrors / s.correction.questions : null;
const periodOrders = rateOrders("所选时段正确率", (s) => s.recentAccuracy);
const subjectOrders = {
  accuracy: [
    ...rateOrders("练习首次正确率", (s) => s.firstAccuracy),
    ...rateOrders("订正后错误率", afterCorrectionErrorRate, true),
  ],
  correction: [
    ...rateOrders("订正错误率", (s) => s.correction.errorRate, true),
    ...rateOrders("订正后再错率", (s) => s.correction.relapseRate, true),
  ],
};
const reviewPriority = {
  label: "复习优先级",
  metric: (s: SubjectInsight) => s.weakness.score,
  direction: -1,
};

export function SubjectAnalysis({
  bank,
  revision,
  data,
  onSubject,
}: {
  bank: string;
  revision: number;
  data: LearningAnalytics;
  onSubject: (id: string) => void;
}) {
  const [savedPeriod, setPeriod] = useAnalyticsChoice("subject-period", "0");
  const period = ["7", "30", "90"].includes(savedPeriod) ? savedPeriod : "0";
  const windowed = useResource(async (signal) => {
    if (period === "0") return null;
    const scoped = await api.practiceAnalytics(bank, period, signal);
    return {
      bank, period,
      subjects: new Map(scoped.subjects.map(s => [s.id, s])),
    };
  }, [bank, period, revision], { domains: ["learning", "content", "analytics", "settings"] });
  const scoped = period !== "0" && windowed.data?.period === period && windowed.data.bank === bank
    ? windowed.data.subjects : undefined;
  const [expanded, setExpanded] = useState(false);
  const [savedComparison, setComparison] = useAnalyticsChoice(
    "subject-comparison",
    "accuracy",
  );
  const comparison =
    savedComparison === "correction" ? "correction" : "accuracy";
  // The old selector also contained mock rankings. Both new tabs can inherit it.
  const [previousSort] = useAnalyticsChoice("subject-sort-accuracy", "");
  const accuracySort = useAnalyticsChoice("subject-sort-practice", previousSort);
  const correctionSort = useAnalyticsChoice("subject-sort-correction", "");
  const [sort, setSort] =
    comparison === "correction" ? correctionSort : accuracySort;
  const options = [...subjectOrders[comparison], ...(period !== "0" ? periodOrders : []), reviewPriority];
  const order = options.find((option) => option.label === sort) ?? options[0];
  const ordered = data.subjects
    .filter((s) => s.total > 0)
    .map(s => ({
      ...s, recentAccuracy: scoped?.get(s.id)?.recentAccuracy ?? null,
      recentGraded: scoped?.get(s.id)?.recentGraded ?? 0,
    }))
    .sort((a, b) => {
      const left = order.metric(a);
      const right = order.metric(b);
      if (left === null || right === null)
        return Number(left === null) - Number(right === null);
      return (left - right) * order.direction;
    });
  const visible = expanded ? ordered : ordered.slice(0, 6);
  return (
    <Panel
      title="科目对比"
      className="analytics-subjects"
      action={
        <div className="analytics-subject-controls">
          <TextField
            select
            size="small"
            label="对比指标"
            value={comparison}
            onChange={(e) => setComparison(e.target.value)}
          >
            <MenuItem value="accuracy">练习表现</MenuItem>
            <MenuItem value="correction">订正表现</MenuItem>
          </TextField>
          <TextField
            select
            size="small"
            label="科目排序"
            value={order.label}
            onChange={(e) => setSort(e.target.value)}
          >
            {options.map((option) => (
              <MenuItem key={option.label} value={option.label}>
                {option.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField select size="small" label="对比时段" value={period} onChange={e => setPeriod(e.target.value)}>
            <MenuItem value="0">不选时段</MenuItem>
            {["7", "30", "90"].map(days => <MenuItem key={days} value={days}>近 {days} 天</MenuItem>)}
          </TextField>
        </div>
      }
    >
      {period !== "0" && windowed.error && <ErrorState message={windowed.error} retry={windowed.reload} />}
      <div className="analytics-comparison-legend">
        <span>
          <i className={comparison === "correction" ? "is-error" : ""} />
          {comparison === "correction" ? "订正错误率" : "练习首次正确率"}
        </span>
        <span>
          <i className={comparison === "correction" ? "is-relapse" : "is-error"} />
          {comparison === "correction" ? "订正后再错率" : "订正后错误率"}
        </span>
        {period !== "0" && <span><i className="is-period" />近 {period} 天正确率</span>}
      </div>
      <div className="analytics-subject-chart" aria-label="科目表现对照" aria-busy={period !== "0" && windowed.loading}>
        {visible.map((s) => (
          <ButtonBase
            key={s.id}
            className="analytics-subject-row"
            onClick={() => onSubject(s.id)}
            aria-label={`查看${s.name}复习范围`}
          >
            <span className="analytics-subject-name">
              <strong>{s.name}</strong>
              <small>
                已练 {s.attempted} / {s.total}
              </small>
              <small>
                {s.weakness.reasons.join(" · ") ||
                  (s.weakness.score === null ? "样本不足" : "暂无明显薄弱信号")}
              </small>
              {comparison === "correction" && (
                <small>
                  订正 {s.correction.questions} 道 · 复查{" "}
                  {s.correction.rechecked} 道
                </small>
              )}
              <span className="analytics-meter">
                <span style={{ width: `${(s.attempted / s.total) * 100}%` }} />
              </span>
            </span>
            <span className="analytics-comparison-pair">
              {(comparison === "correction"
                ? [
                    {
                      label: "订正",
                      name: "订正错误率",
                      value: s.correction.errorRate,
                      note: `${s.correction.errors} / ${s.correction.attempts} 次订正答错`,
                      tone: "is-repeat",
                    },
                    {
                      label: "再错",
                      name: "订正后再错率",
                      value: s.correction.relapseRate,
                      note: `${s.correction.relapsed} / ${s.correction.rechecked} 道复查题目再次答错`,
                      tone: "is-relapse",
                    },
                  ]
                : [
                    {
                      label: "首次",
                      name: "练习首次正确率",
                      value: s.firstAccuracy,
                      note: s.firstPossiblePoints
                        ? `得分 ${formatScorePoints(s.firstEarnedPoints ?? 0)} / ${formatScorePoints(s.firstPossiblePoints)} 分（${s.firstGraded} 道已判分${s.firstGraded < 5 ? "，样本较少" : ""}）`
                        : `${s.firstGraded} 道已判分${s.firstGraded < 5 ? "，样本较少" : ""}`,
                      tone: "",
                    },
                    {
                      label: "订正后",
                      name: "订正后错误率",
                      value: afterCorrectionErrorRate(s),
                      note: `${s.correction.latestErrors} / ${s.correction.questions} 道已订正题目的最近一次订正仍答错`,
                      tone: "is-repeat",
                    },
                  ]
              ).concat(period === "0" ? [] : [{
                label: "时段", name: "所选时段正确率", value: s.recentAccuracy,
                note: `近 ${period} 天共 ${s.recentGraded} 次已判分练习作答`, tone: "is-period",
              }]).map((metric) => (
                <Tooltip
                  key={metric.label}
                  title={metric.value === null ? "暂无数据" : metric.note}
                >
                  <span
                    className="analytics-comparison-line"
                    role="img"
                    aria-label={`${s.name}${metric.name} ${percent(metric.value)}，${metric.value === null ? "暂无数据" : metric.note}`}
                  >
                    <small>{metric.label}</small>
                    <span
                      className={`analytics-comparison-track ${metric.tone}${metric.value === null ? " is-empty" : ""}`}
                    >
                      <span
                        style={{ width: `${(metric.value ?? 0) * 100}%` }}
                      />
                    </span>
                    <b>{percent(metric.value)}</b>
                  </span>
                </Tooltip>
              ))}
            </span>
            <span className="analytics-subject-pending">
              <Chip
                size="small"
                variant="outlined"
                className={s.pending ? "analytics-pending-chip" : ""}
                label={`待订正 ${s.pending}`}
              />
              <ChevronRight size={16} />
            </span>
          </ButtonBase>
        ))}
      </div>
      {ordered.length > 6 && (
        <Button
          className="analytics-expand-subjects"
          fullWidth
          size="small"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "收起科目" : `显示全部 ${ordered.length} 个科目`}
        </Button>
      )}
      <details className="analytics-method">
        <summary>统计口径</summary>
        <p>
          薄弱判断结合首次作答、每道题的末次订正和复查结果。首次判分至少 5
          道、订正或复查至少 3 道，才使用相应指标。反复错题会提高复习优先级。
        </p>
        <p>
          练习覆盖、首次正确率和当前待订正题数取全部练习历史。正确率按题型分值加权计算：单选题、判断题每题 0.5 分，多选题每题 1 分（实得总分 ÷ 已判分满分）。首次正确率每题只计最早一次已判分作答；订正后错误率按最近一次订正仍错的题数除以已订正题数计算；所选时段正确率统计该时段内的每次已判分练习作答。
        </p>
      </details>
    </Panel>
  );
}
