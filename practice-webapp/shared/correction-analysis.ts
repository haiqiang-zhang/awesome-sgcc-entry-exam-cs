/** Descriptive rates from real graded answers, never predicted probabilities. */
export interface CorrectionMetrics {
  attempts: number;
  errors: number;
  errorRate: number | null;
  questions: number;
  latestErrors: number;
  rechecked: number;
  relapsed: number;
  relapseRate: number | null;
  pendingFailed: number;
  pendingRelapsed: number;
  unstable: number;
}

export type CorrectionAnswer = {
  id: number;
  questionId: string;
  correct: boolean | null;
  mode: string;
  createdAt: string;
};
type Outcome = { correct: boolean; createdAt: string };
export interface CorrectionEvidence {
  corrections: Outcome[];
  rechecks: Outcome[];
  latestCorrection: boolean | null;
  latestCorrect: boolean | null;
  recovered: boolean;
  relapsed: boolean;
}

/** Read history once; a successful recovery may precede the requested period. */
export function correctionEvidence(answers: readonly CorrectionAnswer[]) {
  const result = new Map<string, CorrectionEvidence>();
  const wrong = new Set<string>();
  for (const a of [...answers].sort((a, b) => a.id - b.id)) {
    if (a.mode !== "practice" && a.mode !== "correction") continue;
    if (a.correct === null) continue;
    const evidence = result.get(a.questionId) ?? {
      corrections: [],
      rechecks: [],
      latestCorrection: null,
      latestCorrect: null,
      recovered: false,
      relapsed: false,
    };
    const outcome = { correct: a.correct, createdAt: a.createdAt };
    if (evidence.recovered) {
      evidence.rechecks.push(outcome);
      if (!a.correct) evidence.relapsed = true;
    }
    if (a.mode === "correction") {
      evidence.corrections.push(outcome);
      evidence.latestCorrection = a.correct;
    }
    // A correction of an imported exam error need not have an earlier local answer.
    if (a.correct && (wrong.has(a.questionId) || a.mode === "correction"))
      evidence.recovered = true;
    if (!a.correct) wrong.add(a.questionId);
    evidence.latestCorrect = a.correct;
    result.set(a.questionId, evidence);
  }
  return result;
}

export function correctionMetrics(
  ids: Iterable<string>,
  evidence: ReadonlyMap<string, CorrectionEvidence>,
  pending: (id: string) => boolean = (id) =>
    evidence.get(id)?.latestCorrect === false,
  inPeriod: (createdAt: string) => boolean = () => true,
): CorrectionMetrics {
  const m: CorrectionMetrics = {
    attempts: 0,
    errors: 0,
    errorRate: null,
    questions: 0,
    latestErrors: 0,
    rechecked: 0,
    relapsed: 0,
    relapseRate: null,
    pendingFailed: 0,
    pendingRelapsed: 0,
    unstable: 0,
  };
  for (const id of new Set(ids)) {
    const e = evidence.get(id);
    if (!e) continue;
    const corrections = e.corrections.filter((a) => inPeriod(a.createdAt));
    if (corrections.length) {
      m.questions++;
      m.attempts += corrections.length;
      m.errors += corrections.filter((a) => !a.correct).length;
      if (!corrections.at(-1)!.correct) m.latestErrors++;
    }
    const rechecks = e.rechecks.filter((a) => inPeriod(a.createdAt));
    if (rechecks.length) {
      m.rechecked++;
      if (rechecks.some((a) => !a.correct)) m.relapsed++;
    }
    const failed = pending(id) && e.latestCorrection === false;
    const relapsed = pending(id) && e.relapsed && e.latestCorrect === false;
    if (failed) m.pendingFailed++;
    if (relapsed) m.pendingRelapsed++;
    if (failed || relapsed) m.unstable++;
  }
  m.errorRate = m.attempts ? m.errors / m.attempts : null;
  m.relapseRate = m.rechecked ? m.relapsed / m.rechecked : null;
  return m;
}

/** Bounded, unique-question evidence; repeating one failure cannot grow this score. */
export function correctionPressure(m: CorrectionMetrics): number {
  return Math.min(m.unstable / 5, 1);
}

export interface WeaknessAssessment {
  score: number | null;
  weak: boolean;
  reasons: string[];
}

/** Rates remain separate in the UI; this score only orders review work. */
export function assessWeakness(
  firstGraded: number,
  firstAccuracy: number | null,
  correction: CorrectionMetrics,
  mockAccuracy: number | null = null,
): WeaknessAssessment {
  const signals: { value: number; weight: number }[] = [];
  const reasons: string[] = [];
  if (firstGraded >= 5 && firstAccuracy !== null) {
    signals.push({
      value: 1 - firstAccuracy,
      weight: 0.55 * Math.min(firstGraded / 10, 1),
    });
    if (firstAccuracy < 0.8) reasons.push("首次正确率偏低");
  }
  if (correction.questions >= 3) {
    const value = correction.latestErrors / correction.questions;
    signals.push({
      value,
      weight: 0.25 * Math.min(correction.questions / 5, 1),
    });
    if (value >= 0.2) reasons.push("订正仍有错误");
  }
  if (correction.rechecked >= 3 && correction.relapseRate !== null) {
    signals.push({
      value: correction.relapseRate,
      weight: 0.2 * Math.min(correction.rechecked / 5, 1),
    });
    if (correction.relapseRate >= 0.2) reasons.push("订正后出现再错");
  }
  if (mockAccuracy !== null) {
    signals.push({ value: 1 - mockAccuracy, weight: 0.4 });
    if (mockAccuracy < 0.8) reasons.push("模考正确率偏低");
  }
  const weight = signals.reduce((n, s) => n + s.weight, 0);
  return {
    score: weight
      ? signals.reduce((n, s) => n + s.value * s.weight, 0) / weight +
        0.2 * correctionPressure(correction)
      : null,
    weak: reasons.length > 0,
    reasons,
  };
}
