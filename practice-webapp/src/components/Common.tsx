import type { ReactNode } from "react";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import {
  Card,
  CardHeader,
  CardAction,
  CardTitle,
  CardDescription,
  CardContent,
} from "./ui/card";
import { Badge } from "./ui/badge";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  Clock3,
  X,
  Layers,
  LoaderCircle,
  CircleAlert,
  RefreshCw,
} from "lucide-react";
import { navigate } from "../api";
import type { QuestionType, Stats } from "../../shared/types";

export const typeLabels: Record<QuestionType, string> = {
  single: "单选题",
  multiple: "多选题",
  "true-false": "判断题",
  short: "简答题",
};
export const questionTypes: QuestionType[] = ["single", "multiple", "true-false"];
export function Loading() {
  return (
    <div className="loading-state">
      <LoaderCircle className="size-5 animate-spin" aria-hidden />
      <span>正在加载学习数据…</span>
    </div>
  );
}
export function ErrorState({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  return (
    <Alert variant="destructive" role="alert">
      <CircleAlert />
      <AlertDescription>
        {message}
        {retry && (
          <div className="flex flex-wrap gap-2">
            {retry && (
              <Button variant="outline" size="sm" onClick={retry}>
                <RefreshCw />
                重试
              </Button>
            )}
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}
export function Empty({
  title = "暂无题目",
  detail = "可调整科目或筛选条件。",
  action,
}: {
  title?: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <BookOpen size={28} />
      </div>
      <h3 className="font-semibold">{title}</h3>
      <p className="text-sm text-muted-foreground">{detail}</p>
      {action}
    </div>
  );
}
export function Panel({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={`panel mb-5 min-w-0 ${className}`}>
      {(title || action) && (
        <CardHeader>
          {title && (
            <CardTitle>
              <h2>{title}</h2>
            </CardTitle>
          )}
          {subtitle && <CardDescription>{subtitle}</CardDescription>}
          {action && <CardAction>{action}</CardAction>}
        </CardHeader>
      )}
      <CardContent className="min-w-0">{children}</CardContent>
    </Card>
  );
}
export function Metric({
  label,
  value,
  suffix,
  note,
  icon,
  tone,
}: {
  label: string;
  value: string | number;
  suffix?: string;
  note: string;
  icon: ReactNode;
  tone?: "correct" | "wrong" | "progress";
}) {
  return (
    <Card className="metric min-w-0 gap-3">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardAction>{icon}</CardAction>
      </CardHeader>
      <CardContent>
        <strong
          className="text-2xl font-semibold tabular-nums"
          data-metric-tone={value === "—" ? undefined : tone}
        >
          {value}
        </strong>
        {suffix && (
          <small className="ml-1 text-muted-foreground">{suffix}</small>
        )}
        <p className="mt-1 text-xs text-muted-foreground">{note}</p>
      </CardContent>
    </Card>
  );
}
export function Activity({ daily }: { daily: Stats["daily"] }) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - i));
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return {
      date: key,
      day: date.getDay(),
      attempts: daily.find((d) => d.date.slice(0, 10) === key)?.attempts || 0,
    };
  });
  const max = Math.max(...days.map((d) => d.attempts), 5);
  return (
    <>
      <div
        className="chart"
        role="img"
        aria-label={`近七天练习次数：${days.map((d) => `${d.date} ${d.attempts}次`).join("；")}`}
      >
        <div className="chart-lines">
          <span>{max}</span>
          <span>{Math.round(max / 2)}</span>
          <span>0</span>
        </div>
        {days.map((day, i) => (
          <div className="chart-column" key={day.date}>
            <div className="bar-area">
              <div
                className={`chart-bar ${i === 6 ? "today" : ""}`}
                style={{
                  height: `${(day.attempts / max) * 100}%`,
                }}
              >
                <span>{day.attempts}</span>
              </div>
            </div>
            <span className={i === 6 ? "today-label" : ""}>
              {i === 6
                ? "今天"
                : ["日", "一", "二", "三", "四", "五", "六"][day.day]}
            </span>
          </div>
        ))}
      </div>
      <div className="chart-footer">
        <span>
          <i />
          练习次数
        </span>
        <span>按每日提交的答案统计</span>
      </div>
    </>
  );
}
export function SubjectProgress({ subjects }: { subjects: Stats["subjects"] }) {
  return (
    <div className="subject-list">
      {subjects.map((subject, index) => (
        <button
          key={subject.id}
          className="subject-row"
          onClick={() => navigate("library", { subject: subject.id })}
        >
          <span className={`subject-symbol subject-${index % 4}`}>
            <Layers size={19} />
          </span>
          <span className="subject-info">
            <span className="subject-title">
              {subject.name}
              <small>
                {subject.attempted} / {subject.total}
              </small>
            </span>
            <span className="progress-track">
              <span
                style={{
                  width: `${subject.total ? (subject.attempted / subject.total) * 100 : 0}%`,
                }}
              />
            </span>
          </span>
          <ArrowUpRight size={16} />
        </button>
      ))}
    </div>
  );
}
export function AnswerStatus({ correct }: { correct: boolean | null }) {
  const status = correct === null ? "ungraded" : correct ? "correct" : "wrong";
  const Icon = correct === null ? Clock3 : correct ? Check : X;
  return (
    <Badge
      className="outcome-badge"
      data-learning-status={status}
      variant="outline"
    >
      <Icon aria-hidden />
      {correct === true ? "正确" : correct === false ? "答错" : "待核对"}
    </Badge>
  );
}
