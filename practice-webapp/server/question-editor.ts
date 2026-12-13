import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  watch,
  writeFileSync,
  type FSWatcher,
} from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import {
  isGradeableAnswerStatus,
  type Question,
} from "../shared/types.ts";
import {
  parseQuestion,
  questionSourceImageUrls,
  renderQuestion,
  validateSingleQuestion,
  type QuestionMarkdownDocument,
  type QuestionMarkdownSaveResult,
} from "../shared/question-markdown.ts";
import { HttpError } from "./errors.ts";
import type { Repository } from "./repository.ts";

const VALID_MARKDOWN_PATH = /^questions\/[a-z0-9][a-z0-9_-]*\/q-\d{6,}\.md$/;

export class QuestionEditorService {
  private readonly lastSyncedContent = new Map<string, string>();
  private readonly debounceTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();
  private readonly watchers = new Map<string, FSWatcher>();

  constructor(
    private readonly repo: Repository,
    private readonly contentDir: string,
    private readonly editableContentDir = contentDir,
  ) {}

  private safeFilePath(rootDir: string, markdownPath: string): string {
    if (!VALID_MARKDOWN_PATH.test(markdownPath))
      throw new HttpError(400, `非法的题目文件路径：${markdownPath}`);
    const questionsRoot = resolve(rootDir, "questions");
    const target = resolve(rootDir, markdownPath);
    if (!target.startsWith(questionsRoot + sep))
      throw new HttpError(400, "题目路径越界");
    return target;
  }

  private assetExists(url: string): boolean {
    if (!url.startsWith("/content/")) return false;
    const rel = url.slice("/content/".length);
    for (const dir of [this.editableContentDir, this.contentDir]) {
      const root = resolve(dir);
      const target = resolve(root, rel);
      if (target.startsWith(root + sep) && existsSync(target)) return true;
    }
    return false;
  }

  private currentRevision(id: string): string {
    const row = this.repo.db
      .prepare("SELECT revision FROM questions WHERE id=? AND active=1")
      .get(id) as { revision: string } | undefined;
    if (!row) throw new HttpError(404, "题目不存在");
    return row.revision;
  }

  readMarkdown(rawId: string): QuestionMarkdownDocument {
    const id = this.repo.canonicalId(rawId);
    const existing = this.repo.question(id);
    const revision = this.currentRevision(id);
    const editableFile = this.safeFilePath(
      this.editableContentDir,
      existing.markdownPath,
    );
    const fallbackFile = this.safeFilePath(
      this.contentDir,
      existing.markdownPath,
    );
    const markdown = existsSync(editableFile)
      ? readFileSync(editableFile, "utf8")
      : existsSync(fallbackFile)
        ? readFileSync(fallbackFile, "utf8")
        : renderQuestion(existing);
    const { warnings } = validateSingleQuestion(existing);
    return {
      id: existing.id,
      markdownPath: existing.markdownPath,
      revision,
      markdown,
      warnings,
    };
  }

