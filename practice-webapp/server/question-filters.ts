import type { QuestionFilters } from "./repository.ts";
import { isPastId } from "../shared/past-exams.ts";
import { HttpError } from "./errors.ts";
import { ATTEMPT_STATUSES, type AttemptStatus } from "../shared/practice.ts";
import {
  COLLECTIONS,
  REVIEW_SORTS,
  type Collection,
  type ReviewSort,
} from "../shared/collections.ts";
const QUESTION_TYPES = new Set(["single", "multiple", "true-false", "short"]);
const FILTERS = new Set([
  "correct",
  "ungraded",
  "all",
  "wrong",
  "all-wrong",
  "corrected",
  "correction-failed",
  "favorites",
  "unattempted",
  "needs-review",
  "answer-conflict",
  "answer-provisional",
  "answer-missing",
]);
const scalar = (value: unknown, name: string): string | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== "string")
    throw new HttpError(400, `${name} 必须是字符串`);
  return value;
};
function ensureFields(body: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(body).some((key) => !allowed.includes(key)))
    throw new HttpError(400, "请求包含未知字段");
}
export function parseQuestionFilters(
  query: Record<string, unknown>,
): QuestionFilters {
  ensureFields(query, [
    "bankId",
    "subjectId",
    "paperId",
    "chapterId",
    "type",
    "filter",
    "practiceOnly",
    "reviewSource",
    "examId",
    "collection",
    "sort",
    "attemptStatus",
    "verifiedOnly",
    "q",
    "random",
    "page",
    "pageSize",
  ]);
  const options: QuestionFilters = {
    bankId: scalar(query.bankId, "bankId"),
    subjectId: scalar(query.subjectId, "subjectId"),
    paperId: scalar(query.paperId, "paperId"),
    chapterId: scalar(query.chapterId, "chapterId"),
    type: scalar(query.type, "type"),
    filter: scalar(query.filter, "filter"),
    examId: scalar(query.examId, "examId"),
    q: scalar(query.q, "q"),
  };
  const practiceOnly = scalar(query.practiceOnly, "practiceOnly");
  if (practiceOnly !== undefined && !["true", "false"].includes(practiceOnly))
    throw new HttpError(400, "普通题库范围无效");
  options.practiceOnly = practiceOnly === "true";
  const reviewSource = scalar(query.reviewSource, "reviewSource");
  if (
    reviewSource !== undefined &&
    !["all", "bank", "mock"].includes(reviewSource)
  )
    throw new HttpError(400, "错题来源无效");
  options.reviewSource = reviewSource as QuestionFilters["reviewSource"];
  if (
    options.examId !== undefined &&
    options.examId !== "" &&
    !/^[a-zA-Z0-9_-]{8,128}$/.test(options.examId)
  )
    throw new HttpError(400, "模考记录编号无效");
  if (options.type && !QUESTION_TYPES.has(options.type))
    throw new HttpError(400, "题型无效");
  if (
    options.paperId &&
    !isPastId(options.paperId) &&
    !/^paper-[a-f0-9]{24}$/.test(options.paperId)
  )
    throw new HttpError(400, "套卷编号无效");
  if (options.filter && !FILTERS.has(options.filter))
    throw new HttpError(400, "筛选条件无效");
  const collection = scalar(query.collection, "collection");
  if (
    collection !== undefined &&
    !COLLECTIONS.includes(collection as Collection)
  )
    throw new HttpError(400, "收藏与笔记范围无效");
  options.collection = collection as Collection | undefined;
  const sort = scalar(query.sort, "sort");
  if (sort !== undefined && !REVIEW_SORTS.includes(sort as ReviewSort))
    throw new HttpError(400, "排序方式无效");
  options.sort = sort as ReviewSort | undefined;
  const attemptStatus = scalar(query.attemptStatus, "attemptStatus");
  if (
    attemptStatus !== undefined &&
    !ATTEMPT_STATUSES.includes(attemptStatus as AttemptStatus)
  )
    throw new HttpError(
      400,
      "attemptStatus 必须为 all、unattempted 或 attempted",
    );
  options.attemptStatus = (attemptStatus ?? "all") as AttemptStatus;
  const verifiedOnly = scalar(query.verifiedOnly, "verifiedOnly");
  if (verifiedOnly !== undefined && !["true", "false"].includes(verifiedOnly))
    throw new HttpError(400, "verifiedOnly 必须为 true 或 false");
  options.verifiedOnly = verifiedOnly === "true";
  const random = scalar(query.random, "random");
  if (random !== undefined && !["true", "false"].includes(random))
    throw new HttpError(400, "random 必须为 true 或 false");
  options.random = random === "true";
  if ((options.q?.length ?? 0) > 500) throw new HttpError(400, "搜索文字过长");
  return options;
}
