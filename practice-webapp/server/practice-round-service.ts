import { prepareRoundActivity } from "./practice-round-activities.ts";
import { recitedIdsSql } from "./recitation-progress.ts";
import { randomUUID } from "node:crypto";
import type { Attempt, QuestionPaper } from "../shared/types.ts";
import type {
  PracticeActivity,
  PracticeRound,
  PracticeRoundCheckpoint,
  PracticeRoundDraft,
  PracticeRoundDraftIdentity,
  PracticeRoundHistory,
  PracticeRoundHistoryStatus,
  PracticeRoundStart,
  RoundResultGroup,
  PracticeRoundSummary,
} from "../shared/practice-round.ts";
import { transaction } from "./db.ts";
import { HttpError, objectBody } from "./errors.ts";
import type { Repository, AttemptInput } from "./repository.ts";
import { roundScopeLabels, type PracticeRoundSource } from "./practice-round-sources.ts";
import { isCorrectionFilter } from "../shared/wrong-review.ts";

type Row = Record<string, any>;
const isCorrectionRound = (row: Row): boolean => {
  if (row.activity === "recitation") return false;
  if (row.source === "correction") return true;
  const parameters = JSON.parse(row.parameters);
  return (
    row.source === "filtered" &&
    !parameters.collection &&
    isCorrectionFilter(parameters.filter)
  );
};
const roundTitle = (row: Row): string =>
  isCorrectionRound(row) ? "错题订正" : row.title;
const token = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9_.:-]{1,128}$/.test(value);
const fields = (body: Record<string, unknown>, allowed: string[]) => {
  if (Object.keys(body).some((key) => !allowed.includes(key)))
    throw new HttpError(400, "练习轮请求包含未知字段");
};
const fromAttempt = (row: Row): Attempt => ({
  id: row.id,
  questionId: row.question_id,
  selected: JSON.parse(row.selected),
  correct: row.correct == null ? null : !!row.correct,
  mode: row.mode,
  createdAt: row.created_at,
  durationMs: row.duration_ms,
  questionRevision: row.question_revision,
  ...(row.grading_revision ? { gradingRevision: row.grading_revision } : {}),
  answerSnapshot: JSON.parse(row.answer_snapshot),
});
// Completion is derived from available items, so retired questions and empty
// queues have the same meaning in history, resumption and the round runtime.
const roundStatistics = `SELECT r.*, r.rowid AS insertion_order, COUNT(CASE WHEN q.active=1 THEN 1 END) AS total,
  COUNT(CASE WHEN q.active=1 AND i.attempt_id IS NOT NULL THEN 1 END) AS answered,
  COUNT(CASE WHEN q.active=1 AND i.reviewed_at IS NOT NULL THEN 1 END) AS reviewed,
  COUNT(CASE WHEN q.active=1 AND (CASE WHEN r.activity='recitation' THEN i.reviewed_at IS NULL ELSE i.attempt_id IS NULL OR i.phase='answer' END) THEN 1 END) AS pending,
  COUNT(i.position)-COUNT(CASE WHEN q.active=1 THEN 1 END) AS unavailable,
  COUNT(CASE WHEN q.active=1 AND i.position < r.current_position THEN 1 END) AS current_index
  FROM practice_rounds r LEFT JOIN practice_round_items i ON i.round_id=r.id LEFT JOIN questions q ON q.id=i.question_id
  GROUP BY r.id`;
const roundScope = (repo: Repository, row: Row) => {
  const parameters = JSON.parse(row.parameters);
  return {
    bankId: parameters.bank,
    scopeLabels: roundScopeLabels(repo, row.source, parameters, JSON.parse(row.scope_labels)),
  };
};
const summary = (repo: Repository, row: Row): PracticeRoundSummary => ({
  id: row.id,
  activity: row.activity,
  reviewed: row.reviewed,
  title: roundTitle(row),
  ...roundScope(repo, row),
  status: row.pending > 0 ? "active" : "completed",
  total: row.total,
  answered: row.answered,
  unavailable: row.unavailable,
  // get() wraps to the first available item if the stored cursor is after all
  // remaining questions; summaries must show that same position.
  currentIndex: row.current_index < row.total ? row.current_index : 0,
  updatedAt: row.updated_at,
});

