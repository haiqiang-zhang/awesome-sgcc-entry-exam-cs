export type QuestionType = "single" | "multiple" | "true-false" | "short";
export const ANSWER_STATUSES = [
  "matched",
  "missing",
  "conflict",
  "provisional",
] as const;
export function isGradeableAnswerStatus(status: unknown): boolean {
  // Older imported questions omit status; any explicit unknown status fails closed.
  return status === undefined || status === "matched";
}
export interface QuestionBank {
  id: string;
  name: string;
}
export interface QuestionSource {
  examYear?: number;
  examBatch?: 1 | 2;
  simulationPaperId?: string;
  /** Paper-specific metadata is kept with its question, including any variant wording. */
  exam?: {
    number: number;
    points: number;
    title?: string;
    minutes?: number;
    fullCredit?: boolean;
    printed?: Partial<
      Pick<
        import("./simulation").ExamQuestion,
        | "stem"
        | "options"
        | "type"
        | "subject"
        | "subjectId"
        | "answer"
        | "answerStatus"
        | "originalAnswer"
        | "explanation"
        | "references"
      >
    >;
  };
  file: string;
  pages: number[];
  answerFile?: string;
  answerPages?: number[];
  annotationFile?: string;
  annotationPages?: number[];
  /** Paper number printed in the source, independent of practice paper membership. */
  printedPaper?: number;
  printedQuestionNumber?: number;
  bankId?: string;
  originalNumber?: number;
  originalChapter?: string;
  originalChapterId?: string;
  answerSheet?: string;
  answerCells?: string[];
  images?: string[];
  answer?: string[];
  optionMap?: Record<string, string>;
  absoluteQuestionNumber?: string;
  paper?: number;
  /** Keep all printed subjects in a single practice paper. */
  paperScope?: "mixed";
  /** Subject printed for this edition when it differs from the canonical subject. */
  paperSubject?: { id: string; name: string };
  review?: Question["review"];
}
export interface Question {
  id: string;
  banks: QuestionBank[];
  subjectId: string;
  subject: string;
  chapterId: string | null;
  chapter: string | null;
  type: QuestionType;
  number: number;
  stem: string;
  options: { key: string; text: string }[];
  /** Removed equivalent choices, with the exact wording seen by earlier learners. */
  mergedOptions?: { key: string; text: string; into: string }[];
  answer: string[];
  explanation: string;
  source: QuestionSource;
  sources?: QuestionSource[];
  markdownPath: string;
  quality: "verified" | "needs-review";
  issues: string[];
  section?: string;
  sourceImages?: string[];
  requiresSourceFigure?: boolean;
  answerStatus?: (typeof ANSWER_STATUSES)[number];
  originalAnswer?: string[];
  originalAnswerStatus?: string;
  annotationAnswer?: string[];
  annotationEvidence?: string;
  annotationText?: string;
  review?: {
    method: "codex-question-review";
    verdict: "confirmed" | "corrected" | "reference-added" | "ambiguous";
    reason: string;
    sourceChecked: boolean;
    transcriptionChecked?: boolean;
    sourcePages: number[];
    reviewedAt: string;
    verifiedAt?: string;
  };
}
export interface Attempt {
  id: number;
  questionId: string;
  selected: string[];
  correct: boolean | null;
  mode: "practice" | "correction";
  createdAt: string;
  durationMs: number;
  questionRevision: string;
  /** A subsequently verified grading key. The revision and answer seen at submission are preserved. */
  gradingRevision?: string;
  answerSnapshot: string[];
}
/** Derived from real attempts and linked external errors; never a question-bank attribute. */
export type LearningStatus = "unattempted" | "correct" | "wrong" | "ungraded";
export interface QuestionState {
  learningStatus: LearningStatus;
  questionId: string;
  favorite: boolean;
  attempts: number;
  firstAnswer: string[] | null;
  firstCorrect: boolean | null;
  lastCorrect: boolean | null;
  wrong: boolean;
  corrected: boolean;
  note: string;
  lastAttemptAt: string | null;
  reviewSources?: ("bank" | "mock")[];
  mockExamIds?: string[];
  simulationAnswer?: { submittedAt: number; correct: boolean | null };
  simulationSources?: {
    runId: string;
    title: string;
    subject: string;
    number: number;
    submittedAt: number;
  }[];
}
export interface QuestionDetail extends Question {
  /** Display labels for the source papers, separate from original file names. */
  simulationTitles?: Record<string, string>;
  revision: string;
  state: QuestionState;
  history: Attempt[];
}
export interface QuestionSummary extends Question {
  state: QuestionState;
}
/** List rows carry only visible metadata; answer/source bodies load on demand. */
export type QuestionListItem = Pick<
  Question,
  | "id"
  | "banks"
  | "subjectId"
  | "subject"
  | "chapterId"
  | "chapter"
  | "type"
  | "number"
  | "stem"
  | "quality"
  | "answerStatus"
