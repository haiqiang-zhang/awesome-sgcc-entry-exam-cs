import type {
  ChapterInsight,
  LearningAnalytics,
  MockExam,
  MockExamAnalytics,
  PracticeMetrics,
  SubjectInsight,
} from "../shared/analytics.ts";
import type { Question } from "../shared/types.ts";
import { questionScoreWeight } from "../shared/practice.ts";
import {
  belongsToBank,
  isSimulationBank,
  primaryBank,
} from "../shared/question-banks.ts";
import { inRecitationScope, recommendationWeight } from "../shared/recommendations.ts";
import { Repository } from "./repository.ts";
import { MockExamStore } from "./mock-exams.ts";
import { HttpError } from "./errors.ts";
import { mockExamSummary } from "../shared/mock-exams.ts";
import { examAnswered, type ExamSession } from "../shared/simulation.ts";
import { simulationQuestionIds } from "./simulation.ts";
import {
  assessWeakness,
  correctionEvidence,
  correctionMetrics,
  correctionPressure,
} from "../shared/correction-analysis.ts";
type Answer = {
  id: number;
  question_id: string;
  correct: number | null;
  created_at: string;
  mode: string;
};
const ratio = (n: number, d: number) => (d ? n / d : null);
const mean = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dateOf = (value: Date) => formatter.format(value);

function analyticsPeriod(days: string | undefined, now: Date) {
  const period = Number(days ?? 0);
  if (![0, 7, 30, 90].includes(period))
    throw new HttpError(400, "统计范围必须为 7、30、90 天或全部");
  const today = dateOf(now);
  const start = period
    ? dateOf(new Date(now.getTime() - (period - 1) * 86400000))
    : "0000-01-01";
  const inPeriod = (date: string) => date >= start && date <= today;
  return { period, inPeriod };
}

function trendDates(period: number, now: Date) {
  const count = period || 90;
  return Array.from({ length: count }, (_, i) =>
    dateOf(new Date(now.getTime() - (count - 1 - i) * 86400000)),
  );
}

function pendingExamMistakes(exams: MockExam[]) {
  // A canonical mistake can occur in several exams; review workload counts
  // questions, while each exam still retains its own answer and score.
  return [
    ...new Map(
      exams.flatMap((e) =>
        e.wrongQuestions
          .filter((w) => !w.reviewed)
          .map(
            (w) =>
              [
                w.questionId
                  ? `question:${w.questionId}`
                  : `exam:${e.id}:${w.id}`,
                w,
              ] as const,
          ),
      ),
    ).values(),
  ];
}

function summarizeExams(
  exams: MockExam[],
  pending: number,
  period: number,
): Omit<MockExamAnalytics, "daily"> {
  return {
    period,
    exams: exams.map(mockExamSummary),
    mock: {
      count: exams.length,
      averageScore: mean(
        exams.filter((e) => e.maxScore > 0).map((e) => e.score / e.maxScore),
      ),
      latestScore: exams.length
        ? ratio(exams[0].score, exams[0].maxScore)
        : null,
      pending,
    },
  };
}

export function mockExamAnalytics(
  repo: Repository,
  days?: string,
  now = new Date(),
): MockExamAnalytics {
  const { period, inPeriod } = analyticsPeriod(days, now);
  const exams = new MockExamStore(repo).list().filter((e) => inPeriod(e.date));
  const daily = trendDates(period, now).map((date) => ({
    date,
    examAttempts: 0,
  }));
  addSimulationAttempts(repo, daily);
  return {
    ...summarizeExams(exams, pendingExamMistakes(exams).length, period),
    daily,
  };
}

