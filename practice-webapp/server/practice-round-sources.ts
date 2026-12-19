import type { Repository } from "./repository.ts";
import { transaction } from "./db.ts";
import { parseQuestionFilters } from "./question-filters.ts";
import { collectionLabels } from "../shared/collections.ts";
import { HttpError } from "./errors.ts";
import {
  correctionFilterLabels,
  isCorrectionFilter,
} from "../shared/wrong-review.ts";

export interface PracticeRoundPlan {
  ids: string[];
  parameters: Record<string, string>;
  title: string;
  scopeLabels: string[];
}
export interface PracticeRoundSource {
  name: string;
  create(
    repo: Repository,
    parameters: Record<string, string>,
  ): PracticeRoundPlan;
}
const typeNames: Record<string, string> = {
  single: "单选题",
  multiple: "多选题",
  "true-false": "判断题",
  short: "简答题",
};
const collectionNames: Record<string, string> = {
  ...correctionFilterLabels,
  favorites: "收藏",
  correct: "从未答错",
  ungraded: "待判分",
  "answer-provisional": "答案待验证",
};

function examLabel(repo: Repository, id: string): string | undefined {
  const row = repo.db.prepare(`
    SELECT json_extract(body,'$.paperId') AS paper_id, json_extract(body,'$.title') AS title
      FROM simulation_sessions WHERE id=? AND json_extract(body,'$.status')='submitted'
    UNION ALL
    SELECT json_extract(body,'$.paperId'), json_extract(body,'$.title')
      FROM mock_exams WHERE id=? AND deleted=0
    LIMIT 1
  `).get(id, id);
  if (!row) return undefined;
  const linked = typeof row.paper_id === "string" ? repo.simulationTitle?.(row.paper_id) : undefined;
  return linked ?? (typeof row.title === "string" ? row.title : undefined);
}

// Resolve the leading [review source?, exam?, bank, subject, paper?] labels by
// stable ID so history follows the catalog without rewriting saved rounds.
export function roundScopeLabels(
  repo: Repository,
  source: string,
  p: Record<string, string>,
  labels: string[],
): string[] {
  if (source !== "filtered" && source !== "correction") return labels;
  let offset = p.reviewSource === "mock" || p.reviewSource === "bank" ? 1 : 0;
  if (p.exam && offset < labels.length) {
    labels[offset] = examLabel(repo, p.exam) ?? labels[offset];
    offset++;
  }
  if (p.paper && offset + 2 < labels.length) {
    const paper = repo.paper(p.paper);
    if (paper && !paper.subjectId) labels[offset + 2] = paper.name;
  }
  return labels;
}

/** Register another source (e.g. a mock exam) without changing persistence or resumption. */
function createFilteredRoundPlan(
  repo: Repository,
  parameters: Record<string, string>,
): PracticeRoundPlan {
  const allowed = [
    "bank",
    "subject",
    "chapter",
    "paper",
    "type",
    "q",
    "filter",
    "practiceOnly",
    "reviewSource",
    "exam",
    "collection",
    "sort",
    "mode",
    "random",
    "attemptStatus",
    "verifiedOnly",
    "id",
  ];
  if (Object.keys(parameters).some((key) => !allowed.includes(key)))
    throw new HttpError(400, "练习范围包含未知字段");
  if (parameters.mode && parameters.mode !== "coverage")
    throw new HttpError(400, "练习模式无效");
  const coverage = parameters.mode === "coverage";
  const p: Record<string, string> = coverage
    ? { mode: "coverage", attemptStatus: "unattempted" }
    : { ...parameters };
  const filter =
    p.filter === "unattempted" && !p.collection ? "all" : p.filter || "all";
  const options = parseQuestionFilters({
    bankId: p.bank,
    subjectId: p.subject,
    chapterId: p.chapter,
    paperId: p.paper,
    type: p.type,
    q: p.q,
    filter,
    practiceOnly: p.practiceOnly,
    reviewSource: p.reviewSource,
    examId: p.exam,
    collection: p.collection,
    sort: p.sort,
    attemptStatus:
      p.attemptStatus || (p.filter === "unattempted" ? "unattempted" : "all"),
    random: p.random,
    verifiedOnly: p.verifiedOnly,
  });
  let ids = repo.queue(options).ids;
  if (p.id) {
    p.id = repo.canonicalId(p.id);
    if (ids.includes(p.id)) ids = [p.id, ...ids.filter((id) => id !== p.id)];
  }
  const catalog = repo.contentCatalog(
    !!options.collection || isCorrectionFilter(filter),
  );
  const paper = p.paper ? repo.paper(p.paper) : undefined;
  const bank = catalog.banks.find((item) => item.id === (p.bank ?? paper?.bankId));
  const subject = (bank?.subjects ?? catalog.subjects).find(
    (item) => item.id === (p.subject ?? paper?.subjectId),
  );
  const scopeLabels = [
    ...(p.reviewSource === "mock"
      ? ["模考错题"]
      : p.reviewSource === "bank"
        ? ["题库错题"]
        : []),
    ...(p.exam ? [examLabel(repo, p.exam) ?? "指定模考"] : []),
    bank?.name ?? paper?.bank ?? "全部题库",
    subject?.name || paper?.subject || "全部科目",
    ...(p.paper ? [paper?.name ?? "指定套卷"] : []),
    ...(p.chapter
      ? [
          subject?.chapters.find((item) => item.id === p.chapter)?.name ||
            "不分章节",
        ]
      : []),
    ...(p.type ? [typeNames[p.type]] : []),
    ...(options.collection ? [collectionLabels[options.collection]] : []),
    ...(options.sort === "review" ? ["复习优先"] : []),
    ...(collectionNames[filter] ? [collectionNames[filter]] : []),
    ...(options.attemptStatus !== "all"
      ? [options.attemptStatus === "unattempted" ? "未作答" : "已作答"]
      : []),
    ...(options.verifiedOnly ? ["仅答案已验证"] : []),
    ...(p.q ? [`搜索：${p.q}`] : []),
  ];
  return {
    ids,
    parameters: p,
    scopeLabels,
    title: coverage
      ? "刷完题库"
      : options.collection
        ? `${{ saved: "收藏和笔记", favorites: "收藏", notes: "笔记", both: "收藏且有笔记" }[options.collection]}${options.random ? "随机" : ""}复习`
        : isCorrectionFilter(filter)
          ? "错题订正"
          : options.random
            ? "随机练习"
            : filter === "favorites"
              ? "收藏练习"
              : "顺序练习",
  };
}

