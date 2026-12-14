import { questionUrl } from "../shared/question-link.ts";
import { bankNames } from "../shared/question-banks.ts";
import {
  learningOutcome,
  learningOutcomeLabels,
} from "../shared/learning-status.ts";
import { accessSync, constants, statSync } from "node:fs";
import { request } from "node:http";
import { isAbsolute, join, resolve } from "node:path";
import {
  OBSIDIAN_NOTE_FOLDER,
  type ObsidianBridgeStatus,
  type ObsidianNotePreview,
  type ObsidianNoteResult,
  type ObsidianStatus,
} from "../shared/obsidian.ts";
import { hasVerifiedAnswer } from "../shared/practice.ts";
import type { Attempt, Question, QuestionDetail } from "../shared/types.ts";
import { HttpError } from "./errors.ts";
import type { Repository } from "./repository.ts";

const unavailable = "Obsidian 服务暂未连接，请在设置中检查服务器同步状态。";
const readableFile = (path: string): boolean => {
  try {
    if (!isAbsolute(path) || !statSync(path).isFile()) return false;
    accessSync(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
};
const verdict = (value: boolean | null): string =>
  value === null ? "未判分" : value ? "正确" : "错误";
const gradeWithdrawn = (attempt: Attempt): boolean =>
  !!attempt.gradingRevision && attempt.correct === null;
const selections = (value: string[] | null): string =>
  value?.length ? value.join("、") : "未作答";
const json = (value: unknown): string => JSON.stringify(value);
const escapedCell = (value: string): string =>
  value.replaceAll("|", "\\|").replaceAll("\n", "<br>");
const typeLabels = {
  single: "单选题",
  multiple: "多选题",
  "true-false": "判断题",
  short: "简答题",
};

function questionBody(question: Question): string {
  const verified = hasVerifiedAnswer(question);
  const lines = [
    "## 题目",
    "",
    question.stem,
    "",
    ...question.options.map((option) => `- **${option.key}.** ${option.text}`),
    "",
    verified ? "## 已验证答案" : "## 答案待验证",
    "",
    verified
      ? `答案：${question.answer.join("、")}`
      : `> 此题答案尚未验证，不应作为定论或据此判分。${question.answer.length ? `题库中的参考答案：${question.answer.join("、")}。` : "当前没有可用参考答案。"}`,
    "",
    verified ? "## 解析" : "## 参考解析（待验证）",
    "",
    question.explanation || "暂无解析。",
  ];
  if (question.issues.length)
    lines.push(
      "",
      "## 题库核对说明",
      "",
      ...question.issues.map((issue) => `- ${issue}`),
    );
  if (question.review?.reason)
    lines.push("", `核对说明：${question.review.reason}`);
  lines.push("", "## 来源", "");
  const sources = [
    ...new Map(
      [question.source, ...(question.sources ?? [])].map((source) => [
        JSON.stringify([
          source.file,
          source.pages,
          source.answerFile,
          source.answerPages,
          source.annotationFile,
          source.annotationPages,
          source.answerSheet,
          source.answerCells,
        ]),
        source,
      ]),
    ).values(),
  ];
  for (const source of sources) {
    const bank = question.banks.find((bank) => bank.id === source.bankId);
    lines.push(
      `- 题本：${source.file}${source.pages.length ? `（第 ${source.pages.join("、")} 页）` : ""}${bank ? ` · ${bank.name}` : ""}`,
    );
    if (source.answerFile)
      lines.push(
        `- 答案：${source.answerFile}${source.answerPages?.length ? `（第 ${source.answerPages.join("、")} 页）` : ""}${source.answerSheet ? ` · ${source.answerSheet}` : ""}${source.answerCells?.length ? ` · ${source.answerCells.join("、")}` : ""}`,
      );
    if (source.annotationFile)
      lines.push(
        `- 批注：${source.annotationFile}（第 ${(source.annotationPages ?? []).join("、")} 页）`,
      );
  }
  return lines.join("\n");
}

/** Export a snapshot; never mutate question history or overwrite an existing vault note. */
export function renderStudyNote(
  question: QuestionDetail,
  repo: Repository,
  native = false,
): string {
  const hasRegraded = question.history.some(
    (attempt) => attempt.gradingRevision,
  );
  const hasWithdrawal = question.history.some(gradeWithdrawn);
  const first = question.history.at(-1);
  const firstVerdict = first?.gradingRevision ? "补判结果" : "当时判定";
  const firstResult =
    first && gradeWithdrawn(first)
      ? "已撤销判分，待核对"
      : `${firstVerdict}：${verdict(question.state.firstCorrect)}`;
  const tags = [
    "sgcc",
    "sgcc/study-note",
    ...question.banks.map((bank) => `sgcc/bank/${bank.id}`),
    `sgcc/subject/${question.subjectId}`,
  ];
  const lines = [
    "---",
    `sgcc-id: ${json(question.id)}`,
    `banks: ${json(question.banks.map((bank) => bank.name))}`,
    `bank-ids: ${json(question.banks.map((bank) => bank.id))}`,
    `subject: ${json(question.subject)}`,
    `subject-id: ${json(question.subjectId)}`,
    `chapter: ${json(question.chapter)}`,
    `question-type: ${json(question.type)}`,
    `question-revision: ${json(question.revision)}`,
    `answer-status: ${json(question.answerStatus ?? (hasVerifiedAnswer(question) ? "matched" : "missing"))}`,
    `tags: ${json(tags)}`,
    "---",
    "",
    `题库：${bankNames(question)} · 科目：${question.subject} · 章节：${question.chapter ?? "未分章"} · ${typeLabels[question.type]}`,
    "",
    "# 题库内容",
    "",
    questionBody(question),
    "",
    `[回到题库练习](${questionUrl(question.id, native)})`,
    "",
    "# 我的学习情况",
    "",
    `- 学习标签：${learningOutcomeLabels[learningOutcome(question.state)]}`,
    `- 首次作答：${selections(question.state.firstAnswer)}${question.state.firstAnswer ? `（${firstResult}）` : ""}`,
    `- 作答次数：${question.state.attempts}`,
    `- 收藏：${question.state.favorite ? "是" : "否"}`,
    "",
    "## 我的笔记",
    "",
    question.state.note || "暂无学习笔记。",
    "",
    "## 历史作答快照",
    "",
    hasWithdrawal
      ? "已撤销判分的作答待核对。表中保留作答时的答案快照和判定更新所用的题目版本。"
      : hasRegraded
        ? "已补判的作答列出校订版本，并保留作答时的答案快照。"
        : "以下保留作答时的答案与判定；题库后续修订不会改变历史记录。",
    "",
  ];
  if (question.history.length) {
    lines.push(
      `| 时间 | 模式 | 我的答案 | ${hasWithdrawal ? "判分记录" : "当时判定"} | 当时答案快照（未判分时仅作参考） | 题目修订 |`,
      "| --- | --- | --- | --- | --- | --- |",
      ...[...question.history].reverse().map((attempt) => {
        const withdrawn = gradeWithdrawn(attempt);
        const result = withdrawn
          ? "已撤销判分，待核对"
          : `${attempt.gradingRevision ? "原未判分，补判为" : ""}${verdict(attempt.correct)}`;
        const revision = attempt.gradingRevision
          ? ` · ${withdrawn ? "撤销判分版" : "补判版"} ${attempt.gradingRevision}`
          : "";
        return `| ${attempt.createdAt} | ${attempt.mode === "correction" ? "订正" : "练习"} | ${escapedCell(selections(attempt.selected))} | ${result} | ${escapedCell(attempt.answerSnapshot.join("、") || "无")} | ${attempt.questionRevision}${revision} |`;
      }),
    );
    for (const revision of new Set(
      question.history.flatMap((attempt) =>
        attempt.gradingRevision
          ? [attempt.questionRevision, attempt.gradingRevision]
          : [attempt.questionRevision],
      ),
    )) {
      if (revision === question.revision) continue;
      const snapshot = repo.revision(question.id, revision).question;
      lines.push("", `# 历史题目修订 ${revision}`, "", questionBody(snapshot));
    }
  } else lines.push("尚无作答记录。");
  return `${lines.join("\n").trim()}\n`;
}

export class ObsidianService {
  constructor(
    private readonly repo: Repository,
    private readonly socketPath: string,
    private readonly native = false,
  ) {}

  private bridge<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ): Promise<T> {
    return new Promise((resolveResult, reject) => {
      const encoded = body === undefined ? undefined : JSON.stringify(body);
      const req = request(
        {
          socketPath: this.socketPath,
          path,
          method,
          headers:
            encoded === undefined
              ? undefined
              : {
                  "Content-Type": "application/json",
                  "Content-Length": Buffer.byteLength(encoded),
                },
        },
        (res) => {
          let size = 0;
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > 256 * 1024) req.destroy(new Error("Response too large"));
            else chunks.push(chunk);
          });
          res.on("error", reject);
          res.on("end", () => {
            if (
              res.statusCode !== 200 &&
              res.statusCode !== 201 &&
              res.statusCode !== 202
            ) {
              reject(new Error("Bridge unavailable"));
              return;
            }
            try {
              resolveResult(
                JSON.parse(Buffer.concat(chunks).toString("utf8")) as T,
              );
            } catch {
              reject(new Error("Invalid bridge response"));
            }
          });
        },
      );
      const deadline = setTimeout(
        () => req.destroy(new Error("Bridge timeout")),
        5000,
      );
      req.on("error", reject);
      req.on("close", () => clearTimeout(deadline));
      req.end(encoded);
    });
  }

  private validateStatus(value: ObsidianBridgeStatus): ObsidianBridgeStatus {
    if (
      !value ||
      typeof value.installed !== "boolean" ||
      typeof value.connected !== "boolean" ||
      typeof value.syncing !== "boolean" ||
      typeof value.vaultPath !== "string" ||
      (value.connected && !isAbsolute(value.vaultPath)) ||
      value.noteFolder !== OBSIDIAN_NOTE_FOLDER ||
      !(
        value.lastSyncedAt === null || typeof value.lastSyncedAt === "string"
      ) ||
      !(value.syncError === null || typeof value.syncError === "string")
    )
      throw new Error("Invalid bridge status");
    return {
      installed: value.installed,
      connected: value.connected,
      vaultPath: value.vaultPath,
      noteFolder: value.noteFolder,
      syncing: value.syncing,
      lastSyncedAt: value.lastSyncedAt,
      syncError: value.syncError
        ? "同步未成功，请稍后重试或检查服务器同步配置。"
        : null,
    };
  }

  private withYanki(status: ObsidianBridgeStatus): ObsidianStatus {
    const settings = this.repo.settings();
    const vaultPath = settings.vaultPath || status.vaultPath;
    let yankiReason = "制卡需查重并交互确认。";
    let yankiAvailable = true;
    if (!vaultPath || !isAbsolute(vaultPath)) {
      yankiAvailable = false;
      yankiReason = "尚未配置 Obsidian 仓库。";
    } else if (!readableFile(settings.skillPath)) {
      yankiAvailable = false;
      yankiReason = "未配置可用的 Yanki 制卡技能。";
    } else if (
      !["manifest.json", "data.json"].every((file) =>
        readableFile(join(vaultPath, ".obsidian/plugins/yanki", file)),
      )
    ) {
      yankiAvailable = false;
      yankiReason = "未配置 Yanki 插件。";
    }
    return { ...status, yankiAvailable, yankiReason };
  }

  async status(): Promise<ObsidianStatus> {
    try {
      return this.withYanki(
        this.validateStatus(
          await this.bridge<ObsidianBridgeStatus>("GET", "/status"),
        ),
      );
    } catch {
      return this.withYanki({
        installed: false,
        connected: false,
        vaultPath: "",
        noteFolder: OBSIDIAN_NOTE_FOLDER,
        syncing: false,
        lastSyncedAt: null,
        syncError: unavailable,
      });
    }
  }

  private async ready(): Promise<ObsidianStatus> {
    const status = await this.status();
    if (!status.installed || !status.connected)
      throw new HttpError(503, unavailable);
    const configured = this.repo.settings().vaultPath;
    if (configured && resolve(configured) !== resolve(status.vaultPath))
      throw new HttpError(
        400,
        "设置中的 Obsidian 仓库路径与服务器已连接的仓库不同，请先保存服务器仓库路径。",
      );
    return status;
  }

  async sync(): Promise<ObsidianStatus> {
    await this.ready();
    try {
      return this.withYanki(
        this.validateStatus(
          await this.bridge<ObsidianBridgeStatus>("POST", "/sync", {}),
        ),
      );
    } catch {
      throw new HttpError(503, "暂时无法启动 Obsidian 同步，请稍后重试。");
    }
  }

  private async prepareNote(
    questionId: string,
  ): Promise<ObsidianNotePreview & { questionId: string }> {
    this.validateQuestionId(questionId);
    const question = this.repo.detail(questionId);
    const status = await this.ready();
    const markdown = renderStudyNote(question, this.repo, this.native);
    if (
      Buffer.byteLength(JSON.stringify({ questionId: question.id, markdown })) >
      256 * 1024
    )
      throw new HttpError(
        413,
        "这道题的完整学习快照超过 256 KB，暂时无法保存；请使用数据导出保留完整记录。",
      );
    return {
      questionId: question.id,
      path: join(status.vaultPath, OBSIDIAN_NOTE_FOLDER, `${question.id}.md`),
      markdown,
    };
  }

  async preview(questionId: string): Promise<ObsidianNotePreview> {
    const { path, markdown } = await this.prepareNote(questionId);
    return { path, markdown };
  }

  async save(questionId: string): Promise<ObsidianNoteResult> {
    const preview = await this.prepareNote(questionId);
    try {
      const saved = await this.bridge<{
        path: string;
        created: boolean;
        sync: ObsidianBridgeStatus;
      }>("POST", "/notes", {
        questionId: preview.questionId,
        markdown: preview.markdown,
      });
      if (saved.path !== preview.path || typeof saved.created !== "boolean")
        throw new Error("Invalid note response");
      return {
        path: saved.path,
        created: saved.created,
        sync: this.withYanki(this.validateStatus(saved.sync)),
      };
    } catch {
      throw new HttpError(
        503,
        "暂时无法确认笔记保存结果，请稍后重试。已有笔记不会被覆盖。",
      );
    }
  }

  private validateQuestionId(questionId: string): void {
    if (!/^[a-z0-9][a-z0-9_-]{0,127}$/.test(questionId))
      throw new HttpError(400, "题目编号无效");
  }
}