/** No model calls. Evidence is computed on demand from the authoritative learning database. */
export function learningAnalytics(
  repo: Repository,
  options: { bank?: string; days?: string; scope?: string },
  now = new Date(),
): LearningAnalytics {
  const { period, inPeriod } = analyticsPeriod(options.days, now);
  const practiceOnly = options.scope === "practice";
  if (options.scope !== undefined && !practiceOnly)
    throw new HttpError(400, "统计来源无效");
  const all = repo.practiceQuestions();
  if (
    options.bank &&
    (isSimulationBank(options.bank) ||
      !all.some((q) => belongsToBank(q, options.bank!)))
  )
    throw new HttpError(400, "题库不存在");
  const questions = all.filter(
    (q) => !options.bank || belongsToBank(q, options.bank),
  );
  const allRegistry = repo.all();
  const byId = new Map(allRegistry.map((q) => [q.id, q]));
  const prefs = repo.recommendationPreferences();
  const readingIds = new Set(questions.filter((q) => inRecitationScope(q, prefs.accumulation)).map((q) => q.id));
  const active = new Set(questions.map((q) => q.id));
  const historyIds =
    options.bank || practiceOnly
      ? active
      : new Set(allRegistry.map((q) => q.id));
  const states = practiceOnly ? repo.practiceStateMap() : repo.stateMap();
  const allAnswers = (
    repo.db
      .prepare(
        "SELECT id,question_id,correct,created_at,mode FROM attempts ORDER BY id",
      )
      .all() as Answer[]
  ).filter((a) => historyIds.has(a.question_id));
  const corrections = correctionEvidence(
    allAnswers.map((a) => ({
      id: a.id,
      questionId: a.question_id,
      correct: a.correct === null ? null : !!a.correct,
      mode: a.mode,
      createdAt: a.created_at,
    })),
  );
  const byQuestion = new Map<string, Answer[]>();
  const answerDates = new Map<number, string>();
  for (const a of allAnswers) {
    answerDates.set(a.id, dateOf(new Date(a.created_at)));
    const list = byQuestion.get(a.question_id) ?? [];
    list.push(a);
    byQuestion.set(a.question_id, list);
  }
  const recitedIds = repo.recitedQuestionIds();
  const coverage = { covered: 0, recited: 0, recitationTotal: 0 };
  for (const q of questions) {
    const recited = recitedIds.has(q.id);
    if (recited || byQuestion.has(q.id)) coverage.covered++;
    if (readingIds.has(q.id) && (!options.bank || inRecitationScope(q, prefs.accumulation, { bankId: options.bank }))) {
      coverage.recitationTotal++;
      if (recited) coverage.recited++;
    }
  }
  const metrics = (qs: Question[], separateReading = false): PracticeMetrics => {
    let attempted = 0,
      firstGraded = 0,
      firstCorrect = 0,
      firstEarnedPoints = 0,
      firstPossiblePoints = 0,
      pending = 0,
      corrected = 0,
      ungraded = 0,
      attempts = 0,
      recentGraded = 0,
      recentEarnedPoints = 0,
      recentPossiblePoints = 0;
    for (const q of qs) {
      const weight = questionScoreWeight(q.type);
      const answers = byQuestion.get(q.id) ?? [];
      const s = states.get(q.id);
      if (answers.length) attempted++;
      const first = answers.find((a) => a.correct !== null);
      const includeScore = !separateReading || !readingIds.has(q.id);
      if (first && includeScore) {
        firstGraded++;
        firstCorrect += first.correct!;
        firstPossiblePoints += weight;
        if (first.correct) firstEarnedPoints += weight;
      }
      if (s?.wrong) pending++;
      else if (s?.corrected) corrected++;
      if (answers.length && !first) ungraded++;
      for (const a of answers)
        if (inPeriod(answerDates.get(a.id)!)) {
          attempts++;
          if (includeScore && a.correct !== null) {
            recentGraded++;
            recentPossiblePoints += weight;
            if (a.correct) recentEarnedPoints += weight;
          }
        }
    }
    return {
      correction: correctionMetrics(
        qs.map((q) => q.id),
        corrections,
        (id) => !!states.get(id)?.wrong,
        (at) => inPeriod(dateOf(new Date(at))),
      ),
      total: qs.length,
      attempted,
      unseen: qs.length - attempted,
      firstGraded,
      firstCorrect,
      firstEarnedPoints,
      firstPossiblePoints,
      firstAccuracy: ratio(firstEarnedPoints, firstPossiblePoints),
      pending,
      corrected,
      ungraded,
      attempts,
      recentGraded,
      recentEarnedPoints,
      recentPossiblePoints,
      recentAccuracy: ratio(recentEarnedPoints, recentPossiblePoints),
    };
  };
  const exams = practiceOnly
    ? []
    : new MockExamStore(repo).list().filter((e) => inPeriod(e.date));
  const subjectIds = new Set(questions.map((q) => q.subjectId));
  const mockRates = new Map<string, number[]>();
  for (const exam of exams) {
    for (const subject of exam.subjects) {
      if (subject.accuracy === null) continue;
      const rates = mockRates.get(subject.subjectId) ?? [];
      rates.push(subject.accuracy / 100);
      mockRates.set(subject.subjectId, rates);
    }
  }
  const pendingWrong = pendingExamMistakes(exams);
  const subjectNames = new Map(
    repo
      .catalog()
      .subjects.filter((s) => subjectIds.has(s.id))
      .map((s) => [s.id, s.name]),
  );
  // External-only subjects remain visible in combined analytics without inventing practice questions.
  if (!options.bank)
    for (const exam of exams)
      for (const subject of exam.subjects)
        if (subject.subjectName && !subjectNames.has(subject.subjectId))
          subjectNames.set(subject.subjectId, subject.subjectName);
  const subjects: SubjectInsight[] = [...subjectNames]
    .map(([id, name]) => ({ id, name }))
    .map((s) => {
      const mock = mockRates.get(s.id) ?? [];
      const m = metrics(questions.filter((q) => q.subjectId === s.id));
      const mockAccuracy = mean(mock);
      return {
        id: s.id,
        name: s.name,
        ...m,
        weakness: assessWeakness(
          m.firstGraded,
          m.firstAccuracy,
          m.correction,
          mockAccuracy,
        ),
        mockAccuracy,
        mockSamples: mock.length,
        mockPending: pendingWrong.filter((w) => w.subjectId === s.id).length,
      };
    });
  const groups = new Map<string, Question[]>();
  for (const q of questions) {
    const key = JSON.stringify([
      primaryBank(q, options.bank).id,
      q.subjectId,
      q.chapterId,
    ]);
    const group = groups.get(key) ?? [];
    group.push(q);
    groups.set(key, group);
  }
  const chapters: ChapterInsight[] = [...groups.values()]
    .map((qs) => {
      const q = qs[0],
        m = metrics(qs),
        subject = subjects.find((s) => s.id === q.subjectId)!;
      const lastAttemptAt =
        qs
          .flatMap((q) => byQuestion.get(q.id) ?? [])
          .map((a) => a.created_at)
          .sort()
          .at(-1) ?? null;
      // Subject-level exam rates are a subject signal; only explicitly mapped mistakes count for a chapter.
      const mockPending = pendingWrong.filter(
        (w) =>
          w.subjectId === q.subjectId &&
          (w.questionId !== null
            ? qs.some((item) => item.id === w.questionId)
            : w.bankId === primaryBank(q, options.bank).id &&
              w.chapterId !== null &&
              w.chapterId === q.chapterId),
      ).length;
      const weight = recommendationWeight(q, prefs);
      const practiceRisk =
        m.firstGraded && m.firstAccuracy !== null
          ? ((1 - m.firstAccuracy) * m.firstGraded + 2) / (m.firstGraded + 4)
          : null;
      const examRisk =
        subject.mockAccuracy === null ? null : 1 - subject.mockAccuracy;
      const combined =
        practiceRisk !== null && examRisk !== null
          ? 0.6 * practiceRisk + 0.4 * examRisk
          : (practiceRisk ?? examRisk ?? 0.35);
      const reasons: string[] = [];
      const weakness = assessWeakness(
        m.firstGraded,
        m.firstAccuracy,
        m.correction,
      );
      if (m.correction.attempts)
        reasons.push(
          `订正错误 ${m.correction.errors} / ${m.correction.attempts} 次，涉及 ${m.correction.questions} 道题`,
        );
      if (m.correction.rechecked)
        reasons.push(
          `订正后再错 ${m.correction.relapsed} / ${m.correction.rechecked} 道复查题目`,
        );
      if (m.correction.unstable)
        reasons.push(`${m.correction.unstable} 道反复错题仍待订正（去重）`);
      if (m.pending) reasons.push(`${m.pending} 道错题待订正`);
      if (m.firstGraded)
        reasons.push(
          `首次判分正确率 ${Math.round(m.firstAccuracy! * 100)}%（${m.firstGraded} 道）${m.firstGraded < 5 ? "，样本较少" : ""}`,
        );
      if (mockPending)
        reasons.push(`${mockPending} 道模考错题归属本章，待订正`);
      if (subject.mockAccuracy !== null)
        reasons.push(
          `所选时间内本科目 ${subject.mockSamples} 场模考正确率均值 ${Math.round(subject.mockAccuracy * 100)}%（科目信号）`,
        );
      if (m.unseen) reasons.push(`${m.unseen} 道未作答`);
      if (
        lastAttemptAt &&
        now.getTime() - Date.parse(lastAttemptAt) >= 7 * 86400000
      )
        reasons.push("本章已超过 7 天未作答");
      if (weight < 1) reasons.push(`按设置降低推荐权重至 ${weight * 100}%`);
      return {
        bankId: primaryBank(q, options.bank).id,
        bank: primaryBank(q, options.bank).name,
        subjectId: q.subjectId,
        subject: q.subject,
        chapterId: q.chapterId,
        chapter: q.chapter ?? "不分章节",
        ...m,
        weakness,
        weight,
        priority:
          weight *
          ((weakness.score ??
            combined + 0.2 * correctionPressure(m.correction)) +
            0.2 * Math.min(m.pending / 5, 1) +
            0.15 * Math.min(mockPending / 3, 1)),
        reasons,
        mockPending,
        lastAttemptAt,
      };
    })
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        a.subjectId.localeCompare(b.subjectId) ||
        a.chapter.localeCompare(b.chapter),
    );
  // Round-robin by subject so one hard subject cannot occupy the whole review list.
  const candidates = chapters.filter(
    (c) => c.pending || c.unseen || c.mockPending,
  );
  const bySubject = new Map<string, ChapterInsight[]>();
  for (const c of candidates) {
    const group = bySubject.get(c.subjectId) ?? [];
    group.push(c);
    bySubject.set(c.subjectId, group);
  }
  const review: ChapterInsight[] = [];
  const reviewLimit = Math.min(8, Math.max(6, bySubject.size));
  for (let round = 0; round < 2 && review.length < reviewLimit; round++)
    for (const group of bySubject.values())
      if (group[round] && review.length < reviewLimit)
        review.push(group[round]);
  const daily = trendDates(period, now).map((date) => ({
    date,
    attempts: 0,
    examAttempts: 0,
    graded: 0,
    correct: 0,
    accuracy: null as number | null,
    newQuestions: 0,
  }));
  const dailyPoints = new Map<string, { earned: number; possible: number }>();
  const dailyMap = new Map(daily.map((d) => [d.date, d]));
  for (const answers of byQuestion.values())
    for (let i = 0; i < answers.length; i++) {
      const a = answers[i],
        day = dailyMap.get(answerDates.get(a.id)!);
      if (!day) continue;
      day.attempts++;
      if (a.correct !== null && !readingIds.has(a.question_id)) {
        const q = byId.get(a.question_id);
        const weight = q ? questionScoreWeight(q.type) : 0.5;
        const pts = dailyPoints.get(day.date) ?? { earned: 0, possible: 0 };
        pts.possible += weight;
        if (a.correct) pts.earned += weight;
        dailyPoints.set(day.date, pts);
        day.graded++;
        day.correct += a.correct;
        day.accuracy = ratio(pts.earned, pts.possible);
      }
      if (!i && active.has(a.question_id)) day.newQuestions++;
    }
  if (!practiceOnly)
    addSimulationAttempts(repo, daily, options.bank ? active : undefined);
  return {
    generatedAt: now.toISOString(),
    overview: metrics(questions, true),
    coverage,
    ...(readingIds.size ? { recitationPractice: metrics(questions.filter((q) => readingIds.has(q.id))) } : {}),
    subjects,
    chapters,
    review,
    daily,
    ...summarizeExams(
      exams,
      pendingWrong.filter((w) => !options.bank || subjectIds.has(w.subjectId))
        .length,
      period,
    ),
  };
}

