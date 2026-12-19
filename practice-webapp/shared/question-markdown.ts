import {
  ANSWER_STATUSES,
  UNCHAPTERED,
  type Question,
  type QuestionBank,
  type QuestionDetail,
  type QuestionSource,
} from "./types.ts";
import {
  BANK_NAMES,
  CHAPTER_NAMES,
  SUBJECT_NAMES,
} from "./content-catalog.ts";
import { normalizeQuestionBanks } from "./question-banks.ts";
import { questionSourceGroups } from "./question-sources.ts";
import { cleanExplanation } from "./explanation.ts";

export interface QuestionMarkdownDocument {
  id: string;
  markdownPath: string;
  revision: string;
  markdown: string;
  warnings: string[];
}

export interface QuestionMarkdownSaveResult {
  question: QuestionDetail;
  markdownPath: string;
  markdown: string;
  warnings: string[];
  regradedAttempts: number;
  deletedAttempts: number;
}

const headings = ["题目", "选项", "答案", "解析", "原始扫描"] as const;

function isIdentityOptionMap(map: Record<string, string> | undefined): boolean {
  if (!map) return true;
  const entries = Object.entries(map);
  return entries.length === 0 || entries.every(([k, v]) => k === v);
}

function expandSource(raw: Record<string, any>): QuestionSource {
  const bankId =
    typeof raw.bank === "string"
      ? raw.bank
      : typeof raw.bankId === "string"
        ? raw.bankId
        : undefined;
  const paperSubject =
    typeof raw.paperSubject === "string"
      ? {
          id: raw.paperSubject,
          name: SUBJECT_NAMES[raw.paperSubject] ?? "",
        }
      : raw.paperSubject;
  const srcNumber =
    typeof raw.number === "number"
      ? raw.number
      : typeof raw.number === "string" && /^\d+$/.test(raw.number)
        ? Number(raw.number)
        : undefined;
  const originalNumber =
    raw.originalNumber !== undefined ? raw.originalNumber : srcNumber;
  const printedQuestionNumber =
    raw.printedQuestionNumber !== undefined
      ? raw.printedQuestionNumber
      : raw.printedPaper !== undefined && srcNumber !== undefined
        ? srcNumber
        : undefined;

  const out: QuestionSource = {
    ...(raw.simulationPaperId !== undefined
      ? { simulationPaperId: raw.simulationPaperId }
      : {}),
    ...(raw.exam ? {exam: raw.exam} : {}),
    ...(raw.examYear !== undefined ? { examYear: raw.examYear } : {}),
    ...(raw.examBatch !== undefined ? { examBatch: raw.examBatch } : {}),
    file: raw.file,
    pages: raw.pages,
    ...(raw.answerFile !== undefined ? { answerFile: raw.answerFile } : {}),
    ...(raw.answerPages?.length ? { answerPages: raw.answerPages } : {}),
    ...(raw.annotationFile !== undefined
      ? { annotationFile: raw.annotationFile }
      : {}),
    ...(raw.annotationPages?.length
      ? { annotationPages: raw.annotationPages }
      : {}),
    ...(raw.printedPaper !== undefined
      ? { printedPaper: raw.printedPaper }
      : {}),
    ...(printedQuestionNumber !== undefined
      ? { printedQuestionNumber }
      : {}),
    ...(bankId !== undefined ? { bankId } : {}),
    ...(originalNumber !== undefined ? { originalNumber } : {}),
    ...(raw.originalChapter !== undefined
      ? { originalChapter: raw.originalChapter }
      : {}),
    ...(raw.originalChapterId !== undefined
      ? { originalChapterId: raw.originalChapterId }
      : {}),
    ...(raw.answerSheet !== undefined ? { answerSheet: raw.answerSheet } : {}),
    ...(raw.answerCells?.length ? { answerCells: raw.answerCells } : {}),
    ...(raw.images?.length ? { images: raw.images } : {}),
    ...(raw.answer?.length ? { answer: raw.answer } : {}),
    ...(raw.optionMap && !isIdentityOptionMap(raw.optionMap)
      ? { optionMap: raw.optionMap }
      : {}),
    ...(raw.absoluteQuestionNumber !== undefined
      ? { absoluteQuestionNumber: raw.absoluteQuestionNumber }
      : {}),
    ...(raw.paper !== undefined ? { paper: raw.paper } : {}),
    ...(raw.paperScope === "mixed" ? { paperScope: raw.paperScope } : {}),
    ...(paperSubject !== undefined ? { paperSubject } : {}),
  };
  return out;
}

