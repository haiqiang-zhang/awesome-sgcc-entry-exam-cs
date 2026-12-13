import { isGradeableAnswerStatus, type Question } from "./types.ts";

export interface ExamQuestion {
  /** Paper-specific full credit. The accepted selection is filled at the start of this sitting. */
  fullCredit?: boolean;
  number: number;
  sourceId: string;
  questionId?: string;
  subjectId: string;
  subject: string;
  type: "single" | "multiple" | "true-false" | "ordered";
  points: number;
  stem: string;
  /** Exact legacy wording eligible for a display-only clarification. */
  previousStems?: string[];
  /** Exact historical options eligible for wording repair when the answer keys are unchanged. */
  previousOptions?: ExamQuestion["options"];
  /** Apply an explicitly approved multiple-to-single correction to unsubmitted sittings. */
  acceptSingleChoiceCorrection?: boolean;
  options: { key: string; text: string }[];
  sourcePages: number[];
  sourceImages: string[];
  answer: string[];
  originalAnswer?: string[];
  // matched means accepted for scoring, including confident supplementary answers.
  // originalAnswer and answerPages independently preserve the source provenance.
  answerStatus: NonNullable<Question["answerStatus"]>;
  explanation: string;
  issues: string[];
  answerPages: number[];
  references?: { title: string; url: string }[];
}
export interface ExamPaper {
  id: string;
  title: string;
  revision: string;
  description: string;
  defaultMinutes: number;
  questions: ExamQuestion[];
}
export type ExamReviewState = { favorite: boolean; note: string };
export type ExamPublicQuestion = Omit<
  ExamQuestion,
  | "previousStems"
  | "previousOptions"
  | "acceptSingleChoiceCorrection"
  | "answer"
  | "originalAnswer"
  | "answerStatus"
  | "explanation"
  | "answerPages"
  | "references"
  | "issues"
> &
  Partial<
    Pick<
      ExamQuestion,
      | "answer"
      | "originalAnswer"
      | "answerStatus"
      | "explanation"
      | "answerPages"
      | "references"
      | "issues"
    >
  > & { review?: ExamReviewState };
export interface ExamPaperSummary {
  id: string;
  recordStatus: "recorded" | "in-progress" | "unanswered";
  title: string;
  description: string;
  revision: string;
  defaultMinutes: number;
  count: number;
  maxScore: number;
  gradeableCount: number;
  gradeableScore: number;
}
export interface ExamResult {
  earned: number;
  gradeableScore: number;
  maxScore: number;
  correct: number;
  wrong: number;
  ungraded: number;
  unanswered: number;
  items: {
    number: number;
    correct: boolean | null;
    earned: number;
    answerKnown?: boolean;
    originalSelected?: string[];
    sourceEarned?: number;
    adjustment?: string;
  }[];
}

/** Submitted grades describe the sitting; its answer status explains a pending grade. */
export function examReviewOutcome(
  grade: ExamResult["items"][number] | undefined,
  answerStatus: ExamPublicQuestion["answerStatus"],
  external: boolean,
): "correct" | "wrong" | "ungraded" | "unknown" {
  if (grade?.correct != null) return grade.correct ? "correct" : "wrong";
  if (external && (!grade || grade.answerKnown === false || isGradeableAnswerStatus(answerStatus))) {
    return "unknown";
  }
  return "ungraded";
}

type SubjectScore = Pick<
  ExamResult,
  "earned" | "gradeableScore" | "correct" | "wrong" | "ungraded"
> &
  Pick<ExamQuestion, "subjectId" | "subject">;

/** Older stored simulation snapshots use the printed exam subject aliases. */
export function canonicalExamSubjectId(id: string): string {
  if (id === "arch") return "co";
  if (id === "network") return "net";
  return id;
}

