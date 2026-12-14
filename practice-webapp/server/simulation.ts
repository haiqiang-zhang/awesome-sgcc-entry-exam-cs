import { paperTitle } from "../shared/paper-titles.ts";
import { isDeepStrictEqual } from "node:util";
import type { DatabaseSync } from "node:sqlite";
import type {
  ExamPaper,
  ExamPaperSummary,
  ExamReviewState,
  ExamSession,
  ExamSessionSummary,
  ExamCheckpoint,
  ExamResult,
} from "../shared/simulation.ts";
import { ANSWER_STATUSES } from "../shared/types.ts";
import { examAnswered } from "../shared/simulation.ts";
import { HttpError } from "./errors.ts";
import { transaction } from "./db.ts";
import { confirmedPaper } from "./exam-grading.ts";

type StoredSession = Omit<
  ExamSession,
  "serverNow" | "answered" | "count" | "paper"
> & { paper: ExamPaper };
export function validateExamPaper(paper: ExamPaper) {
  if (
    !paper.id ||
    !paper.title ||
    !Array.isArray(paper.questions) ||
    !paper.questions.length
  )
    throw new Error("试卷格式无效");
  const numbers = new Set<number>();
  const sourceIds = new Set<string>();
  for (const q of paper.questions) {
    const keys = q.options?.map((o) => o.key) ?? [];
    if (
      !Number.isInteger(q.number) ||
      q.number < 1 ||
      numbers.has(q.number) ||
      !q.sourceId ||
      sourceIds.has(q.sourceId) ||
      !q.stem ||
      !q.subjectId ||
      !q.subject ||
      !["single", "multiple", "true-false", "ordered"].includes(q.type) ||
      !(q.points > 0) ||
      new Set(keys).size !== keys.length ||
      keys.length < 2 ||
      !Array.isArray(q.answer) ||
      q.answer.some((k) => !keys.includes(k)) ||
      !ANSWER_STATUSES.includes(q.answerStatus) ||
      (q.answerStatus === "matched" && !q.answer.length)
    )
      throw new Error(`试卷 ${paper.id} 第 ${q.number} 题无效`);
    numbers.add(q.number);
    sourceIds.add(q.sourceId);
  }
}
export function paperSummary(p: ExamPaper, recordStatus: ExamPaperSummary["recordStatus"] = "unanswered"): ExamPaperSummary {
  const verified = p.questions.filter((q) => q.answerStatus === "matched");
  return {
    id: p.id,
    recordStatus,
    title: p.title,
    revision: p.revision,
    description: p.description,
    defaultMinutes: p.defaultMinutes,
    count: p.questions.length,
    maxScore: p.questions.reduce((n, q) => n + q.points, 0),
    gradeableCount: verified.length,
    gradeableScore: verified.reduce((n, q) => n + q.points, 0),
  };
}
export function gradeExam(
  paper: ExamPaper,
  selections: Record<string, string[]>,
): ExamResult {
  let earned = 0,
    gradeableScore = 0,
    correct = 0,
    wrong = 0,
    ungraded = 0,
    unanswered = 0;
  const items = paper.questions.map((q) => {
    const selected = selections[q.number] ?? [];
    if (!examAnswered(q, selected)) unanswered++;
    if (q.answerStatus !== "matched") {
      ungraded++;
      return { number: q.number, correct: null, earned: 0 };
    }
    gradeableScore += q.points;
    const equal =
      q.type === "ordered"
        ? JSON.stringify(selected) === JSON.stringify(q.answer)
        : [...selected].sort().join(",") === [...q.answer].sort().join(",");
    if (equal) {
      correct++;
      earned += q.points;
    } else wrong++;
    return { number: q.number, correct: equal, earned: equal ? q.points : 0 };
  });
  return {
    earned,
    gradeableScore,
    maxScore: paper.questions.reduce((n, q) => n + q.points, 0),
    correct,
    wrong,
    ungraded,
    unanswered,
    items,
  };
}
export function storedPaperTitle(db: DatabaseSync, id: string): string | undefined {
  const row = db.prepare("SELECT title FROM simulation_paper_titles WHERE paper_id=?").get(id);
  return typeof row?.title === "string" ? paperTitle(id, row.title, "saved") : undefined;
}

