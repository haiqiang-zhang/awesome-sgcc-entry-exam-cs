import { PAST_BANK, pastPeriods } from "./past-exams.ts";
import { questionBanks } from "./question-banks.ts";
import { mergedSelection } from "./practice.ts";
import type {
  Question,
  QuestionBank,
  QuestionPaper,
  QuestionSource,
} from "./types.ts";

export interface SourceEntry {
  source: QuestionSource;
  images: string[];
  primary: boolean;
}
export interface QuestionSourceGroup {
  bank: QuestionBank | null;
  entries: SourceEntry[];
}

export function needsSourceFigure(q: Question): boolean {
  return (
    !!q.requiresSourceFigure ||
    q.options.some((option) => !option.text.trim()) ||
    /如图|下图|图中|下列.{0,8}棵树/.test(q.stem)
  );
}

// The legacy primary source is often a shorter copy of an attributed edition.
// Match its evidence, never infer ownership from bank order or the active filter.
function sameEdition(a: QuestionSource, b: QuestionSource): boolean {
  if (a.file !== b.file || JSON.stringify(a.pages) !== JSON.stringify(b.pages))
    return false;
  const aPrintedPaper = a.printedPaper ?? a.paper;
  const bPrintedPaper = b.printedPaper ?? b.paper;
  if (
    aPrintedPaper !== undefined &&
    bPrintedPaper !== undefined &&
    aPrintedPaper !== bPrintedPaper
  )
    return false;
  const fields = [
    "bankId",
    "examYear",
    "examBatch",
    "answerFile",
    "answerPages",
    "answerSheet",
    "answerCells",
    "annotationFile",
    "annotationPages",
    "originalNumber",
    "printedQuestionNumber",
    "paper",
    "paperScope",
    "paperSubject",
  ] as const;
  return fields.every(
    (key) =>
      a[key] === undefined ||
      b[key] === undefined ||
      JSON.stringify(a[key]) === JSON.stringify(b[key]),
  );
}

/** A read-only view of all source editions, with bank attribution preserved. */
export function questionSourceGroups(q: Question): QuestionSourceGroup[] {
  const banks = questionBanks(q);
  const primary = {
    ...q.source,
    images: q.source.images ?? q.sourceImages ?? [],
  };
  const editions = q.sources ?? [];
  const matching = editions.filter((source) => sameEdition(primary, source));
  const sources = matching.length
    ? editions.map((source) =>
        matching.includes(source)
          ? {
              ...primary,
              ...source,
              images: [
                ...new Set([...primary.images, ...(source.images ?? [])]),
              ],
            }
          : source,
      )
    : [primary, ...editions];
  const groups = new Map<string, QuestionSourceGroup>();
  const seen = new Set<string>();
  let primaryAssigned = false;
  for (const source of sources) {
    const bank = source.bankId
      ? (banks.find((item) => item.id === source.bankId) ?? null)
      : banks.length === 1
        ? banks[0]
        : null;
    const images = source.images ?? [];
    const key = JSON.stringify([
      bank?.id,
      source.file,
      source.pages,
      source.examYear,
      source.examBatch,
      source.answerFile,
      source.answerPages,
      source.answerSheet,
      source.answerCells,
      source.annotationFile,
      source.annotationPages,
      source.originalNumber,
      source.printedQuestionNumber,
      source.paper,
      source.paperScope,
      source.printedPaper ?? source.paper,
      source.paperSubject?.id,
      images,
    ]);
    if (seen.has(key)) continue;
    seen.add(key);
    const isPrimary = !primaryAssigned && sameEdition(primary, source);
    if (isPrimary) primaryAssigned = true;
    const groupKey = bank?.id ?? "";
    const group = groups.get(groupKey) ?? { bank, entries: [] };
    group.entries.push({ source, images, primary: isPrimary });
    groups.set(groupKey, group);
  }
  return [
    ...banks.flatMap((bank) =>
      groups.has(bank.id) ? [groups.get(bank.id)!] : [],
    ),
    ...(groups.has("") ? [groups.get("")!] : []),
  ];
}

export type QuestionClassification = Pick<
  Question,
  "subjectId" | "subject" | "chapterId" | "chapter"
>;

export function sourceInPaper(q: Question, paper: QuestionPaper) {
  const group = questionSourceGroups(q).find(
    (group) => group.bank?.id === paper.bankId,
  );
  if (paper.bankId === PAST_BANK)
    return group?.entries.find(({ source }) =>
      pastPeriods(source).some((p) => p.id === paper.id),
    )?.source;
  return group?.entries.find(
    ({ source }) =>
      source.paper === paper.number &&
      source.file === paper.file &&
      (source.paperScope === "mixed" ? "" : source.paperSubject?.id ?? q.subjectId) === paper.subjectId,
  )?.source;
}

/** The paper's printed letters remain source evidence even when its options were reordered. */
export function paperAnswerReference(q: Question, paper: QuestionPaper, canGrade: boolean) {
  const source = sourceInPaper(q, paper);
  if (!source?.answer?.length) return;
  const mapped = mergedSelection(
    q,
    source.answer.map((key) => source.optionMap?.[key] ?? key),
  );
  const keys = new Set(mapped);
  if (
    canGrade &&
    keys.size === q.answer.length &&
    q.answer.every((key) => keys.has(key))
  )
    return;
  return {
    number: source.originalNumber ?? source.printedQuestionNumber ?? q.number,
    answer: source.answer.join("、"),
    mapped: source.answer.some((key) => !keys.has(key))
      ? [...keys].sort().join("、")
      : undefined,
    file: source.file,
    page: source.pages[0],
  };
}

export function editionClassification(
  q: Question,
  subject: QuestionSource["paperSubject"],
): QuestionClassification {
  return !subject || subject.id === q.subjectId
    ? q
    : {
        subjectId: subject.id,
        subject: subject.name,
        chapterId: null,
        chapter: null,
      };
}

/** A bank with editions in several subjects counts its question once per subject. */
export function bankClassifications(
  q: Question,
  bankId?: string,
): QuestionClassification[] {
  if (
    !bankId ||
    (!q.source?.paperSubject && !q.sources?.some((s) => s.paperSubject))
  )
    return [q];
  const group = questionSourceGroups(q).find((g) => g.bank?.id === bankId);
  if (!group) return [q];
  const subjects = new Map<string, QuestionClassification>();
  for (const { source } of group.entries) {
    const classification = editionClassification(q, source.paperSubject);
    subjects.set(classification.subjectId, classification);
  }
  return [...subjects.values()];
}