  private validateForSave(
    parsed: Question,
    existing: Question,
  ): { warnings: string[] } {
    if (parsed.id !== existing.id)
      throw new HttpError(
        400,
        `题目永久编号不能从 ${existing.id} 改为 ${parsed.id}`,
      );
    if (parsed.markdownPath !== existing.markdownPath)
      throw new HttpError(400, "不允许修改题目文件路径");

    const { errors, warnings } = validateSingleQuestion(parsed);
    const optionKeys = new Set(parsed.options.map((o) => o.key));
    const invalidAnswers =
      parsed.type !== "short"
        ? parsed.answer.filter((a) => !optionKeys.has(a))
        : [];
    const answerChanged =
      JSON.stringify(parsed.answer) !== JSON.stringify(existing.answer);
    if (
      invalidAnswers.length > 0 &&
      (answerChanged || isGradeableAnswerStatus(parsed.answerStatus))
    ) {
      errors.push(
        `${parsed.id}: 答案包含不存在的选项（${invalidAnswers.join("、")}）`,
      );
    }
    if (
      (parsed.type === "single" || parsed.type === "true-false") &&
      parsed.answer.length > 1 &&
      (answerChanged || isGradeableAnswerStatus(parsed.answerStatus))
    ) {
      errors.push(`${parsed.id}: 单选题或判断题最多只能设置 1 个正确答案`);
    }

    for (const url of questionSourceImageUrls(parsed)) {
      if (!url.startsWith("/content/")) {
        errors.push(`${parsed.id}: 非本地来源图片 ${url}`);
      } else if (!this.assetExists(url)) {
        errors.push(`${parsed.id}: 图片不存在 ${url}`);
      }
    }

    const allQuestions = this.repo.all();
    const bankNames = new Map<string, string>();
    for (const other of allQuestions) {
      if (other.id === existing.id) continue;
      for (const bank of other.banks) {
        if (!bankNames.has(bank.id)) bankNames.set(bank.id, bank.name);
      }
    }
    for (const bank of parsed.banks) {
      const known = bankNames.get(bank.id);
      if (known && known !== bank.name) {
        errors.push(
          `${parsed.id}: 题库编号 ${bank.id} 的名称须与现有题库一致（${known}）`,
        );
      }
    }

    if (parsed.subjectId === "net") {
      const parsedOriginals = new Set<string>();
      for (const source of [parsed.source, ...(parsed.sources ?? [])]) {
        if (
          source?.absoluteQuestionNumber &&
          (source.bankId === "vivi" || source.bankId === "vivi-2027-sprint")
        )
          parsedOriginals.add(source.absoluteQuestionNumber);
      }
      if (parsedOriginals.size > 0) {
        for (const other of allQuestions) {
          if (other.id === existing.id || other.subjectId !== "net") continue;
          for (const source of [other.source, ...(other.sources ?? [])]) {
            if (
              source?.absoluteQuestionNumber &&
              (source.bankId === "vivi" ||
                source.bankId === "vivi-2027-sprint") &&
              parsedOriginals.has(source.absoluteQuestionNumber)
            ) {
              errors.push(
                `VIVI 网络原题 ${source.absoluteQuestionNumber} 已关联到 ${other.id}，不能重复占用`,
              );
            }
          }
        }
      }
    }

    if (errors.length > 0) throw new HttpError(400, errors.join("；"));
    return { warnings };
  }

  saveMarkdown(
    rawId: string,
    input: {
      markdown: string;
      expectedRevision?: string;
      regradeAttempts?: boolean;
      resetAttempts?: boolean;
    },
  ): QuestionMarkdownSaveResult {
    if (typeof input.markdown !== "string" || !input.markdown.trim())
      throw new HttpError(400, "Markdown 内容不能为空");
    if (input.markdown.length > 400_000)
      throw new HttpError(400, "Markdown 内容超过长度限制");

    const id = this.repo.canonicalId(rawId);
    const existing = this.repo.question(id);
    const currentRev = this.currentRevision(id);
    if (
      input.expectedRevision !== undefined &&
      input.expectedRevision !== currentRev
    ) {
      throw new HttpError(
        409,
        "题目已在其他窗口或终端更新，请重新打开编辑器加载最新内容后再保存",
      );
    }

    const normalizedMarkdown =
      input.markdown.replace(/\r\n/g, "\n").trimEnd() + "\n";
    let parsed: Question;
    try {
      parsed = parseQuestion(normalizedMarkdown, existing.markdownPath);
    } catch (error) {
      throw new HttpError(400, (error as Error).message);
    }

    const { warnings } = this.validateForSave(parsed, existing);
    const targetFile = this.safeFilePath(
      this.editableContentDir,
      existing.markdownPath,
    );
    const tmpFile = `${targetFile}.tmp-${process.pid}-${Date.now()}`;
    mkdirSync(dirname(targetFile), { recursive: true });
    this.lastSyncedContent.set(targetFile, normalizedMarkdown);
    try {
      writeFileSync(tmpFile, normalizedMarkdown, "utf8");
      try {
        chmodSync(tmpFile, 0o664);
      } catch {
        /* Keep working on filesystems that restrict chmod. */
      }
      renameSync(tmpFile, targetFile);
    } catch (error) {
      try {
        if (existsSync(tmpFile)) unlinkSync(tmpFile);
      } catch {
        /* Best-effort cleanup */
      }
      throw new HttpError(
        500,
        `写入题目 Markdown 文件失败：${(error as Error).message}`,
      );
    }

    const { regradedAttempts } = this.repo.upsertQuestion(parsed, {
      regradeAttempts: Boolean(input.regradeAttempts && !input.resetAttempts),
    });
    const deletedAttempts = input.resetAttempts
      ? this.repo.resetAttempts(id).deletedAttempts
      : 0;

    return {
      question: this.repo.detail(id),
      markdownPath: existing.markdownPath,
      markdown: normalizedMarkdown,
      warnings,
      regradedAttempts,
      deletedAttempts,
    };
  }