export function examSubjectScores(
  questions: readonly Pick<
    ExamQuestion,
    "number" | "subjectId" | "subject" | "points"
  >[],
  grades: ReadonlyMap<number, ExamResult["items"][number]>,
) {
  const subjects = new Map<string, SubjectScore>();
  for (const { number, subjectId: recordedId, subject, points } of questions) {
    const subjectId = canonicalExamSubjectId(recordedId);
    let row = subjects.get(subjectId);
    if (!row) {
      row = {
        subjectId,
        subject,
        earned: 0,
        gradeableScore: 0,
        correct: 0,
        wrong: 0,
        ungraded: 0,
      };
      subjects.set(subjectId, row);
    }
    const grade = grades.get(number);
    if (grade?.correct == null) {
      row.ungraded++;
      continue;
    }
    row.earned += grade.earned;
    row.gradeableScore += points;
    if (grade.correct) row.correct++;
    else row.wrong++;
  }
  return Array.from(subjects.values(), (row) => ({
    ...row,
    rate: row.gradeableScore > 0 ? row.earned / row.gradeableScore : null,
  })).sort(
    (a, b) => (a.rate ?? Number.MAX_VALUE) - (b.rate ?? Number.MAX_VALUE),
  );
}

export interface ExamSessionSummary {
  origin?: "external";
  id: string;
  paperId: string;
  title: string;
  version: number;
  status: "active" | "paused" | "submitted";
  minutes: number;
  startedAt: number;
  deadline: number;
  pausedAt?: number;
  submittedAt: number | null;
  submitReason: "manual" | "timeout" | null;
  answered: number;
  count: number;
  result: ExamResult | null;
}
export interface ExamSession extends ExamSessionSummary {
  serverNow: number;
  current: number;
  selections: Record<string, string[]>;
  starred: number[];
  paper: Omit<ExamPaper, "questions"> & { questions: ExamPublicQuestion[] };
}
export interface ExamCheckpoint {
  version: number;
  current?: number;
  question?: number;
  selected?: string[];
  starred?: boolean;
}
export const examTypeLabels = {
  single: "单选题",
  multiple: "多选题",
  "true-false": "判断题",
  ordered: "按空作答",
};
export type ExamAnswerSection = ExamQuestion["type"] | "data-analysis";

export function examAnswerSections<T extends {
  question: Pick<ExamQuestion, "number" | "type" | "subjectId">;
}>(paperId: string, entries: readonly T[]): { section: ExamAnswerSection; entries: T[] }[] {
  const sorted = [...entries].sort((a, b) => a.question.number - b.question.number);
  const vivi = /^vivi-sprint-\d+$/.test(paperId);
  const archive = paperId.startsWith("archive-");
  const firstMultiple = sorted.find(({ question }) =>
    question.type === "multiple" && question.subjectId !== "data-analysis"
  )?.question.number;
  const firstJudgment = sorted.find(({ question }) =>
    question.type === "true-false" && question.subjectId !== "data-analysis"
  )?.question.number;
  const groups: { section: ExamAnswerSection; entries: T[] }[] = [];
  for (const entry of sorted) {
    const q = entry.question;
    let section: ExamAnswerSection = q.type;
    if (vivi) {
      // The printed VIVI paper has three sections. Some questions inside its
      // multiple-choice section still use single-choice or ordered controls.
      section = q.number <= 65 ? "single" : q.number <= 95 ? "multiple" : "true-false";
    } else if (q.subjectId === "data-analysis") {
      section = "data-analysis";
    } else if (
      archive && q.type === "single" && firstMultiple !== undefined &&
      firstJudgment !== undefined && q.number >= firstMultiple && q.number < firstJudgment
    ) {
      // A question with one accepted choice can still belong to the printed
      // multiple-choice section. Keep its original answer controls intact.
      section = "multiple";
    }
    const previous = groups.at(-1);
    if (previous?.section === section) previous.entries.push(entry);
    else groups.push({ section, entries: [entry] });
  }
  return groups;
}

export function examAnswered(
  q: Pick<ExamPublicQuestion, "type">,
  selected?: string[],
) {
  return q.type === "ordered"
    ? selected?.length === 3 && selected.every(Boolean)
    : !!selected?.length;
}