function slimSource(
  source: QuestionSource,
  bankId: string | undefined,
  images: string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const effectiveBank = source.bankId ?? bankId;
  if (effectiveBank) out.bank = effectiveBank;
  if (source.simulationPaperId !== undefined)
    out.simulationPaperId = source.simulationPaperId;
  if (source.exam) out.exam = source.exam;
  if (source.examYear !== undefined) out.examYear = source.examYear;
  if (source.examBatch !== undefined) out.examBatch = source.examBatch;
  out.file = source.file;
  out.pages = source.pages;
  if (source.paper !== undefined) out.paper = source.paper;
  if (source.paperScope) out.paperScope = source.paperScope;
  if (
    source.printedPaper !== undefined &&
    source.printedPaper !== source.paper
  ) {
    out.printedPaper = source.printedPaper;
  }
  if (source.paperSubject !== undefined) {
    out.paperSubject =
      SUBJECT_NAMES[source.paperSubject.id] === source.paperSubject.name
        ? source.paperSubject.id
        : source.paperSubject;
  }
  const rawNum = source.originalNumber ?? source.printedQuestionNumber;
  if (rawNum !== undefined && rawNum !== null) {
    out.number =
      typeof rawNum === "string" && /^\d+$/.test(rawNum)
        ? Number(rawNum)
        : rawNum;
  }
  if (
    source.printedQuestionNumber !== undefined &&
    source.originalNumber !== undefined &&
    source.printedQuestionNumber !== source.originalNumber
  ) {
    out.printedQuestionNumber = source.printedQuestionNumber;
  }
  if (source.absoluteQuestionNumber !== undefined)
    out.absoluteQuestionNumber = source.absoluteQuestionNumber;
  if (source.answer?.length) out.answer = source.answer;
  if (source.optionMap && !isIdentityOptionMap(source.optionMap))
    out.optionMap = source.optionMap;
  if (source.answerFile !== undefined) out.answerFile = source.answerFile;
  if (source.answerPages?.length) out.answerPages = source.answerPages;
  if (source.answerSheet !== undefined) out.answerSheet = source.answerSheet;
  if (source.answerCells?.length) out.answerCells = source.answerCells;
  if (source.annotationFile !== undefined)
    out.annotationFile = source.annotationFile;
  if (source.annotationPages?.length)
    out.annotationPages = source.annotationPages;
  if (images.length > 0) out.images = images;
  return out;
}

/** Compact short primitive arrays onto single lines while keeping valid JSON. */
function formatFrontmatterJson(value: Record<string, unknown>): string {
  const pretty = JSON.stringify(value, null, 2);
  return pretty.replace(
    /\[\n(\s+)(?:"[^"\n\\]{0,90}"|-?\d+)(?:,\n\1(?:"[^"\n\\]{0,90}"|-?\d+))*\n\s*\]/g,
    (block) => {
      const parsed = JSON.parse(block) as (string | number)[];
      const inline = `[${parsed.map((item) => JSON.stringify(item)).join(", ")}]`;
      return inline.length <= 100 ? inline : block;
    },
  );
}