export const filteredRoundSource: PracticeRoundSource = {
  name: "filtered",
  create: createFilteredRoundPlan,
};

/** Correction is its own round intent; local attempt counts do not define its scope. */
export const correctionRoundSource: PracticeRoundSource = {
  name: "correction",
  create(repo, parameters) {
    const allowed = new Set([
      "bank",
      "subject",
      "chapter",
      "paper",
      "type",
      "q",
      "practiceOnly",
      "reviewSource",
      "exam",
      "filter",
      "random",
      "verifiedOnly",
      "attemptStatus",
      "id",
    ]);
    if (Object.keys(parameters).some((key) => !allowed.has(key)))
      throw new HttpError(400, "订正范围包含未知字段");
    if (
      parameters.attemptStatus !== undefined &&
      parameters.attemptStatus !== "all"
    )
      throw new HttpError(400, "订正范围不按作答次数筛选");
    const filter = parameters.filter ?? "wrong";
    if (!isCorrectionFilter(filter)) throw new HttpError(400, "订正状态无效");
    return createFilteredRoundPlan(repo, {
      ...parameters,
      filter,
      attemptStatus: "all",
    });
  },
};

/** Older rounds saved the parent filter placeholders even when a paper fixed their scope. */
export function repairPaperRoundLabels(repo: Repository): void {
  const rows = repo.db.prepare(`
    SELECT id, json_extract(parameters, '$.paper') AS paper_id, scope_labels FROM practice_rounds
    WHERE source IN ('filtered','correction') AND json_extract(parameters, '$.paper') IS NOT NULL
      AND (scope_labels LIKE '%"全部科目"%' OR scope_labels LIKE '%"全部题库"%')
  `).all();
  const changes = rows.flatMap(row => {
    const paper = repo.paper(String(row.paper_id));
    if (!paper) return [];
    const labels: string[] = JSON.parse(String(row.scope_labels));
    // Source and exam labels may precede [bank, subject, paper]. Keep those and all suffixes.
    const index = labels.findIndex((label, i) => i >= 2 && label === paper.name &&
      (labels[i - 2] === "全部题库" || labels[i - 1] === "全部科目"));
    if (index < 0) return [];
    if (labels[index - 2] === "全部题库") labels[index - 2] = paper.bank;
    if (paper.subject && labels[index - 1] === "全部科目") labels[index - 1] = paper.subject;
    return [{ id: row.id, previous: row.scope_labels, labels }];
  });
  if (!changes.length) return;
  transaction(repo.db, () => {
    const update = repo.db.prepare("UPDATE practice_rounds SET scope_labels=? WHERE id=? AND scope_labels=?");
    for (const change of changes) update.run(JSON.stringify(change.labels), change.id, change.previous);
  });
}

/** Application composition point; the round runtime has no default selection policy. */
export const practiceRoundSources = [
  filteredRoundSource,
  correctionRoundSource,
];
