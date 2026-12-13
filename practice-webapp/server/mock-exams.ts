import { belongsToBank, primaryBank } from "../shared/question-banks.ts";
import type {
  MockExam,
  MockExamInput,
  MockSubject,
  MockWrong,
} from "../shared/analytics.ts";
import {
  mockExamSummary,
  type MockExamSummary,
  type MockWrongListItem,
  type MockWrongPage,
} from "../shared/mock-exams.ts";
import { canonicalExamSubjectId, examSubjectScores, type ExamSession } from "../shared/simulation.ts";
import { simulationQuestionIds, storedPaperTitle, type SimulationStore } from "./simulation.ts";
import type { Repository } from "./repository.ts";
import { HttpError } from "./errors.ts";
import { transaction } from "./db.ts";
import { syncExamErrorLinks } from "./external-errors.ts";

type Row = {
  id: string;
  body: string;
  version: number;
  created_at: string;
  updated_at: string;
  deleted: number;
};
const uuid = /^[a-zA-Z0-9_-]{8,128}$/;
function object(value: unknown, fields: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new HttpError(400, "记录格式无效");
  const obj = value as Record<string, unknown>;
  if (Object.keys(obj).some((key) => !fields.includes(key)))
    throw new HttpError(400, "记录包含未知字段");
  return obj;
}
function text(
  value: unknown,
  label: string,
  limit = 500,
  required = false,
): string {
  if (typeof value !== "string" || value.length > limit || value.includes("\0"))
    throw new HttpError(400, `${label}格式无效或过长`);
  const result = value.trim();
  if (required && !result) throw new HttpError(400, `请填写${label}`);
  return result;
}
function number(
  value: unknown,
  label: string,
  max: number,
  optional = false,
  integer = false,
): number | null {
  if (optional && value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > max ||
    (integer && !Number.isSafeInteger(value))
  )
    throw new HttpError(
      400,
      `${label}必须为 0–${max} ${integer ? "的整数" : "之间的数字"}`,
    );
  return value;
}
function list(value: unknown, limit: number): unknown[] {
  if (!Array.isArray(value) || value.length > limit)
    throw new HttpError(400, `条目数量不能超过 ${limit}`);
  return value;
}
function fromRow(row: Row): MockExam {
  return {
    ...JSON.parse(row.body),
    id: row.id,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
/** Validated external records, optimistic concurrency and retry-safe creation in one module. */
export class MockExamStore {
  constructor(private repo: Repository, private papers?: SimulationStore) {}
  private displayName(paperId: string | null | undefined, fallback: string) {
    return (paperId && (this.papers?.paperTitle(paperId) ?? storedPaperTitle(this.repo.db, paperId))) || fallback;
  }
  private row(id: string): Row | undefined {
    return this.repo.db
      .prepare("SELECT * FROM mock_exams WHERE id=?")
      .get(id) as Row | undefined;
  }
  private records(id?: string): MockExam[] {
    const rows = this.repo.db
      .prepare(
        `
      SELECT m.*, s.id AS session_id, json_extract(s.body,'$.paperId') AS linked_paper_id, json_array_length(s.body, '$.paper.questions') AS review_count,
        json_extract(s.body,'$.result.earned') AS reviewed_score,
        json_extract(s.body,'$.result.gradeableScore') AS reviewed_max,
        json_extract(s.body,'$.result.maxScore') AS paper_max,
        json_extract(s.body,'$.result.ungraded') AS ungraded_count
      FROM mock_exams m LEFT JOIN simulation_sessions s ON s.id=m.id
        AND json_extract(s.body,'$.origin')='external' AND json_extract(s.body,'$.status')='submitted'
      WHERE m.deleted=0 ${id === undefined ? "" : "AND m.id=?"}
      ORDER BY m.created_at DESC, m.id
    `,
      )
      .all(...(id === undefined ? [] : [id])) as (Row & {
      session_id: string | null;
      linked_paper_id: string | null;
      review_count: number | null;
      reviewed_score: number | null;
      reviewed_max: number | null;
      paper_max: number | null;
      ungraded_count: number | null;
    })[];
    return rows.map((row) => {
      const record = fromRow(row);
      const paperId = row.linked_paper_id ?? record.paperId;
      return {
        ...record,
        ...(paperId ? { paperId, title: this.displayName(paperId, record.title) } : {}),
        ...(row.session_id
          ? { simulationSessionId: row.session_id, reviewCount: row.review_count ?? 0 }
          : {}),
        // Annotate a partial external result only when the record explicitly uses
        // the reviewed scoring basis. Never recalculate an imported final score.
        ...(row.ungraded_count && row.paper_max !== null &&
          row.paper_max > record.maxScore &&
          row.reviewed_score === record.score && row.reviewed_max === record.maxScore
          ? { paperMaxScore: row.paper_max, ungradedCount: row.ungraded_count }
          : {}),
      };
    });
  }
  private onlineRecords(id?: string): MockExam[] {
    // The optional namespace also preserves both sides of a pre-existing legacy ID collision.
    const rows = this.repo.db
      .prepare(
        `
      SELECT s.id, s.body, m.id AS collision FROM simulation_sessions s
      LEFT JOIN mock_exams m ON s.id=m.id
      WHERE json_extract(s.body,'$.status')='submitted' AND json_extract(s.body,'$.origin') IS NOT 'external'
        AND json_type(s.body,'$.result.gradeableScore') IN ('integer','real')
        ${id === undefined ? "" : "AND s.id=?"}
    `,
      )
      .all(...(id === undefined ? [] : [id.replace(/^online:/, "")]));
    const questionMaps = new Map<string, Map<string, string>>();
    return rows
      .map((row) => {
        const run: ExamSession = JSON.parse(String(row.body));
        const result = run.result!;
        const sessionId = String(row.id);
        const submitted = new Date(run.submittedAt!).toISOString();
        const grades = new Map(result.items.map((item) => [item.number, item]));
        let ids = questionMaps.get(run.paperId);
        if (!ids) {
          ids = simulationQuestionIds(this.repo.db, run.paperId);
          questionMaps.set(run.paperId, ids);
        }
        const subjects = examSubjectScores(run.paper.questions, grades).map(
          (s) => {
            const total = s.correct + s.wrong;
            return {
              subjectId: s.subjectId,
              subjectName: s.subject,
              accuracy: total ? (100 * s.correct) / total : null,
              correctCount: s.correct,
              totalCount: total,
            };
          },
        );
        const wrongQuestions: MockWrong[] = run.paper.questions
          .filter((q) => grades.get(q.number)?.correct === false)
          .map((q) => ({
            id: `simulation-${q.number}`,
            sourceNumber: q.number,
            subjectId: canonicalExamSubjectId(q.subjectId),
            subjectName: q.subject,
            questionId: ids.get(q.sourceId) ?? q.questionId ?? null,
            bankId: null,
            chapterId: null,
            content: q.stem,
            yourAnswer: run.selections[q.number]?.join("、") || "未作答",
            correctAnswer: q.answer?.join("、") ?? "",
            explanation: q.explanation ?? "",
            reviewed: false,
          }));
        return {
          id: row.collision ? `online:${sessionId}` : sessionId,
          title: this.displayName(run.paperId, run.title),
          paperId: run.paperId,
          platform: "SGCC 模拟考试",
          date: new Date(run.submittedAt! + 8 * 3600000)
            .toISOString()
            .slice(0, 10),
          score: result.earned,
          maxScore: result.gradeableScore,
          paperMaxScore: result.maxScore,
          ungradedCount: result.ungraded,
          simulationSessionId: sessionId,
          reviewCount: run.paper.questions.length,
          subjects,
          wrongQuestions,
          note: "",
          readOnly: true,
          version: run.version,
          createdAt: new Date(run.startedAt).toISOString(),
          updatedAt: submitted,
        };
      })
      .filter((exam) => id === undefined || exam.id === id);
  }
  list(): MockExam[] {
    const exams = [...this.records(), ...this.onlineRecords()].sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.createdAt.localeCompare(a.createdAt) ||
        a.id.localeCompare(b.id),
    );
    return this.withCorrectionState(exams);
  }
  exportData() {
    // Keep the stored external record and the actual submitted paper. Analytics projections can be rebuilt.
    const rows = this.repo.db
      .prepare("SELECT * FROM mock_exams WHERE deleted=0 ORDER BY id")
      .all() as Row[];
    const submissions = this.repo.db
      .prepare(
        "SELECT body FROM simulation_sessions WHERE json_extract(body,'$.status')='submitted' ORDER BY id",
      )
      .all();
    return {
      mockExams: this.withCorrectionState(rows.map(fromRow)),
      simulationSessions: submissions.map((s) => JSON.parse(String(s.body))),
      simulationPaperTitles: this.repo.db.prepare("SELECT paper_id AS paperId,title FROM simulation_paper_titles ORDER BY paper_id").all(),
    };
  }
  private withCorrectionState(exams: MockExam[]): MockExam[] {
    const ids = [
      ...new Set(
        exams.flatMap((exam) =>
          exam.wrongQuestions.flatMap((wrong) =>
            wrong.questionId ? [this.repo.canonicalId(wrong.questionId)] : [],
          ),
        ),
      ),
    ];
    const states = this.repo.stateMap(ids);
    return exams.map((exam) => ({
      ...exam,
      wrongQuestions: exam.wrongQuestions.map((wrong) => {
        const questionId = wrong.questionId
          ? this.repo.canonicalId(wrong.questionId)
          : null;
        return {
          ...wrong,
          questionId,
          reviewed: questionId ? !!states.get(questionId)?.corrected : false,
        };
      }),
    }));
  }
  get(id: string): MockExam {
    const exam = this.records(id)[0] ?? this.onlineRecords(id)[0];
    if (!exam) throw new HttpError(404, "模考记录不存在或已删除");
    return this.withCorrectionState([exam])[0];
  }
  summaries(): MockExamSummary[] {
    return this.list().map(mockExamSummary);
  }
  wrongQuestions(options: {
    examId?: string;
    subjectId?: string;
    status?: string;
    page?: string;
    pageSize?: string;
  }): MockWrongPage {
    const pageNumber = (
      value: string | undefined,
      fallback: number,
      max: number,
    ) => {
      if (value === undefined) return fallback;
      if (!/^[1-9]\d*$/.test(value) || Number(value) > max)
        throw new HttpError(400, "分页参数无效");
      return Number(value);
    };
    const requestedPage = pageNumber(options.page, 1, 1000000);
    const pageSize = pageNumber(options.pageSize, 10, 50);
    const status = options.status ?? "all";
    if (!["all", "pending", "reviewed"].includes(status))
      throw new HttpError(400, "复习状态无效");
    const exams = options.examId ? [this.get(options.examId)] : this.list();
    const names = new Map(
      this.repo.contentCatalog(true).subjects.map((s) => [s.id, s.name]),
    );
    const allItems: MockWrongListItem[] = exams.flatMap((exam) =>
      exam.wrongQuestions.map((wrong) => ({
        ...wrong,
        examId: exam.id,
        examTitle: exam.title,
        examDate: exam.date,
        examVersion: exam.version,
        subjectName:
          exam.subjects.find((s) => s.subjectId === wrong.subjectId)
            ?.subjectName ??
          names.get(wrong.subjectId) ??
          wrong.subjectName ??
          wrong.subjectId,
      })),
    );
    const subjectCounts = new Map<string, MockWrongPage["subjects"][number]>();
    for (const item of allItems) {
      const entry = subjectCounts.get(item.subjectId) ?? {
        id: item.subjectId,
        name: item.subjectName,
        total: 0,
        pending: 0,
        reviewed: 0,
      };
      entry.total++;
      entry[item.reviewed ? "reviewed" : "pending"]++;
      subjectCounts.set(item.subjectId, entry);
    }
    const scoped = allItems.filter(
      (w) => !options.subjectId || w.subjectId === options.subjectId,
    );
    const pending = scoped.filter((w) => !w.reviewed).length;
    const items = scoped.filter(
      (w) => status === "all" || w.reviewed === (status === "reviewed"),
    );
    const page = Math.min(
      requestedPage,
      Math.max(1, Math.ceil(items.length / pageSize)),
    );
    return {
      items: items.slice((page - 1) * pageSize, page * pageSize),
      total: items.length,
      page,
      pageSize,
      pending,
      reviewed: scoped.length - pending,
      subjects: [...subjectCounts.values()],
    };
  }
  validate(value: unknown): MockExamInput {
    const v = object(value, [
      "title",
      "paperId",
      "platform",
      "date",
      "score",
      "maxScore",
      "note",
      "subjects",
      "wrongQuestions",
      "source",
    ]);
    const title = text(v.title, "模考名称", 160, true),
      platform = text(v.platform, "平台", 160);
    const date = text(v.date, "日期", 10, true);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      throw new HttpError(400, "模考日期无效");
    const maxScore = number(v.maxScore, "满分", 10000)!;
    const score = number(v.score, "成绩", maxScore)!;
    if (!maxScore) throw new HttpError(400, "满分必须大于 0");
    const catalog = this.repo.contentCatalog(true);
    const subjectIds = new Set(catalog.subjects.map((s) => s.id));
    const seenSubjects = new Set<string>();
    const subjects: MockSubject[] = list(v.subjects, 100).map((value) => {
      const s = object(value, [
        "subjectId",
        "subjectName",
        "accuracy",
        "correctCount",
        "totalCount",
      ]);
      const subjectId = text(s.subjectId, "科目", 128, true);
      const subjectName =
        s.subjectName === undefined
          ? undefined
          : text(s.subjectName, "科目名称", 128, true);
      if (!subjectIds.has(subjectId) && !subjectName)
        throw new HttpError(400, "题库外科目需要填写科目名称");
      if (seenSubjects.has(subjectId))
        throw new HttpError(400, "同一科目只能填写一次");
      seenSubjects.add(subjectId);
      const correctCount = number(
        s.correctCount,
        "答对题数",
        100000,
        true,
        true,
      );
      const totalCount = number(s.totalCount, "题目总数", 100000, true, true);
      let accuracy = number(s.accuracy, "正确率", 100, true);
      if ((correctCount === null) !== (totalCount === null))
        throw new HttpError(400, "答对题数和题目总数需同时填写");
      if (totalCount !== null) {
        if (!totalCount || correctCount! > totalCount)
          throw new HttpError(400, "题目总数必须大于 0，答对题数不能超过总数");
        const derived = (100 * correctCount!) / totalCount;
        if (accuracy !== null && Math.abs(accuracy - derived) > 0.11)
          throw new HttpError(400, "正确率与题数不一致");
        accuracy = derived;
      }
      if (accuracy === null)
        throw new HttpError(400, "请填写科目正确率或答对题数 / 总题数");
      return {
        subjectId,
        ...(subjectName ? { subjectName } : {}),
        accuracy,
        correctCount,
        totalCount,
      };
    });
    const subject = (value: unknown) => {
      const id = text(value, "科目", 128, true);
      if (!subjectIds.has(id) && !seenSubjects.has(id))
        throw new HttpError(400, "请选择有效科目或先填写模考科目名称");
      return id;
    };
    const activeQuestions = new Map(this.repo.all().map((q) => [q.id, q]));
    const wrongIds = new Set<string>();
    const wrongNumbers = new Set<number>();
    const wrongQuestions: MockWrong[] = list(v.wrongQuestions, 300).map(
      (value) => {
        const w = object(value, [
          "id",
          "subjectId",
          "subjectName",
          "sourceNumber",
          "bankId",
          "chapterId",
          "questionId",
          "content",
          "yourAnswer",
          "correctAnswer",
          "explanation",
          "reviewed",
        ]);
        const id = text(w.id, "错题编号", 128, true);
        if (!uuid.test(id) || wrongIds.has(id))
          throw new HttpError(400, "错题记录编号无效或重复");
        wrongIds.add(id);
        const subjectId = subject(w.subjectId);
        const subjectName =
          w.subjectName === undefined
            ? undefined
            : text(w.subjectName, "科目名称", 128, true);
        const sourceNumber =
          w.sourceNumber === undefined
            ? undefined
            : number(w.sourceNumber, "原题序号", 100000, false, true)!;
        if (sourceNumber !== undefined) {
          if (!sourceNumber || wrongNumbers.has(sourceNumber))
            throw new HttpError(400, "原题序号无效或重复");
          wrongNumbers.add(sourceNumber);
        }
        const questionId =
          w.questionId === null
            ? null
            : this.repo.canonicalId(text(w.questionId, "关联题号", 200, true));
        let bankId =
          w.bankId === null ? null : text(w.bankId, "题库", 128, true);
        let chapterId =
          w.chapterId === null ? null : text(w.chapterId, "章节", 128, true);
        if (questionId) {
          const q = activeQuestions.get(questionId);
          if (!q || q.subjectId !== subjectId)
            throw new HttpError(400, "关联题号不存在，或与选择的科目不一致");
          if (bankId !== null && !belongsToBank(q, bankId))
            throw new HttpError(400, "关联题号不属于选择的题库");
          bankId = primaryBank(q, bankId ?? undefined).id;
          chapterId = q.chapterId;
        } else if (bankId !== null) {
          const s = catalog.banks
            .find((b) => b.id === bankId)
            ?.subjects.find((s) => s.id === subjectId);
          if (
            !s ||
            (chapterId !== null && !s.chapters.some((c) => c.id === chapterId))
          )
            throw new HttpError(400, "错题的题库或章节无效");
        } else if (chapterId !== null)
          throw new HttpError(400, "选择章节前请先选择题库");
        const content = text(w.content, "错题题干或知识点", 20000, !questionId);
        if (typeof w.reviewed !== "boolean")
          throw new HttpError(400, "复习状态无效");
        return {
          id,
          subjectId,
          ...(subjectName ? { subjectName } : {}),
          ...(sourceNumber === undefined ? {} : { sourceNumber }),
          questionId,
          bankId,
          chapterId,
          content,
          yourAnswer: text(w.yourAnswer, "我的答案", 5000),
          correctAnswer: text(w.correctAnswer, "参考答案", 5000),
          explanation: text(w.explanation, "解析与复习笔记", 20000),
          reviewed: w.reviewed,
        };
      },
    );
    let source: MockExamInput["source"];
    if (v.source !== undefined) {
      const s = object(v.source, ["provider", "recordId", "url"]);
      const url = text(s.url, "来源链接", 4000, true);
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw new HttpError(400, "来源链接无效");
      }
      if (
        !["http:", "https:"].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password
      )
        throw new HttpError(400, "来源链接必须为 HTTP 或 HTTPS 地址");
      source = {
        provider: text(s.provider, "来源平台", 160, true),
        recordId: text(s.recordId, "来源记录编号", 500, true),
        url,
      };
    }
    const paperId = v.paperId === undefined || v.paperId === null
      ? v.paperId : text(v.paperId, "试卷", 200, true);
    if (paperId && !this.papers?.paperTitle(paperId))
      throw new HttpError(400, "所关联的试卷不存在");
    return {
      title,
      ...(paperId === undefined ? {} : { paperId }),
      platform,
      date,
      score,
      maxScore,
      note: text(v.note, "模考备注", 20000),
      subjects,
      wrongQuestions,
      ...(source ? { source } : {}),
    };
  }
  reviewWrong(
    _id: string,
    _wrongId: string,
    _version: unknown,
    _reviewed: unknown,
  ): never {
    throw new HttpError(
      409,
      "请通过题目练习提交答案完成订正，不能手动标记已订正",
    );
  }
  create(id: unknown, input: unknown): MockExam {
    if (typeof id !== "string" || !uuid.test(id))
      throw new HttpError(400, "模考记录编号无效");
    const record = this.validate(input);
    const body = JSON.stringify(record);
    return transaction(this.repo.db, () => {
      const existing = this.row(id);
      if (existing) {
        if (existing.deleted || existing.body !== body)
          throw new HttpError(409, "记录已保存或已删除，请刷新后查看");
        return this.get(id);
      }
      if (
        this.repo.db
          .prepare("SELECT 1 FROM simulation_sessions WHERE id=?")
          .get(id)
      )
        throw new HttpError(409, "该编号已被模拟考试使用");
      const now = new Date().toISOString();
      this.repo.db
        .prepare(
          "INSERT INTO mock_exams(id,body,created_at,updated_at) VALUES(?,?,?,?)",
        )
        .run(id, body, now, now);
      syncExamErrorLinks(this.repo, id, JSON.parse(body));
      return this.get(id);
    });
  }
  updateNote(id: string, version: unknown, value: unknown): MockExam {
    const note = text(value, "模考备注", 20000);
    return transaction(this.repo.db, () => {
      const row = this.row(id);
      if (!row || row.deleted) throw new HttpError(404, "模考记录不存在或已删除");
      if (row.version !== version) throw new HttpError(409, "记录已更新，请刷新后再修改备注");
      const body = JSON.parse(row.body);
      if (body.note !== note) {
        body.note = note;
        this.repo.db.prepare("UPDATE mock_exams SET body=?,version=version+1,updated_at=? WHERE id=?")
          .run(JSON.stringify(body), new Date().toISOString(), id);
      }
      return this.get(id);
    });
  }
  update(id: string, version: unknown, input: unknown, renamePaper: unknown = false): MockExam {
    if (typeof renamePaper !== "boolean") throw new HttpError(400, "试卷改名参数无效");
    return transaction(this.repo.db, () => {
      const current = this.get(id);
      if (current.readOnly) throw new HttpError(409, "原卷考试记录为只读");
      const validated = this.validate(input);
      if (version !== current.version)
        throw new HttpError(
          409,
          "这份记录已在其他页面更新，请关闭后重新打开，避免覆盖新内容",
        );
      const paperId = validated.paperId === undefined ? current.paperId : validated.paperId;
      if (current.simulationSessionId && paperId !== current.paperId)
        throw new HttpError(400, "已归档记录必须保留原试卷");
      if (renamePaper && (!paperId || paperId !== current.paperId || !this.papers?.paperTitle(paperId)))
        throw new HttpError(400, "仅可为已关联的当前试卷改名");
      if (paperId && renamePaper) this.papers!.renamePaper(paperId, validated.title);
      if (paperId) validated.title = this.displayName(paperId, validated.title);
      if (paperId !== undefined && !current.simulationSessionId) validated.paperId = paperId;
      const body = JSON.stringify(validated);
      this.repo.db
        .prepare(
          "UPDATE mock_exams SET body=?,version=version+1,updated_at=? WHERE id=?",
        )
        .run(body, new Date().toISOString(), id);
      syncExamErrorLinks(this.repo, id, validated);
      const sessionRow = this.repo.db
        .prepare(
          "SELECT body FROM simulation_sessions WHERE id=? AND json_extract(body,'$.origin')='external'",
        )
        .get(id) as { body: string } | undefined;
      if (sessionRow) {
        const session = JSON.parse(sessionRow.body);
        let sessionChanged = false;
        // A paper rename is read through paperId; keep the original session snapshot.
        // Older archived records with no paper reference still use their own title.
        if ((!paperId || (!this.papers?.paperTitle(paperId) && !storedPaperTitle(this.repo.db, paperId))) && session.title !== validated.title) {
          session.title = validated.title;
          if (session.paper) session.paper.title = validated.title;
          sessionChanged = true;
        }
        if (typeof session.submittedAt === "number") {
          const oldDate = new Date(session.submittedAt + 8 * 3600_000)
            .toISOString()
            .slice(0, 10);
          if (oldDate !== validated.date) {
            const oldDayStart = Date.parse(`${oldDate}T00:00:00+08:00`);
            const newDayStart = Date.parse(`${validated.date}T00:00:00+08:00`);
            const offset = Math.max(0, session.submittedAt - oldDayStart);
            const nextTs = newDayStart + offset;
            session.submittedAt = nextTs;
            if (typeof session.startedAt === "number")
              session.startedAt = nextTs;
            if (typeof session.deadline === "number") session.deadline = nextTs;
            sessionChanged = true;
          }
        }
        if (sessionChanged) {
          session.version =
            (typeof session.version === "number" ? session.version : 1) + 1;
          this.repo.db
            .prepare("UPDATE simulation_sessions SET body=? WHERE id=?")
            .run(JSON.stringify(session), id);
        }
      }
      return this.get(id);
    });
  }
  delete(id: string, version: unknown): void {
    transaction(this.repo.db, () => {
      const row = this.row(id);
      if (!row) {
        if (this.onlineRecords(id).length)
          throw new HttpError(409, "平台交卷记录为只读");
        throw new HttpError(404, "模考记录不存在");
      }
      if (row.deleted) return;
      if (row.version !== version)
        throw new HttpError(409, "记录已更新，请刷新后再删除");
      this.repo.db
        .prepare("DELETE FROM external_error_links WHERE exam_id=?")
        .run(id);
      this.repo.db
        .prepare(
          "DELETE FROM simulation_sessions WHERE id=? AND json_extract(body,'$.origin')='external'",
        )
        .run(id);
      // Keep only a tombstone so delayed create retries cannot resurrect a deleted record.
      this.repo.db
        .prepare(
          "UPDATE mock_exams SET deleted=1,body='{}',version=version+1,updated_at=? WHERE id=?",
        )
        .run(new Date().toISOString(), id);
    });
  }
}
