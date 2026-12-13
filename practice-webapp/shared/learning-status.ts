import type { LearningStatus, QuestionState } from "./types.ts";

/** Current, mutually exclusive outcomes; historical errors remain in learningStatus. */
export type LearningOutcome = LearningStatus | "corrected";

export const learningOutcomeLabels: Record<LearningOutcome, string> = {
  unattempted: "未作答",
  correct: "正确",
  wrong: "错误",
  corrected: "错误已订正",
  ungraded: "已作答 · 待判分",
};

export function learningOutcome(state: QuestionState): LearningOutcome {
  // Pending errors take precedence, including a new error after correction.
  if (state.wrong) return "wrong";
  if (state.corrected) return "corrected";
  if (!state.attempts && state.simulationAnswer) {
    const { correct } = state.simulationAnswer;
    return correct === null ? "ungraded" : correct ? "correct" : "wrong";
  }
  // Support older offline responses without learningStatus. An ungraded answer
  // never establishes correction; the server uses the latest graded evidence.
  return (
    state.learningStatus ??
    (!state.attempts
      ? "unattempted"
      : state.lastCorrect === false || state.firstCorrect === false
        ? "wrong"
        : state.firstCorrect === true || state.lastCorrect === true
          ? "correct"
          : "ungraded")
  );
}
