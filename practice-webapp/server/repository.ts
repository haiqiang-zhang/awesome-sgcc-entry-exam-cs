import {
  isCorrectionFilter,
  type WrongReviewOverview,
} from "../shared/wrong-review.ts";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { DatabaseSync } from "node:sqlite";
import type {
  Attempt,
  Catalog,
  CodexJob,
  Question,
  QuestionDetail,
  QuestionList,
  QuestionListItem,
  QuestionNeighbors,
  QuestionSummaryList,
  QuestionState,
  QuestionPaper,
  QuestionPaperProgress,
  QuestionScopeStats,
  Settings,
  Stats,
} from "../shared/types.ts";
import { HttpError } from "./errors.ts";
import {
  bankClassifications,
  editionClassification,
  sourceInPaper,
  type QuestionClassification,
} from "../shared/question-sources.ts";
import { PAST_BANK, pastExamLabels } from "../shared/past-exams.ts";
import { indexQuestionPapers, type IndexedPaper } from "./question-papers.ts";
import {
  belongsToBank,
  belongsToPractice,
  isSimulationBank,
  normalizeQuestionBanks,
  primaryBank,
} from "../shared/question-banks.ts";
import { transaction } from "./db.ts";
import { ReadVersions } from "./read-version.ts";
import { recitationPreferences } from "./recitation-preferences.ts";
import { correctlyAnsweredIdsSql, recitedIdsSql } from "./recitation-progress.ts";
import { validateRecommendationPreferences } from "./recommendation-preferences.ts";
import {
  matchesTarget,
  inRecitationScope,
  targetKey,
  type RecommendationPreferences,
  type RecommendationChannel,
  type RecommendationResult,
  type RecommendationState,
} from "../shared/recommendations.ts";
import { recommendPractice } from "./recommendations.ts";
import { correctionEvidence } from "../shared/correction-analysis.ts";
import { hasVerifiedAnswer, mergedSelection, questionScoreWeight, type AttemptStatus } from "../shared/practice.ts";
import {
  appliedQuestionIdEntries,
  questionIdReferenceRewriter,
  rekeyQuestion,
} from "./id-migration.ts";
import {
  ANSWER_STATUSES,
  isGradeableAnswerStatus,
  UNCHAPTERED,
} from "../shared/types.ts";

import {
  compareStatesForReview,
  inCollection,
  reviewState,
  type Collection,
  type CollectionOverview,
  type ReviewSort,
} from "../shared/collections.ts";

type Row = Record<string, any>;
const learningFilters = new Set([
  "wrong",
  "all-wrong",
  "correct",
  "ungraded",
  "corrected",
  "correction-failed",
  "favorites",
  "unattempted",
]);
// Parsed bank content is shared between read paths; learning state never lives here.
const freezeContent = <T>(value: T): T => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeContent(child);
    Object.freeze(value);
  }
  return value;
};
const bool = (value: unknown): boolean | null =>
  value == null ? null : Boolean(value);
export const emptyState = (id: string): QuestionState => ({
  questionId: id,
  learningStatus: "unattempted",
  favorite: false,
  attempts: 0,
  firstAnswer: null,
  firstCorrect: null,
  lastCorrect: null,
  wrong: false,
  corrected: false,
  note: "",
  lastAttemptAt: null,
  reviewSources: [],
  mockExamIds: [],
});
// Combine real attempts (including old revisions) with external error evidence.
// Exam dates have no time-of-day: only a later local date, or a real answer after
// the error was linked, can establish correction. Reads never rewrite history.
const stateQuery = (singleQuestion: boolean) => `WITH online AS MATERIALIZED (
  SELECT m.question_id, w.run_id, w.paper_id, w.title, w.subject, w.number, w.submitted_at
  FROM simulation_wrong_items w JOIN simulation_question_map m USING(paper_id,source_id)
  WHERE NOT EXISTS (SELECT 1 FROM external_error_links e WHERE e.exam_id=w.run_id AND e.question_id=m.question_id)
  ${singleQuestion ? "AND m.question_id=$questionId" : ""}
), exam_answers AS MATERIALIZED (
  SELECT COALESCE(m.question_id,a.snapshot_id) AS question_id, a.correct, a.submitted_at,
    row_number() OVER (PARTITION BY COALESCE(m.question_id,a.snapshot_id) ORDER BY a.submitted_at DESC, a.run_id DESC, a.number) AS position
  FROM simulation_answered_items a LEFT JOIN simulation_question_map m USING(paper_id,source_id)
  WHERE COALESCE(m.question_id,a.snapshot_id) ${singleQuestion ? "=$questionId" : "IS NOT NULL"}
), state_ids AS (
  ${singleQuestion ? "SELECT $questionId AS question_id" :
    "SELECT question_id FROM question_state UNION SELECT question_id FROM external_error_links UNION SELECT question_id FROM online UNION SELECT question_id FROM exam_answers"}
), evidence AS (
  SELECT ids.question_id, COALESCE(s.favorite,0) AS favorite, COALESCE(s.attempts,0) AS attempts,
    ex.correct AS exam_correct, ex.submitted_at AS exam_submitted_at,
    s.first_answer,s.first_correct,s.last_correct,COALESCE(s.note,'') AS note,s.last_attempt_at,
    EXISTS (SELECT 1 FROM attempts a WHERE a.question_id=ids.question_id AND a.correct=0) AS bank_error,
    (SELECT MAX(submitted_at) FROM online o WHERE o.question_id=ids.question_id) AS online_time,
    (SELECT json_group_array(json_object('runId',run_id,'paperId',paper_id,'title',title,'number',number,'subject',subject,'submittedAt',submitted_at) ORDER BY submitted_at DESC,number) FROM online o WHERE o.question_id=ids.question_id) AS online_sources,
    (SELECT MAX(exam_date) FROM external_error_links e WHERE e.question_id=ids.question_id) AS mock_date,
    (SELECT MAX(linked_at) FROM external_error_links e WHERE e.question_id=ids.question_id) AS mock_linked_at,
    (SELECT json_group_array(DISTINCT exam_id) FROM external_error_links e WHERE e.question_id=ids.question_id) AS mock_exam_ids,
    (SELECT correct FROM attempts a WHERE a.question_id=ids.question_id AND correct IS NOT NULL ORDER BY id DESC LIMIT 1) AS last_graded,
    (SELECT created_at FROM attempts a WHERE a.question_id=ids.question_id AND correct IS NOT NULL ORDER BY id DESC LIMIT 1) AS last_graded_at
  FROM state_ids ids LEFT JOIN question_state s ON s.question_id=ids.question_id
  LEFT JOIN exam_answers ex ON ex.question_id=ids.question_id AND ex.position=1
), resolved AS (
  SELECT *, (bank_error OR mock_date IS NOT NULL OR online_time IS NOT NULL) AS ever_wrong,
    CASE WHEN last_graded=1 AND (online_time IS NULL OR julianday(last_graded_at)>=julianday(online_time/1000.0,'unixepoch')) AND (mock_date IS NULL OR date(last_graded_at,'+8 hours')>mock_date
      OR julianday(last_graded_at)>=julianday(mock_linked_at)) THEN 1 ELSE 0 END AS resolved_error
  FROM evidence
)
SELECT *,
  CASE WHEN ever_wrong THEN 'wrong' WHEN last_graded IS NOT NULL THEN 'correct'
    WHEN attempts>0 THEN 'ungraded' ELSE 'unattempted' END AS learning_status,
  (ever_wrong AND NOT resolved_error) AS derived_wrong,
  (ever_wrong AND resolved_error) AS derived_corrected FROM resolved`;
const stateSelect = stateQuery(false);
const singleStateSelect = stateQuery(true);
type SimulationTitle = (paperId: string) => string | undefined;
const fromState = (row: Row, titleFor?: SimulationTitle): QuestionState => {
  type Source = NonNullable<QuestionState["simulationSources"]>[number];
  const sources: (Source & { paperId: string })[] = JSON.parse(row.online_sources || "[]");
  const online = sources.map(({ paperId, ...source }) => ({
    ...source,
    title: titleFor?.(paperId) ?? source.title,
  }));
  return {
    questionId: row.question_id,
    learningStatus: row.learning_status,
    ...(row.exam_submitted_at != null
      ? {
          simulationAnswer: {
            correct: bool(row.exam_correct),
            submittedAt: row.exam_submitted_at,
          },
        }
      : {}),
    favorite: !!row.favorite,
    attempts: row.attempts,
    firstAnswer: row.first_answer == null ? null : JSON.parse(row.first_answer),
    firstCorrect: bool(row.first_correct),
    lastCorrect: bool(row.last_correct),
    wrong: !!row.derived_wrong,
    corrected: !!row.derived_corrected,
    reviewSources: [
      ...(row.bank_error ? ["bank" as const] : []),
      ...(row.mock_date || online.length ? ["mock" as const] : []),
    ],
    mockExamIds: [
      ...new Set<string>([
        ...JSON.parse(row.mock_exam_ids ?? "[]"),
        ...online.map((s) => s.runId),
      ]),
    ],
    ...(online.length ? { simulationSources: online } : {}),
    note: row.note,
    lastAttemptAt: row.last_attempt_at,
  };
};
const fromAttempt = (row: Row): Attempt => ({
  id: row.id,
  questionId: row.question_id,
  selected: JSON.parse(row.selected),
  correct: bool(row.correct),
  mode: row.mode,
  createdAt: row.created_at,
  durationMs: row.duration_ms,
  questionRevision: row.question_revision,
  ...(row.grading_revision ? { gradingRevision: row.grading_revision } : {}),
  answerSnapshot: JSON.parse(row.answer_snapshot),
});
export interface ListOptions {
  bankId?: string;
  subjectId?: string;
  paperId?: string;
  chapterId?: string;
  type?: string;
  filter?: string;
  practiceOnly?: boolean;
  reviewSource?: "all" | "bank" | "mock";
  examId?: string;
  collection?: Collection;
  sort?: ReviewSort;
  attemptStatus?: AttemptStatus;
  verifiedOnly?: boolean;
  q?: string;
  page: number;
  pageSize: number;
  random?: boolean;
}
export type QuestionFilters = Omit<ListOptions, "page" | "pageSize">;
function includesExamQuestions(scope: QuestionFilters): boolean {
  return (
    !scope.practiceOnly &&
    !!(
      scope.collection ||
      scope.filter === "favorites" ||
      scope.examId ||
      (scope.reviewSource && scope.reviewSource !== "all") ||
      isCorrectionFilter(scope.filter)
    )
  );
}
function practiceMemberships(q: Question): Question {
  if (!q.banks.some((bank) => isSimulationBank(bank.id))) return q;
  return { ...q, banks: q.banks.filter((bank) => !isSimulationBank(bank.id)) };
}
function classificationInScope(
  q: Question,
  options: QuestionFilters,
  paper?: QuestionPaper,
): QuestionClassification | undefined {
  const classes = paper
    ? [editionClassification(q, paper.subjectId
      ? { id: paper.subjectId, name: paper.subject }
      : sourceInPaper(q, paper)?.paperSubject)]
    : bankClassifications(q, options.bankId);
  return classes.find(
    (c) =>
      (!options.subjectId || c.subjectId === options.subjectId) &&
      (!options.chapterId ||
        options.chapterId === (c.chapterId ?? UNCHAPTERED)),
  );
}
type Candidates = {
  questions: Question[];
  states?: Map<string, QuestionState>;
};
const MAX_SCOPE_CACHE_ENTRIES = 48;
const MAX_SCOPE_REFERENCES = 100_000;
export interface AttemptInput {
  selected: string[];
  mode: "practice" | "correction";
  durationMs: number;
  requestId: string;
  questionRevision?: string;
}
const shanghaiDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function dateInShanghai(date = new Date()): string {
  return shanghaiDateFormatter.format(date);
}

