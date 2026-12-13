import { isCorrectionFilter } from "../../shared/wrong-review.ts";

/** Explicit starts and old bookmarks share correction-source normalization. */
export function normalizePracticeStart(
  params: Record<string, string>,
): Record<string, string> {
  const scope = { ...params };
  if (
    scope.activity !== "recitation" &&
    scope.mode !== "coverage" &&
    !scope.collection &&
    (!scope.source || ["filtered", "correction"].includes(scope.source)) &&
    isCorrectionFilter(scope.filter)
  ) {
    scope.source = "correction";
    // External mock errors need not have a local answer. Local attempt filters
    // must never exclude them from a correction round.
    delete scope.attemptStatus;
    delete scope.sort;
  }
  return scope;
}

/** A question link is a transient view; only explicit starts/resumes own a round. */
export function practiceEntry(
  params: URLSearchParams,
): "question" | "start" | "resume" {
  if (params.get("round")) return "resume";
  if (params.get("intent") === "round") return "start";
  // Keep existing scope-only practice bookmarks working. A legacy `start`
  // nonce on an id link is not evidence that the user started a round.
  return params.get("id") ? "question" : "start";
}
