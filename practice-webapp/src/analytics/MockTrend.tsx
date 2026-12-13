import { useEffect, useId, useRef, useState } from "react";
import {
  Button,
  Checkbox,
  Chip,
  FormControl,
  FormControlLabel,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  Switch,
  Tooltip,
} from "@/components/controls";
import { ArrowRight } from "lucide-react";
import { canonicalExamSubjectId } from "../../shared/simulation";
import {
  type buildMockTrend,
  defaultMockTrendSelection,
  previousTrendValue,
  trendDomain,
  type MockTrendSeries,
} from "./mock-trend";
import "./mock-trend.css";

const preferenceKey = "sgcc.mock-trend.series.v1";
interface Preferences {
  subjectIds: string[];
  showTotal: boolean;
  fullRange: boolean;
}
function readPreferences(): Preferences | null {
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey) || "null");
    if (
      saved &&
      Array.isArray(saved.subjectIds) &&
      saved.subjectIds.every((id: unknown) => typeof id === "string") &&
      typeof saved.showTotal === "boolean" &&
      typeof saved.fullRange === "boolean"
    )
      return {
        ...saved,
        subjectIds: [...new Set((saved.subjectIds as string[]).map(canonicalExamSubjectId))],
      };
  } catch {
    /* Storage can be unavailable in embedded browsers. */
  }
  return null;
}
const percentage = (value: number | null) =>
  value === null ? "—" : `${Math.round(value * 10) / 10}%`;

function SeriesKey({
  series,
  className,
}: {
  series: MockTrendSeries;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width="22"
      height="10"
      viewBox="0 0 22 10"
      aria-hidden="true"
    >
      <line
        x1="1"
        x2="21"
        y1="5"
        y2="5"
        stroke={series.color}
        strokeWidth={series.kind === "score" ? 3 : 2}
        strokeDasharray={series.dash}
      />
      <circle cx="11" cy="5" r="2.5" fill={series.color} />
    </svg>
  );
}