export class Repository {
  private readonly versions: ReadVersions;
  private contentCache?: {
    version: string;
    questions: Question[];
    catalog?: Catalog;
    registryCatalog?: Catalog;
    indexes?: Map<string, Map<string, Question[]>>;
    papers?: Map<string, IndexedPaper>;
  };
  private readonly scopeCache = new Map<string, Candidates>();
  private scopeReferences = 0;
  private scopeVersions?: { content: string; learning: string };
  private learningCache?: {
    version: string;
    states?: Map<string, QuestionState>;
    practiceStates?: Map<string, QuestionState>;
    failedCorrectionIds?: Set<string>;
  };
  private readonly filteredCatalogCache = new Map<string, Catalog>();
  private readonly migratedIds;
  private readonly migratedRevisions;
  private readonly rewriteQuestionIdReferences;
  simulationTitle?: SimulationTitle;
  constructor(public readonly db: DatabaseSync) {
    this.versions = new ReadVersions(db);
    const entries = appliedQuestionIdEntries(db);
    this.migratedIds = new Map(entries.map((entry) => [entry.oldId, entry]));
    this.migratedRevisions = new Map<string, (typeof entries)[number]>();
    for (const entry of entries) {
      for (const id of [entry.oldId, entry.newId]) {
        const previous = this.migratedRevisions.get(id);
        this.migratedRevisions.set(id, {
          ...entry,
          revisions: { ...previous?.revisions, ...entry.revisions },
        });
      }
    }
    this.rewriteQuestionIdReferences = questionIdReferenceRewriter(entries);
    db.prepare(
      "UPDATE codex_jobs SET status='failed', error='服务已重启，请重新发起请求' WHERE status='running'",
    ).run();
  }
  canonicalId(id: string): string {
    return this.migratedIds.get(id)?.newId ?? id;
  }
  normalizeQuestionReferences(text: string): string {
    return this.rewriteQuestionIdReferences(text);
  }
  canonicalRevision(id: string, revision: string): string {
    return this.migratedRevisions.get(id)?.revisions[revision] ?? revision;
  }
  private equivalentRevisions(
    id: string,
    first: string,
    second: string,
  ): boolean {
    const snapshot = (revision: string) =>
      this.db
        .prepare(
          "SELECT body FROM question_revisions WHERE question_id=? AND revision=?",
        )
        .get(id, revision) as Row | undefined;
    const a = snapshot(first),
      b = snapshot(second);
    const gradingContent = (body: string) => {
      const q = JSON.parse(body);
      return {
        type: q.type,
        stem: q.stem,
        options: q.options,
        answer: q.answer,
        answerStatus: q.answerStatus,
        requiresSourceFigure: q.requiresSourceFigure,
      };
    };
    return (
      !!a &&
      !!b &&
      isDeepStrictEqual(gradingContent(a.body), gradingContent(b.body))
    );
  }
  importFile(path: string): number {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return this.importQuestions(
      Array.isArray(parsed) ? parsed : parsed.questions,
    );
  }
  importQuestions(questions: Question[]): number {
    if (!Array.isArray(questions))
      throw new Error("题库必须是 Question[] 或 {questions: Question[]}");
    const ids = new Set<string>();
    const normalized = questions.map((q) => {
      const entry = this.migratedIds.get(q?.id);
      const canonical = entry ? rekeyQuestion(q, entry) : q;
      return {
        ...normalizeQuestionBanks(canonical),
        chapterId: canonical?.chapterId ?? null,
        chapter: canonical?.chapter ?? null,
      };
    });
    for (const q of normalized) {
      const nonempty = (value: unknown): value is string =>
        typeof value === "string" && value.trim().length > 0;
      const validChapter =
        (q.chapterId === null && q.chapter === null) ||
        (nonempty(q.chapterId) &&
          q.chapterId !== UNCHAPTERED &&
          nonempty(q.chapter));
      if (
        !q?.id ||
        ids.has(q.id) ||
        !Array.isArray(q.banks) ||
        !q.banks.length ||
        q.banks.some((bank) => !nonempty(bank?.id) || !nonempty(bank?.name)) ||
        new Set(q.banks.map((bank) => bank.id)).size !== q.banks.length ||
        !q.subjectId ||
        !validChapter ||
        !Array.isArray(q.options) ||
        !Array.isArray(q.answer) ||
        (q.answerStatus !== undefined &&
          !ANSWER_STATUSES.includes(q.answerStatus)) ||
        !["single", "multiple", "true-false", "short"].includes(q.type) ||
        !["verified", "needs-review"].includes(q.quality)
      )
        throw new Error(`题库字段无效或 ID 重复：${q?.id}`);
      ids.add(q.id);
    }
    return transaction(this.db, () => {
      // Retire removed IDs without rewriting every unchanged question on restart.
      const retire = this.db.prepare("UPDATE questions SET active=0 WHERE id=?");
      for (const row of this.db.prepare("SELECT id FROM questions WHERE active=1").all()) {
        if (!ids.has(String(row.id))) retire.run(row.id);
      }
      const write = this.db.prepare(
        "INSERT INTO questions(id,body,revision,active) VALUES(?,?,?,1) ON CONFLICT(id) DO UPDATE SET body=excluded.body,revision=excluded.revision,active=1 WHERE active=0 OR revision<>excluded.revision",
      );
      const archive = this.db.prepare(
        "INSERT OR IGNORE INTO question_revisions(question_id,revision,body,imported_at) VALUES(?,?,?,?)",
      );
      this.db.exec("DELETE FROM simulation_question_map");
      const mapSource = this.db.prepare(
        "INSERT INTO simulation_question_map(paper_id,source_id,question_id) VALUES(?,?,?)",
      );
      for (const q of normalized) {
        const body = JSON.stringify(q);
        const revision = createHash("sha256")
          .update(body)
          .digest("hex")
          .slice(0, 16);
        write.run(q.id, body, revision);
        archive.run(q.id, revision, body, new Date().toISOString());
        const seen = new Set<string>();
        for (const source of [q.source, ...(q.sources ?? [])]) {
          if (!source?.simulationPaperId || !source.absoluteQuestionNumber)
            continue;
          const key = JSON.stringify([
            source.simulationPaperId,
            source.absoluteQuestionNumber,
          ]);
          if (!seen.has(key))
            mapSource.run(
              source.simulationPaperId,
              source.absoluteQuestionNumber,
              q.id,
            );
          seen.add(key);
        }
      }
      return questions.length;
    });
  }
  upsertQuestion(
    rawQuestion: Question,
    options: { regradeAttempts?: boolean } = {},
  ): { revision: string; regradedAttempts: number } {
    const id = this.canonicalId(rawQuestion.id);
    const normalized: Question = {
      ...normalizeQuestionBanks(rawQuestion),
      id,
      chapterId: rawQuestion.chapterId ?? null,
      chapter: rawQuestion.chapter ?? null,
    };
    const nonempty = (value: unknown): value is string =>
      typeof value === "string" && value.trim().length > 0;
    const validChapter =
      (normalized.chapterId === null && normalized.chapter === null) ||
      (nonempty(normalized.chapterId) &&
        normalized.chapterId !== UNCHAPTERED &&
        nonempty(normalized.chapter));
    if (
      !normalized.id ||
      !Array.isArray(normalized.banks) ||
      !normalized.banks.length ||
      normalized.banks.some(
        (bank) => !nonempty(bank?.id) || !nonempty(bank?.name),
      ) ||
      new Set(normalized.banks.map((bank) => bank.id)).size !==
        normalized.banks.length ||
      !normalized.subjectId ||
      !validChapter ||
      !Array.isArray(normalized.options) ||
      !Array.isArray(normalized.answer) ||
      (normalized.answerStatus !== undefined &&
        !ANSWER_STATUSES.includes(normalized.answerStatus)) ||
      !["single", "multiple", "true-false", "short"].includes(
        normalized.type,
      ) ||
      !["verified", "needs-review"].includes(normalized.quality)
    )
      throw new HttpError(400, `题库字段无效：${normalized.id}`);

    return transaction(this.db, () => {
      const existing = this.db
        .prepare("SELECT revision FROM questions WHERE id=? AND active=1")
        .get(id) as Row | undefined;
      if (!existing) throw new HttpError(404, "题目不存在");

      const body = JSON.stringify(normalized);
      const revision = createHash("sha256")
        .update(body)
        .digest("hex")
        .slice(0, 16);

      this.db
        .prepare("UPDATE questions SET body=?,revision=?,active=1 WHERE id=?")
        .run(body, revision, id);
      this.db
        .prepare(
          "INSERT OR IGNORE INTO question_revisions(question_id,revision,body,imported_at) VALUES(?,?,?,?)",
        )
        .run(id, revision, body, new Date().toISOString());

      this.db
        .prepare("DELETE FROM simulation_question_map WHERE question_id=?")
        .run(id);
      const mapSource = this.db.prepare(
        "INSERT INTO simulation_question_map(paper_id,source_id,question_id) VALUES(?,?,?)",
      );
      const seen = new Set<string>();
      for (const source of [normalized.source, ...(normalized.sources ?? [])]) {
        if (!source?.simulationPaperId || !source.absoluteQuestionNumber)
          continue;
        const key = JSON.stringify([
          source.simulationPaperId,
          source.absoluteQuestionNumber,
        ]);
        if (!seen.has(key))
          mapSource.run(
            source.simulationPaperId,
            source.absoluteQuestionNumber,
            id,
          );
        seen.add(key);
      }

      let regradedAttempts = 0;
      if (options.regradeAttempts) {
        const rows = this.db
          .prepare("SELECT * FROM attempts WHERE question_id=? ORDER BY id ASC")
          .all(id) as Row[];
        const updateAttempt = this.db.prepare(
          "UPDATE attempts SET correct=?,grading_revision=? WHERE id=?",
        );
        if (hasVerifiedAnswer(normalized)) {
          const expected = [...new Set(normalized.answer)].sort();
          const optionKeys = new Set(normalized.options.map((o) => o.key));
          const mergedKeys = new Set(
            (normalized.mergedOptions ?? []).map((o) => o.key),
          );
          const outcomes: (boolean | null)[] = [];
          for (const row of rows) {
            const selected: string[] = JSON.parse(String(row.selected));
            const validSelection =
              Array.isArray(selected) &&
              selected.length > 0 &&
              (normalized.type === "multiple" || selected.length === 1) &&
              new Set(selected).size === selected.length &&
              selected.every((k) => optionKeys.has(k) || mergedKeys.has(k));
            if (validSelection) {
              const mapped = mergedSelection(normalized, selected).sort();
              const nextCorrect = isDeepStrictEqual(mapped, expected);
              const prevCorrect =
                row.correct == null ? null : Boolean(row.correct);
              if (
                prevCorrect !== nextCorrect ||
                row.grading_revision !== revision
              ) {
                updateAttempt.run(Number(nextCorrect), revision, row.id);
                if (prevCorrect !== nextCorrect) regradedAttempts++;
              }
              outcomes.push(nextCorrect);
            } else {
              outcomes.push(row.correct == null ? null : Boolean(row.correct));
            }
          }
          if (rows.length > 0) {
            const currentState = this.state(id);
            let wrong = false;
            let corrected = false;
            for (const outcome of outcomes) {
              if (outcome === false) {
                wrong = true;
                corrected = false;
              } else if (outcome === true) {
                corrected = wrong || corrected;
                wrong = false;
              }
            }
            this.writeState({
              ...currentState,
              firstCorrect: outcomes[0] ?? null,
              lastCorrect: outcomes[outcomes.length - 1] ?? null,
              wrong,
              corrected,
            });
          }
        } else if (!isGradeableAnswerStatus(normalized.answerStatus)) {
          for (const row of rows) {
            if (row.correct != null || row.grading_revision !== revision) {
              updateAttempt.run(null, revision, row.id);
              if (row.correct != null) regradedAttempts++;
            }
          }
          if (rows.length > 0) {
            const currentState = this.state(id);
            this.writeState({
              ...currentState,
              firstCorrect: null,
              lastCorrect: null,
              wrong: false,
              corrected: false,
            });
          }
        }
      }

      return { revision, regradedAttempts };
    });
  }
  resetAttempts(rawId: string): {
    deletedAttempts: number;
    question: QuestionDetail;
  } {
    const id = this.canonicalId(rawId);
    return transaction(this.db, () => {
      this.question(id);
      const now = new Date().toISOString();
      const roundItems = this.db
        .prepare(
          `SELECT round_id, position FROM practice_round_items
           WHERE question_id=? AND (attempt_id IS NOT NULL OR phase='feedback' OR selected<>'[]')`,
        )
        .all(id) as Row[];
      if (roundItems.length > 0) {
        const clearItem = this.db.prepare(
          `UPDATE practice_round_items
           SET attempt_id=NULL, selected='[]', question_revision=NULL, request_id=?, elapsed_ms=0, phase='answer'
           WHERE round_id=? AND position=?`,
        );
        const affectedRounds = new Set<string>();
        for (const item of roundItems) {
          clearItem.run(randomUUID(), item.round_id, item.position);
          affectedRounds.add(String(item.round_id));
        }
        const updateRound = this.db.prepare(
          `UPDATE practice_rounds
           SET version=version+1, updated_at=?,
               status=CASE WHEN EXISTS(
                 SELECT 1 FROM practice_round_items i JOIN questions q ON q.id=i.question_id
                 WHERE round_id=? AND q.active=1 AND (
                   CASE WHEN practice_rounds.activity='recitation'
                     THEN reviewed_at IS NULL
                     ELSE attempt_id IS NULL OR phase='answer'
                   END
                 )
               ) THEN 'active' ELSE 'completed' END
           WHERE id=?`,
        );
        for (const roundId of affectedRounds) {
          updateRound.run(now, roundId, roundId);
        }
      }

      const deletedAttempts = Number(
        this.db.prepare("DELETE FROM attempts WHERE question_id=?").run(id)
          .changes,
      );

      const stateRow = this.db
        .prepare("SELECT favorite, note FROM question_state WHERE question_id=?")
        .get(id) as Row | undefined;
      if (stateRow) {
        const favorite = Boolean(stateRow.favorite);
        const note = String(stateRow.note ?? "");
        if (!favorite && !note) {
          this.db
            .prepare("DELETE FROM question_state WHERE question_id=?")
            .run(id);
        } else {
          this.writeState({
            ...emptyState(id),
            favorite,
            note,
          });
        }
      }

      return { deletedAttempts, question: this.detail(id) };
    });
  }
  question(id: string): Question {
    id = this.canonicalId(id);
    const row = this.db
      .prepare("SELECT body FROM questions WHERE id=? AND active=1")
      .get(id);
    if (!row) throw new HttpError(404, "题目不存在");
    return normalizeQuestionBanks<Question>(JSON.parse(row.body as string));
  }
  revision(
    id: string,
    revision: string,
  ): { question: Question; revision: string; importedAt: string } {
    revision = this.canonicalRevision(id, revision);
    id = this.canonicalId(id);
    const row = this.db
      .prepare(
        "SELECT * FROM question_revisions WHERE question_id=? AND revision=?",
      )
      .get(id, revision) as Row | undefined;
    if (!row) throw new HttpError(404, "题目修订版本不存在");
    return {
      question: normalizeQuestionBanks<Question>(JSON.parse(row.body)),
      revision: row.revision,
      importedAt: row.imported_at,
    };
  }
  state(id: string): QuestionState {
    id = this.canonicalId(id);
    const row = this.db.prepare(singleStateSelect).get({ $questionId: id });
    return row ? fromState(row, this.simulationTitle) : emptyState(id);
  }
  detail(id: string): QuestionDetail {
    id = this.canonicalId(id);
    const q = this.question(id);
    const titles: Record<string, string> = {};
    for (const source of [q.source, ...(q.sources ?? [])]) {
      const paperId = source.simulationPaperId;
      if (!paperId || Object.hasOwn(titles, paperId)) continue;
      const title = this.simulationTitle?.(paperId);
      if (title) titles[paperId] = title;
    }
    return {
      ...q,
      ...(Object.keys(titles).length ? { simulationTitles: titles } : {}),
      revision: this.db
        .prepare("SELECT revision FROM questions WHERE id=?")
        .get(id)!.revision as string,
      state: this.state(id),
      history: (
        this.db
          .prepare(
            "SELECT * FROM attempts WHERE question_id=? ORDER BY id DESC",
          )
          .all(id) as Row[]
      ).map(fromAttempt),
    };
  }
  activeQuestionCount(): number {
    return Number(
      this.db
        .prepare("SELECT count(*) AS count FROM questions WHERE active=1")
        .get()!.count,
    );
  }
  readVersions() {
    return this.versions.read();
  }
  /** Fresh array, immutable shared question values. State is read separately. */
  all(): Question[] {
    // Never publish an uncommitted read into a cross-request cache. In particular,
    // a rolled-back TEMP generation can later be reused by a different write.
    if (this.db.isTransaction) return this.readActiveQuestions();
    const version = this.readVersions().content;
    if (this.contentCache?.version !== version) {
      this.contentCache = { version, questions: this.readActiveQuestions() };
    }
    return this.contentCache!.questions.slice();
  }
  practiceQuestions(): Question[] {
    return this.all().filter(belongsToPractice).map(practiceMemberships);
  }
  private readActiveQuestions(): Question[] {
    return (
      this.db
        .prepare("SELECT body FROM questions WHERE active=1 ORDER BY rowid")
        .all() as Row[]
    ).map((row) =>
      freezeContent(normalizeQuestionBanks<Question>(JSON.parse(row.body))),
    );
  }
  stateMap(ids?: string[]): Map<string, QuestionState> {
    if (ids?.length === 0) return new Map();
    const statement = ids
      ? `${stateSelect} WHERE question_id IN (${ids.map(() => "?").join(",")})`
      : stateSelect;
    // Resolve a paper only once per read, even for a long list of mistakes.
    const titles = new Map<string, string | undefined>();
    const titleFor = (id: string) => {
      if (!titles.has(id)) titles.set(id, this.simulationTitle?.(id));
      return titles.get(id);
    };
    return new Map(
      (this.db.prepare(statement).all(...(ids ?? [])) as Row[]).map((row) => [
        row.question_id,
        fromState(row, titleFor),
      ]),
    );
  }
  /** Project the local answer history independently of later exam mistakes. */
  practiceStateMap(): Map<string, QuestionState> {
    const rows = this.db
      .prepare(
        `WITH practice AS (
      SELECT question_id,
        MAX(CASE WHEN correct=0 THEN id END) AS last_wrong,
        MAX(CASE WHEN correct IS NOT NULL THEN id END) AS last_graded
      FROM attempts GROUP BY question_id
    )
    SELECT s.*, last_wrong IS NOT NULL AS bank_error,
      last_wrong=last_graded AS derived_wrong, last_wrong<last_graded AS derived_corrected,
      CASE WHEN last_wrong IS NOT NULL THEN 'wrong' WHEN last_graded IS NOT NULL THEN 'correct'
        WHEN s.attempts>0 THEN 'ungraded' ELSE 'unattempted' END AS learning_status
    FROM question_state s LEFT JOIN practice USING(question_id)`,
      )
      .all() as Row[];
    return new Map(rows.map((row) => [row.question_id, fromState(row)]));
  }
  private needsLearningState(options: QuestionFilters): boolean {
    return !!(
      options.collection ||
      options.examId ||
      (options.reviewSource && options.reviewSource !== "all") ||
      learningFilters.has(options.filter ?? "") ||
      (options.attemptStatus && options.attemptStatus !== "all") ||
      (options.sort && options.sort !== "source")
    );
  }
  /** Only requested by the correction-failed scope; do not add history to list payloads. */
  private failedCorrectionIds(): Set<string> {
    if (!this.db.isTransaction && this.learningCache?.failedCorrectionIds)
      return this.learningCache.failedCorrectionIds;
    const ids = new Set(
      (
        this.db
          .prepare(
            `SELECT a.question_id FROM attempts a
          JOIN (
            SELECT question_id, MAX(id) AS id FROM attempts
            WHERE mode='correction' AND correct IS NOT NULL GROUP BY question_id
          ) latest_correction ON a.id=latest_correction.id
          WHERE a.correct=0`,
          )
          .all() as Row[]
      ).map((row) => String(row.question_id)),
    );
    if (!this.db.isTransaction && this.learningCache)
      this.learningCache.failedCorrectionIds = ids;
    return ids;
  }
  private scopeKey(options: QuestionFilters): string {
    const versions = this.readVersions();
    if (this.scopeVersions?.content !== versions.content) {
      this.scopeCache.clear();
      this.filteredCatalogCache.clear();
      this.scopeReferences = 0;
      this.learningCache = undefined;
    } else if (this.scopeVersions.learning !== versions.learning) {
      // A submitted answer changes learning filters, not the chapter's content
      // membership. Retain source-ordered content scopes across ordinary practice.
      for (const [key, value] of this.scopeCache) {
        if (!key.startsWith("learning:")) continue;
        this.scopeCache.delete(key);
        this.scopeReferences -= value.questions.length;
      }
      for (const key of this.filteredCatalogCache.keys())
        if (key.startsWith("learning:")) this.filteredCatalogCache.delete(key);
      this.learningCache = undefined;
    }
    this.scopeVersions = versions;
    return `${this.needsLearningState(options) ? "learning" : "content"}:${JSON.stringify(
      [
        options.bankId || "",
        options.subjectId || "",
        options.paperId || "",
        options.chapterId || "",
        options.type || "",
        options.filter || "all",
        options.reviewSource || "all",
        !!options.practiceOnly,
        options.examId || "",
        options.collection || "",
        options.attemptStatus || "all",
        !!options.verifiedOnly,
        this.canonicalId(options.q?.trim() ?? "").toLocaleLowerCase(),
        options.sort || "source",
      ],
    )}`;
  }
  private retainScope(key: string, value: Candidates): void {
    if (value.questions.length > MAX_SCOPE_REFERENCES) return;
    this.scopeCache.set(key, value);
    this.scopeReferences += value.questions.length;
    while (
      this.scopeCache.size > MAX_SCOPE_CACHE_ENTRIES ||
      this.scopeReferences > MAX_SCOPE_REFERENCES
    ) {
      const oldest = this.scopeCache.keys().next().value!;
      this.scopeReferences -= this.scopeCache.get(oldest)!.questions.length;
      this.scopeCache.delete(oldest);
    }
  }
  private scopedContent(options: QuestionFilters): Question[] {
    const all = this.all();
    // Preserve printed question order, including merged questions whose primary
    // edition has a different chapter, number or paper.
    if (options.paperId) {
      const entry = this.paperIndex().get(options.paperId);
      if (
        !entry ||
        (options.bankId && entry.paper.bankId !== options.bankId) ||
        (options.subjectId && entry.paper.subjectId && entry.paper.subjectId !== options.subjectId)
      )
        return [];
      return entry.questions;
    }
    if (this.db.isTransaction) return all;
    let indexes = this.contentCache!.indexes;
    if (!indexes) {
      indexes = new Map(
        ["bankId", "subjectId", "chapterId", "type"].map((key) => [
          key,
          new Map<string, Question[]>(),
        ]),
      );
      for (const q of all) {
        const subjects = new Set([q.subjectId]);
        const chapters = new Set([q.chapterId ?? UNCHAPTERED]);
        for (const source of [q.source, ...(q.sources ?? [])]) {
          if (source?.paperSubject && source.paperSubject.id !== q.subjectId) {
            subjects.add(source.paperSubject.id);
            chapters.add(UNCHAPTERED);
          }
        }
        for (const [key, values] of [
          ["bankId", q.banks.map((bank) => bank.id)],
          ["subjectId", subjects],
          ["chapterId", chapters],
          ["type", [q.type]],
        ] as const) {
          for (const value of values) {
            const index = indexes.get(key)!;
            const bucket = index.get(value);
            if (bucket) bucket.push(q);
            else index.set(value, [q]);
          }
        }
      }
      this.contentCache!.indexes = indexes;
    }
    // The smallest index bounds chapter/subject work. Every reference remains
    // shared immutable content, and the following matcher intersects other filters.
    let candidates = all;
    for (const key of ["bankId", "subjectId", "chapterId", "type"] as const) {
      if (!options[key]) continue;
      const indexed = indexes.get(key)!.get(options[key]!) ?? [];
      if (indexed.length < candidates.length) candidates = indexed;
    }
    return candidates;
  }
  catalog(options?: QuestionFilters): Catalog {
    if (options) {
      const scope = { ...options, sort: "source" as const, random: false };
      const cacheKey = this.db.isTransaction ? undefined : this.scopeKey(scope);
      const cached = cacheKey && this.filteredCatalogCache.get(cacheKey);
      if (cached) {
        this.filteredCatalogCache.delete(cacheKey);
        this.filteredCatalogCache.set(cacheKey, cached);
        return structuredClone(cached);
      }
      // The source hierarchy is immutable between imports. Clone its small shape
      // and count only matching references, retaining zero-count scopes.
      const result = this.contentCatalog(includesExamQuestions(scope));
      const filtered = !!(
        options.bankId ||
        options.subjectId ||
        options.paperId ||
        options.chapterId ||
        options.type ||
        options.verifiedOnly ||
        options.q?.trim() ||
        options.collection ||
        options.examId ||
        (options.reviewSource && options.reviewSource !== "all") ||
        (options.filter && options.filter !== "all") ||
        (options.attemptStatus && options.attemptStatus !== "all")
      );
      if (!filtered) return result;
      const { questions } = this.candidates(scope);
      const indexSubjects = (subjects: Catalog["subjects"]) =>
        new Map(
          subjects.map((subject) => {
            subject.count = 0;
            subject.unchapteredCount = 0;
            return [
              subject.id,
              {
                subject,
                chapters: new Map(
                  subject.chapters.map((chapter) => {
                    chapter.count = 0;
                    return [chapter.id, chapter];
                  }),
                ),
              },
            ];
          }),
        );
      const scopedPaper = scope.paperId
        ? this.paperIndex().get(scope.paperId)?.paper
        : undefined;
      const selectedBank = scope.bankId ?? scopedPaper?.bankId;
      // A foreign paper may introduce a subject that no question uses as its default.
      for (const subject of result.banks.find((b) => b.id === selectedBank)
        ?.subjects ?? []) {
        if (!result.subjects.some((s) => s.id === subject.id))
          result.subjects.push(structuredClone(subject));
      }
      const subjects = indexSubjects(result.subjects);
      const banks = new Map(
        result.banks.map((bank) => {
          bank.count = 0;
          return [bank.id, { bank, subjects: indexSubjects(bank.subjects) }];
        }),
      );
      const incrementSubject = (
        index: ReturnType<typeof indexSubjects>,
        q: QuestionClassification,
      ) => {
        const item = index.get(q.subjectId)!;
        item.subject.count++;
        if (q.chapterId === null) item.subject.unchapteredCount++;
        else item.chapters.get(q.chapterId)!.count++;
      };
      result.total = questions.length;
      result.needsReview = 0;
      for (const q of questions) {
        if (q.quality === "needs-review") result.needsReview++;
        const scopedClass = classificationInScope(q, scope, scopedPaper);
        if (scopedClass) incrementSubject(subjects, scopedClass);
        for (const membership of q.banks) {
          const item = banks.get(membership.id);
          if (!item) continue;
          item.bank.count++;
          for (const c of bankClassifications(q, membership.id))
            incrementSubject(item.subjects, c);
        }
      }
      if (cacheKey) {
        this.filteredCatalogCache.set(cacheKey, structuredClone(result));
        while (this.filteredCatalogCache.size > MAX_SCOPE_CACHE_ENTRIES)
          this.filteredCatalogCache.delete(
            this.filteredCatalogCache.keys().next().value!,
          );
      }
      return result;
    }
    return this.contentCatalog(false);
  }
  contentCatalog(includeExams: boolean): Catalog {
    const registry = this.all();
    const cacheKey = includeExams ? "registryCatalog" : "catalog";
    const cached = !this.db.isTransaction && this.contentCache?.[cacheKey];
    if (cached) return structuredClone(cached);
    const questions = includeExams
      ? registry
      : registry.filter(belongsToPractice);
    const subjects: Catalog["subjects"] = [];
    const banks: Catalog["banks"] = [];
    const addSubject = (
      collection: Catalog["subjects"],
      q: QuestionClassification,
    ) => {
      let subject = collection.find((s) => s.id === q.subjectId);
      if (!subject) {
        subject = {
          id: q.subjectId,
          name: q.subject,
          count: 0,
          chapters: [],
          unchapteredCount: 0,
        };
        collection.push(subject);
      }
      subject.count++;
      if (q.chapterId === null) {
        subject.unchapteredCount++;
        return;
      }
      let chapter = subject.chapters.find((c) => c.id === q.chapterId);
      if (!chapter) {
        chapter = { id: q.chapterId, name: q.chapter!, count: 0 };
        subject.chapters.push(chapter);
      }
      chapter.count++;
    };
    for (const q of questions) {
      addSubject(subjects, q);
      for (const membership of q.banks) {
        if (!includeExams && isSimulationBank(membership.id)) continue;
        let bank = banks.find((bank) => bank.id === membership.id);
        if (!bank) {
          bank = { ...membership, count: 0, subjects: [] };
          banks.push(bank);
        }
        bank.count++;
        for (const c of bankClassifications(q, membership.id))
          addSubject(bank.subjects, c);
      }
    }
    const result: Catalog = {
      banks: banks.sort(
        (a, b) => Number(b.id === PAST_BANK) - Number(a.id === PAST_BANK),
      ),
      subjects,
      total: questions.length,
      needsReview: questions.filter((q) => q.quality === "needs-review").length,
    };
    if (!this.db.isTransaction)
      this.contentCache![cacheKey] = structuredClone(result);
    return result;
  }
  /** Match immutable content references; never clone the entire bank for a page. */
  private candidates(options: QuestionFilters): Candidates {
    if (options.random) {
      const result = this.candidates({ ...options, random: false });
      const shuffled = result.questions.slice();
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
      }
      return { ...result, questions: shuffled };
    }
    const cacheKey = this.db.isTransaction ? undefined : this.scopeKey(options);
    const cached = cacheKey && this.scopeCache.get(cacheKey);
    if (cached) {
      this.scopeCache.delete(cacheKey);
      this.scopeCache.set(cacheKey, cached);
      return cached;
    }
    const needsState = this.needsLearningState(options);
    let states: Map<string, QuestionState> | undefined;
    if (needsState) {
      const practiceReview =
        options.practiceOnly && options.reviewSource === "bank";
      const readStates = () =>
        practiceReview ? this.practiceStateMap() : this.stateMap();
      if (this.db.isTransaction) states = readStates();
      else {
        const version = this.scopeVersions!.learning;
        if (this.learningCache?.version !== version)
          this.learningCache = { version };
        const key = practiceReview ? "practiceStates" : "states";
        states = this.learningCache[key] ??= readStates();
      }
    }
    const blank = emptyState("");
    const failedCorrections =
      options.filter === "correction-failed"
        ? this.failedCorrectionIds()
        : undefined;
    const stateOf = (q: Question) => states?.get(q.id) ?? blank;
    const query =
      options.q === undefined
        ? undefined
        : this.canonicalId(options.q.trim()).toLocaleLowerCase();
    const questions: Question[] = [];
    const includeExams = includesExamQuestions(options);
    const scopedPaper = options.paperId
      ? this.paperIndex().get(options.paperId)?.paper
      : undefined;
    for (const q of this.scopedContent(options)) {
      if (
        !includeExams &&
        (!belongsToPractice(q) ||
          (options.bankId && isSimulationBank(options.bankId)))
      )
        continue;
      if (
        (options.verifiedOnly && !hasVerifiedAnswer(q)) ||
        (options.bankId && !belongsToBank(q, options.bankId)) ||
        ((options.subjectId || options.chapterId) &&
          !classificationInScope(q, options, scopedPaper)) ||
        (options.type && q.type !== options.type)
      )
        continue;
      const state = stateOf(q);
      if (
        options.reviewSource &&
        options.reviewSource !== "all" &&
        !state.reviewSources?.includes(options.reviewSource)
      )
        continue;
      if (options.examId && !state.mockExamIds?.includes(options.examId))
        continue;
      if (options.collection && !inCollection(state, options.collection))
        continue;
      if (options.filter === "wrong" && !state.wrong) continue;
      if (
        options.filter === "correction-failed" &&
        (!state.wrong || !failedCorrections!.has(q.id))
      )
        continue;
      if (options.filter === "all-wrong" && state.learningStatus !== "wrong")
        continue;
      const outcome = options.collection
        ? reviewState(state)
        : state.learningStatus;
      if (options.filter === "correct" && outcome !== "correct") continue;
      if (options.filter === "ungraded" && outcome !== "ungraded") continue;
      if (options.filter === "corrected" && !state.corrected) continue;
      if (options.filter === "favorites" && !state.favorite) continue;
      if (
        options.filter === "unattempted" &&
        (options.collection ? outcome !== "unattempted" : state.attempts > 0)
      )
        continue;
      if (options.filter === "needs-review" && q.quality !== "needs-review")
        continue;
      if (options.filter === "answer-conflict" && q.answerStatus !== "conflict")
        continue;
      if (options.filter === "answer-missing" && q.answerStatus !== "missing")
        continue;
      if (
        options.filter === "answer-provisional" &&
        q.answerStatus !== "provisional"
      )
        continue;
      const attempted =
        state.attempts > 0 || !!(options.collection && state.simulationAnswer);
      if (options.attemptStatus === "unattempted" && attempted) continue;
      if (options.attemptStatus === "attempted" && !attempted) continue;
      if (
        query &&
        !`${q.id} ${q.stem} ${q.options.map((o) => o.text).join(" ")} ${options.collection ? state.note : ""}`
          .toLocaleLowerCase()
          .includes(query)
      )
        continue;
      questions.push(q);
    }
    if (options.sort && options.sort !== "source") {
      const compare = compareStatesForReview(options.sort);
      questions.sort((a, b) => compare(stateOf(a), stateOf(b)));
    }
    const result = { questions, states };
    if (cacheKey) this.retainScope(cacheKey, result);
    return result;
  }
  wrongReviewOverview(options: QuestionFilters): WrongReviewOverview {
    const { questions, states } = this.candidates({
      ...options,
      filter: "all-wrong",
      random: false,
      sort: "source",
    });
    let pending = 0,
      corrected = 0;
    for (const q of questions) {
      const state = states!.get(q.id)!;
      if (state.wrong) pending++;
      if (state.corrected) corrected++;
    }
    return { total: questions.length, pending, corrected };
  }
  private paperIndex(): Map<string, IndexedPaper> {
    const questions = this.all();
    if (this.db.isTransaction) return indexQuestionPapers(questions);
    return (this.contentCache!.papers ??= indexQuestionPapers(questions));
  }
  paper(id: string): Readonly<QuestionPaper> | undefined {
    return this.paperIndex().get(id)?.paper;
  }
  recitedQuestionIds(): Set<string> {
    return new Set(this.db.prepare(recitedIdsSql).all().map((row) => String(row.question_id)));
  }
  papers(
    options: Pick<QuestionFilters, "bankId" | "subjectId"> = {},
  ): QuestionPaperProgress[] {
    const entries = [...this.paperIndex().values()].filter(
      ({ paper }) =>
        (options.bankId ? paper.bankId === options.bankId : paper.bankId !== PAST_BANK) &&
        (!options.subjectId || !paper.subjectId || paper.subjectId === options.subjectId),
    );
    if (!entries.length) return [];
    const answeredIds = new Set(
      this.db
        .prepare("SELECT DISTINCT question_id FROM attempts")
        .all()
        .map((row) => String(row.question_id)),
    );
    const targets = this.recommendationPreferences().accumulation;
    const readIds = targets.length ? this.recitedQuestionIds() : undefined;
    return entries
      .flatMap(({ paper, questions }) => {
        if (options.subjectId && !paper.subjectId) {
          questions = questions.filter((q) => classificationInScope(q, options, paper));
          if (!questions.length) return [];
          paper = { ...paper, count: questions.length };
        }
        const attempted = questions.filter((q) => answeredIds.has(q.id)).length;
        if (readIds && questions.every((q) => inRecitationScope(q, targets, paper))) {
          return { ...paper, attempted, recited: questions.filter((q) => readIds.has(q.id)).length };
        }
        return { ...paper, attempted };
      })
      .sort(
        (a, b) =>
          a.bank.localeCompare(b.bank, "zh-CN") ||
          a.subject.localeCompare(b.subject, "zh-CN") ||
          a.number - b.number ||
          a.file.localeCompare(b.file),
      );
  }
  scopeStats(options: QuestionFilters): QuestionScopeStats {
    // Deliberately whitelist content scope: status, page, sorting, favorites,
    // correction state and verification toggles cannot bias the score.
    const { bankId, subjectId, paperId, chapterId, type, q } = options;
    const { questions } = this.candidates({
      bankId,
      subjectId,
      paperId,
      chapterId,
      type,
      q,
    });
    const byId = new Map(questions.map((question) => [question.id, question]));
    const result: QuestionScopeStats = {
      total: byId.size,
      attempted: 0,
      unattempted: byId.size,
      ungraded: 0,
      firstGraded: 0,
      firstCorrect: 0,
      firstWrong: 0,
      firstAccuracy: null,
    };
    if (!byId.size) return result;
    const rows = this.db
      .prepare(
        `
      WITH first_answers AS (
        SELECT question_id, MIN(CASE WHEN correct IS NOT NULL THEN id END) AS first_graded
        FROM attempts GROUP BY question_id
      )
      SELECT f.question_id, a.correct FROM first_answers f LEFT JOIN attempts a ON a.id=f.first_graded
    `,
      )
      .all() as Row[];
    const targets = this.recommendationPreferences().accumulation;
    const readingIds = new Set(questions.filter((q) => inRecitationScope(q, targets)).map((q) => q.id));
    const scope = (paperId && this.paperIndex().get(paperId)?.paper) || options;
    if (readingIds.size === byId.size && (scope.bankId || scope.subjectId) &&
        questions.every((question) => inRecitationScope(question, targets, scope))) {
      const readIds = this.recitedQuestionIds();
      result.recited = questions.filter((question) => readIds.has(question.id)).length;
    }
    if (readingIds.size) result.recitationPractice = {
      total: readingIds.size, gradedAttempts: 0, correct: 0, accuracy: null,
    };
    let readingEarned = 0, readingPossible = 0;
    let earnedPoints = 0;
    let possiblePoints = 0;
    for (const row of rows) {
      const q = byId.get(row.question_id);
      if (!q) continue;
      result.attempted++;
      if (row.correct === null) result.ungraded++;
      else {
        const w = questionScoreWeight(q.type);
        if (result.recitationPractice && readingIds.has(q.id)) {
          result.recitationPractice.gradedAttempts++;
          readingPossible += w;
          if (row.correct) {
            result.recitationPractice.correct++;
            readingEarned += w;
          }
          continue;
        }
        result.firstGraded++;
        possiblePoints += w;
        if (row.correct) {
          result.firstCorrect++;
          earnedPoints += w;
        } else {
          result.firstWrong++;
        }
      }
    }
    result.unattempted = result.total - result.attempted;
    if (result.recitationPractice && readingPossible) result.recitationPractice.accuracy = readingEarned / readingPossible;
    result.firstAccuracy = possiblePoints ? earnedPoints / possiblePoints : null;
    return result;
  }
  collectionOverview(options: QuestionFilters): CollectionOverview {
    const { questions, states } = this.candidates({
      ...options,
      collection: "saved",
      filter: "all",
      attemptStatus: "all",
      random: false,
      sort: "source",
    });
    const result: CollectionOverview = {
      collections: { saved: questions.length, favorites: 0, notes: 0, both: 0 },
      states: {
        wrong: 0,
        unattempted: 0,
        corrected: 0,
        correct: 0,
        ungraded: 0,
      },
      total: 0,
    };
    for (const q of questions) {
      const state = states!.get(q.id)!;
      if (inCollection(state, "favorites")) result.collections.favorites++;
      if (inCollection(state, "notes")) result.collections.notes++;
      if (inCollection(state, "both")) result.collections.both++;
      if (inCollection(state, options.collection ?? "saved")) {
        result.total++;
        result.states[reviewState(state)]++;
      }
    }
    return result;
  }
  queue(options: QuestionFilters): { ids: string[] } {
    return { ids: this.candidates(options).questions.map((q) => q.id) };
  }
  neighbors(id: string, options: QuestionFilters): QuestionNeighbors {
    if (options.random) throw new HttpError(400, "浏览题目不支持随机排序");
    id = this.canonicalId(id);
    // rowid is the list's source ordering, including ties in review sorts. Read
    // only this key rather than parsing a question body or its answer history.
    const sourcePosition = this.db.prepare(
      "SELECT rowid AS position FROM questions WHERE id=? AND active=1",
    );
    const current = sourcePosition.get(id) as Row | undefined;
    if (!current) throw new HttpError(404, "题目不存在");
    const paperPositions = options.paperId
      ? this.paperIndex().get(options.paperId)?.positions
      : undefined;
    const positionOf = (questionId: string) =>
      paperPositions
        ? (paperPositions.get(questionId) ?? Number.MAX_SAFE_INTEGER)
        : Number(sourcePosition.get(questionId)!.position);
    const { questions, states } = this.candidates(options);
    const index = questions.findIndex((question) => question.id === id);
    let insertion = index;
    if (index < 0) {
      // A correction/unfavorite may remove the current question from its
      // filtered list. Navigate around its ordering key, never a stale offset
      // that would skip the first remaining question after it.
      const compare =
        options.sort && options.sort !== "source"
          ? compareStatesForReview(options.sort)
          : undefined;
      const currentState = compare
        ? (states?.get(id) ?? emptyState(id))
        : undefined;
      let low = 0,
        high = questions.length;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        const question = questions[middle];
        const stateDifference = compare
          ? compare(
              states?.get(question.id) ?? emptyState(question.id),
              currentState!,
            )
          : 0;
        const difference =
          stateDifference || positionOf(question.id) - positionOf(id);
        if (difference < 0) low = middle + 1;
        else high = middle;
      }
      insertion = low;
    }
    return {
      questionId: id,
      previousId: questions[insertion - 1]?.id ?? null,
      nextId: questions[index < 0 ? insertion : index + 1]?.id ?? null,
      position: index < 0 ? null : index + 1,
      total: questions.length,
      inScope: index >= 0,
    };
  }
  count(options: QuestionFilters): number {
    return this.candidates({ ...options, random: false, sort: "source" })
      .questions.length;
  }
  private page(options: ListOptions) {
    const { questions, states } = this.candidates(options);
    const pageQuestions = questions.slice(
      (options.page - 1) * options.pageSize,
      options.page * options.pageSize,
    );
    const paper = options.paperId
      ? this.paperIndex().get(options.paperId)?.paper
      : undefined;
    const contextual = pageQuestions.map((q) => {
      const c = classificationInScope(q, options, paper);
      if (paper && !paper.subjectId)
        return { ...q, ...c, number: sourceInPaper(q, paper)?.originalNumber ?? q.number };
      return c && c !== q ? { ...q, ...c } : q;
    });
    return {
      matching: questions,
      questions: includesExamQuestions(options)
        ? contextual
        : contextual.map(practiceMemberships),
      states: states ?? this.stateMap(pageQuestions.map((q) => q.id)),
      total: questions.length,
    };
  }
  list(options: ListOptions): QuestionList {
    const { questions, states, total } = this.page(options);
    return {
      items: questions.map((q) => ({
        ...q,
        state: structuredClone(states.get(q.id) ?? emptyState(q.id)),
      })),
      total,
      page: options.page,
      pageSize: options.pageSize,
    };
  }
  listSummaries(options: ListOptions): QuestionSummaryList {
    const { questions, matching, states, total } = this.page(options);
    const targets = this.recommendationPreferences().accumulation;
    const paper = options.paperId ? this.paperIndex().get(options.paperId)?.paper : undefined;
    const scope = paper ?? options;
    const recitationAvailable = !!(scope.bankId || scope.subjectId) && matching.length > 0 &&
      matching.every((q) => inRecitationScope(q, targets, scope));
    const readIds = targets.length ? this.recitedQuestionIds() : undefined;
    const items = questions.map((q): QuestionListItem => ({
      ...(readIds?.has(q.id) && inRecitationScope(q, targets, scope) ? { recitationRead: true } : {}),
      id: q.id,
      banks: q.banks,
      ...(belongsToBank(q, PAST_BANK)
        ? { pastExamLabels: pastExamLabels(q) }
        : {}),
      subjectId: q.subjectId,
      subject: q.subject,
      chapterId: q.chapterId,
      chapter: q.chapter,
      type: q.type,
      number: q.number,
      stem: q.stem,
      quality: q.quality,
      ...(q.answerStatus === undefined ? {} : { answerStatus: q.answerStatus }),
      ...(q.review
        ? { review: { sourceChecked: q.review.sourceChecked } }
        : {}),
      state: structuredClone(states.get(q.id) ?? emptyState(q.id)),
    }));
    return { items, total, recitationAvailable, page: options.page, pageSize: options.pageSize };
  }
  attempt(
    id: string,
    input: AttemptInput,
    lifecycle?: {
      validate: (existing: Attempt | null) => void;
      record: (attempt: Attempt) => void;
    },
  ): { attempt: Attempt; state: QuestionState } {
    const originalRevision = input.questionRevision;
    if (originalRevision !== undefined)
      input = {
        ...input,
        questionRevision: this.canonicalRevision(id, originalRevision),
      };
    const translatedRevision = input.questionRevision !== originalRevision;
    id = this.canonicalId(id);
    const selected = [...input.selected].sort();
    return transaction(this.db, () => {
      const existing = this.db
        .prepare("SELECT * FROM attempts WHERE request_id=?")
        .get(input.requestId) as Row | undefined;
      if (existing) {
        if (
          existing.question_id !== id ||
          existing.selected !== JSON.stringify(selected) ||
          existing.mode !== input.mode ||
          existing.duration_ms !== input.durationMs ||
          (input.questionRevision !== undefined &&
            input.questionRevision !== existing.question_revision &&
            !(
              (translatedRevision || this.migratedRevisions.has(id)) &&
              this.equivalentRevisions(
                id,
                input.questionRevision,
                existing.question_revision,
              )
            ))
        )
          throw new HttpError(409, "提交编号已被另一条记录使用");
        lifecycle?.validate(fromAttempt(existing));
        return { attempt: fromAttempt(existing), state: this.state(id) };
      }
      lifecycle?.validate(null);
      const question = this.question(id);
      const revision = this.db
        .prepare("SELECT revision FROM questions WHERE id=?")
        .get(id)!.revision as string;
      if (
        input.questionRevision !== undefined &&
        input.questionRevision !== revision &&
        // A canonical source import may serialize identical fields in another
        // order. An open old PWA can still submit the unchanged question, while
        // a real content/answer edit retains the normal stale-revision guard.
        !(
          (translatedRevision || this.migratedRevisions.has(id)) &&
          this.equivalentRevisions(id, input.questionRevision, revision)
        )
      )
        throw new HttpError(
          409,
          "题目已更新，请重新载入本题后作答；答案尚未保存。",
        );
      if (
        question.type !== "short" &&
        selected.some(
          (value) => !question.options.some((option) => option.key === value),
        )
      )
        throw new HttpError(400, "答案包含不存在的选项");
      if (question.type !== "multiple" && selected.length !== 1)
        throw new HttpError(400, "请选择一个答案");
      if (!selected.length || new Set(selected).size !== selected.length)
        throw new HttpError(400, "答案不能为空或重复");
      const gradeable =
        isGradeableAnswerStatus(question.answerStatus) &&
        question.type !== "short" &&
        question.answer.length > 0 &&
        (question.type === "multiple" || question.answer.length === 1) &&
        new Set(question.answer).size === question.answer.length &&
        question.answer.every((a) => question.options.some((o) => o.key === a));
      const correct = gradeable
        ? JSON.stringify([...new Set(question.answer)].sort()) ===
          JSON.stringify(selected)
        : null;
      const now = new Date().toISOString();
      const state = this.state(id);
      const result = this.db
        .prepare(
          "INSERT INTO attempts(question_id,request_id,selected,correct,mode,created_at,duration_ms,question_revision,answer_snapshot) VALUES(?,?,?,?,?,?,?,?,?)",
        )
        .run(
          id,
          input.requestId,
          JSON.stringify(selected),
          correct === null ? null : Number(correct),
          input.mode,
          now,
          input.durationMs,
          revision,
          JSON.stringify(question.answer),
        );
      const next: QuestionState = {
        ...state,
        attempts: state.attempts + 1,
        firstAnswer: state.attempts === 0 ? selected : state.firstAnswer,
        firstCorrect: state.attempts === 0 ? correct : state.firstCorrect,
        lastCorrect: correct,
        lastAttemptAt: now,
      };
      if (correct === false) {
        next.wrong = true;
        next.corrected = false;
      }
      if (correct === true) {
        next.corrected = state.wrong || state.corrected;
        next.wrong = false;
      }
      this.writeState(next);
      const attempt: Attempt = {
        id: Number(result.lastInsertRowid),
        questionId: id,
        selected,
        correct,
        mode: input.mode,
        createdAt: now,
        durationMs: input.durationMs,
        questionRevision: revision,
        answerSnapshot: question.answer,
      };
      lifecycle?.record(attempt);
      return { attempt, state: this.state(id) };
    });
  }
  private writeState(s: QuestionState): void {
    const local = this.db
      .prepare(
        `SELECT
      EXISTS (SELECT 1 FROM attempts WHERE question_id=? AND correct=0) AS ever_wrong,
      (SELECT correct FROM attempts WHERE question_id=? AND correct IS NOT NULL ORDER BY id DESC LIMIT 1) AS last_graded`,
      )
      .get(s.questionId, s.questionId)!;
    this.db
      .prepare(
        `INSERT INTO question_state(question_id,favorite,attempts,first_answer,first_correct,last_correct,wrong,corrected,note,last_attempt_at) VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(question_id) DO UPDATE SET favorite=excluded.favorite,attempts=excluded.attempts,first_answer=excluded.first_answer,first_correct=excluded.first_correct,last_correct=excluded.last_correct,wrong=excluded.wrong,corrected=excluded.corrected,note=excluded.note,last_attempt_at=excluded.last_attempt_at`,
      )
      .run(
        s.questionId,
        Number(s.favorite),
        s.attempts,
        s.firstAnswer === null ? null : JSON.stringify(s.firstAnswer),
        s.firstCorrect === null ? null : Number(s.firstCorrect),
        s.lastCorrect === null ? null : Number(s.lastCorrect),
        Number(!!local.ever_wrong && local.last_graded !== 1),
        Number(!!local.ever_wrong && local.last_graded === 1),
        s.note,
        s.lastAttemptAt,
      );
  }
  patchState(
    id: string,
    patch: Partial<Pick<QuestionState, "favorite" | "note">>,
  ): QuestionState {
    id = this.canonicalId(id);
    if (patch.note !== undefined)
      patch = { ...patch, note: this.rewriteQuestionIdReferences(patch.note) };
    return transaction(this.db, () => {
      const q = this.question(id);
      const previous = this.state(id);
      if (
        !belongsToPractice(q) &&
        !belongsToBank(q, "mock-exams") &&
        !previous.attempts &&
        !previous.favorite &&
        !previous.note &&
        !previous.wrong &&
        !previous.corrected &&
        !previous.simulationAnswer
      ) {
        // An unanswered, ungraded item can also be saved once its paper is submitted.
        const released = this.db
          .prepare(
            `
          SELECT 1 FROM simulation_sessions s, json_each(s.body,'$.paper.questions') item
          LEFT JOIN simulation_question_map m ON m.paper_id=json_extract(s.body,'$.paperId')
            AND m.source_id=json_extract(item.value,'$.sourceId')
          WHERE json_extract(s.body,'$.status')='submitted'
            AND COALESCE(m.question_id,json_extract(item.value,'$.questionId'))=? LIMIT 1`,
          )
          .get(id);
        if (!released) throw new HttpError(409, "交卷后可以收藏和编辑笔记");
      }
      const state = { ...previous, ...patch };
      this.writeState(state);
      return state;
    });
  }
  settings(): Settings {
    const values = Object.fromEntries(
      (this.db.prepare("SELECT key,value FROM settings").all() as Row[]).map(
        (row) => [row.key, row.value],
      ),
    );
    return {
      vaultPath:
        values.vaultPath ?? process.env.STUDY_OBSIDIAN_VAULT_PATH ?? "",
      skillPath: values.skillPath ?? process.env.STUDY_YANKI_SKILL_PATH ?? "",
    };
  }
  patchSettings(patch: Partial<Settings>): Settings {
    transaction(this.db, () => {
      for (const [key, value] of Object.entries(patch))
        this.db
          .prepare(
            "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          )
          .run(key, value);
    });
    return this.settings();
  }
  stats(): Stats {
    const registry = this.all();
    const questions = registry.filter(belongsToPractice),
      states = this.stateMap();
    const byId = new Map(registry.map((q) => [q.id, q]));
    // Statistics need neither answer snapshots nor selected-answer JSON. Keeping
    // those out of this query avoids reparsing every historical answer on visits.
    // The active-content map is already in memory. Joining questions here lets
    // SQLite choose 12,000+ content-row lookups for only a few hundred attempts.
    const attempts = (
      this.db
        .prepare(
          "SELECT question_id, correct, created_at FROM attempts ORDER BY id DESC",
        )
        .all() as {
        question_id: string;
        correct: number | null;
        created_at: string;
      }[]
    ).filter((attempt) => byId.has(attempt.question_id));
    const subjects = new Map<
      string,
      Stats["subjects"][number] & {
        earnedPoints: number;
        possiblePoints: number;
      }
    >();
    let attempted = 0,
      wrong = 0,
      corrected = 0,
      favorites = 0;
    for (const q of registry) {
      const state = states.get(q.id);
      if (state?.wrong) wrong++;
      if (state?.corrected) corrected++;
      if (state?.favorite) favorites++;
    }
    for (const q of questions) {
      let subject = subjects.get(q.subjectId);
      if (!subject) {
        subject = {
          id: q.subjectId,
          name: q.subject,
          total: 0,
          attempted: 0,
          gradedAttempts: 0,
          accuracy: 0,
          wrong: 0,
          earnedPoints: 0,
          possiblePoints: 0,
        };
        subjects.set(q.subjectId, subject);
      }
      const state = states.get(q.id);
      subject.total++;
      if ((state?.attempts ?? 0) > 0) {
        attempted++;
        subject.attempted++;
      }
      if (state?.wrong) subject.wrong++;
    }
    const dailyMap = new Map<string, { attempts: number; correct: number }>();
    const targets = this.recommendationPreferences().accumulation;
    const recitationIds = new Set(questions.filter((q) => inRecitationScope(q, targets)).map((q) => q.id));
    let recitationGraded = 0, recitationCorrect = 0, recitationEarned = 0, recitationPossible = 0;
    let gradedAttempts = 0,
      correct = 0,
      totalEarnedPoints = 0,
      totalPossiblePoints = 0;
    for (const attempt of attempts) {
      const date = dateInShanghai(new Date(attempt.created_at));
      const bucket = dailyMap.get(date) ?? { attempts: 0, correct: 0 };
      bucket.attempts++;
      if (attempt.correct === 1) bucket.correct++;
      dailyMap.set(date, bucket);
      if (attempt.correct !== null) {
        const q = byId.get(attempt.question_id)!;
        const w = questionScoreWeight(q.type);
        if (recitationIds.has(q.id)) {
          recitationGraded++;
          recitationPossible += w;
          if (attempt.correct === 1) {
            recitationCorrect++;
            recitationEarned += w;
          }
        } else {
          gradedAttempts++;
          totalPossiblePoints += w;
          if (attempt.correct === 1) {
            correct++;
            totalEarnedPoints += w;
          }
        }
        const subject = subjects.get(q.subjectId);
        if (subject && belongsToPractice(q)) {
          subject.gradedAttempts++;
          subject.possiblePoints += w;
          if (attempt.correct === 1) subject.earnedPoints += w;
        }
      }
    }
    const day = (offset: number) =>
      dateInShanghai(new Date(Date.now() - offset * 86400000));
    let streak = 0;
    let offset = dailyMap.has(day(0)) ? 0 : 1;
    while (dailyMap.has(day(offset++))) streak++;
    return {
      total: questions.length,
      attempted,
      attempts: attempts.length,
      ...(recitationIds.size ? { recitationPractice: {
        gradedAttempts: recitationGraded, correct: recitationCorrect,
        accuracy: recitationPossible ? recitationEarned / recitationPossible : null,
      } } : {}),
      gradedAttempts,
      correct,
      accuracy: totalPossiblePoints ? totalEarnedPoints / totalPossiblePoints : 0,
      wrong,
      corrected,
      favorites,
      today: dailyMap.get(day(0))?.attempts ?? 0,
      streak,
      daily: Array.from({ length: 30 }, (_, i) => ({
        date: day(29 - i),
        ...(dailyMap.get(day(29 - i)) ?? { attempts: 0, correct: 0 }),
      })),
      subjects: [...subjects.values()].map(
        ({
          earnedPoints: subjectEarned,
          possiblePoints: subjectPossible,
          ...subject
        }) => ({
          ...subject,
          accuracy: subjectPossible ? subjectEarned / subjectPossible : 0,
        }),
      ),
      recent: attempts.slice(0, 12).map((attempt) => {
        const q = byId.get(attempt.question_id)!;
        return {
          questionId: q.id,
          stem: q.stem,
          subject: q.subject,
          correct: bool(attempt.correct),
          createdAt: attempt.created_at,
        };
      }),
    };
  }
  // A round is a single reading visit across navigation, reloads and devices.
  // Older clients recorded a confirmed read without a first-disclosure token.
  recitationReview(questionId: string, viewId: string): boolean | null {
    const first = this.db.prepare("SELECT value FROM settings WHERE key=?")
      .get(`_recitationFirstView:${questionId}`);
    if (first?.value === viewId || first?.value === `view:${viewId}`) return false;
    if (typeof first?.value === "string" && first.value.startsWith("view:")) return true;
    // Older views used transient IDs. The earliest confirmed reading is evidence
    // of its owning round even though that client did not store the round ID.
    const read = this.db.prepare(
      "SELECT round_id, attempt_id FROM practice_round_items WHERE question_id=? AND reviewed_at IS NOT NULL ORDER BY reviewed_at, round_id LIMIT 1",
    ).get(questionId);
    if (read) return read.round_id !== viewId || read.attempt_id !== null;
    if (first) return true;
    const correct = this.db.prepare(`SELECT 1 FROM (${correctlyAnsweredIdsSql}) WHERE question_id=? LIMIT 1`).get(questionId);
    return correct ? true : null;
  }
  recitationPrompt(id: string, viewId: string): { review: boolean } {
    const questionId = this.canonicalId(id);
    const question = this.question(questionId);
    if (!inRecitationScope(question, this.recommendationPreferences().accumulation)) {
      const savedRound = this.db.prepare(
        "SELECT 1 FROM practice_round_items i JOIN practice_rounds r ON r.id=i.round_id WHERE i.round_id=? AND i.question_id=? AND r.activity='recitation'",
      ).get(viewId, questionId);
      if (!savedRound) throw new HttpError(400, "此题未加入背诵范围");
    }
    return transaction(this.db, () => {
      const review = this.recitationReview(questionId, viewId);
      if (review !== null) return { review };
      this.db.prepare("INSERT INTO settings(key,value) VALUES(?,?)")
        .run(`_recitationFirstView:${questionId}`, `view:${viewId}`);
      return { review: false };
    });
  }
  recommendationPreferences(): RecommendationPreferences {
    const row = this.db
      .prepare(
        "SELECT value FROM settings WHERE key = 'recommendationPreferences'",
      )
      .get() as Row | undefined;
    const preferences: RecommendationPreferences = {
      engine: "algorithm",
      ...(row ? JSON.parse(row.value) : { weights: [], accumulation: [] }),
    };
    // Preserve previously selected recitation banks and subjects in the unified
    // scope until the user saves the merged settings. Never rewrite study data.
    const legacy = recitationPreferences(this);
    if (!legacy.bankIds.length && !legacy.subjectIds.length) return preferences;
    const targets = new Map(preferences.accumulation.map((target) => [targetKey(target), target]));
    for (const bank of this.catalog().banks) {
      for (const subject of bank.subjects) {
        if (!legacy.bankIds.includes(bank.id) && !legacy.subjectIds.includes(subject.id)) continue;
        const target = { bankId: bank.id, subjectId: subject.id };
        targets.set(targetKey(target), target);
      }
    }
    return { ...preferences, accumulation: [...targets.values()].filter((target) =>
      target.chapterId === undefined || !targets.has(targetKey({
        bankId: target.bankId, subjectId: target.subjectId,
      })),
    ) };
  }
  saveRecommendationPreferences(value: unknown): RecommendationPreferences {
    const questions = this.practiceQuestions();
    const preferences = validateRecommendationPreferences(value, questions);
    const scopeKeys = (settings: RecommendationPreferences) =>
      JSON.stringify(
        [
          ...new Set(
            questions
              .filter((q) =>
                settings.accumulation.some((target) =>
                  matchesTarget(q, target),
                ),
              )
              .map((q) => JSON.stringify([q.id, q.subjectId, q.chapterId])),
          ),
        ].sort(),
      );
    const changedScope =
      scopeKeys(this.recommendationPreferences()) !== scopeKeys(preferences);
    transaction(this.db, () => {
      this.db
        .prepare(
          "INSERT INTO settings(key,value) VALUES('recommendationPreferences',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .run(JSON.stringify(preferences));
      this.db.prepare("DELETE FROM settings WHERE key='recitationPreferences'").run();
      if (changedScope)
        this.db
          .prepare(
            "DELETE FROM settings WHERE key IN ('_recommendationExposure:accumulation','_recommendationReviewExposure:accumulation')",
          )
          .run();
    });
    return preferences;
  }
  /** Private selection cache: unrelated to learning records and omitted from exportData. */
  pinnedRecommendation(
    channel: RecommendationChannel,
  ): RecommendationResult | undefined {
    const row = this.db
      .prepare("SELECT value FROM settings WHERE key=?")
      .get(`_recommendationSelection:${channel}`) as Row | undefined;
    if (!row) return undefined;
    try {
      const saved = JSON.parse(row.value);
      if (
        saved.version !== 1 ||
        saved.result?.channel !== channel ||
        !this.isCurrentRecommendation(saved.result)
      )
        return undefined;
      return this.withRecommendationState(saved.result, channel);
    } catch {
      return undefined;
    }
  }
  private isCurrentRecommendation(result: RecommendationResult): boolean {
    const selected = result?.recommendation?.question;
    if (!selected?.id || typeof selected.revision !== "string") return false;
    const row = this.db
      .prepare("SELECT body,revision FROM questions WHERE id=? AND active=1")
      .get(selected.id) as Row | undefined;
    if (!row || row.revision !== selected.revision) return false;
    const question = JSON.parse(row.body);
    return belongsToPractice(question) && hasVerifiedAnswer(question);
  }
  /** Refresh learning labels without selecting another question or calling Codex. */
  withRecommendationState(
    result: RecommendationResult,
    channel: RecommendationChannel = result.channel ?? "practice",
  ): RecommendationResult {
    const id = result.recommendation?.question.id;
    if (!id) return result;
    const state = this.state(id);
    const question = this.question(id);
    return {
      ...result,
      recommendation: result.recommendation
        ? {
            ...result.recommendation,
            question: normalizeQuestionBanks({
              ...result.recommendation.question,
              banks: question.banks,
            }),
          }
        : null,
      currentState: {
        questionId: id,
        attempts: state.attempts,
        learningStatus: state.learningStatus,
        inScope:
          channel === "practice" ||
          this.recommendationPreferences().accumulation.some((target) =>
            matchesTarget(question, target),
          ),
      },
    };
  }
  recommendationState(
    channel: RecommendationChannel,
  ): RecommendationState | null {
    return this.pinnedRecommendation(channel)?.currentState ?? null;
  }
  /** Actual selections, independent of attempts, exclusion lists and cache reads. */
  recommendationExposure(
    channel: RecommendationChannel = "accumulation",
    kind?: "review",
  ): Record<string, number> {
    if (channel !== "accumulation") return {};
    const row = this.db
      .prepare("SELECT value FROM settings WHERE key=?")
      .get(
        kind === "review"
          ? "_recommendationReviewExposure:accumulation"
          : "_recommendationExposure:accumulation",
      ) as Row | undefined;
    if (row) {
      try {
        const saved = JSON.parse(row.value);
        if (
          saved.version === 1 &&
          saved.chapters &&
          typeof saved.chapters === "object" &&
          !Array.isArray(saved.chapters)
        ) {
          return Object.fromEntries(
            Object.entries(saved.chapters).filter(
              ([, count]) =>
                Number.isSafeInteger(count) && (count as number) >= 0,
            ),
          ) as Record<string, number>;
        }
      } catch {
        /* Start a fresh rotation if an old private ledger is malformed. */
      }
    }
    // Existing installations have one held choice but no selection ledger yet.
    const selected = this.pinnedRecommendation(channel);
    if (!selected?.recommendation || selected.currentState?.inScope === false)
      return {};
    if (kind === "review" && selected.recommendation.kind !== "review")
      return {};
    const q = this.question(selected.recommendation.question.id);
    return {
      [JSON.stringify([
        selected.recommendation.selection?.bankId ?? primaryBank(q).id,
        q.subjectId,
        q.chapterId,
      ])]: 1,
    };
  }
  pinRecommendation(
    channel: RecommendationChannel,
    result: RecommendationResult,
  ): boolean {
    if (!this.isCurrentRecommendation(result)) return false;
    return transaction(this.db, () => {
      const current = this.pinnedRecommendation(channel);
      const live = this.withRecommendationState(result, channel);
      const selected = result.recommendation!.question;
      const sameSelection =
        current?.recommendation?.question.id === selected.id &&
        current.recommendation.question.revision === selected.revision;
      // An answer or scope edit can happen while Codex is choosing its candidate.
      if (
        live.currentState?.inScope === false ||
        (!sameSelection &&
          live.currentState!.attempts > 0 &&
          live.currentState!.learningStatus !== "wrong" &&
          !(
            channel === "accumulation" &&
            result.recommendation!.kind === "review" &&
            this.state(selected.id).favorite
          ))
      )
        return false;
      const exposures =
        channel === "accumulation" && !sameSelection
          ? this.recommendationExposure(channel)
          : undefined;
      const reviewExposures =
        exposures && result.recommendation!.kind === "review"
          ? this.recommendationExposure(channel, "review")
          : undefined;
      this.db
        .prepare(
          "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .run(
          `_recommendationSelection:${channel}`,
          JSON.stringify({ version: 1, result: { ...live, channel } }),
        );
      if (exposures) {
        const q = this.question(selected.id);
        const key = JSON.stringify([
          result.recommendation!.selection?.bankId ?? primaryBank(q).id,
          q.subjectId,
          q.chapterId,
        ]);
        exposures[key] = Math.min(
          (exposures[key] ?? 0) + 1,
          Number.MAX_SAFE_INTEGER,
        );
        this.db
          .prepare(
            "INSERT INTO settings(key,value) VALUES('_recommendationExposure:accumulation',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          )
          .run(JSON.stringify({ version: 1, chapters: exposures }));
        if (reviewExposures) {
          reviewExposures[key] = Math.min(
            (reviewExposures[key] ?? 0) + 1,
            Number.MAX_SAFE_INTEGER,
          );
          this.db
            .prepare(
              "INSERT INTO settings(key,value) VALUES('_recommendationReviewExposure:accumulation',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            )
            .run(JSON.stringify({ version: 1, chapters: reviewExposures }));
        }
      }
      return true;
    });
  }
  recommendationCandidates(
    exclude: string[] = [],
    channel: RecommendationChannel = "practice",
    limit = 4,
  ) {
    exclude = exclude.map((id) => this.canonicalId(id));
    const questions = this.practiceQuestions();
    const attempts = (
      this.db.prepare("SELECT * FROM attempts ORDER BY id").all() as Row[]
    ).map(fromAttempt);
    const options = {
      channel,
      corrections: correctionEvidence(attempts),
      pending: new Set(
        [...this.stateMap()]
          .filter(([, state]) => state.wrong)
          .map(([id]) => id),
      ),
      preferences: this.recommendationPreferences(),
      favorites: new Set(
        (
          this.db
            .prepare("SELECT question_id FROM question_state WHERE favorite=1")
            .all() as Row[]
        ).map((row) => row.question_id as string),
      ),
      ...(channel === "accumulation"
        ? {
            exposures: this.recommendationExposure(channel),
            reviewExposures: this.recommendationExposure(channel, "review"),
          }
        : {}),
    };
    const initial = recommendPractice(
      questions,
      attempts,
      exclude,
      new Date(),
      options,
    );
    const candidates = [initial];
    // Codex may choose knowledge points within the allocated chapter, never
    // undo the user's frequency controls by switching to a high-error subject.
    if (initial.recommendation) {
      const skipped = [...exclude, initial.recommendation.question.id];
      for (let index = 1; index < limit; index++) {
        const next = recommendPractice(
          questions,
          attempts,
          skipped,
          new Date(),
          {
            ...options,
            target: initial.recommendation.selection,
            kind: initial.recommendation.kind,
          },
        );
        if (!next.recommendation) break;
        candidates.push(next);
        skipped.push(next.recommendation.question.id);
      }
    }
    // Bind the decision to the actual question revision before any asynchronous Codex call.
    for (const candidate of candidates) {
      if (candidate.recommendation) {
        candidate.recommendation.question.revision = this.db
          .prepare("SELECT revision FROM questions WHERE id=? AND active=1")
          .get(candidate.recommendation.question.id)!.revision as string;
      }
    }
    return candidates;
  }
  recommendation(
    exclude: string[] = [],
    channel: RecommendationChannel = "practice",
  ) {
    return this.recommendationCandidates(exclude, channel, 1)[0]!;
  }
  exportData(extensions: Record<string, unknown> = {}): unknown {
    return {
      ...extensions,
      schemaVersion: this.db
        .prepare("SELECT version FROM schema_version")
        .get()!.version,
      exportedAt: new Date().toISOString(),
      timezone: "Asia/Shanghai",
      settings: this.settings(),
      recommendationPreferences: this.recommendationPreferences(),
      states: [...this.stateMap().values()],
      externalErrorLinks: this.db
        .prepare(
          "SELECT exam_id AS examId,wrong_id AS wrongId,question_id AS questionId,exam_date AS examDate,linked_at AS linkedAt FROM external_error_links ORDER BY exam_id,wrong_id",
        )
        .all(),
      attempts: (
        this.db.prepare("SELECT * FROM attempts ORDER BY id").all() as Row[]
      ).map((row) => ({ ...fromAttempt(row), requestId: row.request_id })),
      versions: (
        this.db
          .prepare(
            "SELECT * FROM question_revisions ORDER BY imported_at, question_id",
          )
          .all() as Row[]
      ).map((row) => ({
        questionId: row.question_id,
        revision: row.revision,
        question: normalizeQuestionBanks<Question>(JSON.parse(row.body)),
        importedAt: row.imported_at,
      })),
      questions: (
        this.db.prepare("SELECT * FROM questions ORDER BY rowid").all() as Row[]
      ).map((row) => ({
        question: normalizeQuestionBanks<Question>(JSON.parse(row.body)),
        revision: row.revision,
        active: !!row.active,
      })),
    };
  }
  saveJob(job: CodexJob): void {
    job = {
      ...job,
      output: this.rewriteQuestionIdReferences(job.output),
      ...(job.error === undefined
        ? {}
        : { error: this.rewriteQuestionIdReferences(job.error) }),
    };
    this.db
      .prepare(
        "INSERT INTO codex_jobs(id,status,output,error,created_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,output=excluded.output,error=excluded.error",
      )
      .run(
        job.id,
        job.status,
        job.output,
        job.error ?? null,
        new Date().toISOString(),
      );
  }
  job(id: string): CodexJob {
    const row = this.db
      .prepare("SELECT * FROM codex_jobs WHERE id=?")
      .get(id) as Row | undefined;
    if (!row) throw new HttpError(404, "Codex 任务不存在");
    return {
      id: row.id,
      status: row.status,
      output: row.output,
      ...(row.error ? { error: row.error } : {}),
    };
  }
}
