import type { Attempt, QuestionType } from "./types";

export type PracticeActivity = "practice" | "recitation";

/** Source adapters choose a queue once. The round runtime owns everything after that. */
export interface PracticeRoundStart {
  requestId: string;
  activity?: PracticeActivity;
  continueRecitation?: boolean;
  source: string;
  parameters: Record<string, string>;
}
export interface PracticeRoundDraft {
  selected: string[];
  note: string | null;
  questionRevision: string | null;
  requestId: string;
  elapsedMs: number;
  phase: "answer" | "feedback";
}
/** Local backups can be rekeyed without saving or advancing a practice round. */
export interface PracticeRoundDraftIdentity {
  questionId: string;
  draft: PracticeRoundDraft;
  inFlight?: { version: number; draft: PracticeRoundDraft };
}
export interface PracticeRoundSummary {
  activity: PracticeActivity;
  reviewed: number;
  id: string;
  title: string;
  scopeLabels: string[];
  bankId?: string;
  status: "active" | "completed";
  total: number;
  answered: number;
  currentIndex: number;
  unavailable: number;
  updatedAt: string;
}
export type PracticeRoundHistoryStatus = "all" | "active" | "completed";
export interface PracticeRoundHistory {
  items: PracticeRoundSummary[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<PracticeRoundHistoryStatus, number>;
}
/** Outcomes belong to the last submission of each available item in this round. */
export interface RoundResultGroup {
  subject: string;
  type: QuestionType;
  correct: number;
  wrong: number;
  ungraded: number;
  read: number;
  durationMs: number;
}

export interface PracticeRoundProgress extends PracticeRoundSummary {
  resultGroups?: RoundResultGroup[];
  version: number;
  answeredIndices: number[];
  /** Latest submitted outcome in this round, indexed in ids. Older snapshots omit this field. */
  answerOutcomes?: { correct: number[]; wrong: number[]; ungraded: number[] };
  /** Saved favorites among available round items. Older offline snapshots omit them. */
  favoriteIndices?: number[];
  /** Confirmed reading checkpoints in this round only. */
  reviewedIndices: number[];
  /** Global reading credit from disclosures, reading checkpoints or graded correct answers. */
  disclosedIndices?: number[];
  /** Questions submitted in any practice or correction, regardless of round, bank or grade. */
  practicedIndices?: number[];
  current: PracticeRoundDraft & { questionId: string; attempt: Attempt | null };
}
export interface PracticeRound extends PracticeRoundProgress {
  source: string;
  parameters: Record<string, string>;
  ids: string[];
}
export interface PracticeRoundCheckpoint {
  version: number;
  questionId: string;
  draft?: PracticeRoundDraft;
  moveTo?: string;
  retry?: boolean;
  reviewed?: boolean;
}

/** Reading progress is never an answer count. */
export const roundCompletedCount = (round: PracticeRoundSummary) =>
  round.activity === "recitation" ? round.reviewed : round.answered;
