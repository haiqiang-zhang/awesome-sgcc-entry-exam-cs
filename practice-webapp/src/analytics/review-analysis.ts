import type { ChapterInsight } from "../../shared/analytics";

export type ReviewFocus = "pending" | "repeat" | "weak" | "unseen";
export const reviewFocusLabels: Record<ReviewFocus, string> = {
  pending: "待订正",
  repeat: "反复错题",
  weak: "薄弱章节",
  unseen: "未作答",
};

/** Factual filters, not a prediction of exam importance or a blended mastery score. */
export function reviewRows(
  chapters: ChapterInsight[],
  focus: ReviewFocus,
  subject = "",
) {
  return chapters
    .filter((c) => {
      if (subject && c.subjectId !== subject) return false;
      if (focus === "pending") return c.pending > 0;
      if (focus === "repeat") return c.correction.unstable > 0;
      if (focus === "weak") return c.weakness.weak;
      return c.unseen > 0;
    })
    .sort((a, b) => {
      const order =
        focus === "pending"
          ? b.correction.unstable - a.correction.unstable ||
            b.pending - a.pending
          : focus === "repeat"
            ? b.correction.unstable - a.correction.unstable ||
              b.pending - a.pending
            : focus === "weak"
              ? (b.weakness.score ?? 0) - (a.weakness.score ?? 0) ||
                b.firstGraded - a.firstGraded
              : a.attempted / a.total - b.attempted / b.total ||
                b.unseen - a.unseen;
      return (
        order ||
        a.subject.localeCompare(b.subject, "zh-CN") ||
        a.chapter.localeCompare(b.chapter, "zh-CN")
      );
    });
}

export function chapterScope(c: ChapterInsight) {
  return {
    bank: c.bankId,
    subject: c.subjectId,
    chapter: c.chapterId ?? "__none__",
  };
}

export function weakMetric(c: ChapterInsight) {
  if (c.correction.rechecked >= 3 && (c.correction.relapseRate ?? 0) >= 0.2)
    return {
      label: "再错率",
      value: c.correction.relapseRate!,
      note: `${c.correction.relapsed} / ${c.correction.rechecked} 道复查题目`,
      error: true,
    };
  if (
    c.correction.questions >= 3 &&
    c.correction.latestErrors / c.correction.questions >= 0.2
  )
    return {
      label: "末次订正错误率",
      value: c.correction.latestErrors / c.correction.questions,
      note: `${c.correction.latestErrors} / ${c.correction.questions} 道订正题目`,
      error: true,
    };
  return {
    label: "首次正确率",
    value: c.firstAccuracy ?? 0,
    note: `${c.firstGraded} 道已判分`,
    error: false,
  };
}

export function reviewAction(c: ChapterInsight, focus: ReviewFocus) {
  if (focus === "unseen") return { label: "练习未做题", filter: "unattempted" };
  if (c.pending) return { label: "开始订正", filter: "wrong" };
  if (c.corrected) return { label: "复习错题", filter: "all-wrong" };
  return { label: "练习未做题", filter: "unattempted" };
}