/** JSON frontmatter is deliberately a YAML-compatible subset: no parser-specific types. */
export function parseQuestion(
  markdown: string,
  markdownPath: string,
): Question {
  const front = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!front) throw new Error(`${markdownPath}: 缺少 JSON frontmatter`);
  let raw: Record<string, any>;
  try {
    const parsedMeta = JSON.parse(front[1]!);
    if (!parsedMeta || typeof parsedMeta !== "object" || Array.isArray(parsedMeta)) {
      throw new Error("frontmatter 顶层必须是 JSON 对象");
    }
    raw = parsedMeta;
  } catch (error) {
    throw new Error(
      `${markdownPath}: JSON frontmatter 语法错误（${(error as Error).message}）`,
    );
  }
  const body = markdown.slice(front[0].length);
  const sections: Record<string, string> = {};
  const matches = [
    ...body.matchAll(/^## (题目|选项|答案|解析|原始扫描)\s*$/gm),
  ];
  for (let i = 0; i < matches.length; i++) {
    const name = matches[i]![1]!;
    if (name in sections)
      throw new Error(`${markdownPath}: 重复的 ${name} 标题`);
    sections[name] = body
      .slice(
        matches[i]!.index! + matches[i]![0].length,
        matches[i + 1]?.index ?? body.length,
      )
      .trim();
  }
  for (const heading of headings.slice(0, 4)) {
    if (!(heading in sections))
      throw new Error(`${markdownPath}: 缺少 ## ${heading}`);
  }
  const optionMatches = [
    ...sections["选项"]!.matchAll(
      /^- ([1-9]\d*[A-Z]|[A-Z])\.[ \t]*([\s\S]*?)(?=^- (?:[1-9]\d*)?[A-Z]\.[ \t]*|$(?![\s\S]))/gm,
    ),
  ];
  const options = optionMatches.map((m) => ({
    key: m[1]!,
    text: m[2]!.trim(),
  }));
  const encodedAnswer = sections["答案"]!.match(/^```json\s*\n([\s\S]*?)\n```$/);
  let answer: string[];
  if (encodedAnswer) {
    try {
      const parsedAns = JSON.parse(encodedAnswer[1]!);
      if (
        !Array.isArray(parsedAns) ||
        parsedAns.some((item) => typeof item !== "string")
      ) {
        throw new Error("## 答案 JSON 必须是字符串数组");
      }
      answer = parsedAns;
    } catch (error) {
      throw new Error(
        `${markdownPath}: ## 答案 JSON 格式错误（${(error as Error).message}）`,
      );
    }
  } else {
    answer = sections["答案"]
      ? sections["答案"]
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean)
      : [];
  }

  // Expand banks (supports ["hengzhen"] or [{ id, name }] or legacy bankId/bank)
  let banks: QuestionBank[];
  if (Array.isArray(raw.banks)) {
    banks = raw.banks.map((entry: unknown) => {
      if (typeof entry === "string") {
        return { id: entry, name: BANK_NAMES[entry] ?? "" };
      }
      if (entry && typeof entry === "object") {
        const obj = entry as { id?: string; name?: string };
        return {
          id: String(obj.id ?? ""),
          name: String(obj.name ?? (obj.id ? BANK_NAMES[obj.id] ?? "" : "")),
        };
      }
      return { id: "", name: "" };
    });
  } else {
    banks = normalizeQuestionBanks(raw as any).banks;
  }

  // Expand subject (supports slim "subject": "co" or legacy "subjectId": "co", "subject": "...")
  let subjectId: string;
  let subject: string;
  if (typeof raw.subjectId === "string") {
    subjectId = raw.subjectId;
    subject =
      typeof raw.subject === "string" && raw.subject
        ? raw.subject
        : SUBJECT_NAMES[raw.subjectId] ?? "";
  } else if (typeof raw.subject === "string") {
    subjectId = raw.subject;
    subject =
      typeof raw.subjectName === "string" && raw.subjectName
        ? raw.subjectName
        : SUBJECT_NAMES[raw.subject] ?? "";
  } else {
    subjectId = "";
    subject = "";
  }

  // Expand chapter (supports omitted null, slim "chapter": "co-c02", or explicit chapterId/chapter)
  let chapterId: string | null;
  let chapter: string | null;
  if ("chapterId" in raw) {
    chapterId = raw.chapterId ?? null;
    chapter = raw.chapter ?? null;
  } else if (typeof raw.chapter === "string" && raw.chapter.trim()) {
    chapterId = raw.chapter;
    chapter = CHAPTER_NAMES[raw.chapter] ?? "";
  } else {
    chapterId = null;
    chapter = null;
  }

  // Expand sources (supports slim "sources": [...] without top-level "source", or legacy "source" + "sources")
  const expandedList = Array.isArray(raw.sources)
    ? raw.sources.map((item: unknown) =>
        item && typeof item === "object"
          ? expandSource(item as Record<string, any>)
          : (item as QuestionSource),
      )
    : undefined;
  const primarySource =
    raw.source && typeof raw.source === "object"
      ? expandSource(raw.source as Record<string, any>)
      : expandedList?.[0];
  const secondarySources =
    raw.source && expandedList
      ? expandedList
      : expandedList && expandedList.length > 1
        ? expandedList
        : undefined;

  const quality = raw.quality === undefined ? "verified" : raw.quality;
  const answerStatus =
    raw.answerStatus === undefined ? "matched" : raw.answerStatus;
  const issues = raw.issues === undefined ? [] : raw.issues;
  const sourceChecked = Boolean(
    raw.sourceChecked ?? raw.review?.sourceChecked,
  );

  const result: Question = {
    id: raw.id,
    banks,
    subjectId,
    subject,
    chapterId,
    chapter,
    type: raw.type,
    number: raw.number,
    stem: sections["题目"]!,
    options,
    ...(raw.mergedOptions?.length ? { mergedOptions: raw.mergedOptions } : {}),
    answer,
    answerStatus,
    explanation: cleanExplanation(sections["解析"]!),
    source: primarySource as QuestionSource,
    ...(secondarySources ? { sources: secondarySources } : {}),
    ...((Array.isArray(raw.sourceImages) && raw.sourceImages.length > 0
      ? raw.sourceImages
      : primarySource?.images)?.length
      ? {
          sourceImages:
            Array.isArray(raw.sourceImages) && raw.sourceImages.length > 0
              ? raw.sourceImages
              : primarySource!.images,
        }
      : {}),
    ...(raw.requiresSourceFigure ? { requiresSourceFigure: true } : {}),
    markdownPath,
    quality,
    issues,
    ...(quality === "needs-review" && sourceChecked
      ? {
          review: {
            method: "codex-question-review",
            verdict: "reference-added",
            reason: "",
            sourceChecked: true,
            sourcePages: primarySource?.pages ?? [],
            reviewedAt: "",
          },
        }
      : {}),
  };

  if ("bankId" in raw && !Array.isArray(raw.banks) && typeof raw.bankId !== "string") {
    (result as any).bankId = raw.bankId;
  }
  return result;
}

