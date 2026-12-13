import {
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Panel } from "../components/Common";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import type { LearningAnalytics } from "../../shared/analytics";
import { useAnalyticsChoice } from "./use-analytics-choice";

export const percent = (v: number | null) =>
  v === null ? "—" : `${Math.round(v * 100)}%`;

function attemptTicks(peak: number) {
  const targetStep = Math.max(1, peak / 4);
  const magnitude = 10 ** Math.floor(Math.log10(targetStep));
  const factor =
    [1, 2, 5, 10].find((value) => value * magnitude >= targetStep) ?? 10;
  const step = factor * magnitude;
  const intervals = Math.max(1, Math.ceil(peak / step));
  return Array.from({ length: intervals + 1 }, (_, index) => index * step);
}

type Day = LearningAnalytics["daily"][number];

function dayAccuracy(day: Day): number | null {
  return day.accuracy !== undefined
    ? day.accuracy
    : day.graded
      ? day.correct / day.graded
      : null;
}

function dayDescription(day: Day) {
  return `${day.date}，作答 ${day.attempts} 次，首次练习 ${day.newQuestions} 次，重复练习 ${day.attempts - day.newQuestions} 次，练习正确率 ${day.graded ? percent(dayAccuracy(day)) : "暂无已判分作答"}`;
}

