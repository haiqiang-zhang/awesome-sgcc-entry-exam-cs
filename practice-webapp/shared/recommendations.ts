import { bankClassifications } from "./question-sources.ts";
import type { Question, QuestionState } from "./types.ts";
import type { CorrectionMetrics } from "./correction-analysis.ts";
import { belongsToBank, type BankMembershipInput } from "./question-banks.ts";

export type RecommendationChannel = "practice" | "accumulation";
/** Live learning state, separate from the statistics frozen when selecting a question. */
export type RecommendationState = Pick<
  QuestionState,
  "questionId" | "attempts" | "learningStatus"
> & { inScope?: boolean };
export interface RecommendationTarget {
  bankId: string;
  subjectId: string;
  /** Omitted means the whole subject; null means questions without a chapter. */
  chapterId?: string | null;
}
export type RecommendationWeight = 0 | 1 | 0.5 | 0.25;
export interface RecommendationPreferences {
  /** Missing in older settings: direct recommendation is the default. */
  engine?: "algorithm" | "codex";
  weights: (RecommendationTarget & { weight: RecommendationWeight })[];
  accumulation: RecommendationTarget[];
}
export const targetKey = (target: RecommendationTarget): string =>
  JSON.stringify([
    target.bankId,
    target.subjectId,
    target.chapterId === undefined ? [] : [target.chapterId],
  ]);
export const matchesTarget = (
  question: BankMembershipInput & {
    subjectId: string;
    chapterId?: string | null;
  },
  target: RecommendationTarget,
): boolean => {
  if (!belongsToBank(question, target.bankId)) return false;
  const q = "source" in question ? question as Question : undefined;
  const hasOtherSubject = q && (
    (q.source?.paperSubject && q.source.paperSubject.id !== q.subjectId) ||
    q.sources?.some((s) => s.paperSubject && s.paperSubject.id !== q.subjectId)
  );
  const classifications = hasOtherSubject ? bankClassifications(q, target.bankId) : [question];
  return classifications.some((item) =>
    item.subjectId === target.subjectId &&
    (target.chapterId === undefined || item.chapterId === target.chapterId));
};

export function inRecitationScope(
  question: Question,
  targets: RecommendationTarget[],
  scope: { bankId?: string; subjectId?: string } = {},
): boolean {
  return targets.some((target) =>
    (!scope.bankId || scope.bankId === target.bankId) &&
    (!scope.subjectId || scope.subjectId === target.subjectId) &&
    matchesTarget(question, target));
}
export function recommendationWeight(
  question: BankMembershipInput & {
    subjectId: string;
    chapterId?: string | null;
  },
  preferences: RecommendationPreferences,
): RecommendationWeight {
  return effectiveRecommendationRule(question, preferences)?.weight ?? 1;
}
/** Resolve overlapping memberships once; a second bank cannot bypass a reduction. */
export function effectiveRecommendationRule(
  question: BankMembershipInput & {
    subjectId: string;
    chapterId?: string | null;
  },
  preferences: RecommendationPreferences,
): (RecommendationTarget & { weight: RecommendationWeight }) | undefined {
  const chapterRules = preferences.weights.filter(
    (rule) => rule.chapterId !== undefined && matchesTarget(question, rule),
  );
  const rules = chapterRules.length
    ? chapterRules
    : preferences.weights.filter(
        (rule) => rule.chapterId === undefined && matchesTarget(question, rule),
      );
  return rules.reduce<
    (RecommendationTarget & { weight: RecommendationWeight }) | undefined
  >(
    (best, rule) =>
      !best ||
      rule.weight < best.weight ||
      (rule.weight === best.weight &&
        targetKey(rule).localeCompare(targetKey(best)) < 0)
        ? rule
        : best,
    undefined,
  );
}

export interface RecommendationScope {
  /** Optional for pinned recommendations saved before correction analysis. */
  correction?: CorrectionMetrics;
  name: string;
  total: number;
  attempted: number;
  unattempted: number;
  graded: number;
  incorrect: number;
  errorRate: number | null;
}
export interface PracticeRecommendation {
  question: Pick<
    Question,
    "id" | "banks" | "subject" | "chapter" | "stem" | "type"
  > & { revision?: string };
  kind: "unseen" | "explore" | "review";
  reasons: string[];
  chapter: RecommendationScope;
  subject: RecommendationScope;
  overall: RecommendationScope;
  history: {
    graded: number;
    incorrect: number;
    latestCorrect: boolean | null;
    attempts?: number;
  };
  reviewSource?: "wrong" | "favorite";
  codexReason?: string;
  selection?: RecommendationTarget & {
    chapterId: string | null;
    weight: RecommendationWeight;
  };
}
export interface RecommendationResult {
  recommendation: PracticeRecommendation | null;
  currentState?: RecommendationState;
  eligibleCount: number;
  engine?: "algorithm" | "codex";
  fallbackReason?: string;
  channel?: RecommendationChannel;
  scopeCount?: number;
  unseenCount?: number;
  reviewCount?: number;
}