/** SQL-only round runtime: no question selection, UI assumptions, Codex calls or grading. */
export class PracticeRoundService {
  private sources = new Map<string, PracticeRoundSource>();
  constructor(
    private repo: Repository,
    sources: PracticeRoundSource[],
  ) {
    for (const source of sources) this.sources.set(source.name, source);
  }
  exportData() {
    return {
      format: 1,
      rounds: this.repo.db
        .prepare("SELECT * FROM practice_rounds ORDER BY started_at,id")
        .all(),
      items: this.repo.db
        .prepare(
          "SELECT * FROM practice_round_items ORDER BY round_id,position",
        )
        .all(),
      deletions: this.repo.db
        .prepare(
          "SELECT * FROM practice_round_deletions ORDER BY deleted_at,start_request_id",
        )
        .all(),
    };
  }
  private timestamp(): string {
    const latest = this.repo.db
      .prepare("SELECT MAX(last_opened_at) AS latest FROM practice_rounds")
      .get()?.latest;
    return new Date(
      Math.max(Date.now(), latest ? Date.parse(String(latest)) + 1 : 0),
    ).toISOString();
  }
  private row(id: string): Row {
    const row = this.repo.db
      .prepare("SELECT * FROM practice_rounds WHERE id=?")
      .get(id);
    if (!row) throw new HttpError(404, "练习轮已删除或不存在");
    return row;
  }
  private items(id: string, reciting: boolean): Row[] {
    return this.repo.db
      .prepare(
        `SELECT i.position, i.question_id, i.attempt_id, i.reviewed_at, i.phase, q.active, a.correct, s.favorite,
           CASE WHEN ? THEN i.question_id IN (${recitedIdsSql}) END AS disclosed,
           CASE WHEN ? THEN EXISTS(SELECT 1 FROM attempts h WHERE h.question_id=i.question_id) END AS practiced
         FROM practice_round_items i JOIN questions q ON q.id=i.question_id
         LEFT JOIN question_state s ON s.question_id=i.question_id
         LEFT JOIN attempts a ON a.id=i.attempt_id WHERE i.round_id=? ORDER BY i.position`,
      )
      .all(Number(reciting), Number(reciting), id);
  }
  /** Only the current item needs its draft. Notes on the rest of a large queue
   * must not be read into memory each time a selection is saved. */
  private currentItem(id: string, position: number): Row | undefined {
    return (
      this.repo.db
        .prepare(
          `SELECT i.* FROM practice_round_items i JOIN questions q ON q.id=i.question_id
           WHERE round_id=? AND q.active=1 AND i.position>=? ORDER BY i.position LIMIT 1`,
        )
        .get(id, position) ??
      this.repo.db
        .prepare(
          `SELECT i.* FROM practice_round_items i JOIN questions q ON q.id=i.question_id
           WHERE round_id=? AND q.active=1 ORDER BY i.position LIMIT 1`,
        )
        .get(id)
    );
  }
  private resultGroups(id: string): RoundResultGroup[] {
    // Classify each attempt by the revision used to grade it.
    return this.repo.db
      .prepare(
        `
      SELECT json_extract(COALESCE(v.body,q.body),'$.subject') AS subject,
        json_extract(COALESCE(v.body,q.body),'$.type') AS type,
        COUNT(CASE WHEN a.correct=1 THEN 1 END) AS correct,
        COUNT(CASE WHEN a.correct=0 THEN 1 END) AS wrong,
        COUNT(CASE WHEN a.id IS NOT NULL AND a.correct IS NULL THEN 1 END) AS ungraded,
        COUNT(i.reviewed_at) AS read, COALESCE(SUM(a.duration_ms),0) AS durationMs
      FROM practice_round_items i JOIN questions q ON q.id=i.question_id AND q.active=1
      LEFT JOIN attempts a ON a.id=i.attempt_id
      LEFT JOIN question_revisions v ON v.question_id=i.question_id
        AND v.revision=COALESCE(a.grading_revision,a.question_revision) AND v.revision<>q.revision
      WHERE i.round_id=? GROUP BY subject,type ORDER BY subject,type
    `,
      )
      .all(id) as unknown as RoundResultGroup[];
  }
  get(id: string): PracticeRound {
    const row = this.row(id),
      all = this.items(id, row.activity === "recitation"),
      items = all.filter((item) => item.active);
    const current = this.currentItem(id, row.current_position);
    const attempt = current?.attempt_id
      ? this.repo.db
          .prepare("SELECT * FROM attempts WHERE id=?")
          .get(current.attempt_id)
      : undefined;
    const answeredIndices: number[] = [];
    const favoriteIndices: number[] = [];
    const answerOutcomes: NonNullable<PracticeRound["answerOutcomes"]> = {
      correct: [],
      wrong: [],
      ungraded: [],
    };
    items.forEach((item, index) => {
      if (item.favorite) favoriteIndices.push(index);
      if (item.attempt_id === null) return;
      answeredIndices.push(index);
      const outcome =
        item.correct === null ? "ungraded" : item.correct ? "correct" : "wrong";
      answerOutcomes[outcome].push(index);
    });
    const reviewedIndices = items.flatMap((item, index) =>
      item.reviewed_at ? [index] : [],
    );
    const pending = items.some((item) =>
      row.activity === "recitation"
        ? !item.reviewed_at
        : item.attempt_id === null || item.phase === "answer",
    );
    return {
      id,
      activity: row.activity,
      reviewed: reviewedIndices.length,
      reviewedIndices,
      ...(row.activity === "recitation" ? {
        disclosedIndices: items.flatMap((item, index) => item.disclosed ? [index] : []),
        practicedIndices: items.flatMap((item, index) => item.practiced ? [index] : []),
      } : {}),
      title: roundTitle(row),
      source: row.source,
      parameters: JSON.parse(row.parameters),
      ...roundScope(this.repo, row),
      ids: items.map((item) => item.question_id),
      total: items.length,
      unavailable: all.length - items.length,
      answered: answeredIndices.length,
      answeredIndices,
      favoriteIndices,
      answerOutcomes,
      status: pending ? "active" : "completed",
      ...(!pending && items.length
        ? { resultGroups: this.resultGroups(id) }
        : {}),
      currentIndex: current
        ? items.findIndex((item) => item.position === current.position)
        : 0,
      version: row.version,
      updatedAt: row.updated_at,
      current: {
        questionId: current?.question_id ?? "",
        selected: current ? JSON.parse(current.selected) : [],
        note: current?.note ?? null,
        questionRevision: current?.question_revision ?? null,
        requestId: current?.request_id ?? "",
        elapsedMs: current?.elapsed_ms ?? 0,
        phase: current?.phase ?? "answer",
        attempt: attempt ? fromAttempt(attempt) : null,
      },
    };
  }
  progress(id: string) {
    const {
      ids: _ids,
      source: _source,
      parameters: _parameters,
      ...progress
    } = this.get(id);
    return progress;
  }
  list(): PracticeRoundSummary[] {
    // Aggregate without loading every queue or invoking any recommendation engine.
    const rows = this.repo.db
      .prepare(
        `SELECT * FROM (${roundStatistics}) WHERE pending>0 ORDER BY last_opened_at DESC, updated_at DESC, insertion_order DESC LIMIT 20`,
      )
      .all() as Row[];
    return rows.map((row) => summary(this.repo, row));
  }
  history(
    status: PracticeRoundHistoryStatus = "all",
    page = 1,
    pageSize = 10,
  ): PracticeRoundHistory {
    const counts = this.repo.db
      .prepare(
        `SELECT COUNT(*) AS all_rounds, COUNT(CASE WHEN pending>0 THEN 1 END) AS active,
        COUNT(CASE WHEN pending=0 THEN 1 END) AS completed FROM (${roundStatistics})`,
      )
      .get() as Row;
    const filter =
      status === "active"
        ? "pending>0"
        : status === "completed"
          ? "pending=0"
          : "1=1";
    const items = this.repo.db
      .prepare(
        `SELECT * FROM (${roundStatistics}) WHERE ${filter}
        ORDER BY last_opened_at DESC, updated_at DESC, insertion_order DESC LIMIT ? OFFSET ?`,
      )
      .all(pageSize, (page - 1) * pageSize) as Row[];
    const totals = {
      all: counts.all_rounds as number,
      active: counts.active as number,
      completed: counts.completed as number,
    };
    return {
      items: items.map((row) => summary(this.repo, row)),
      total: totals[status],
      page,
      pageSize,
      counts: totals,
    };
  }
  delete(id: string): { id: string; deleted: true } {
    transaction(this.repo.db, () => {
      const row = this.repo.db
        .prepare("SELECT start_request_id FROM practice_rounds WHERE id=?")
        .get(id);
      if (row)
        this.repo.db
          .prepare(
            "INSERT OR IGNORE INTO practice_round_deletions(start_request_id,deleted_at) VALUES(?,?)",
          )
          .run(row.start_request_id, this.timestamp());
      // Some older clients only saved a round checkpoint. Retain the original
      // first reading when its round is removed from history.
      this.repo.db.prepare(`
        INSERT OR IGNORE INTO settings(key, value)
        SELECT '_recitationFirstView:' || i.question_id, 'view:' || i.round_id
        FROM practice_round_items i WHERE i.round_id=? AND i.reviewed_at IS NOT NULL
          AND i.round_id=(SELECT h.round_id FROM practice_round_items h
                          WHERE h.question_id=i.question_id AND h.reviewed_at IS NOT NULL
                          ORDER BY h.reviewed_at, h.round_id LIMIT 1)
      `).run(id);
      this.repo.db
        .prepare("DELETE FROM practice_round_items WHERE round_id=?")
        .run(id);
      this.repo.db.prepare("DELETE FROM practice_rounds WHERE id=?").run(id);
    });
    return { id, deleted: true };
  }
  private unfinishedRecitation(parameters: Record<string, string>, ids: string[], paper?: QuestionPaper): string | undefined {
    const scopeKey = (scope: Record<string, string>) => {
      const key = { ...scope };
      if (key.filter === "all") delete key.filter;
      // The same paper can be opened with or without its parent filters selected.
      if (paper && key.bank === paper.bankId) delete key.bank;
      if (paper && key.subject === paper.subjectId) delete key.subject;
      return JSON.stringify(Object.entries(key).sort(([a], [b]) => a.localeCompare(b)));
    };
    const key = scopeKey(parameters);
    const candidates = this.repo.db.prepare(`
      SELECT id, start_parameters, version FROM practice_rounds
      WHERE activity='recitation' AND source='filtered' AND json_extract(start_parameters,'$.paper') IS ?
      ORDER BY updated_at DESC, rowid DESC
    `).all(parameters.paper ?? null);
    let newestEmpty: string | undefined;
    let firstDisclosure: string | undefined;
    for (const candidate of candidates) {
      if (scopeKey(JSON.parse(String(candidate.start_parameters))) !== key) continue;
      const round = this.get(String(candidate.id));
      if (round.ids.length !== ids.length || round.ids.some((id, i) => id !== ids[i])) continue;
      // A completed pass starts a new cycle. Older abandoned rounds belong to the previous one.
      if (round.status === "completed") break;
      if (Number(candidate.version) > 0) return round.id;
      newestEmpty ??= round.id;
      // Opening the very first answer records a disclosure before any checkpoint exists.
      if (!firstDisclosure && this.repo.recitationReview(round.current.questionId, round.id) === false)
        firstDisclosure = round.id;
    }
    return firstDisclosure ?? newestEmpty;
  }
  start(raw: unknown): PracticeRound {
    const body = objectBody(raw);
    fields(body, ["requestId", "source", "parameters", "activity", "continueRecitation"]);
    if (body.continueRecitation !== undefined && (
      typeof body.continueRecitation !== "boolean" || body.activity !== "recitation" || body.source !== "filtered"
    )) throw new HttpError(400, "只能继续当前筛选范围的背诵轮");
    const activity = body.activity ?? "practice";
    if (
      typeof activity !== "string" ||
      !["practice", "recitation"].includes(activity)
    )
      throw new HttpError(400, "学习模式无效");
    if (!token(body.requestId) || typeof body.source !== "string")
      throw new HttpError(400, "练习轮来源或创建编号无效");
    const source = this.sources.get(body.source);
    if (!source) throw new HttpError(400, "不支持的练习轮来源");
    const parameters = objectBody(body.parameters);
    if (
      Object.keys(parameters).length > 30 ||
      Object.values(parameters).some(
        (value) => typeof value !== "string" || value.length > 1000,
      )
    )
      throw new HttpError(400, "练习配置无效");
    const input = body as unknown as PracticeRoundStart;
    if (
      this.repo.db
        .prepare(
          "SELECT 1 FROM practice_round_deletions WHERE start_request_id=?",
        )
        .get(input.requestId)
    )
      throw new HttpError(410, "练习轮已删除，请开始新一轮练习");
    const canonicalParameters = Object.fromEntries(
      Object.entries(input.parameters)
        .map(([key, value]) => [
          key,
          this.repo.normalizeQuestionReferences(value),
        ])
        .sort(([a], [b]) => a.localeCompare(b)),
    );
    if (canonicalParameters.id)
      canonicalParameters.id = this.repo.canonicalId(canonicalParameters.id);
    const serialized = JSON.stringify(canonicalParameters);
    const existing = this.repo.db
      .prepare("SELECT * FROM practice_rounds WHERE start_request_id=?")
      .get(input.requestId) as Row | undefined;
    if (existing) {
      if (
        existing.source !== input.source ||
        existing.activity !== activity ||
        existing.start_parameters !== serialized
      )
        throw new HttpError(409, "本轮创建编号已被另一组配置使用");
      return this.get(existing.id);
    }
    const plan = prepareRoundActivity(
      this.repo,
      activity as PracticeActivity,
      source.create(this.repo, canonicalParameters),
    );
    // A source must return unique, active, canonical questions. Core never substitutes questions.
    const ids = [...new Set(plan.ids.map((id) => this.repo.canonicalId(id)))];
    const activeIds = new Set(
      this.repo.db
        .prepare("SELECT id FROM questions WHERE active=1")
        .all()
        .map((row) => row.id),
    );
    if (ids.some((id) => !activeIds.has(id)))
      throw new HttpError(404, "题目不存在");
    const paper = input.continueRecitation && canonicalParameters.paper
      ? this.repo.paper(canonicalParameters.paper)
      : undefined;
    const id = transaction(this.repo.db, () => {
      const now = this.timestamp();
      if (input.continueRecitation) {
        const saved = this.unfinishedRecitation(canonicalParameters, ids, paper);
        if (saved) {
          this.repo.db.prepare("UPDATE practice_rounds SET last_opened_at=? WHERE id=?").run(now, saved);
          return saved;
        }
      }
      const id = randomUUID();
      this.repo.db
        .prepare(
          "INSERT INTO practice_rounds(id,start_request_id,source,start_parameters,parameters,title,scope_labels,status,started_at,updated_at,last_opened_at,activity) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          id,
          input.requestId,
          input.source,
          serialized,
          JSON.stringify(plan.parameters),
          plan.title,
          JSON.stringify(plan.scopeLabels),
          ids.length ? "active" : "completed",
          now,
          now,
          now,
          activity,
        );
      // Earlier releases cannot interpret ungraded reading rounds safely.
      if (activity === "recitation")
        this.repo.db.exec("UPDATE schema_version SET version=MAX(version,4)");
      const insert = this.repo.db.prepare(
        "INSERT INTO practice_round_items(round_id,position,question_id,request_id) VALUES(?,?,?,?)",
      );
      ids.forEach((questionId, index) =>
        insert.run(id, index, questionId, randomUUID()),
      );
      return id;
    });
    return this.get(id);
  }
  resume(id: string): PracticeRound {
    this.row(id);
    this.repo.db
      .prepare("UPDATE practice_rounds SET last_opened_at=? WHERE id=?")
      .run(this.timestamp(), id);
    return this.get(id);
  }
  private validateDraft(raw: unknown): PracticeRoundDraft {
    const d = objectBody(raw);
    fields(d, [
      "selected",
      "note",
      "questionRevision",
      "requestId",
      "elapsedMs",
      "phase",
    ]);
    if (
      !Array.isArray(d.selected) ||
      d.selected.length > 26 ||
      d.selected.some((v) => typeof v !== "string" || v.length > 10000) ||
      new Set(d.selected).size !== d.selected.length ||
      !(
        d.note === null ||
        (typeof d.note === "string" && d.note.length <= 50000)
      ) ||
      !(
        d.questionRevision === null ||
        (typeof d.questionRevision === "string" &&
          /^[a-f0-9]{16}$/.test(d.questionRevision))
      ) ||
      !token(d.requestId) ||
      !Number.isSafeInteger(d.elapsedMs) ||
      (d.elapsedMs as number) < 0 ||
      (d.elapsedMs as number) > 604800000 ||
      !["answer", "feedback"].includes(String(d.phase))
    )
      throw new HttpError(400, "练习草稿无效");
    return d as unknown as PracticeRoundDraft;
  }
  private normalizeDraft(
    questionId: string,
    draft: PracticeRoundDraft,
  ): PracticeRoundDraft {
    return {
      ...draft,
      note:
        draft.note === null
          ? null
          : this.repo.normalizeQuestionReferences(draft.note),
      questionRevision:
        draft.questionRevision === null
          ? null
          : this.repo.canonicalRevision(questionId, draft.questionRevision),
    };
  }
  /** Upgrade a browser's unsent backup without changing its round or learning data. */
  canonicalDraft(id: string, raw: unknown): PracticeRoundDraftIdentity {
    this.row(id);
    const body = objectBody(raw);
    fields(body, ["questionId", "draft", "inFlight"]);
    if (typeof body.questionId !== "string")
      throw new HttpError(400, "练习进度无效");
    const originalId = body.questionId;
    const questionId = this.repo.canonicalId(originalId);
    if (
      !this.repo.db
        .prepare(
          "SELECT 1 FROM practice_round_items WHERE round_id=? AND question_id=?",
        )
        .get(id, questionId)
    )
      throw new HttpError(400, "题目不在本轮中");
    const draft = this.normalizeDraft(
      originalId,
      this.validateDraft(body.draft),
    );
    let inFlight: { version: number; draft: PracticeRoundDraft } | undefined;
    if (body.inFlight !== undefined) {
      const pending = objectBody(body.inFlight);
      fields(pending, ["version", "draft"]);
      if (
        !Number.isSafeInteger(pending.version) ||
        (pending.version as number) < 0
      )
        throw new HttpError(400, "练习进度无效");
      inFlight = {
        version: pending.version as number,
        draft: this.normalizeDraft(
          originalId,
          this.validateDraft(pending.draft),
        ),
      };
    }
    return { questionId, draft, ...(inFlight ? { inFlight } : {}) };
  }
  checkpoint(id: string, raw: unknown) {
    const body = objectBody(raw);
    fields(body, [
      "version",
      "questionId",
      "draft",
      "moveTo",
      "retry",
      "reviewed",
    ]);
    if (
      !Number.isSafeInteger(body.version) ||
      (body.version as number) < 0 ||
      typeof body.questionId !== "string" ||
      (body.moveTo !== undefined && typeof body.moveTo !== "string") ||
      (body.retry !== undefined && body.retry !== true) ||
      (body.reviewed !== undefined && body.reviewed !== true)
    )
      throw new HttpError(400, "练习进度无效");
    const originalId = body.questionId;
    const input = {
      ...body,
      questionId: this.repo.canonicalId(originalId),
      ...(body.moveTo === undefined
        ? {}
        : { moveTo: this.repo.canonicalId(body.moveTo) }),
    } as unknown as PracticeRoundCheckpoint;
    const draft = input.draft
      ? this.normalizeDraft(originalId, this.validateDraft(input.draft))
      : undefined;
    transaction(this.repo.db, () => {
      const row = this.row(id);
      if (row.version !== input.version)
        throw new HttpError(
          409,
          "这轮练习已在其他页面更新，请重新载入后继续；本地草稿已保留。",
        );
      const current = this.currentItem(id, row.current_position);
      if (!current || current.question_id !== input.questionId)
        throw new HttpError(409, "本轮当前位置已改变，请重新载入");
      if (input.retry && input.moveTo && input.moveTo !== current.question_id)
        throw new HttpError(400, "重新作答只能重做当前题目");
      if (
        row.activity === "recitation" &&
        (input.retry ||
          (draft && (draft.selected.length || draft.phase !== "answer"))) &&
        !this.repo.recitationReview(input.questionId, id)
      )
        throw new HttpError(400, "背诵轮不接收作答或重做请求");
      if (input.reviewed && row.activity !== "recitation")
        throw new HttpError(400, "只有背诵轮可以保存阅读进度");
      if (input.reviewed)
        this.repo.db
          .prepare(
            "UPDATE practice_round_items SET reviewed_at=COALESCE(reviewed_at,?) WHERE round_id=? AND position=?",
          )
          .run(this.timestamp(), id, current.position);
      if (draft) {
        if (draft.phase !== current.phase)
          throw new HttpError(409, "已提交的答案不能被草稿覆盖");
        if (current.phase === "feedback") {
          // Older clients mint a new request ID when showing a regraded revision.
          // Accept its note and time only if it still describes this submission.
          const validIdentity =
            draft.questionRevision === current.question_revision
              ? draft.requestId === current.request_id
              : this.repo.db.prepare(
                  `SELECT 1 FROM attempts WHERE id=? AND question_id=?
                   AND grading_revision=? AND grading_revision<>question_revision`,
                ).get(current.attempt_id, input.questionId, draft.questionRevision);
          if (
            !validIdentity ||
            JSON.stringify([...draft.selected].sort()) !==
              JSON.stringify(JSON.parse(current.selected).sort())
          )
            throw new HttpError(409, "已提交的答案不能被草稿覆盖");
          this.repo.db
            .prepare("UPDATE practice_round_items SET note=?,elapsed_ms=? WHERE round_id=? AND position=?")
            .run(draft.note, draft.elapsedMs, id, current.position);
        } else {
          this.repo.db
            .prepare(
              "UPDATE practice_round_items SET selected=?,note=?,question_revision=?,request_id=?,elapsed_ms=? WHERE round_id=? AND position=?",
            )
            .run(
              JSON.stringify(draft.selected),
              draft.note,
              draft.questionRevision,
              draft.requestId,
              draft.elapsedMs,
              id,
              current.position,
            );
        }
      }
      let position = current.position;
      if (input.moveTo) {
        const target = this.repo.db
          .prepare(
            `SELECT i.position FROM practice_round_items i JOIN questions q ON q.id=i.question_id
           WHERE round_id=? AND i.question_id=? AND q.active=1`,
          )
          .get(id, input.moveTo);
        if (!target) throw new HttpError(400, "目标题目不在本轮中");
        position = target.position;
      }
      if (input.retry)
        this.repo.db
          .prepare(
            "UPDATE practice_round_items SET selected='[]',question_revision=NULL,request_id=?,elapsed_ms=0,phase='answer' WHERE round_id=? AND position=?",
          )
          .run(randomUUID(), id, position);
      const now = this.timestamp();
      this.repo.db
        .prepare(
          "UPDATE practice_rounds SET current_position=?,version=version+1,updated_at=?,last_opened_at=? WHERE id=?",
        )
        .run(position, now, now, id);
      this.updateStatus(id);
    });
    return this.progress(id);
  }
  private updateStatus(id: string) {
    this.repo.db
      .prepare(
        `UPDATE practice_rounds SET status=CASE WHEN EXISTS(SELECT 1 FROM practice_round_items i JOIN questions q ON q.id=i.question_id WHERE round_id=? AND q.active=1 AND (CASE WHEN practice_rounds.activity='recitation' THEN reviewed_at IS NULL ELSE attempt_id IS NULL OR phase='answer' END)) THEN 'active' ELSE 'completed' END WHERE id=?`,
      )
      .run(id, id);
  }
  attempt(id: string, questionId: string, input: AttemptInput) {
    const round = this.row(id);
    if (round.activity === "recitation" && !this.repo.recitationReview(this.repo.canonicalId(questionId), id))
      throw new HttpError(400, "首次背诵模式仅保存阅读进度");
    if (isCorrectionRound(round)) {
      // Old clients may submit practice mode. Round intent is authoritative for
      // new attempts, while idempotent retries retain the historical mode.
      const existing = this.repo.db
        .prepare("SELECT mode FROM attempts WHERE request_id=?")
        .get(input.requestId);
      input = {
        ...input,
        mode: (existing?.mode as AttemptInput["mode"]) ?? "correction",
      };
    }
    const expectedRevision =
      input.questionRevision === undefined
        ? undefined
        : this.repo.canonicalRevision(questionId, input.questionRevision);
    questionId = this.repo.canonicalId(questionId);
    const value = this.repo.attempt(questionId, input, {
      validate: (existing) => {
        const row = this.row(id);
        const item = this.repo.db
          .prepare(
            "SELECT * FROM practice_round_items WHERE round_id=? AND question_id=?",
          )
          .get(id, questionId) as Row | undefined;
        if (
          !item ||
          (existing
            ? item.attempt_id !== existing.id ||
              item.phase !== "feedback" ||
              item.request_id !== input.requestId
            : item.phase !== "answer" ||
              this.currentItem(id, row.current_position)?.question_id !==
                questionId ||
              item.request_id !== input.requestId ||
              JSON.stringify([...JSON.parse(item.selected)].sort()) !==
                JSON.stringify([...input.selected].sort()) ||
              item.question_revision !== expectedRevision)
        )
          throw new HttpError(409, "请先保存本轮作答草稿，再提交答案");
      },
      record: (attempt) => {
        const now = this.timestamp();
        this.repo.db
          .prepare(
            "UPDATE practice_round_items SET attempt_id=?,phase='feedback',selected=?,question_revision=?,elapsed_ms=? WHERE round_id=? AND question_id=?",
          )
          .run(
            attempt.id,
            JSON.stringify(attempt.selected),
            attempt.questionRevision,
            attempt.durationMs,
            id,
            questionId,
          );
        this.repo.db
          .prepare(
            "UPDATE practice_rounds SET version=version+1,updated_at=?,last_opened_at=? WHERE id=?",
          )
          .run(now, now, id);
        this.updateStatus(id);
      },
    });
    return { ...value, round: this.progress(id) };
  }
}
