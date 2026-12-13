import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import {
  contentRoot,
  loadMarkdownQuestions,
  validateQuestions,
} from "./content-lib.ts";

const registryFile = resolve(contentRoot, "id-registry.json");
type Entry = { path: string; firstSeen: string; retired: boolean };
const registry: Record<string, Entry> = existsSync(registryFile)
  ? JSON.parse(readFileSync(registryFile, "utf8"))
  : {};
const questions = loadMarkdownQuestions();
const { errors, warnings } = validateQuestions(questions);
const oldByPath = new Map(
  Object.entries(registry).map(([id, entry]) => [entry.path, id]),
);
for (const q of questions) {
  const oldId = oldByPath.get(q.markdownPath);
  if (oldId && oldId !== q.id)
    errors.push(
      `${q.markdownPath}: 已登记 ID ${oldId} 不能改成 ${q.id}；新题请创建新文件`,
    );
}
if (!questions.length) errors.push("题库为空，拒绝覆盖索引");
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
const present = new Set(questions.map((q) => q.id));
for (const [id, entry] of Object.entries(registry))
  entry.retired = !present.has(id);
for (const q of questions)
  registry[q.id] = {
    path: q.markdownPath,
    firstSeen: registry[q.id]?.firstSeen ?? new Date().toISOString(),
    retired: false,
  };
writeFileSync(registryFile + ".tmp", JSON.stringify(registry) + "\n");
renameSync(registryFile + ".tmp", registryFile);
console.log(
  `已同步 ${questions.length} 道题；${warnings.length} 条内容提示。既有题目 ID 和学习历史保持不变。`,
);
if (warnings.length) console.log(warnings.slice(0, 12).join("\n"));
