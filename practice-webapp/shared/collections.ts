import type { QuestionState, QuestionSummary } from "./types";
import { learningOutcome } from "./learning-status.ts";

/** Collection membership is independent of question metadata and answer history. */
export const COLLECTIONS = ["saved", "favorites", "notes", "both"] as const;
export type Collection = (typeof COLLECTIONS)[number];
export const REVIEW_SORTS = ["review", "oldest", "recent", "source"] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];
export const collectionLabels: Record<Collection, string> = {
  saved: "全部收藏和笔记",
  favorites: "收藏题目",
  notes: "有笔记的题目",
  both: "同时收藏且有笔记",
};
export const reviewStates = [
  { id: "wrong", label: "待订正", color: "var(--danger)" },
  { id: "unattempted", label: "未作答", color: "var(--unanswered)" },
  { id: "corrected", label: "已订正", color: "var(--corrected)" },
  { id: "correct", label: "从未答错", color: "var(--correct)" },
  { id: "ungraded", label: "待判分", color: "var(--warning)" },
] as const;
export type ReviewState = (typeof reviewStates)[number]["id"];
export interface CollectionOverview {
  collections: Record<Collection, number>;
  states: Record<ReviewState, number>;
  total: number;
}
export const hasNote = (state: QuestionState) => state.note.trim().length > 0;
export function inCollection(state: QuestionState, collection: Collection) {
  if (collection === "both") return state.favorite && hasNote(state);
  return collection === "favorites"
    ? state.favorite
    : collection === "notes"
      ? hasNote(state)
      : state.favorite || hasNote(state);
}
/** Use the same disjoint outcomes as question labels and note exports. */
export function reviewState(state: QuestionState): ReviewState {
  return learningOutcome(state);
}
export function compareStatesForReview(sort: ReviewSort) {
  const priority = {
    wrong: 0,
    unattempted: 1,
    ungraded: 2,
    corrected: 3,
    correct: 3,
  };
  return (a: QuestionState, b: QuestionState) => {
    if (sort === "review") {
      const difference = priority[reviewState(a)] - priority[reviewState(b)];
      if (difference) return difference;
    }
    // ISO timestamps sort chronologically. Unattempted questions have no date.
    const difference = (a.lastAttemptAt ?? "").localeCompare(
      b.lastAttemptAt ?? "",
    );
    return sort === "recent" ? -difference : difference;
  };
}

export function compareForReview(sort: ReviewSort) {
  const compare = compareStatesForReview(sort);
  return (
    a: Pick<QuestionSummary, "state">,
    b: Pick<QuestionSummary, "state">,
  ) => compare(a.state, b.state);
}
