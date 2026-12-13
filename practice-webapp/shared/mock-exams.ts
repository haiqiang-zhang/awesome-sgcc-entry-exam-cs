import type { MockExam, MockWrong } from "./analytics.ts";

/** Lists and analytics carry metadata only; wrong-question bodies are loaded on demand. */
export type MockExamSummary = Omit<MockExam, "wrongQuestions"> & {
  wrongCount: number;
  pendingCount: number;
};

export interface MockWrongListItem extends MockWrong {
  examId: string;
  examTitle: string;
  examDate: string;
  examVersion: number;
  subjectName: string;
}

export interface MockWrongPage {
  items: MockWrongListItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Counts respect exam and subject, but remain stable when the review-status filter changes. */
  pending: number;
  reviewed: number;
  /** Subject choices respect the exam filter, independently of subject/status/page selection. */
  subjects: {
    id: string;
    name: string;
    total: number;
    pending: number;
    reviewed: number;
  }[];
}

export function mockExamSummary(exam: MockExam): MockExamSummary {
  const { wrongQuestions, ...summary } = exam;
  return {
    ...summary,
    wrongCount: wrongQuestions.length,
    pendingCount: wrongQuestions.filter((question) => !question.reviewed)
      .length,
  };
}
