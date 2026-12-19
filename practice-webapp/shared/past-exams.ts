import type { Question, QuestionSource } from "./types.ts";
export const PAST_BANK = "past-exams";

// Each saved practice scope already supports a paperId. Year and batch are
// independent dimensions, including explicit filters for unspecified values.
const period = /^past-(all|unknown|20[0-9]{2})-(all|unknown|1|2)$/;
export function pastId(year = "", batch = ""): string {
  return year || batch ? `past-${year || "all"}-${batch || "all"}` : "";
}
export function parsePastId(id = "") {
  const [, y, b] = period.exec(id) ?? [];
  return {
    year: !y || y === "all" ? "" : y,
    batch: !b || b === "all" ? "" : b,
  };
}
export function isPastId(id: string) {
  return id !== "past-all-all" && period.test(id);
}
export function pastLabel(year: string, batch: string): string {
  const y = year === "unknown" ? "年份未注明" : year ? year + "年" : "";
  const b =
    batch === "unknown"
      ? "批次未注明"
      : batch === "1"
        ? "一批"
        : batch === "2"
          ? "二批"
          : "";
  return y && b === "批次未注明" ? y + "（" + b + "）" : y + b;
}
function keys(s: QuestionSource) {
  return {
    year: String(s.examYear ?? "unknown"),
    batch: String(s.examBatch ?? "unknown"),
  };
}
export function pastPeriods(s: QuestionSource) {
  const { year, batch } = keys(s);
  return [
    [year, ""],
    ["", batch],
    [year, batch],
  ].map(([y, b]) => ({
    id: pastId(y, b),
    name: pastLabel(y, b),
    number: (Number(y) || 0) * 10 + (b === "unknown" ? 3 : Number(b)) + 1,
  }));
}
export function pastExamLabels(q: Question): string[] {
  if (!q.banks.some((b) => b.id === PAST_BANK)) return [];
  const sources = [q.source, ...(q.sources ?? [])].filter(
    (s) => s && (!s.bankId || s.bankId === PAST_BANK),
  );
  return [
    ...new Set(
      sources.map((s) => {
        const { year, batch } = keys(s);
        return pastLabel(year, batch === "unknown" ? "" : batch);
      }),
    ),
  ];
}
