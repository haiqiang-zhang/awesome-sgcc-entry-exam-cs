import type { QuestionListTab } from "../list-navigation";
import { practiceEntry } from "../practice/entry";

/** Only an explicit list entry carries browsing context; it never owns a round. */
export function browseOrigin(
  params: URLSearchParams,
): QuestionListTab | undefined {
  if (practiceEntry(params) !== "question") return undefined;
  const origin = params.get("browse");
  return origin === "library" || origin === "wrong" || origin === "favorites"
    ? origin
    : undefined;
}

export function browseFilters(params: URLSearchParams) {
  return {
    bankId: params.get("bank") || "",
    subjectId: params.get("subject") || "",
    chapterId: params.get("chapter") || "",
    paperId: params.get("paper") || "",
    type: params.get("type") || "",
    q: params.get("q") || "",
    filter: params.get("filter") || "all",
    collection: params.get("collection") || "",
    sort: params.get("sort") || "",
    ...(params.get("practiceOnly") === "true" ? { practiceOnly: "true" } : {}),
    reviewSource: params.get("reviewSource") || "",
    examId: params.get("exam") || "",
  };
}

/** Keep the current card mounted while a destination is prepared in memory. */
export function practiceViewKey(params: URLSearchParams): string {
  if (!browseOrigin(params)) return params.toString();
  const scope = new URLSearchParams(params);
  scope.delete("id");
  scope.sort();
  return `browse:${scope}`;
}