  private reloadSingleFileFromDisk(
    filePath: string,
    skipUnchanged = false,
  ): boolean {
    const questionsRoot = resolve(this.editableContentDir, "questions");
    if (!filePath.startsWith(questionsRoot + sep) || !filePath.endsWith(".md"))
      return false;
    if (!existsSync(filePath)) return false;
    const markdownPath = relative(this.editableContentDir, filePath)
      .split(sep)
      .join("/");
    if (!VALID_MARKDOWN_PATH.test(markdownPath)) return false;
    const raw = readFileSync(filePath, "utf8");
    if (skipUnchanged && this.lastSyncedContent.get(filePath) === raw)
      return false;
    const parsed = parseQuestion(raw, markdownPath);
    const id = this.repo.canonicalId(parsed.id);
    const existingRow = this.repo.db
      .prepare("SELECT body FROM questions WHERE id=? AND active=1")
      .get(id) as { body: string } | undefined;
    if (!existingRow) return false;
    const existing = this.repo.question(id);
    this.validateForSave(parsed, existing);
    this.repo.upsertQuestion(parsed);
    this.lastSyncedContent.set(filePath, raw);
    return true;
  }

  private watchSubjectDir(dirPath: string): void {
    if (this.watchers.has(dirPath) || !existsSync(dirPath)) return;
    try {
      const watcher = watch(dirPath, (_event, fileName) => {
        if (!fileName) return;
        const name = String(fileName);
        if (!name.endsWith(".md") || name.includes(".tmp-")) return;
        const full = resolve(dirPath, name);
        if (this.debounceTimers.size >= 60 && !this.debounceTimers.has(full)) {
          return;
        }
        const existingTimer = this.debounceTimers.get(full);
        if (existingTimer) clearTimeout(existingTimer);
        const timer = setTimeout(() => {
          this.debounceTimers.delete(full);
          try {
            this.reloadSingleFileFromDisk(full, true);
          } catch (error) {
            console.warn(
              `[question-editor] 热加载题目失败 ${name}: ${(error as Error).message}`,
            );
          }
        }, 120);
        timer.unref?.();
        this.debounceTimers.set(full, timer);
      });
      watcher.unref();
      this.watchers.set(dirPath, watcher);
    } catch (error) {
      console.warn(
        `[question-editor] 未启用科目目录监听 ${dirPath}: ${(error as Error).message}`,
      );
    }
  }

  watchDisk(): void {
    const folder = resolve(this.editableContentDir, "questions");
    if (this.watchers.size > 0 || !existsSync(folder)) return;
    try {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          this.watchSubjectDir(resolve(folder, entry.name));
        }
      }
      const rootWatcher = watch(folder, (_event, entryName) => {
        if (!entryName) return;
        const candidate = resolve(folder, String(entryName));
        try {
          if (existsSync(candidate) && statSync(candidate).isDirectory()) {
            this.watchSubjectDir(candidate);
          }
        } catch {
          /* Ignore transient directory states */
        }
      });
      rootWatcher.unref();
      this.watchers.set(folder, rootWatcher);
    } catch (error) {
      console.warn(
        `[question-editor] 未启用题目文件监听: ${(error as Error).message}`,
      );
    }
  }

  close(): void {
    for (const timer of this.debounceTimers.values()) clearTimeout(timer);
    this.debounceTimers.clear();
    for (const watcher of this.watchers.values()) watcher.close();
    this.watchers.clear();
  }
}
