import { loadReferencedPapers } from "./referenced-papers.ts";
import { SimulationStore } from "./simulation.ts";
import {
  recitationPreferences,
  saveRecitationPreferences,
} from "./recitation-preferences.ts";
import { MockExamStore } from "./mock-exams.ts";
import { synchronizeExternalErrors } from "./external-errors.ts";
import { learningAnalytics, mockExamAnalytics } from "./learning-analytics.ts";
import express, { type ErrorRequestHandler, type Request } from "express";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { backupDatabase, openDatabase } from "./db.ts";
import {
  loadMarkdownQuestions,
  validateQuestions,
} from "../scripts/content-lib.ts";
import {
  Repository,
  type AttemptInput,
  type QuestionFilters,
} from "./repository.ts";
import { ChatGPTSession } from "./chatgpt-session.ts";
import { readStudyPlan, saveStudyPlan } from "./study-plan.ts";
import { CodexService } from "./codex-service.ts";
import { HttpError, objectBody } from "./errors.ts";
import {
  practiceRoundSources,
  repairPaperRoundLabels,
} from "./practice-round-sources.ts";
import { PracticeRoundService } from "./practice-round-service.ts";
import type { PracticeRoundHistoryStatus } from "../shared/practice-round.ts";
import { parseQuestionFilters } from "./question-filters.ts";
import { ObsidianService } from "./obsidian-service.ts";
import { QuestionEditorService } from "./question-editor.ts";
import type {
  RecommendationChannel,
  RecommendationResult,
} from "../shared/recommendations.ts";

const loopbackAddress = (ip: string | undefined): boolean =>
  ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
