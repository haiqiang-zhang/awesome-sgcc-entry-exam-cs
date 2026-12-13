import {
  existsSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  openSync,
  closeSync,
  unlinkSync,
} from "node:fs";
import { resolve, dirname } from "node:path";
import {
  contentRoot,
  renderQuestion,
  validateQuestions,
  customQuestionId,
  loadMarkdownQuestions,
} from "./content-lib.ts";
import type { Question } from "../shared/types.ts";
import { normalizeQuestionBanks } from "../shared/question-banks.ts";
const specPath = process.argv[process.argv.indexOf("--spec") + 1];
if (!process.argv.includes("--spec") || !specPath)
  throw new Error(
    "用法：npm run question:new -- --spec /path/to/question.json",
  );
const input = JSON.parse(readFileSync(resolve(specPath), "utf8")) as Question;
const lockPath = resolve(contentRoot, ".question-id-allocation.lock");
let lock: number;
try {
  lock = openSync(lockPath, "wx");
} catch {
  throw new Error("另一个题目正在分配题号，请稍后重试");
}
try {
  const registryPath = resolve(contentRoot, "id-registry.json");
  const reserved = existsSync(registryPath)
    ? JSON.parse(readFileSync(registryPath, "utf8"))
    : {};
  const id = customQuestionId([
    ...Object.keys(reserved),
    ...loadMarkdownQuestions().map((q) => q.id),
  ]);
  if (!/^[a-z0-9_-]+$/.test(input.subjectId))
    throw new Error("subjectId 只允许小写字母、数字、下划线和连字符");
  const q: Question = Object.assign(
    {
      options: [],
      answer: [],
      explanation: "",
      quality: "needs-review",
      issues: [],
      chapterId: null,
      chapter: null,
    },
    normalizeQuestionBanks(input),
    input.chapterId == null && input.chapter == null
      ? { chapterId: null, chapter: null }
      : {},
    {
      id,
      markdownPath: `questions/${input.subjectId}/${id}.md`,
    },
  );
  const validation = validateQuestions([q]);
  if (validation.errors.length) throw new Error(validation.errors.join("\n"));
  const file = resolve(contentRoot, q.markdownPath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, renderQuestion(q), { flag: "wx" });
  console.log(`已创建 ${id}\n${file}\n运行 npm run content:sync 更新索引。`);
} finally {
  closeSync(lock);
  unlinkSync(lockPath);
}