export function PracticeTrend({ daily }: { daily: Day[] }) {
  const [savedRange, setRange] = useAnalyticsChoice(
    "practice-trend-range",
    "90",
  );
  const [selectedDate, setSelectedDate] = useState("");
  const [hoverDate, setHoverDate] = useState("");
  const bars = useRef<HTMLDivElement>(null);
  const chartHintId = useId();
  if (!daily.length) {
    return (
      <Panel title="每日作答量">
        <p className="analytics-chart-empty">此范围暂无每日数据</p>
      </Panel>
    );
  }

  const ranges = [7, 30, 90]
    .filter((range) => range < daily.length)
    .concat(daily.length);
  const preferredDays =
    savedRange === "7" || savedRange === "30" ? Number(savedRange) : 90;
  const windowSize = Math.min(preferredDays, daily.length);
  const days = daily.slice(-windowSize);
  const last = days.length - 1;
  const selected = days.find((day) => day.date === selectedDate) ?? days[last];
  const hovered = days.find((day) => day.date === hoverDate);
  const shown = hovered ?? selected;
  const selectedIndex = days.indexOf(selected);

  const peak = Math.max(...days.map((day) => day.attempts));
  const ticks = attemptTicks(peak);
  const ceiling = ticks[ticks.length - 1];
  const total = days.reduce((sum, day) => sum + day.attempts, 0);
  const first = days.reduce((sum, day) => sum + day.newQuestions, 0);
  const barHeight = (count: number) => `${(count / ceiling) * 100}%`;

  function selectDay(index: number) {
    setHoverDate("");
    setSelectedDate(days[index].date);
  }
  function moveWithKeyboard(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
        next = Math.max(0, index - 1);
        break;
      case "ArrowRight":
        next = Math.min(last, index + 1);
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    selectDay(next);
    bars.current
      ?.querySelectorAll("button")
      [next]?.focus({ preventScroll: true });
  }

  return (
    <Panel
      className="practice-trend-card"
      title="每日作答量"
      subtitle={`${days[0].date} 至 ${days[last].date}`}
      action={
        ranges.length > 1 && (
          <div
            className="trend-ranges"
            role="group"
            aria-label="作答量图表时间范围"
          >
            {ranges.map((range) => (
              <button
                type="button"
                key={range}
                aria-pressed={range === windowSize}
                onClick={() => {
                  setRange(String(range));
                  setHoverDate("");
                }}
              >
                近 {range} 天
              </button>
            ))}
          </div>
        )
      }
    >
      <div className="analytics-trend">
        <div className="trend-overview">
          <div className="trend-volume">
            <small>区间作答量</small>
            <div>
              <strong>{total.toLocaleString()}</strong>
              <span>次</span>
            </div>
          </div>
          <div className="trend-summary">
            <span>
              <i className="trend-first" />
              首次练习 <b>{first.toLocaleString()}</b> 次
            </span>
            <span>
              <i className="trend-repeat" />
              重复练习 <b>{(total - first).toLocaleString()}</b> 次
            </span>
            <span>
              单日最高 <b>{peak.toLocaleString()}</b> 次
            </span>
          </div>
        </div>

        <div
          className="analytics-trend-plot"
          style={{ "--day-count": days.length } as CSSProperties}
        >
          <div className="analytics-trend-axis" aria-hidden="true">
            {[...ticks].reverse().map((tick) => (
              <span key={tick}>{tick}</span>
            ))}
          </div>
          <div
            className="analytics-trend-bars"
            ref={bars}
            role="group"
            aria-label="每日练习作答量"
            aria-describedby={chartHintId}
            onPointerLeave={() => setHoverDate("")}
          >
            {ticks.map((tick) => (
              <i
                aria-hidden="true"
                key={tick}
                className="analytics-trend-gridline"
                style={{ bottom: barHeight(tick) }}
              />
            ))}
            {days.map((day, index) => (
              <button
                type="button"
                key={day.date}
                className="analytics-trend-column"
                tabIndex={day === selected ? 0 : -1}
                aria-label={dayDescription(day)}
                aria-pressed={day === selected}
                data-preview={day === hovered}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") setHoverDate(day.date);
                }}
                onClick={() => selectDay(index)}
                onKeyDown={(event) => moveWithKeyboard(event, index)}
              >
                <span
                  className="trend-stack"
                  aria-hidden="true"
                  style={{ height: barHeight(day.attempts) }}
                >
                  {day.attempts > day.newQuestions && (
                    <span
                      className="trend-repeat"
                      style={{ flexGrow: day.attempts - day.newQuestions }}
                    />
                  )}
                  {day.newQuestions > 0 && (
                    <span
                      className="trend-first"
                      style={{ flexGrow: day.newQuestions }}
                    />
                  )}
                </span>
              </button>
            ))}
            {hovered && (
              <span
                aria-hidden="true"
                className="trend-tooltip"
                style={
                  {
                    "--point-x": `${((days.indexOf(hovered) + 0.5) / days.length) * 100}%`,
                  } as CSSProperties
                }
              >
                <time>{hovered.date.slice(5)}</time>
                <strong>{hovered.attempts} 次</strong>
              </span>
            )}
          </div>
          <div className="analytics-chart-labels" aria-hidden="true">
            <span>{days[0].date.slice(5)}</span>
            {days.length > 2 && (
              <span>{days[Math.floor(last / 2)].date.slice(5)}</span>
            )}
            {last > 0 && <span>{days[last].date.slice(5)}</span>}
          </div>
        </div>

        <p className="trend-hint" id={chartHintId}>
          点选图中的日期查看当天明细。<span>也可用左右方向键切换日期。</span>
        </p>
        <div className="trend-inspector">
          <div className="trend-date-controls">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="上一天"
              disabled={selectedIndex === 0}
              onClick={() => selectDay(selectedIndex - 1)}
            >
              <ChevronLeft />
            </Button>
            <time dateTime={shown.date}>{shown.date}</time>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="下一天"
              disabled={selectedIndex === last}
              onClick={() => selectDay(selectedIndex + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
          <dl className="trend-day-metrics">
            <div>
              <dt>作答量</dt>
              <dd>{shown.attempts} 次</dd>
            </div>
            <div>
              <dt>首次练习</dt>
              <dd>{shown.newQuestions} 次</dd>
            </div>
            <div>
              <dt>重复练习</dt>
              <dd>{shown.attempts - shown.newQuestions} 次</dd>
            </div>
            <div>
              <dt>练习正确率</dt>
              <dd>
                {percent(dayAccuracy(shown))}
              </dd>
            </div>
          </dl>
          <span className="sr-only" role="status">
            {dayDescription(selected)}
          </span>
        </div>
        <details className="analytics-method">
          <summary>查看每日数据</summary>
          <Table aria-label="每日练习数据">
            <TableHeader>
              <TableRow>
                <TableHead>日期</TableHead>
                <TableHead>首次练习</TableHead>
                <TableHead>重复练习</TableHead>
                <TableHead>合计</TableHead>
                <TableHead>练习正确率</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...days].reverse().map((day) => (
                <TableRow key={day.date}>
                  <TableCell>{day.date}</TableCell>
                  <TableCell>{day.newQuestions}</TableCell>
                  <TableCell>{day.attempts - day.newQuestions}</TableCell>
                  <TableCell>{day.attempts}</TableCell>
                  <TableCell>
                    {percent(dayAccuracy(day))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </details>
      </div>
    </Panel>
  );
}