export function renderQuestion(question: Question): string {
  const normalized = normalizeQuestionBanks(question);
  const explanation = cleanExplanation(normalized.explanation);
  const answerText = normalized.answer.some((value) => value.includes(","))
    ? `\`\`\`json\n${JSON.stringify(normalized.answer, null, 2)}\n\`\`\``
    : normalized.answer.join(",");

  const frontmatter: Record<string, unknown> = {
    id: normalized.id,
    banks: normalized.banks.map((b) =>
      BANK_NAMES[b.id] === b.name ? b.id : { id: b.id, name: b.name },
    ),
  };

  if (SUBJECT_NAMES[normalized.subjectId] === normalized.subject) {
    frontmatter.subject = normalized.subjectId;
  } else {
    frontmatter.subject = normalized.subjectId;
    frontmatter.subjectName = normalized.subject;
  }

  if (normalized.chapterId !== null || normalized.chapter !== null) {
    if (
      normalized.chapterId &&
      CHAPTER_NAMES[normalized.chapterId] === normalized.chapter
    ) {
      frontmatter.chapter = normalized.chapterId;
    } else {
      frontmatter.chapterId = normalized.chapterId;
      frontmatter.chapter = normalized.chapter;
    }
  }

  frontmatter.type = normalized.type;
  frontmatter.number = normalized.number;

  if (
    normalized.answerStatus !== undefined &&
    normalized.answerStatus !== "matched"
  ) {
    frontmatter.answerStatus = normalized.answerStatus;
  }
  if (normalized.quality !== "verified") {
    frontmatter.quality = normalized.quality;
    if (normalized.review?.sourceChecked) {
      frontmatter.sourceChecked = true;
    }
  }
  if (normalized.issues?.length) {
    frontmatter.issues = normalized.issues;
  }
  if (normalized.requiresSourceFigure) {
    frontmatter.requiresSourceFigure = true;
  }
  if (normalized.mergedOptions?.length) {
    frontmatter.mergedOptions = normalized.mergedOptions;
  }

  const groups = questionSourceGroups(normalized);
  const singleBankId =
    normalized.banks.length === 1 ? normalized.banks[0]!.id : undefined;
  const slimmedSources = groups.flatMap(({ bank, entries }) =>
    entries.map(({ source, images }) => {
      const effectiveBank = source.bankId ?? bank?.id;
      return slimSource(
        source,
        effectiveBank && effectiveBank !== singleBankId
          ? effectiveBank
          : undefined,
        images,
      );
    }),
  );
  frontmatter.sources = slimmedSources;

  return `---\n${formatFrontmatterJson(frontmatter)}\n---\n\n# ${normalized.id}\n\n## 题目\n\n${normalized.stem}\n\n## 选项\n\n${normalized.options.map((o) => `- ${o.key}. ${o.text}`).join("\n")}\n\n## 答案\n\n${answerText}\n\n## 解析\n\n${explanation}\n`;
}