export function isLoopback(req: Request): boolean {
  if (!loopbackAddress(req.socket.remoteAddress) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(req.hostname)) return false;
  const forwarded = req.get("x-forwarded-for");
  return (
    !forwarded || forwarded.split(",").every((ip) => loopbackAddress(ip.trim()))
  );
}
const localOnly = (req: Request): void => {
  if (!isLoopback(req))
    throw new HttpError(
      403,
      "请从本机或通过 SSH 端口转发访问此功能。",
    );
};
const scalar = (value: unknown, name: string): string | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== "string")
    throw new HttpError(400, `${name} 必须是字符串`);
  return value;
};
function integer(
  value: unknown,
  name: string,
  fallback: number,
  max: number,
): number {
  if (value === undefined) return fallback;
  const text = scalar(value, name)!;
  if (!/^\d+$/.test(text) || Number(text) < 1 || Number(text) > max)
    throw new HttpError(400, `${name} 必须是 1–${max} 的整数`);
  return Number(text);
}
function ensureFields(body: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(body).some((key) => !allowed.includes(key)))
    throw new HttpError(400, "请求包含未知字段");
}
function savedQuestionPatch(value: unknown) {
  const body = objectBody(value);
  ensureFields(body, ["favorite", "note"]);
  if (!Object.keys(body).length)
    throw new HttpError(400, "需要 favorite 或 note");
  if (body.favorite !== undefined && typeof body.favorite !== "boolean")
    throw new HttpError(400, "favorite 必须是布尔值");
  if (
    body.note !== undefined &&
    (typeof body.note !== "string" || body.note.length > 50000)
  )
    throw new HttpError(400, "笔记最长 50000 字符");
  return body;
}
function questionId(req: Request): string {
  return String(req.params.id);
}
function questionFilters(req: Request): QuestionFilters {
  return parseQuestionFilters(req.query);
}
export interface AppOptions {
  root?: string;
  dataDir?: string;
  contentDir?: string;
  editableContentDir?: string;
  watchContent?: boolean;
  /** Packaged apps can keep just their own edited files in the writable directory. */
  overlayContent?: boolean;
  databasePath?: string;
  db?: DatabaseSync;
  importBank?: boolean;
  nativePlatform?: "android" | "desktop";
  codexExecutable?: string;
  obsidianSocketPath?: string;
}
export function createApp(options: AppOptions = {}) {
  const root = resolve(options.root ?? process.cwd());
  const dataDir = resolve(options.dataDir ?? join(root, "data"));
  const contentDir = resolve(options.contentDir ?? join(root, "content"));
  const rawEditableDir =
    options.editableContentDir ?? process.env.STUDY_EDITABLE_CONTENT_DIR;
  const editableContentDir = resolve(rawEditableDir ?? contentDir);
  const db =
    options.db ??
    openDatabase(options.databasePath ?? join(dataDir, "study.sqlite"));
  const repo = new Repository(db);
  const questionEditor = new QuestionEditorService(
    repo,
    contentDir,
    editableContentDir,
  );
  if (options.importBank !== false) {
    const importDir = options.overlayContent ? contentDir : editableContentDir;
    const overlayDir =
      options.overlayContent && editableContentDir !== contentDir
        ? editableContentDir
        : undefined;
    const questions = loadMarkdownQuestions(importDir, overlayDir);
    if (!questions.length)
      throw new Error("题库为空，请检查 content/questions");
    const { errors } = validateQuestions(questions, importDir, overlayDir);
    if (errors.length) throw new Error(errors.slice(0, 10).join("\n"));
    repo.importQuestions(questions);
  }
  if (options.watchContent) {
    questionEditor.watchDisk();
  }
  const native = Boolean(options.nativePlatform);
  const configured = process.env.STUDY_CODEX_EXECUTABLE;
  const executable = native ? "" : options.codexExecutable ?? configured;
  const session = new ChatGPTSession(dataDir, native,
    executable && (configured || executable !== "codex") ? "cli" : "chatgpt", () => codex.reset());
  const codex: CodexService = new CodexService(
    repo,
    root,
    dataDir,
    executable,
    undefined,
    session,
  );
  repairPaperRoundLabels(repo);
  const rounds = new PracticeRoundService(repo, practiceRoundSources);
  synchronizeExternalErrors(repo);
  const simulations = new SimulationStore(
    db,
    options.importBank === false ? [] : loadReferencedPapers(repo.all()),
  );
  repo.simulationTitle = (id) => simulations.paperTitle(id);
  const mockExams = new MockExamStore(repo, simulations);
  const app = express();
  const obsidian = new ObsidianService(
    repo,
    options.obsidianSocketPath ??
      process.env.STUDY_OBSIDIAN_SOCKET ??
      join(dataDir, "obsidian.sock"),
  );
  const pendingRecommendations = new Map<
    RecommendationChannel,
    Promise<RecommendationResult>
  >();
  const recommendationRequest = (
    req: Request,
    channel: RecommendationChannel,
    exclude: string[],
    refresh: boolean,
  ): Promise<RecommendationResult> => {
    const current = repo.pinnedRecommendation(channel);
    if (current && !refresh) return Promise.resolve(current);
    const pending = pendingRecommendations.get(channel);
    if (pending) return pending;
    const excluded =
      refresh && current?.recommendation
        ? [...new Set([...exclude, current.recommendation.question.id])].slice(
            -20,
          )
        : exclude;
    const work = Promise.resolve()
      .then(async () => {
        try {
          const engine = repo.recommendationPreferences().engine;
          let result =
            engine === "codex" && isLoopback(req)
              ? await codex.recommend(excluded, channel)
              : {
                  ...repo.recommendation(excluded, channel),
                  engine: "algorithm" as const,
                };
          // A switch to direct mode while an AI request is running applies to
          // that response too; never commit a late AI selection after the switch.
          if (
            engine === "codex" &&
            repo.recommendationPreferences().engine !== "codex"
          )
            result = {
              ...repo.recommendation(excluded, channel),
              engine: "algorithm",
            };
          if (!result.recommendation)
            return repo.pinnedRecommendation(channel) ?? result;
          if (!repo.pinRecommendation(channel, result))
            throw new HttpError(409, "题库已更新，请手动重新推荐");
          return repo.withRecommendationState(result, channel);
        } catch (error) {
          const retained = repo.pinnedRecommendation(channel);
          if (retained) return retained;
          throw error;
        }
      })
      .finally(() => pendingRecommendations.delete(channel));
    pendingRecommendations.set(channel, work);
    return work;
  };
  const recommendationChannel = (value: unknown): RecommendationChannel => {
    const channel = scalar(value, "channel") ?? "practice";
    if (channel !== "practice" && channel !== "accumulation")
      throw new HttpError(400, "推荐类型无效");
    return channel;
  };
  const recommendationExclusions = (value: unknown): string[] => {
    if (
      !Array.isArray(value) ||
      value.length > 20 ||
      value.some(
        (id) =>
          typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,127}$/.test(id),
      )
    )
      throw new HttpError(400, "最多排除 20 道有效题目");
    return value.map((id) => repo.canonicalId(id));
  };
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    if (
      !process.env.STUDY_HOST &&
      !["127.0.0.1", "localhost", "[::1]"].includes(req.hostname)
    ) {
      next(new HttpError(403, "请使用本机地址访问"));
      return;
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    if (req.path.startsWith("/api/"))
      res.setHeader("Cache-Control", "no-store");
    if (["POST", "PATCH", "PUT", "DELETE"].includes(req.method)) {
      const origin = req.get("origin");
      let valid = true;
      if (origin) {
        try {
          const parsed = new URL(origin);
          valid =
            ["http:", "https:"].includes(parsed.protocol) &&
            parsed.host === req.get("host");
        } catch {
          valid = false;
        }
      }
      if (!valid || req.get("sec-fetch-site") === "cross-site") {
        next(new HttpError(403, "只接受来自本应用同源页面的写入请求"));
        return;
      }
    }
    next();
  });
  app.use("/api/mock-exams", express.json({ limit: "2mb" }));
  app.use("/api/questions/:id/markdown", express.json({ limit: "512kb" }));
  app.use(express.json({ limit: "64kb" }));
  app.get("/api/health", (req, res) =>
    res.json({
      status: "ok",
      codexAvailable: codex.available && isLoopback(req),
      codexInstalled: codex.installed,
      assistantMode: session.mode,
      local: isLoopback(req),
      questions: repo.activeQuestionCount(),
    }),
  );
  app.get("/api/catalog", (req, res) =>
    res.json(
      repo.catalog(
        Object.keys(req.query).length ? questionFilters(req) : undefined,
      ),
    ),
  );
  app.get("/api/read-version", (_req, res) => res.json(repo.readVersions()));
  app.get("/api/question-papers", (req, res) => {
    ensureFields(req.query, ["bankId", "subjectId"]);
    res.json(repo.papers(questionFilters(req)));
  });
  app.get("/api/questions/scope-stats", (req, res) =>
    res.json(repo.scopeStats(questionFilters(req))),
  );
  app.get("/api/wrong-questions/exams", (_req, res) => {
    res.json(
      mockExams.summaries().map(({ id, title, date }) => ({ id, title, date })),
    );
  });
  app.get("/api/wrong-questions/overview", (req, res) =>
    res.json(repo.wrongReviewOverview(questionFilters(req))),
  );
  app.get("/api/collections", (req, res) =>
    res.json(repo.collectionOverview(questionFilters(req))),
  );
  app.get("/api/practice/recommendation", async (req, res) => {
    ensureFields(req.query, ["exclude", "channel"]);
    const channel = recommendationChannel(req.query.channel);
    const raw = scalar(req.query.exclude, "exclude") ?? "";
    const exclude = recommendationExclusions(raw ? raw.split(",") : []);
    // Older PWAs express their explicit “next recommendation” action with exclude.
    res.json(
      await recommendationRequest(req, channel, exclude, exclude.length > 0),
    );
  });
  app.get("/api/practice/recommendation/state", (req, res) => {
    ensureFields(req.query, ["channel"]);
    res.json(
      repo.recommendationState(recommendationChannel(req.query.channel)),
    );
  });
  app.post("/api/practice/recommendation", async (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, ["channel", "exclude"]);
    const channel = recommendationChannel(body.channel);
    const exclude = recommendationExclusions(
      body.exclude === undefined ? [] : body.exclude,
    );
    res.json(await recommendationRequest(req, channel, exclude, true));
  });
  app.get("/api/practice/rounds", (_req, res) => res.json(rounds.list()));
  app.post("/api/practice/rounds", (req, res) =>
    res.json(rounds.start(req.body)),
  );
  app.get("/api/practice/rounds/history", (req, res) => {
    ensureFields(req.query, ["status", "page", "pageSize"]);
    const status = scalar(req.query.status, "status") ?? "all";
    if (!["all", "active", "completed"].includes(status))
      throw new HttpError(400, "status 必须为 all、active 或 completed");
    res.json(
      rounds.history(
        status as PracticeRoundHistoryStatus,
        integer(req.query.page, "page", 1, 1_000_000),
        integer(req.query.pageSize, "pageSize", 10, 50),
      ),
    );
  });
  app.get("/api/practice/rounds/:id", (req, res) =>
    res.json(rounds.get(String(req.params.id))),
  );
  app.delete("/api/practice/rounds/:id", (req, res) =>
    res.json(rounds.delete(String(req.params.id))),
  );
  app.post("/api/practice/rounds/:id/resume", (req, res) =>
    res.json(rounds.resume(String(req.params.id))),
  );
  app.post("/api/practice/rounds/:id/canonical-draft", (req, res) =>
    res.json(rounds.canonicalDraft(String(req.params.id), req.body)),
  );
  app.patch("/api/practice/rounds/:id", (req, res) =>
    res.json(rounds.checkpoint(String(req.params.id), req.body)),
  );
  app.get("/api/practice/queue", (req, res) =>
    res.json(repo.queue(questionFilters(req))),
  );
  app.get("/api/questions/count", (req, res) =>
    res.json({ total: repo.count(questionFilters(req)) }),
  );
  app.get("/api/questions", (req, res) => {
    const { view, ...query } = req.query;
    if (view !== undefined && view !== "summary")
      throw new HttpError(400, "题目列表视图无效");
    const options = {
      ...parseQuestionFilters(query),
      page: integer(req.query.page, "page", 1, 1_000_000),
      pageSize: integer(
        req.query.pageSize,
        "pageSize",
        30,
        view === "summary" ? 100 : 500,
      ),
    };
    // Existing installed PWAs retain their original response contract.
    res.json(
      view === "summary" ? repo.listSummaries(options) : repo.list(options),
    );
  });
  app.get("/api/questions/:id/neighbors", (req, res) =>
    res.json(repo.neighbors(questionId(req), questionFilters(req))),
  );
  app.get("/api/questions/:id/markdown", (req, res) => {
    const id = questionId(req),
      canonical = repo.canonicalId(id);
    if (canonical !== id)
      return res.redirect(
        308,
        `/api/questions/${encodeURIComponent(canonical)}/markdown`,
      );
    res.json(questionEditor.readMarkdown(canonical));
  });
  app.put("/api/questions/:id/markdown", (req, res) => {
    const id = repo.canonicalId(questionId(req));
    const body = objectBody(req.body);
    ensureFields(body, [
      "markdown",
      "expectedRevision",
      "regradeAttempts",
      "resetAttempts",
    ]);
    if (typeof body.markdown !== "string")
      throw new HttpError(400, "markdown 必须是字符串");
    if (
      body.expectedRevision !== undefined &&
      typeof body.expectedRevision !== "string"
    )
      throw new HttpError(400, "expectedRevision 必须是字符串");
    if (
      body.regradeAttempts !== undefined &&
      typeof body.regradeAttempts !== "boolean"
    )
      throw new HttpError(400, "regradeAttempts 必须是布尔值");
    if (
      body.resetAttempts !== undefined &&
      typeof body.resetAttempts !== "boolean"
    )
      throw new HttpError(400, "resetAttempts 必须是布尔值");
    res.json(
      questionEditor.saveMarkdown(id, {
        markdown: body.markdown,
        expectedRevision: body.expectedRevision,
        regradeAttempts: body.regradeAttempts,
        resetAttempts: body.resetAttempts,
      }),
    );
  });
  app.post("/api/questions/:id/recitation", (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, ["viewId"]);
    if (
      typeof body.viewId !== "string" ||
      !/^[a-zA-Z0-9_-]{8,100}$/.test(body.viewId)
    )
      throw new HttpError(400, "背诵打开记录无效");
    res
      .set("Cache-Control", "no-store")
      .json(repo.recitationPrompt(questionId(req), body.viewId));
  });
  app.get("/api/questions/:id", (req, res) => {
    const id = questionId(req),
      canonical = repo.canonicalId(id);
    if (canonical !== id)
      return res.redirect(
        308,
        `/api/questions/${encodeURIComponent(canonical)}`,
      );
    res.json(repo.detail(canonical));
  });
  app.get("/api/questions/:id/revisions/:revision", (req, res) => {
    const id = questionId(req),
      canonical = repo.canonicalId(id);
    const revision = String(req.params.revision),
      canonicalRevision = repo.canonicalRevision(id, revision);
    if (canonical !== id || canonicalRevision !== revision)
      return res.redirect(
        308,
        `/api/questions/${encodeURIComponent(canonical)}/revisions/${encodeURIComponent(canonicalRevision)}`,
      );
    res.json(repo.revision(canonical, canonicalRevision));
  });
  app.delete("/api/questions/:id/attempts", (req, res) => {
    const id = repo.canonicalId(questionId(req));
    res.json(repo.resetAttempts(id));
  });
  app.post("/api/questions/:id/attempts", (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, [
      "selected",
      "mode",
      "durationMs",
      "requestId",
      "questionRevision",
      "roundId",
    ]);
    if (
      !Array.isArray(body.selected) ||
      body.selected.length > 26 ||
      body.selected.some(
        (v) => typeof v !== "string" || !v.trim() || v.length > 10000,
      )
    )
      throw new HttpError(400, "selected 必须是有效答案字符串数组");
    if (body.mode !== "practice" && body.mode !== "correction")
      throw new HttpError(400, "mode 必须是 practice 或 correction");
    if (
      typeof body.durationMs !== "number" ||
      !Number.isSafeInteger(body.durationMs) ||
      body.durationMs < 0 ||
      body.durationMs > 604800000
    )
      throw new HttpError(400, "答题用时无效");
    if (
      typeof body.requestId !== "string" ||
      !/^[a-zA-Z0-9_.:-]{1,128}$/.test(body.requestId)
    )
      throw new HttpError(400, "每次提交需要有效的 requestId");
    if (
      body.questionRevision !== undefined &&
      (typeof body.questionRevision !== "string" ||
        !/^[a-f0-9]{16}$/.test(body.questionRevision))
    )
      throw new HttpError(400, "题目修订编号无效，请重新载入本题");
    if (
      body.roundId !== undefined &&
      (typeof body.roundId !== "string" ||
        !/^[a-zA-Z0-9_.:-]{1,128}$/.test(body.roundId))
    )
      throw new HttpError(400, "练习轮编号无效");
    const input = body as unknown as AttemptInput;
    res.json(
      body.roundId
        ? rounds.attempt(String(body.roundId), questionId(req), input)
        : repo.attempt(questionId(req), input),
    );
  });
  app.patch("/api/questions/:id/state", (req, res) => {
    res.json(repo.patchState(questionId(req), savedQuestionPatch(req.body)));
  });
  app.get("/api/analytics", (req, res) => {
    ensureFields(req.query, ["bank", "days", "scope"]);
    res.json(
      learningAnalytics(repo, {
        bank: scalar(req.query.bank, "bank"),
        days: scalar(req.query.days, "days"),
        scope: scalar(req.query.scope, "scope"),
      }),
    );
  });
  app.get("/api/analytics/mock", (req, res) => {
    ensureFields(req.query, ["days"]);
    res.json(mockExamAnalytics(repo, scalar(req.query.days, "days")));
  });
  app.get("/api/simulations/papers", (_req, res) =>
    res.json(simulations.catalog()),
  );
  app.get("/api/simulations/sessions", (_req, res) =>
    res.json(simulations.list()),
  );
  app.post("/api/simulations/sessions", (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, ["id", "paperId", "minutes"]);
    res.json(simulations.start(body.id, body.paperId, body.minutes));
  });
  app.patch(
    "/api/simulations/sessions/:id/questions/:number/state",
    (req, res) => {
      const patch = savedQuestionPatch(req.body);
      const canonical = simulations.reviewQuestionId(
        String(req.params.id),
        Number(req.params.number),
      );
      res.json(repo.patchState(canonical, patch));
    },
  );
  app.get("/api/simulations/sessions/:id", (req, res) =>
    res.json(simulations.get(String(req.params.id))),
  );
  for (const action of ["pause", "resume"] as const) {
    app.post(`/api/simulations/sessions/:id/${action}`, (req, res) => {
      const body = objectBody(req.body);
      ensureFields(body, ["version"]);
      res.json(
        simulations.setTimer(
          String(req.params.id),
          action === "pause" ? "paused" : "active",
          body.version,
        ),
      );
    });
  }
  app.patch("/api/simulations/sessions/:id", (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, [
      "version",
      "current",
      "question",
      "selected",
      "starred",
    ]);
    res.json(simulations.checkpoint(String(req.params.id), body as any));
  });
  app.post("/api/simulations/sessions/:id/submit", (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, ["version"]);
    res.json(simulations.submit(String(req.params.id), body.version));
  });
  app.get("/api/mock-exams", (req, res) => {
    ensureFields(req.query, ["view"]);
    const view = scalar(req.query.view, "view");
    if (view !== undefined && view !== "summary")
      throw new HttpError(400, "模考列表视图无效");
    res.json(view === "summary" ? mockExams.summaries() : mockExams.list());
  });
  app.get("/api/mock-exams/wrong-questions", (req, res) => {
    ensureFields(req.query, [
      "examId",
      "subjectId",
      "status",
      "page",
      "pageSize",
    ]);
    res.json(
      mockExams.wrongQuestions({
        examId: scalar(req.query.examId, "examId"),
        subjectId: scalar(req.query.subjectId, "subjectId"),
        status: scalar(req.query.status, "status"),
        page: scalar(req.query.page, "page"),
        pageSize: scalar(req.query.pageSize, "pageSize"),
      }),
    );
  });
  app.patch("/api/mock-exams/:id/note", (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, ["version", "note"]);
    res.json(
      mockExams.updateNote(String(req.params.id), body.version, body.note),
    );
  });
  app.get("/api/mock-exams/:id", (req, res) =>
    res.json(mockExams.get(String(req.params.id))),
  );
  app.post("/api/mock-exams", (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, ["id", "exam"]);
    res.json(mockExams.create(body.id, body.exam));
  });
  app.put("/api/mock-exams/:id", (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, ["version", "exam", "renamePaper"]);
    res.json(
      mockExams.update(
        String(req.params.id),
        body.version,
        body.exam,
        body.renamePaper,
      ),
    );
  });
  app.patch("/api/mock-exams/:id/wrong-questions/:wrongId", (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, ["version", "reviewed"]);
    res.json(
      mockExams.reviewWrong(
        String(req.params.id),
        String(req.params.wrongId),
        body.version,
        body.reviewed,
      ),
    );
  });
  app.delete("/api/mock-exams/:id", (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, ["version"]);
    mockExams.delete(String(req.params.id), body.version);
    res.json({ deleted: true });
  });
  app.get("/api/stats", (_req, res) => res.json(repo.stats()));
  app.get("/api/recommendation-preferences", (_req, res) =>
    res.json(repo.recommendationPreferences()),
  );
  app.put("/api/recommendation-preferences", (req, res) =>
    res.json(repo.saveRecommendationPreferences(req.body)),
  );
  app.get("/api/recitation-preferences", (_req, res) =>
    res.json(recitationPreferences(repo)),
  );
  app.put("/api/recitation-preferences", (req, res) =>
    res.json(saveRecitationPreferences(repo, req.body)),
  );
  app.get("/api/settings/study-plan", (_req, res) => res.json(readStudyPlan(db)));
  app.put("/api/settings/study-plan", (req, res) => res.json(saveStudyPlan(db, req.body)));
  app.get("/api/settings", (_req, res) => res.json(repo.settings()));
  app.patch("/api/settings", (req, res) => {
    const body = objectBody(req.body);
    ensureFields(body, ["vaultPath", "skillPath"]);
    for (const [key, value] of Object.entries(body))
      if (
        typeof value !== "string" ||
        value.length > 4096 ||
        value.includes("\0") ||
        (value !== "" && !isAbsolute(value))
      )
        throw new HttpError(400, `${key} 必须是绝对路径或空字符串`);
    res.json(repo.patchSettings(body));
  });
  app.get("/api/export", (_req, res) => {
    res
      .attachment(`sgcc-study-${new Date().toISOString().slice(0, 10)}.json`)
      .json(
        repo.exportData({
          practiceRounds: rounds.exportData(),
          recitationPreferences: recitationPreferences(repo),
          ...mockExams.exportData(),
        }),
      );
  });
  app.get("/api/obsidian/status", async (req, res) => {
    localOnly(req);
    ensureFields(req.query, []);
    res.json(await obsidian.status());
  });
  app.post("/api/obsidian/sync", async (req, res) => {
    localOnly(req);
    ensureFields(objectBody(req.body), []);
    res.json(await obsidian.sync());
  });
  app.get("/api/obsidian/notes/:id/preview", async (req, res) => {
    localOnly(req);
    ensureFields(req.query, []);
    res.json(await obsidian.preview(questionId(req)));
  });
  app.post("/api/obsidian/notes", async (req, res) => {
    localOnly(req);
    const body = objectBody(req.body);
    ensureFields(body, ["questionId"]);
    if (typeof body.questionId !== "string")
      throw new HttpError(400, "需要有效的题目编号");
    res.json(await obsidian.save(body.questionId));
  });
  app.get("/api/backup", async (_req, res, next) => {
    const folder = mkdtempSync(join(tmpdir(), "sgcc-backup-"));
    const path = join(folder, "study.sqlite");
    try {
      await backupDatabase(db, path);
      res.download(
        path,
        `sgcc-study-${new Date().toISOString().slice(0, 10)}.sqlite`,
        (error) => {
          rmSync(folder, { recursive: true, force: true });
          if (error && !res.headersSent) next(error);
        },
      );
    } catch (error) {
      rmSync(folder, { recursive: true, force: true });
      next(error);
    }
  });
  const accountStatus = (req: Request) => isLoopback(req)
    ? { ...session.status(), local: true, cliAvailable: codex.cliAvailable, cliInstalled: codex.installed }
    : { local: false, mode: session.mode, accounts: [], connected: false, native: false,
      authorizing: false, welcome: false, cliAvailable: false, cliInstalled: false };
  app.get("/api/codex/account", (req, res) => res.json(accountStatus(req)));
  app.get("/api/codex/models", async (req, res) => {
    localOnly(req);
    res.json(await session.modelCatalog());
  });
  app.post("/api/codex/models", async (req, res) => {
    localOnly(req);
    const body = objectBody(req.body);
    ensureFields(body, ["account", "model", "effort"]);
    const { account, model, effort } = body;
    if (
      typeof account !== "string" || !account ||
      (model !== null && (typeof model !== "string" || !model.trim())) ||
      (effort !== null && (typeof effort !== "string" || !effort.trim() || !model))
    ) throw new HttpError(400, "请选择当前账号可用的模型和推理强度。");
    res.json(await session.modelCatalog({ account, model, effort }));
  });
  app.post("/api/codex/account", async (req, res) => {
    localOnly(req);
    const body = objectBody(req.body);
    let authorizationUrl: string | undefined;
    switch (body.action) {
      case "login":
        ensureFields(body, ["action", "account"]);
        authorizationUrl = await session.start(scalar(body.account, "账号"));
        break;
      case "mode":
        ensureFields(body, ["action", "mode"]);
        if (body.mode !== "chatgpt" && body.mode !== "cli") throw new HttpError(400, "请选择连接方式");
        session.select(body.mode);
        break;
      case "cancel": session.cancel(); break;
      case "logout": await session.logout(); break;
      case "acknowledge": session.acknowledge(); break;
      default: throw new HttpError(400, "未知账号操作");
    }
    res.json({ ...accountStatus(req), authorizationUrl });
  });
  app.post("/api/codex/jobs", (req, res) => {
    localOnly(req);
    const body = objectBody(req.body);
    ensureFields(body, ["questionId", "message"]);
    if (
      typeof body.questionId !== "string" ||
      typeof body.message !== "string" ||
      !body.message.trim() ||
      body.message.length > 12000
    )
      throw new HttpError(400, "需要 questionId 和 1–12000 字符的问题");
    res.status(202).json(codex.start(body.questionId, body.message));
  });
  app.get("/api/codex/jobs/:id", (req, res) => {
    localOnly(req);
    res.json(repo.job(questionId(req)));
  });
  app.post("/api/codex/handoff", (req, res) => {
    localOnly(req);
    if (session.mode !== "cli") throw new HttpError(403, "此功能仅用于 Codex CLI");
    const body = objectBody(req.body);
    ensureFields(body, ["questionId", "kind"]);
    if (
      typeof body.questionId !== "string" ||
      !["explain", "yanki"].includes(body.kind as string)
    )
      throw new HttpError(400, "需要 questionId 和 explain/yanki kind");
    res.json(codex.handoff(body.questionId, body.kind as "explain" | "yanki"));
  });
  app.use("/api", (_req, _res, next) => next(new HttpError(404, "接口不存在")));
  if (editableContentDir !== contentDir) {
    app.use(
      "/content/questions",
      express.static(join(editableContentDir, "questions"), {
        dotfiles: "deny",
        fallthrough: true,
      }),
    );
  }
  app.use(
    "/content/questions",
    express.static(join(contentDir, "questions"), {
      dotfiles: "deny",
      fallthrough: false,
    }),
  );
  app.use("/content", (_req, _res, next) =>
    next(new HttpError(404, "附件不存在")),
  );
  app.use(
    express.static(join(root, "dist"), {
      dotfiles: "deny",
      setHeaders(res, path) {
        if (
          ["sw.js", "index.html", "manifest.webmanifest"].includes(
            basename(path),
          )
        ) {
          res.setHeader("Cache-Control", "no-store");
        }
      },
    }),
  );
  app.get("/{*path}", (_req, res, next) => {
    const index = join(root, "dist", "index.html");
    if (existsSync(index)) res.sendFile(index);
    else
      next(
        new HttpError(
          404,
          "开发环境请打开 http://localhost:5173；正式运行请先 npm run build。",
        ),
      );
  });
  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    const status =
      error instanceof HttpError
        ? error.status
        : typeof error.status === "number"
          ? error.status
          : 500;
    if (status >= 500 && !(error instanceof HttpError)) console.error(error);
    res.status(status).json({
      error:
        status >= 500 && !(error instanceof HttpError)
          ? "服务发生错误，请查看终端日志"
          : error.message,
    });
  };
  app.use(errorHandler);
  return {
    app,
    db,
    repo,
    codex,
    questionEditor,
    close: () => {
      questionEditor.close();
      session.close();
      codex.stop();
      if (db.isOpen) db.close();
    },
  };
}
