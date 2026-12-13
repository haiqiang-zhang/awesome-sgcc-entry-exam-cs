/** Counts of unique, active bank questions with a real incorrect attempt or linked external error. */
export interface WrongReviewOverview {
  total: number;
  pending: number;
  corrected: number;
}

export type CorrectionFilter =
  "wrong" | "corrected" | "correction-failed" | "all-wrong";

export const correctionFilterLabels: Record<CorrectionFilter, string> = {
  wrong: "未订正",
  corrected: "已订正",
  "correction-failed": "订正仍错",
  "all-wrong": "全部错题",
};

export function isCorrectionFilter(value: unknown): value is CorrectionFilter {
  return (
    typeof value === "string" && Object.hasOwn(correctionFilterLabels, value)
  );
}