export function MockTrend({
  model,
  onOpenExam,
}: {
  model: ReturnType<typeof buildMockTrend>;
  onOpenExam?: (id: string) => void;
}) {
  const [saved, setSaved] = useState(readPreferences);
  const defaults = defaultMockTrendSelection(model.series);
  const preferences = saved ?? {
    subjectIds: defaults.filter((id) => id !== "score"),
    showTotal: true,
    fullRange: false,
  };
  const update = (patch: Partial<Preferences>) => {
    const next = { ...preferences, ...patch };
    setSaved(next);
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(next));
    } catch {
      /* Selection still works without persistence. */
    }
  };
  const subjects = model.series.filter((s) => s.kind === "subject");
  const selectedSubjects = subjects.filter((s) =>
    preferences.subjectIds.includes(s.id),
  );
  const series = model.series.filter((s) =>
    s.kind === "score"
      ? preferences.showTotal
      : preferences.subjectIds.includes(s.id),
  );
  const [selectedId, setSelectedId] = useState<string>();
  const [hoveredId, setHoveredId] = useState<string>();
  const [highlight, setHighlight] = useState<string>();
  const activeHighlight = series.some((s) => s.id === highlight)
    ? highlight
    : undefined;
  const chosen = model.exams.findIndex(
    (e) => e.id === (hoveredId ?? selectedId),
  );
  const selectedIndex = chosen < 0 ? model.exams.length - 1 : chosen;
  const selected = model.exams[selectedIndex];
  const domain = trendDomain(
    series.flatMap((s) => s.values.filter((v): v is number => v !== null)),
    preferences.fullRange,
  );
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const measure = () =>
      setWidth(
        Math.max(240, Math.floor(element.getBoundingClientRect().width)),
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const labelId = useId();
  const height = width < 600 ? 280 : 320;
  const left = 42,
    right = width - 20,
    top = 24,
    bottom = height - 38;
  const x = (i: number) =>
    model.exams.length === 1
      ? (left + right) / 2
      : left + (i * (right - left)) / (model.exams.length - 1);
  const y = (v: number) =>
    bottom - ((v - domain.min) / (domain.max - domain.min)) * (bottom - top);
  const stride = Math.max(
    1,
    Math.ceil(
      (model.exams.length - 1) / Math.max(1, Math.floor((right - left) / 72)),
    ),
  );
  const segments = (s: MockTrendSeries) => {
    const groups: string[][] = [[]];
    s.values.forEach((v, i) =>
      v === null ? groups.push([]) : groups.at(-1)!.push(`${x(i)},${y(v)}`),
    );
    return groups.filter((g) => g.length > 1);
  };

  return (
    <div className="mock-trend" ref={host}>
      <div className="mock-chart-controls">
        <FormControl size="small" className="mock-subject-select">
          <InputLabel id={labelId} shrink>
            对比科目
          </InputLabel>
          <Select<string[]>
            labelId={labelId}
            label="对比科目"
            multiple
            displayEmpty
            value={selectedSubjects.map((s) => s.id)}
            onChange={(e) =>
              update({
                subjectIds: e.target.value,
              })
            }
            renderValue={(ids) =>
              ids.length ? `已选 ${ids.length} 个科目` : "未选择科目"
            }
            MenuProps={{ slotProps: { paper: { sx: { maxHeight: 420 } } } }}
          >
            {subjects.map((s) => (
              <MenuItem key={s.id} value={s.id}>
                <Checkbox
                  size="small"
                  checked={preferences.subjectIds.includes(s.id)}
                />
                <SeriesKey series={s} />
                <ListItemText primary={s.label} sx={{ ml: 1 }} />
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControlLabel
          className="mock-axis-control"
          control={
            <Switch
              size="small"
              checked={preferences.fullRange}
              onChange={(_, checked) => update({ fullRange: checked })}
            />
          }
          label="完整纵轴"
        />
        <span className="analytics-caption mock-exam-count">
          共 {model.exams.length} 场模考
        </span>
      </div>
      <div className="mock-series-legend" aria-label="显示指标">
        {model.series
          .filter(
            (s) => s.kind === "score" || preferences.subjectIds.includes(s.id),
          )
          .map((s) => (
            <Chip
              key={s.id}
              size="small"
              variant="outlined"
              icon={<SeriesKey series={s} />}
              label={s.kind === "score" ? "总分" : s.label}
              aria-label={s.kind === "score" ? "总分" : `移除${s.label}`}
              aria-pressed={
                s.kind === "score" ? preferences.showTotal : undefined
              }
              className={
                s.kind === "score" && !preferences.showTotal ? "is-muted" : ""
              }
              onClick={
                s.kind === "score"
                  ? () => update({ showTotal: !preferences.showTotal })
                  : undefined
              }
              onDelete={
                s.kind === "subject"
                  ? () =>
                      update({
                        subjectIds: preferences.subjectIds.filter(
                          (id) => id !== s.id,
                        ),
                      })
                  : undefined
              }
              onMouseEnter={() => setHighlight(s.id)}
              onMouseLeave={() => setHighlight(undefined)}
            />
          ))}
      </div>
      {!model.exams.length ? (
        <div className="analytics-chart-empty">暂无模考成绩</div>
      ) : !series.length ? (
        <div className="analytics-chart-empty">选择总分或科目以显示趋势</div>
      ) : (
        <>
          <div className="mock-axis-caption">
            <span>总分得分率 / 科目正确率</span>
            <span>
              {preferences.fullRange ? "完整纵轴" : "自适应纵轴"} · {domain.min}
              –{domain.max}%
            </span>
          </div>
          <svg
            className="analytics-score-chart"
            viewBox={`0 0 ${width} ${height}`}
            style={{ height }}
            role="group"
            aria-label="模考总分与科目趋势"
            data-domain-min={domain.min}
            data-domain-max={domain.max}
            onPointerLeave={() => setHoveredId(undefined)}
          >
            {domain.ticks.map((v) => (
              <g key={v} className="mock-axis-tick">
                <line
                  x1={left}
                  x2={right}
                  y1={y(v)}
                  y2={y(v)}
                  stroke="var(--line-subtle)"
                />
                <text x={left - 9} y={y(v) + 4} textAnchor="end">
                  {v}%
                </text>
              </g>
            ))}
            {selected && (
              <line
                className="mock-chart-crosshair"
                x1={x(selectedIndex)}
                x2={x(selectedIndex)}
                y1={top - 8}
                y2={bottom}
                stroke="var(--line)"
                strokeDasharray="3 4"
              />
            )}
            {[...series]
              .sort(
                (a, b) =>
                  Number(a.kind === "score") - Number(b.kind === "score"),
              )
              .map((s) => (
                <g
                  key={s.id}
                  data-series-id={s.id}
                  opacity={
                    activeHighlight && activeHighlight !== s.id ? 0.18 : 1
                  }
                  className="mock-chart-series"
                >
                  {segments(s).map((points, i) => (
                    <polyline
                      key={i}
                      points={points.join(" ")}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={s.kind === "score" ? 3.5 : 2}
                      strokeDasharray={s.dash}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))}
                  {s.values.map((v, i) =>
                    v === null ? null : (
                      <circle
                        key={model.exams[i].id}
                        cx={x(i)}
                        cy={y(v)}
                        r={i === selectedIndex ? 5 : s.kind === "score" ? 4 : 3}
                        fill={s.color}
                        stroke="var(--surface)"
                        strokeWidth="1.7"
                      />
                    ),
                  )}
                </g>
              ))}
            {model.exams.map((e, i) => (
              <g key={e.id}>
                <g
                  role="button"
                  tabIndex={0}
                  aria-pressed={selected?.id === e.id}
                  aria-label={`${e.date} ${e.title}，${series.map((s) => `${s.label} ${percentage(s.values[i])}`).join("，")}`}
                  className="mock-chart-point"
                  onClick={() => {
                    setSelectedId(e.id);
                    setHoveredId(undefined);
                  }}
                  onFocus={() => {
                    setSelectedId(e.id);
                    setHoveredId(undefined);
                  }}
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse") setHoveredId(e.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedId(e.id);
                    }
                    if (
                      ["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                        event.key,
                      )
                    ) {
                      event.preventDefault();
                      const next =
                        event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? model.exams.length - 1
                            : Math.max(
                                0,
                                Math.min(
                                  model.exams.length - 1,
                                  i + (event.key === "ArrowLeft" ? -1 : 1),
                                ),
                              );
                      setSelectedId(model.exams[next].id);
                      event.currentTarget
                        .closest("svg")
                        ?.querySelectorAll<SVGGElement>('[role="button"]')
                        [next]?.focus();
                    }
                  }}
                >
                  <title>
                    {e.date} · {e.title}
                    {"\n"}
                    {series
                      .map((s) => `${s.label} ${percentage(s.values[i])}`)
                      .join("\n")}
                  </title>
                  <rect
                    className="mock-chart-hit"
                    x={i === 0 ? left - 12 : (x(i - 1) + x(i)) / 2}
                    width={
                      model.exams.length === 1
                        ? right - left + 24
                        : ((right - left) / (model.exams.length - 1)) *
                            (i === 0 || i === model.exams.length - 1
                              ? 0.5
                              : 1) +
                          (i === 0 || i === model.exams.length - 1 ? 12 : 0)
                    }
                    y={top - 12}
                    height={bottom - top + 24}
                    fill="transparent"
                  />
                </g>
                {((i % stride === 0 &&
                  (i !== model.exams.length - 2 || stride === 1)) ||
                  i === model.exams.length - 1) && (
                  <text x={x(i)} y={height - 10} textAnchor="middle">
                    {e.date.slice(5)}
                  </text>
                )}
              </g>
            ))}
          </svg>
          {selected && (
            <div className="mock-chart-selection" aria-live="polite">
              <div className="mock-selection-heading">
                <div>
                  <strong>{selected.date}</strong>
                  <span>{selected.title}</span>
                </div>
                {onOpenExam && (
                  <Button
                    size="small"
                    endIcon={<ArrowRight size={15} />}
                    onClick={() => onOpenExam(selected.id)}
                  >
                    查看考试
                  </Button>
                )}
              </div>
              <div className="mock-selected-metrics">
                {series.map((s) => {
                  const value = s.values[selectedIndex];
                  const previous = previousTrendValue(s.values, selectedIndex);
                  const change =
                    value === null || !previous
                      ? null
                      : Math.round((value - previous.value) * 10) / 10;
                  return (
                    <div
                      key={s.id}
                      className="mock-selected-metric"
                      data-series-id={s.id}
                    >
                      <div className="mock-metric-name">
                        <SeriesKey series={s} />
                        <span>
                          {s.kind === "score" ? "总分得分率" : s.label}
                        </span>
                      </div>
                      <div className="mock-metric-value">
                        <strong>{percentage(value)}</strong>
                        {change !== null && (
                          <Tooltip
                            title={`较 ${model.exams[previous!.index].date} ${change > 0 ? "上升" : change < 0 ? "下降" : "持平"}${change ? ` ${Math.abs(change)} 个百分点` : ""}`}
                          >
                            <span
                              className={`mock-metric-change ${change > 0 ? "is-up" : change < 0 ? "is-down" : ""}`}
                            >
                              {change > 0 ? "+" : ""}
                              {change} <small>百分点</small>
                            </span>
                          </Tooltip>
                        )}
                      </div>
                      <small>
                        {s.kind === "score"
                          ? `${selected.score} / ${selected.maxScore} 分`
                          : value === null
                            ? selected.readOnly && !selected.subjects.some((row) => row.subjectId === s.id)
                              ? "本卷未考"
                              : "未提供数据"
                            : previous
                              ? "较前次有数据的考试"
                              : "首次记录"}
                      </small>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <p className="analytics-caption mock-trend-note">
            {model.exams.length === 1
              ? "仅有一次成绩，显示数据点。"
              : "缺失数据不连线；变化以百分点计。"}
          </p>
        </>
      )}
    </div>
  );
}