> & {
  pastExamLabels?: string[];
  recitationRead?: boolean;
  review?: Pick<NonNullable<Question["review"]>, "sourceChecked">;
  state: QuestionState;
};
export interface QuestionSummaryList {
  recitationAvailable?: boolean;
  items: QuestionListItem[];
  total: number;
  page: number;
  pageSize: number;
}
/** Read-only navigation within a filtered list, independent of practice rounds. */
export interface QuestionNeighbors {
  questionId: string;
  previousId: string | null;
  nextId: string | null;
  /** One-based position, or null when the current question no longer matches. */
  position: number | null;
  total: number;
  inScope: boolean;
}
/** Reserved filter value for questions that have no chapter. Never stored as a chapter ID. */
export const UNCHAPTERED = "__none__";
export interface CatalogSubject {
  id: string;
  name: string;
  count: number;
  chapters: { id: string; name: string; count: number }[];
  unchapteredCount: number;
}
export interface Catalog {
  banks: {
    id: string;
    name: string;
    count: number;
    subjects: CatalogSubject[];
  }[];
  subjects: CatalogSubject[];
  total: number;
  needsReview: number;
}
/** One source paper in a bank. An empty subjectId denotes a mixed-subject paper. */
export interface QuestionPaper {
  id: string;
  name: string;
  bankId: string;
  bank: string;
  subjectId: string;
  subject: string;
  number: number;
  file: string;
  count: number;
}
export interface QuestionPaperProgress extends QuestionPaper {
  recited?: number;
  /** Number of distinct questions in this paper with a submitted practice answer. */
  attempted: number;
}
/** Content scope only. Learning-status filters and pagination never change this denominator. */
export interface QuestionScopeStats {
  recited?: number;
  recitationPractice?: PracticeAccuracy & { total: number };
  total: number;
  attempted: number;
  unattempted: number;
  ungraded: number;
  firstGraded: number;
  firstCorrect: number;
  firstWrong: number;
  firstAccuracy: number | null;
}
export interface PracticeAccuracy {
  gradedAttempts: number;
  correct: number;
  accuracy: number | null;
}
export interface Stats {
  recitationPractice?: PracticeAccuracy;
  total: number;
  attempted: number;
  attempts: number;
  gradedAttempts: number;
  correct: number;
  accuracy: number;
  wrong: number;
  corrected: number;
  favorites: number;
  today: number;
  streak: number;
  daily: { date: string; attempts: number; correct: number }[];
  subjects: {
    id: string;
    name: string;
    total: number;
    attempted: number;
    gradedAttempts: number;
    accuracy: number;
    wrong: number;
  }[];
  recent: {
    questionId: string;
    stem: string;
    subject: string;
    correct: boolean | null;
    createdAt: string;
  }[];
}
export interface QuestionList {
  items: QuestionSummary[];
  total: number;
  page: number;
  pageSize: number;
}
export interface Settings {
  vaultPath: string;
  skillPath: string;
}
export interface CodexJob {
  id: string;
  status: "running" | "completed" | "failed";
  output: string;
  error?: string;
}

export interface StudyPlan {
  examDate: string;
  onboardingComplete: boolean;
}

export type AssistantMode = "cli" | "chatgpt";
export interface ChatGPTModel {
  slug: string;
  displayName: string;
  efforts: string[];
  defaultEffort?: string;
}
export interface ChatGPTSelection {
  /** null follows the first visible model or the provider's default effort. */
  model: string | null;
  effort: string | null;
}
export interface ChatGPTCatalog {
  account: string;
  models: ChatGPTModel[];
  selection: ChatGPTSelection;
}

export type AssistantAction =
  | { action: "mode"; mode: AssistantMode }
  | { action: "login"; account?: string }
  | { action: "cancel" | "logout" | "acknowledge" };

export interface AssistantStatus {
  mode: AssistantMode;
  native: boolean;
  local: boolean;
  assistantAllowed: boolean;
  cliAvailable: boolean;
  cliInstalled: boolean;
  connected: boolean;
  accounts: { id: string; label: string }[];
  active?: string;
  authorizing: boolean;
  welcome: boolean;
  error?: string;
}
