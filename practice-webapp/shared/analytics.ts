import type { MockExamSummary } from "./mock-exams.ts";
import type {
  CorrectionMetrics,
  WeaknessAssessment,
} from "./correction-analysis.ts";

/** External exam records never fabricate local attempts or replace first-answer history. */
export interface MockSubject {
  subjectId: string;
  subjectName?: string;
  accuracy: number | null; // 0–100, or derived from correct/total
  correctCount: number | null;
  totalCount: number | null;
}
export interface MockWrong {
  id: string;
  subjectId: string;
  subjectName?: string;
  sourceNumber?: number;
  bankId: string | null;
  chapterId: string | null;
  questionId: string | null;
  content: string;
  yourAnswer: string;
  correctAnswer: string;
  explanation: string;
  /** Read response derives correction from canonical question state; input cannot mark a correction. */
  reviewed: boolean;
}
export interface MockExamInput {
  /** Stable paper association, independent of the displayed title. */
  paperId?: string | null;
  title: string;
  platform: string;
  date: string;
  score: number;
  maxScore: number;
  note: string;
  subjects: MockSubject[];
  wrongQuestions: MockWrong[];
  source?: { provider: string; recordId: string; url: string };
}
export interface MockExam extends MockExamInput {
  id: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  /** Submitted run that contains the original paper and selections for review. */
  simulationSessionId?: string;
  readOnly?: boolean;
  editableNote?: boolean;
  reviewCount?: number;
  /** Online scores use the gradeable maximum; retain the printed maximum separately. */
  paperMaxScore?: number;
  ungradedCount?: number;
}
export interface PracticeMetrics {
  correction: CorrectionMetrics;
  total: number;
  attempted: number;
  unseen: number;
  firstGraded: number;
  firstCorrect: number;
  firstEarnedPoints?: number;
  firstPossiblePoints?: number;
  firstAccuracy: number | null;
  pending: number;
  corrected: number;
  ungraded: number;
  attempts: number;
  recentGraded: number;
  recentEarnedPoints?: number;
  recentPossiblePoints?: number;
  recentAccuracy: number | null;
}
export interface SubjectInsight extends PracticeMetrics {
  weakness: WeaknessAssessment;
  id: string;
  name: string;
  mockAccuracy: number | null;
  mockSamples: number;
  mockPending: number;
}
export interface ChapterInsight extends PracticeMetrics {
  weakness: WeaknessAssessment;
  bankId: string;
  bank: string;
  subjectId: string;
  subject: string;
  chapterId: string | null;
  chapter: string;
  weight: number;
  priority: number;
  reasons: string[];
  mockPending: number;
  lastAttemptAt: string | null;
}
export interface LearningAnalytics {
  generatedAt: string;
  period: number;
  overview: PracticeMetrics;
  coverage: {
    covered: number;
    recited: number;
    recitationTotal: number;
  };
  recitationPractice?: PracticeMetrics;
  subjects: SubjectInsight[];
  chapters: ChapterInsight[];
  review: ChapterInsight[];
  daily: {
    date: string;
    /** Practice attempts and online exam submissions are disjoint activity counts. */
    attempts: number;
    examAttempts: number;
    graded: number;
    correct: number;
    accuracy?: number | null;
    newQuestions: number;
  }[];
  exams: MockExamSummary[];
  mock: {
    count: number;
    averageScore: number | null;
    latestScore: number | null;
    pending: number;
  };
}
export type MockExamAnalytics = Pick<
  LearningAnalytics,
  "period" | "exams" | "mock"
> & {
  daily: Pick<LearningAnalytics["daily"][number], "date" | "examAttempts">[];
};
