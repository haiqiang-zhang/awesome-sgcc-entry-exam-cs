import type { Question, QuestionType } from "./types.ts";

export const ATTEMPT_STATUSES = ["all", "unattempted", "attempted"] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export function mergedSelection(
  question: Question,
  selected: string[],
): string[] {
  const merged = question.mergedOptions;
  if (!merged?.length) return selected;
  return [
    ...new Set(
      selected.map(
        (key) =>
          merged.find((option) => option.key === key)?.into ??
          key,
      ),
    ),
  ];
}

/** Explicitly verified, structurally valid answers that can be scored as choices. */
export function hasVerifiedAnswer(
  question: Pick<Question, "answerStatus" | "type" | "answer" | "options">,
): boolean {
  if (
    question.answerStatus !== "matched" ||
    !["single", "multiple", "true-false"].includes(question.type) ||
    !Array.isArray(question.answer) ||
    !question.answer.length ||
    (question.type !== "multiple" && question.answer.length !== 1) ||
    !question.answer.every(
      (answer) => typeof answer === "string" && answer.trim().length > 0,
    ) ||
    new Set(question.answer).size !== question.answer.length ||
    !Array.isArray(question.options) ||
    !question.options.length ||
    !question.options.every(
      (option) =>
        option !== null &&
        typeof option === "object" &&
        typeof option.key === "string" &&
        option.key.trim().length > 0 &&
        typeof option.text === "string" &&
        option.text.trim().length > 0,
    )
  )
    return false;
  const keys = new Set(question.options.map((option) => option.key));
  return (
    keys.size === question.options.length &&
    question.answer.every((answer) => keys.has(answer))
  );
}

/** State Grid exam question weights: single & true-false = 0.5pt, multiple = 1pt. */
export function questionScoreWeight(type: QuestionType): number {
  return type === "multiple" ? 1 : 0.5;
}

export function formatScorePoints(points: number): string {
  const rounded = Math.round(points * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
