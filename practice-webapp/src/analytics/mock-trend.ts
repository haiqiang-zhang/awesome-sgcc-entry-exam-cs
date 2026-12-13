import type { MockExamSummary } from "../../shared/mock-exams";
import type { Catalog } from "../../shared/types";

export interface MockTrendSeries {
  id: string;
  label: string;
  kind: "score" | "subject";
  color: string;
  dash?: string;
  values: (number | null)[];
}

const subjectStyles: Record<string, { color: string; dash?: string }> = {
  ds: { color: "var(--chart-1)" },
  os: { color: "var(--chart-2)", dash: "7 4" },
  co: { color: "var(--chart-3)", dash: "3 3" },
  net: { color: "var(--chart-4)", dash: "10 3 2 3" },
  db: { color: "var(--chart-5)", dash: "6 3" },
  se: { color: "var(--chart-6)", dash: "2 4" },
  tech: { color: "var(--chart-1)", dash: "10 4" },
  aptitude: { color: "var(--chart-2)", dash: "4 2 1 2" },
  "data-analysis": { color: "var(--chart-3)", dash: "8 2 2 2" },
  "current-affairs": { color: "var(--chart-4)", dash: "8 3" },
  "corporate-culture": { color: "var(--chart-5)", dash: "2 3" },
  culture: { color: "var(--chart-5)", dash: "2 3" },
};
const subjectOrder = Object.keys(subjectStyles);
const fallbackColors = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
];
const fallbackDashes = ["6 3", "2 3", "8 3 2 3", "10 4"];

function subjectStyle(id: string) {
  if (subjectStyles[id]) return subjectStyles[id];
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 16777619) >>> 0;
  }
  return {
    color: fallbackColors[hash % fallbackColors.length],
    dash: fallbackDashes[
      Math.floor(hash / fallbackColors.length) % fallbackDashes.length
    ],
  };
}

function percentage(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(100, value))
    : null;
}

/** All series share exam positions; a missing subject result remains a gap. */
export function buildMockTrend(
  input: MockExamSummary[],
  catalog?: Catalog,
): { exams: MockExamSummary[]; series: MockTrendSeries[] } {
  const exams = input
    .slice()
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
  const subjects = new Map<string, string>();
  for (const exam of exams) {
    for (const subject of exam.subjects) {
      subjects.set(
        subject.subjectId,
        subject.subjectName?.trim() ||
          subjects.get(subject.subjectId) ||
          catalog?.subjects.find((item) => item.id === subject.subjectId)
            ?.name ||
          subject.subjectId,
      );
    }
  }
  const ids = [...subjects.keys()].sort((a, b) => {
    const rank = (id: string) => {
      const index = subjectOrder.indexOf(id);
      return index === -1 ? subjectOrder.length : index;
    };
    return rank(a) - rank(b) || a.localeCompare(b);
  });
  return {
    exams,
    series: [
      {
        id: "score",
        label: "总分得分率",
        kind: "score",
        color: "var(--ink)",
        values: exams.map((exam) =>
          Number.isFinite(exam.score) &&
          Number.isFinite(exam.maxScore) &&
          exam.maxScore > 0
            ? percentage((exam.score / exam.maxScore) * 100)
            : null,
        ),
      },
      ...ids.map((id): MockTrendSeries => ({
        id,
        label: subjects.get(id)!,
        kind: "subject",
        ...subjectStyle(id),
        values: exams.map((exam) =>
          percentage(
            exam.subjects.find((subject) => subject.subjectId === id)?.accuracy,
          ),
        ),
      })),
    ],
  };
}

/** Begin with a small, useful comparison; the chart can expose every other subject. */
export function defaultMockTrendSelection(series: MockTrendSeries[]): string[] {
  const subjects = series.filter(
    (item) =>
      item.kind === "subject" &&
      !["corporate-culture", "culture"].includes(item.id) &&
      item.values.some((value) => value !== null && Number.isFinite(value)),
  );
  const preferred = ["ds", "os", "co"].filter((id) =>
    subjects.some((subject) => subject.id === id),
  );
  const remaining = subjects.filter(
    (subject) => !preferred.includes(subject.id),
  );
  return [
    ...series.filter((item) => item.kind === "score").map((item) => item.id),
    ...[...preferred, ...remaining.map((subject) => subject.id)].slice(0, 3),
  ];
}

/** A padded percentage axis expands only as far as the displayed data needs. */
export function trendDomain(
  values: number[],
  fullRange = false,
): {
  min: number;
  max: number;
  ticks: number[];
} {
  const finite = values
    .filter(Number.isFinite)
    .map((value) => Math.max(0, Math.min(100, value)));
  let min = 0;
  let max = 100;
  if (!fullRange && finite.length) {
    const low = Math.min(...finite);
    const high = Math.max(...finite);
    const span = Math.max(20, (high - low) * 1.24);
    const middle = (low + high) / 2;
    min = middle - span / 2;
    max = middle + span / 2;
    if (min < 0) {
      max -= min;
      min = 0;
    }
    if (max > 100) {
      min -= max - 100;
      max = 100;
    }
    min = Math.max(0, min);
  }
  const step = max - min <= 30 ? 5 : max - min <= 60 ? 10 : 20;
  min = Math.max(0, Math.floor(min / step) * step);
  max = Math.min(100, Math.ceil(max / step) * step);
  const ticks: number[] = [];
  for (let value = min; value <= max; value += step) ticks.push(value);
  return { min, max, ticks };
}

/** Compare with the previous available result, not an absent adjacent exam value. */
export function previousTrendValue(
  values: (number | null)[],
  index: number,
): {
  value: number;
  index: number;
} | null {
  if (!Number.isInteger(index) || index < 0 || index >= values.length)
    return null;
  for (let prior = index - 1; prior >= 0; prior--) {
    const value = values[prior];
    if (value !== null && Number.isFinite(value))
      return { value, index: prior };
  }
  return null;
}