/** Update only the ## 答案 section in raw Markdown while preserving all other text. */
export function updateMarkdownAnswer(
  markdown: string,
  nextAnswer: string[],
): string {
  const answerText = nextAnswer.some((value) => value.includes(","))
    ? `\`\`\`json\n${JSON.stringify(nextAnswer, null, 2)}\n\`\`\``
    : nextAnswer.join(",");
  const front = markdown.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
  if (!front) return markdown;
  const offset = front[0].length;
  const body = markdown.slice(offset);
  const matches = [
    ...body.matchAll(/^## (题目|选项|答案|解析|原始扫描)\s*$/gm),
  ];
  const index = matches.findIndex((m) => m[1] === "答案");
  if (index < 0) return markdown;
  const current = matches[index]!;
  const next = matches[index + 1];
  const sectionStart = offset + current.index!;
  const sectionEnd = next ? offset + next.index! : markdown.length;
  const replacement = next
    ? `## 答案\n\n${answerText ? `${answerText}\n\n` : ""}`
    : `## 答案\n\n${answerText ? `${answerText}\n` : ""}`;
  return markdown.slice(0, sectionStart) + replacement + markdown.slice(sectionEnd);
}

/** Set or clear answerStatus in frontmatter JSON while preserving body text verbatim. */
export function updateMarkdownAnswerStatus(
  markdown: string,
  nextStatus: "matched" | "provisional",
): string {
  const front = markdown.match(/^---(\r?\n)([\s\S]*?)\r?\n---(?=\r?\n|$)/);
  if (!front) return markdown;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(front[2]!);
  } catch {
    return markdown;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return markdown;
  }
  const ordered: Record<string, unknown> = {};
  let inserted = false;
  for (const [key, val] of Object.entries(parsed)) {
    if (key === "answerStatus") continue;
    ordered[key] = val;
    if (key === "number" && nextStatus !== "matched") {
      ordered.answerStatus = nextStatus;
      inserted = true;
    }
  }
  if (!inserted && nextStatus !== "matched") {
    ordered.answerStatus = nextStatus;
  }
  if (nextStatus === "matched" && ordered.quality === "needs-review") {
    delete ordered.quality;
    delete ordered.sourceChecked;
  }
  const newline = front[1] ?? "\n";
  return (
    `---${newline}${formatFrontmatterJson(ordered)}${newline}---` +
    markdown.slice(front[0].length)
  );
}

export function questionSourceImageUrls(q: Question): string[] {
  return [
    ...(q.sourceImages ?? []),
    ...(q.source?.images ?? []),
    ...(Array.isArray(q.sources)
      ? q.sources.flatMap((source) => source?.images ?? [])
      : []),
  ];
}

