import { readdirSync, readFileSync, existsSync } from "node:fs";
import { resolve, relative, sep } from "node:path";
import { isGradeableAnswerStatus, type Question } from "../shared/types.ts";
import {
  parseQuestion,
  renderQuestion,
  questionSourceImageUrls,
  validateSingleQuestion,
} from "../shared/question-markdown.ts";

export { parseQuestion, renderQuestion };

export const contentRoot = resolve(import.meta.dirname, "../content");

/** IDs are permanent global sequence values; retired registry entries stay reserved. */
export function customQuestionId(existingIds?: Iterable<string>): string {
  const registryPath = resolve(contentRoot, "id-registry.json");
  const ids =
    existingIds ??
    (existsSync(registryPath)
      ? Object.keys(JSON.parse(readFileSync(registryPath, "utf8")))
      : []);
  let maximum = 0;
  for (const id of ids) {
    const match = /^q-(\d{6,})$/.exec(id);
    if (match) maximum = Math.max(maximum, Number(match[1]));
  }
  if (!Number.isSafeInteger(maximum + 1))
    throw new Error("题号已超出可分配范围");
  return `q-${String(maximum + 1).padStart(6, "0")}`;
}

export function reviewedAnswerStatus(
  original: Pick<Question, "answer" | "answerStatus">,
  verdict: NonNullable<Question["review"]>["verdict"],
  explicitlyVerified = false,
): "matched" | "provisional" {
  if (explicitlyVerified && verdict !== "ambiguous") return "matched";
  return verdict === "confirmed" &&
    original.answer.length > 0 &&
    isGradeableAnswerStatus(original.answerStatus)
    ? "matched"
    : "provisional";
}

export function validateQuestions(
  questions: Question[],
  root = contentRoot,
  overlayRoot?: string,
): {
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [],
    warnings: string[] = [],
    ids = new Set<string>();
  for (const q of questions) {
    if (ids.has(q.id)) errors.push(`重复 ID: ${q.id}`);
    ids.add(q.id);
    const single = validateSingleQuestion(q);
    errors.push(...single.errors);
    warnings.push(...single.warnings);
    if (
      !Array.isArray(q.options) ||
      !Array.isArray(q.answer) ||
      !Array.isArray(q.issues)
    )
      continue;
    const text = JSON.stringify([
      q.stem,
      q.options,
      q.explanation,
      q.source,
      q.sources,
    ]);
    for (const match of text.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
      const url = match[1];
      const existsInBank = [root, overlayRoot].some((dir) => {
        if (!dir) return false;
        const file = resolve(dir, q.markdownPath, "..", url);
        return (
          file.startsWith(resolve(dir, "questions") + sep) && existsSync(file)
        );
      });
      if (
        !/^assets\/[a-zA-Z0-9._-]+\.(?:png|jpe?g|webp)$/i.test(url) ||
        !existsInBank
      )
        errors.push(`${q.id} 题图引用无效 ${url}`);
    }
    for (const url of questionSourceImageUrls(q)) {
      if (!url.startsWith("/content/")) {
        errors.push(`${q.id}: 非本地来源图片 ${url}`);
        continue;
      }
      const asset = resolve(root, url.slice("/content/".length));
      if (!asset.startsWith(root + sep) || !existsSync(asset))
        errors.push(`${q.id}: 图片不存在 ${url}`);
    }
  }
  const bankNames = new Map<string, string>();
  for (const q of questions) {
    for (const bank of Array.isArray(q.banks) ? q.banks : []) {
      if (bankNames.has(bank.id) && bankNames.get(bank.id) !== bank.name)
        errors.push(`${q.id}: 同一题库编号的题库名称不一致`);
      bankNames.set(bank.id, bank.name);
    }
  }
  // Both VIVI networking editions use the bracketed number for the original
  // question. A paper's local position or a matching answer is not its identity.
  const byOriginal = new Map<string, Map<string, Set<string>>>();
  for (const q of questions) {
    if (q.subjectId !== "net") continue;
    for (const source of [
      q.source,
      ...(Array.isArray(q.sources) ? q.sources : []),
    ]) {
      const bank = source?.bankId;
      if (
        !source?.absoluteQuestionNumber ||
        (bank !== "vivi" && bank !== "vivi-2027-sprint")
      )
        continue;
      const editions =
        byOriginal.get(source.absoluteQuestionNumber) ??
        new Map<string, Set<string>>();
      const ids = editions.get(bank) ?? new Set<string>();
      ids.add(q.id);
      editions.set(bank, ids);
      byOriginal.set(source.absoluteQuestionNumber, editions);
    }
  }
  for (const [number, editions] of byOriginal) {
    if (editions.size < 2) continue;
    const ids = new Set(
      [...editions.values()].flatMap((edition) => [...edition]),
    );
    if (ids.size > 1)
      errors.push(
        `VIVI 网络原题 ${number} 对应多个活动题号 ${[...ids].join("、")}，请核对原卷并统一同题来源。`,
      );
  }
  return { errors, warnings };
}

export function loadMarkdownQuestions(
  root = contentRoot,
  overlayRoot?: string,
): Question[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(resolve(dir, e.name))
        : e.name.endsWith(".md")
          ? [resolve(dir, e.name)]
          : [],
    );
  const files = new Map<string, string>();
  for (const dir of [root, overlayRoot]) {
    if (!dir) continue;
    const folder = resolve(dir, "questions");
    if (!existsSync(folder)) continue;
    for (const file of walk(folder).sort()) {
      files.set(relative(dir, file).split(sep).join("/"), file);
    }
  }
  return [...files]
    .map(([path, file]) => parseQuestion(readFileSync(file, "utf8"), path))
    .sort((a, b) => {
      const rank = (value: string, order: string[]) => {
        const index = order.indexOf(value);
        return index < 0 ? order.length : index;
      };
      return (
        a.banks
          .map((bank) => bank.id)
          .sort()
          .join(",")
          .localeCompare(
            b.banks
              .map((bank) => bank.id)
              .sort()
              .join(","),
            "en",
          ) ||
        rank(a.subjectId, ["ds", "os", "co", "tech", "net", "db", "se"]) -
          rank(b.subjectId, ["ds", "os", "co", "tech", "net", "db", "se"]) ||
        (a.chapterId ?? "").localeCompare(b.chapterId ?? "", "en", {
          numeric: true,
        }) ||
        rank(a.section ?? "base", [
          "base",
          "model",
          "architecture",
          "relational",
          "advanced",
        ]) -
          rank(b.section ?? "base", [
            "base",
            "model",
            "architecture",
            "relational",
            "advanced",
          ]) ||
        rank(a.type, ["single", "multiple", "true-false", "short"]) -
          rank(b.type, ["single", "multiple", "true-false", "short"]) ||
        a.number - b.number ||
        a.id.localeCompare(b.id)
      );
    });
}