export function simulationQuestionIds(db: DatabaseSync, paperId: string) {
  const rows = db
    .prepare(
      "SELECT source_id,question_id FROM simulation_question_map WHERE paper_id=?",
    )
    .all(paperId);
  return new Map(rows.map((r) => [String(r.source_id), String(r.question_id)]));
}

export class SimulationStore {
  private papers: Map<string, ExamPaper>;
  constructor(
    private db: DatabaseSync,
    papers: ExamPaper[],
    private now = () => Date.now(),
  ) {
    this.papers = new Map(papers.map((p) => [p.id, p]));
    // Additive, independently versioned snapshots; existing learning tables are untouched.
    db.exec(
      "CREATE TABLE IF NOT EXISTS simulation_sessions (id TEXT PRIMARY KEY, body TEXT NOT NULL)",
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS simulation_grading_confirmations (paper_id TEXT NOT NULL, number INTEGER NOT NULL, question TEXT NOT NULL, PRIMARY KEY(paper_id,number))",
    );
    db.exec("CREATE TABLE IF NOT EXISTS simulation_paper_titles (paper_id TEXT PRIMARY KEY, title TEXT NOT NULL)");
    // Old edits renamed the linked external record and its review snapshot, not the catalog.
    // Reuse only an unambiguous title from the existing stable association, never match by name.
    const legacy = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mock_exams'").get() ? db.prepare(`
      SELECT json_extract(s.body,'$.paperId') AS paper_id,
             min(json_extract(m.body,'$.title')) AS title
      FROM mock_exams m JOIN simulation_sessions s ON m.id=s.id
      WHERE m.deleted=0 AND json_extract(s.body,'$.origin')='external'
        AND json_extract(s.body,'$.status')='submitted'
        AND json_type(m.body,'$.title')='text'
      GROUP BY paper_id
      HAVING count(DISTINCT json_extract(m.body,'$.title'))=1
        AND min(json_extract(m.body,'$.title') IS json_extract(s.body,'$.title'))=1
    `).all() : [];
    const recover = db.prepare("INSERT OR IGNORE INTO simulation_paper_titles VALUES (?,?)");
    for (const row of legacy) {
      const source = this.papers.get(String(row.paper_id));
      const title = String(row.title).trim();
      if (source && title && title.length <= 160 && paperTitle(source.id, title) !== source.title)
        recover.run(source.id, title);
    }
  }
  paperTitle(id: string): string | undefined {
    const source = this.papers.get(id);
    if (!source) return undefined;
    return storedPaperTitle(this.db, id) ?? source.title;
  }
  renamePaper(id: string, title: string) {
    if (!this.papers.has(id)) throw new HttpError(400, "所关联的试卷不存在");
    this.db.prepare(`INSERT INTO simulation_paper_titles(paper_id,title) VALUES(?,?)
      ON CONFLICT(paper_id) DO UPDATE SET title=excluded.title`).run(id,title);
  }
  catalog() {
    // Manual scores and older imports can link to the paper through different
    // records. Use stable IDs just as the paper's history does.
    const rows = this.db.prepare(`
      WITH evidence AS (
        SELECT COALESCE(json_extract(s.body,'$.paperId'), json_extract(m.body,'$.paperId')) AS paper_id, 2 AS priority
        FROM mock_exams m LEFT JOIN simulation_sessions s ON s.id=m.id
          AND json_extract(s.body,'$.origin')='external' AND json_extract(s.body,'$.status')='submitted'
        WHERE m.deleted=0
        UNION ALL
        SELECT json_extract(s.body,'$.paperId'),
          CASE WHEN json_extract(s.body,'$.status')='submitted' OR
            (json_extract(s.body,'$.status')='active' AND json_extract(s.body,'$.deadline')<=?)
            THEN 2 ELSE 1 END
        FROM simulation_sessions s
        WHERE json_extract(s.body,'$.origin') IS NOT 'external' AND EXISTS (
          SELECT 1 FROM json_each(s.body,'$.selections') a, json_each(a.value) choice
          WHERE choice.value<>'' AND NOT EXISTS (
            SELECT 1 FROM json_each(s.body,'$.paper.questions') q
            WHERE json_extract(q.value,'$.number')=CAST(a.key AS INTEGER)
              AND json_extract(q.value,'$.fullCredit')=1
          )
        )
      )
      SELECT paper_id, MAX(priority) AS priority FROM evidence WHERE paper_id IS NOT NULL GROUP BY paper_id
    `).all(this.now());
    const statuses = new Map<string, ExamPaperSummary["recordStatus"]>(
      rows.map(row => [String(row.paper_id), row.priority === 2 ? "recorded" : "in-progress"]),
    );
    return [...this.papers.values()].map((p) => {
      const summary = paperSummary(confirmedPaper(this.db, p), statuses.get(p.id));
      const title = this.paperTitle(p.id) ?? p.title;
      return title === p.title ? summary : { ...summary, title };
    });
  }
  private read(id: string): StoredSession {
    const row = this.db
      .prepare("SELECT body FROM simulation_sessions WHERE id=?")
      .get(id);
    if (!row) throw new HttpError(404, "考试记录不存在");
    const session: StoredSession = JSON.parse(row.body as string);
    if (session.status !== "submitted") {
      const paper = this.papers.get(session.paperId);
      for (const current of paper?.questions ?? []) {
        if (!current.acceptSingleChoiceCorrection || current.type !== "single" ||
            current.answerStatus !== "matched" || current.answer.length !== 1)
          continue;
        const prior = session.paper.questions.find(
          (item) => item.sourceId === current.sourceId && item.number === current.number,
        );
        if (
          !prior || prior.type !== "multiple" || prior.points !== current.points ||
          prior.stem !== current.stem || prior.answerStatus !== "matched" ||
          prior.fullCredit !== current.fullCredit ||
          !isDeepStrictEqual(prior.answer, current.originalAnswer) ||
          !prior.answer.includes(current.answer[0]) ||
          !isDeepStrictEqual(prior.options, current.options)
        ) continue;
        // Repair controls and future grading together, preserving all saved selections.
        // The session is only persisted by the ordinary checkpoint/submit workflow.
        prior.type = current.type;
        prior.answer = [...current.answer];
        prior.explanation = current.explanation;
      }
    }
    return session;
  }
  private save(s: StoredSession) {
    this.db
      .prepare(
        "INSERT INTO simulation_sessions(id,body) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
      )
      .run(s.id, JSON.stringify(s));
  }
  private finish(s: StoredSession, reason: "manual" | "timeout") {
    if (s.status === "submitted") return;
    s.status = "submitted";
    s.submitReason = reason;
    s.submittedAt = reason === "timeout" ? s.deadline : this.now();
    s.result = gradeExam(s.paper, s.selections);
    s.version++;
    this.save(s);
  }
  private expire(s: StoredSession, now = this.now()) {
    if (s.status === "active" && now >= s.deadline) this.finish(s, "timeout");
  }
  private summary(s: StoredSession): ExamSessionSummary {
    const { paper, selections, starred, current, ...rest } = s;
    return {
      ...rest,
      title: this.paperTitle(s.paperId) ?? s.title,
      count: paper.questions.length,
      answered: paper.questions.filter((q) =>
        examAnswered(q, selections[q.number]),
      ).length,
    };
  }
  private view(s: StoredSession): ExamSession {
    const ids = simulationQuestionIds(this.db, s.paperId);
    const saved = new Map<string, ExamReviewState>();
    const clarifications = new Map(
      (this.papers.get(s.paperId)?.questions ?? [])
        .filter((item) => item.previousStems?.length || item.previousOptions?.length)
        .map((item) => [item.sourceId, item]),
    );
    if (s.status === "submitted") {
      const questionIds = s.paper.questions
        .map((q) => ids.get(q.sourceId) ?? q.questionId)
        .filter(Boolean);
      if (questionIds.length) {
        for (const row of this.db
          .prepare(
            `SELECT question_id, favorite, note FROM question_state
          WHERE question_id IN (SELECT value FROM json_each(?))`,
          )
          .iterate(JSON.stringify(questionIds))) {
          saved.set(String(row.question_id), {
            favorite: !!row.favorite,
            note: String(row.note),
          });
        }
      }
    }
    return {
      ...this.summary(s),
      serverNow: this.now(),
      current: s.current,
      selections: s.selections,
      starred: s.starred,
      paper: {
        ...s.paper,
        title: this.paperTitle(s.paperId) ?? s.paper.title,
        questions: s.paper.questions.map((snapshot) => {
          const {
            previousStems: _previousStems,
            previousOptions: _previousOptions,
            acceptSingleChoiceCorrection: _acceptSingleChoiceCorrection,
            ...printed
          } = snapshot;
          const q = {
            ...printed,
            questionId: ids.get(snapshot.sourceId) ?? snapshot.questionId,
          };
          const current = clarifications.get(snapshot.sourceId);
          if (
            current &&
            current.number === snapshot.number &&
            current.type === snapshot.type &&
            current.points === snapshot.points &&
            current.answerStatus === snapshot.answerStatus &&
            current.fullCredit === snapshot.fullCredit &&
            isDeepStrictEqual(current.answer, snapshot.answer)
          ) {
            const clarifyStem =
              current.previousStems?.includes(snapshot.stem) &&
              isDeepStrictEqual(current.options, snapshot.options);
            const clarifyOptions =
              current.stem === snapshot.stem &&
              isDeepStrictEqual(current.previousOptions, snapshot.options) &&
              isDeepStrictEqual(
                current.options.map((item) => item.key),
                snapshot.options.map((item) => item.key),
              );
            // Editorial repairs only. Do not rewrite the sitting or regrade it.
            if (clarifyStem || clarifyOptions) {
              q.stem = current.stem;
              q.options = current.options;
              q.explanation = current.explanation;
            }
          }
          if (s.status === "submitted")
            return q.questionId
              ? {
                  ...q,
                  review: saved.get(q.questionId) ?? {
                    favorite: false,
                    note: "",
                  },
                }
              : q;
          const {
            answer,
            originalAnswer,
            answerStatus,
            explanation,
            answerPages,
            references,
            issues,
            ...question
          } = q;
          return question;
        }),
      },
    };
  }
  list(): ExamSessionSummary[] {
    return transaction(this.db, () =>
      (
        this.db.prepare("SELECT id FROM simulation_sessions").all() as {
          id: string;
        }[]
      )
        .map((r) => {
          const s = this.read(r.id);
          this.expire(s);
          return this.summary(s);
        })
        .sort((a, b) => b.startedAt - a.startedAt),
    );
  }
  start(id: unknown, paperId: unknown, minutes: unknown): ExamSession {
    if (
      typeof id !== "string" ||
      !/^[a-zA-Z0-9_-]{8,128}$/.test(id) ||
      typeof paperId !== "string" ||
      typeof minutes !== "number" ||
      !Number.isInteger(minutes) ||
      minutes < 1 ||
      minutes > 480
    )
      throw new HttpError(400, "考试时长须为 1–480 分钟的整数，且请求编号有效");
    return transaction(this.db, () => {
      if (
        this.db.prepare("SELECT 1 FROM simulation_sessions WHERE id=?").get(id)
      ) {
        const prior = this.read(id);
        if (prior.paperId !== paperId || prior.minutes !== minutes)
          throw new HttpError(409, "请求编号已用于另一场考试");
        this.expire(prior);
        return this.view(prior);
      }
      if (this.db.prepare("SELECT 1 FROM mock_exams WHERE id=?").get(id))
        throw new HttpError(409, "请求编号已用于另一场考试");
      const paper = this.papers.get(paperId);
      if (!paper) throw new HttpError(404, "试卷不存在");
      const startedAt = this.now();
      const snapshot = structuredClone(confirmedPaper(this.db, paper));
      snapshot.title = this.paperTitle(paperId) ?? paper.title;
      const ids = simulationQuestionIds(this.db, paper.id);
      for (const q of snapshot.questions)
        q.questionId = ids.get(q.sourceId) ?? q.questionId;
      const s: StoredSession = {
        id,
        paperId,
        title: snapshot.title,
        version: 1,
        status: "active",
        minutes,
        startedAt,
        deadline: startedAt + minutes * 60_000,
        submittedAt: null,
        submitReason: null,
        result: null,
        current: 0,
        selections: Object.fromEntries(snapshot.questions.filter((q) => q.fullCredit).map((q) => [q.number, [...q.answer]])),
        starred: [],
        paper: snapshot,
      };
      this.save(s);
      return this.view(s);
    });
  }
  get(id: string): ExamSession {
    return transaction(this.db, () => {
      const s = this.read(id);
      this.expire(s);
      return this.view(s);
    });
  }
  reviewQuestionId(id: string, number: number): string {
    const s = this.read(id);
    this.expire(s);
    if (s.status !== "submitted")
      throw new HttpError(409, "交卷后可以收藏和编辑笔记");
    const q = s.paper.questions.find((question) => question.number === number);
    const canonical =
      q &&
      (simulationQuestionIds(this.db, s.paperId).get(q.sourceId) ??
        q.questionId);
    if (!canonical) throw new HttpError(404, "这场考试没有对应的题目");
    return canonical;
  }
  setTimer(
    id: string,
    status: "paused" | "active",
    version: unknown,
  ): ExamSession {
    return transaction(this.db, () => {
      const s = this.read(id);
      const now = this.now();
      this.expire(s, now);
      if (s.status === "submitted" || s.status === status) return this.view(s);
      if (s.version !== version)
        throw new HttpError(409, "考试已更新，请重新加载");
      if (status === "paused") {
        s.pausedAt = now;
      } else {
        if (s.pausedAt == null) throw new HttpError(409, "缺少暂停时间");
        s.deadline += now - s.pausedAt;
        delete s.pausedAt;
      }
      s.status = status;
      s.version++;
      this.save(s);
      return this.view(s);
    });
  }
  checkpoint(id: string, input: ExamCheckpoint): ExamSession {
    return transaction(this.db, () => {
      const s = this.read(id);
      this.expire(s);
      if (s.status !== "active") return this.view(s);
      if (input.version !== s.version)
        throw new HttpError(409, "考试已在其他窗口更新，请重新加载后作答");
      if (input.current !== undefined) {
        if (
          !Number.isInteger(input.current) ||
          input.current < 0 ||
          input.current >= s.paper.questions.length
        )
          throw new HttpError(400, "题号位置无效");
        s.current = input.current;
      }
      if (input.question !== undefined) {
        const q = s.paper.questions.find((q) => q.number === input.question);
        if (!q) throw new HttpError(400, "题号不存在");
        if (input.selected !== undefined) {
          if (q.fullCredit && JSON.stringify(input.selected) !== JSON.stringify(q.answer))
            throw new HttpError(409, "本题按卷内规则自动给分");
          const a = input.selected,
            keys = q.options.map((o) => o.key);
          if (
            !Array.isArray(a) ||
            a.some(
              (k) =>
                typeof k !== "string" ||
                (!keys.includes(k) && !(q.type === "ordered" && k === "")),
            ) ||
            (q.type === "ordered"
              ? a.length !== 3
              : new Set(a).size !== a.length ||
                a.length > (q.type === "multiple" ? keys.length : 1))
          )
            throw new HttpError(400, "选项无效");
          s.selections[q.number] = a;
        }
        if (input.starred !== undefined) {
          if (typeof input.starred !== "boolean")
            throw new HttpError(400, "星标状态无效");
          s.starred = s.starred.filter((n) => n !== q.number);
          if (input.starred) s.starred.push(q.number);
        }
      } else if (input.selected !== undefined || input.starred !== undefined)
        throw new HttpError(400, "缺少题号");
      s.version++;
      this.save(s);
      return this.view(s);
    });
  }
  submit(id: string, version: unknown): ExamSession {
    return transaction(this.db, () => {
      const s = this.read(id);
      this.expire(s);
      if (s.status === "active") {
        if (s.version !== version)
          throw new HttpError(409, "考试已更新，请重新加载后交卷");
        this.finish(s, "manual");
      }
      return this.view(s);
    });
  }
}