export function validateSingleQuestion(q: Question): {
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const idLabel = typeof q.id === "string" && q.id ? q.id : "未知题号";
  if (
    typeof q.id !== "string" ||
    !/^q-\d{6,}$/.test(q.id) ||
    !Number.isSafeInteger(Number(q.id.slice(2))) ||
    Number(q.id.slice(2)) < 1
  )
    errors.push(`无效 ID: ${String(q.id)}`);
  for (const k of ["subjectId", "subject", "stem", "markdownPath"] as const) {
    if (typeof q[k] !== "string" || !q[k].trim())
      errors.push(`${idLabel}: 缺少 ${k}`);
  }
  if (
    !Array.isArray(q.banks) ||
    !q.banks.length ||
    q.banks.some(
      (bank) =>
        !bank ||
        typeof bank.id !== "string" ||
        !/^[a-z0-9][a-z0-9_-]*$/.test(bank.id) ||
        typeof bank.name !== "string" ||
        !bank.name.trim(),
    ) ||
    new Set(q.banks.map((bank) => bank?.id)).size !== q.banks.length
  )
    errors.push(`${idLabel}: banks 必须是非空且不重复的题库编号/名称数组`);
  if ("bankId" in q || "bank" in q)
    errors.push(`${idLabel}: 题库属性请使用 banks 数组`);
  const noChapter = q.chapterId == null && q.chapter == null;
  if (
    !noChapter &&
    (typeof q.chapterId !== "string" ||
      !q.chapterId.trim() ||
      q.chapterId === UNCHAPTERED ||
      typeof q.chapter !== "string" ||
      !q.chapter.trim())
  )
    errors.push(`${idLabel}: 章节编号和名称必须同时填写，或同时为 null`);
  if (!["single", "multiple", "true-false", "short"].includes(q.type))
    errors.push(
      `${idLabel}: 无效题型 "${String(q.type)}"（可选值：single、multiple、true-false、short）`,
    );
  if (!["verified", "needs-review"].includes(q.quality))
    errors.push(
      `${idLabel}: 无效 quality "${String(q.quality)}"（可选值：verified、needs-review）`,
    );
  if (
    q.answerStatus !== undefined &&
    !ANSWER_STATUSES.includes(q.answerStatus)
  )
    errors.push(
      `${idLabel}: 无效 answerStatus "${String(q.answerStatus)}"（可选值：${ANSWER_STATUSES.join("、")}）`,
    );
  if (!Number.isInteger(q.number) || q.number < 1)
    errors.push(`${idLabel}: 无效原题号`);
  if (!q.source || !Array.isArray(q.source.pages) || !q.source.file)
    errors.push(`${idLabel}: 缺少来源`);
  if (
    q.sources !== undefined &&
    (!Array.isArray(q.sources) ||
      !q.sources.length ||
      q.sources.some(
        (source) =>
          !source ||
          !source.file ||
          !Array.isArray(source.pages) ||
          (source.bankId !== undefined &&
            (!Array.isArray(q.banks) ||
              !q.banks.some((bank) => bank.id === source.bankId))),
      ))
  )
    errors.push(`${idLabel}: 多来源记录无效或不属于题目题库`);
  for (const source of [
    q.source,
    ...(Array.isArray(q.sources) ? q.sources : []),
  ]) {
    if (
      source?.examYear !== undefined &&
      (!Number.isInteger(source.examYear) ||
        source.examYear < 2000 ||
        source.examYear > 2099)
    )
      errors.push(`${idLabel}: 真题年份无效`);
    if (source?.examBatch !== undefined && ![1, 2].includes(source.examBatch))
      errors.push(`${idLabel}: 真题批次无效`);
    if (
      source?.printedPaper !== undefined &&
      (!Number.isSafeInteger(source.printedPaper) || source.printedPaper < 1)
    )
      errors.push(`${idLabel}: 原卷印刷套号须为正整数`);
    if (
      source?.paperSubject !== undefined &&
      (typeof source.paperSubject?.id !== "string" ||
        !source.paperSubject.id.trim() ||
        typeof source.paperSubject.name !== "string" ||
        !source.paperSubject.name.trim() ||
        !Number.isSafeInteger(source.paper) ||
        Number(source.paper) < 1)
    ) {
      errors.push(`${idLabel}: 套卷科目须包含科目编号、名称和有效套号`);
    }
  }
  if (
    !Array.isArray(q.options) ||
    !Array.isArray(q.answer) ||
    !Array.isArray(q.issues)
  ) {
    errors.push(`${idLabel}: 无效选项/答案/issues`);
    return { errors, warnings };
  }
  const keys = q.options.map((o) => o.key);
  if (new Set(keys).size !== keys.length) errors.push(`${idLabel}: 重复选项`);
  if (
    q.mergedOptions !== undefined &&
    (!Array.isArray(q.mergedOptions) ||
      q.mergedOptions.some(
        (o) =>
          !o ||
          typeof o.key !== "string" ||
          !o.key.trim() ||
          keys.includes(o.key) ||
          !keys.includes(o.into) ||
          typeof o.text !== "string" ||
          !o.text.trim(),
      ) ||
      new Set(q.mergedOptions.map((o) => o.key)).size !==
        q.mergedOptions.length)
  )
    errors.push(`${idLabel}: 已合并的选项或其对应选项无效`);
  if (!q.answer.length) warnings.push(`${idLabel}: 答案缺失，不能自动判分`);
  if (q.type !== "short" && q.answer.some((a) => !keys.includes(a)))
    warnings.push(`${idLabel}: 答案包含不存在的选项，需核对`);
  if ((q.type === "single" || q.type === "true-false") && q.answer.length > 1)
    warnings.push(`${idLabel}: 单选/判断有多个答案，需核对`);
  return { errors, warnings };
}