function addSimulationAttempts(
  repo: Repository,
  daily: MockExamAnalytics["daily"],
  bankQuestions?: Set<string>,
) {
  const dailyMap = new Map(daily.map((d) => [d.date, d]));
  const submissions = repo.db.prepare(`
    SELECT body FROM simulation_sessions
    WHERE json_extract(body, '$.status') = 'submitted'
      AND json_extract(body, '$.submittedAt') >= ?
      AND json_extract(body, '$.submittedAt') < ?
  `);
  const from = Date.parse(daily[0].date + "T00:00:00+08:00");
  const until =
    Date.parse(daily[daily.length - 1].date + "T00:00:00+08:00") + 86400000;
  const mapsByPaper = new Map<string, Map<string, string>>();
  for (const row of submissions.iterate(from, until)) {
    const run = JSON.parse(String(row.body)) as ExamSession & {
      submittedAt: number;
    };
    const day = dailyMap.get(dateOf(new Date(run.submittedAt)))!;
    let ids = mapsByPaper.get(run.paperId);
    if (bankQuestions && !ids) {
      ids = simulationQuestionIds(repo.db, run.paperId);
      mapsByPaper.set(run.paperId, ids);
    }
    for (const question of run.paper.questions) {
      if (!examAnswered(question, run.selections[question.number])) continue;
      if (bankQuestions && ids) {
        const id = ids.get(question.sourceId) ?? question.questionId;
        if (!id || !bankQuestions.has(id)) continue;
      }
      day.examAttempts++;
    }
  }
}
