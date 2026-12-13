import type { Attempt, Question } from "../shared/types.ts";
import type {
  RecommendationScope,
  RecommendationResult,
} from "../shared/recommendations.ts";
import {
  matchesTarget,
  inRecitationScope,
  effectiveRecommendationRule,
  recommendationWeight,
  type RecommendationChannel,
  type RecommendationPreferences,
  type RecommendationTarget,
} from "../shared/recommendations.ts";
import { primaryBank } from "../shared/question-banks.ts";
import { hasVerifiedAnswer } from "../shared/practice.ts";
import {
  correctionEvidence,
  correctionMetrics,
  correctionPressure,
  type CorrectionEvidence,
} from "../shared/correction-analysis.ts";

interface History {
  attempted: boolean;
  attempts: number;
  first?: Attempt;
  last?: Attempt;
  graded: number;
  incorrect: number;
}
const scope = (name: string): RecommendationScope => ({
  name,
  total: 0,
  attempted: 0,
  unattempted: 0,
  graded: 0,
  incorrect: 0,
  errorRate: null,
});
const percent = (n: number) => `${Math.round(n * 100)}%`;
const hash = (s: string) => {
  let value = 2166136261;
  for (const c of s) value = Math.imul(value ^ c.charCodeAt(0), 16777619);
  return value >>> 0;
};

/** Smooth weighted rotation: every positive ticket retains a place in a cycle. */
function rotateGroups(
  groups: Question[][],
  turn: number,
  weight: (group: Question[]) => number,
  key: (question: Question) => string,
): Question[] {
  const entries = groups
    .map((group) => ({
      group,
      tickets: Math.max(1, Math.round(weight(group) * 16)),
      current: 0,
      key: key(group[0]!),
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
  const total = entries.reduce((sum, entry) => sum + entry.tickets, 0);
  let selected = entries[0]!;
  for (let index = 0; index <= turn % total; index++) {
    for (const entry of entries) entry.current += entry.tickets;
    selected = entries.reduce((best, entry) =>
      entry.current > best.current ? entry : best,
    );
    selected.current -= total;
  }
  return selected.group;
}
function grouped(
  questions: Question[],
  key: (q: Question) => string,
): Question[][] {
  const groups = new Map<string, Question[]>();
  for (const q of questions) {
    const k = key(q);
    const group = groups.get(k) ?? [];
    group.push(q);
    groups.set(k, group);
  }
  return [...groups.values()];
}

/** Read-only priorities, not a calibrated probability of an individual error. */
export function recommendPractice(
  questions: Question[],
  attempts: Attempt[],
  exclude: string[] = [],
  now = new Date(),
  options: {
    subjectId?: string;
    preferences?: RecommendationPreferences;
    channel?: RecommendationChannel;
    target?: RecommendationTarget & { weight?: number };
    kind?: "unseen" | "explore" | "review";
    /** Successful selections per actual chapter, independent of answer history. */
    exposures?: Record<string, number>;
    reviewExposures?: Record<string, number>;
    favorites?: ReadonlySet<string>;
    corrections?: ReadonlyMap<string, CorrectionEvidence>;
    pending?: ReadonlySet<string>;
  } = {},
): RecommendationResult {
  const preferences = options.preferences ?? { weights: [], accumulation: [] };
  const channel = options.channel ?? "practice";
  const inChannel = (q: Question) =>
    channel === "practice"
      ? recommendationWeight(q, preferences) > 0
      : preferences.accumulation.some((target) => matchesTarget(q, target));
  // Route each unique question through one matching scope. Multi-bank membership
  // makes it eligible in either bank, without duplicating its selection ticket.
  const contextBank = (q: Question) =>
    primaryBank(
      q,
      options.target && matchesTarget(q, options.target)
        ? options.target.bankId
        : channel === "accumulation"
          ? preferences.accumulation
              .filter((target) => matchesTarget(q, target))
              .sort((a, b) => a.bankId.localeCompare(b.bankId))[0]?.bankId
          : effectiveRecommendationRule(q, preferences)?.bankId,
    );
  const subjectKey = (q: Question) =>
    JSON.stringify([contextBank(q).id, q.subjectId]);
  const chapterKey = (q: Question) =>
    JSON.stringify([contextBank(q).id, q.subjectId, q.chapterId]);
  const active = new Set(questions.map((q) => q.id));
  const histories = new Map<string, History>();
  const corrections = options.corrections ?? correctionEvidence(attempts);
  // The ID also resolves ties when two answers have the same timestamp.
  const ordered = attempts
    .filter((a) => active.has(a.questionId))
    .sort((a, b) => a.id - b.id);
  for (const a of ordered) {
    const h = histories.get(a.questionId) ?? {
      attempted: true,
      attempts: 0,
      graded: 0,
      incorrect: 0,
    };
    h.attempts++;
    if (a.correct !== null) {
      h.first ??= a;
      h.last = a;
      h.graded++;
      if (!a.correct) h.incorrect++;
    }
    histories.set(a.questionId, h);
  }
  const overall = scope(preferences.accumulation.length ? (channel === "accumulation" ? "背诵科目练习" : "常规练习") : "全部题库");
  const subjects = new Map<string, RecommendationScope>();
  const chapters = new Map<string, RecommendationScope>();
  const bucketIds = new Map<RecommendationScope, string[]>();
  for (const q of questions) {
    // Scope evidence includes all memberships, while global evidence and
    // selection tickets still visit this question exactly once.
    const buckets = inRecitationScope(q, preferences.accumulation) === (channel === "accumulation") ? [overall] : [];
    for (const bank of q.banks) {
      const sk = JSON.stringify([bank.id, q.subjectId]);
      const ck = JSON.stringify([bank.id, q.subjectId, q.chapterId]);
      if (!subjects.has(sk)) subjects.set(sk, scope(q.subject));
      if (!chapters.has(ck)) chapters.set(ck, scope(q.chapter ?? "不分章节"));
      buckets.push(subjects.get(sk)!, chapters.get(ck)!);
    }
    const h = histories.get(q.id);
    for (const bucket of buckets) {
      const ids = bucketIds.get(bucket) ?? [];
      ids.push(q.id);
      bucketIds.set(bucket, ids);
      bucket.total++;
      if (h?.attempted) bucket.attempted++;
      else bucket.unattempted++;
      // Unsettled current answers cannot supply reliable recommendation evidence.
      if (hasVerifiedAnswer(q) && h?.first) {
        bucket.graded++;
        if (!h.first.correct) bucket.incorrect++;
      }
    }
  }
  for (const bucket of [overall, ...subjects.values(), ...chapters.values()]) {
    bucket.errorRate = bucket.graded ? bucket.incorrect / bucket.graded : null;
    bucket.correction = correctionMetrics(
      bucketIds.get(bucket) ?? [],
      corrections,
      options.pending ? (id) => options.pending!.has(id) : undefined,
    );
  }
  const eligible = questions.filter(
    (q) => hasVerifiedAnswer(q) && inChannel(q),
  );
  const excluded = new Set(exclude);
  const candidates = eligible.filter(
    (q) =>
      !excluded.has(q.id) &&
      (!options.subjectId || q.subjectId === options.subjectId) &&
      (!options.target || matchesTarget(q, options.target)) &&
      (channel !== "practice" ||
        options.target?.weight === undefined ||
        recommendationWeight(q, preferences) === options.target.weight),
  );
  const result = (
    recommendation: RecommendationResult["recommendation"],
  ): RecommendationResult => ({
    recommendation,
    eligibleCount: eligible.length,
    channel,
    scopeCount:
      channel === "accumulation" ? preferences.accumulation.length : undefined,
    unseenCount: eligible.filter((q) => !histories.has(q.id)).length,
    reviewCount: eligible.filter(
      (q) =>
        (histories.get(q.id)?.incorrect ?? 0) > 0 ||
        (channel === "accumulation" &&
          histories.has(q.id) &&
          options.favorites?.has(q.id)),
    ).length,
  });
  if (!candidates.length) return result(null);
  const unseen = candidates.filter((q) => !histories.has(q.id));
  const reviewed = candidates.filter((q) => {
    const h = histories.get(q.id);
    return (
      h &&
      (h.incorrect > 0 ||
        (channel === "accumulation" && options.favorites?.has(q.id))) &&
      (channel === "accumulation" ||
        h.last?.correct === false ||
        (h.last && now.getTime() - Date.parse(h.last.createdAt) >= 86400000))
    );
  });
  const gradedIds = new Set(eligible.map((q) => q.id));
  const gradedAttempts = ordered.filter(
    (a) => a.correct !== null && gradedIds.has(a.questionId),
  );
  const historyExposures = new Map<string, number>();
  const questionChapters = new Map(eligible.map((q) => [q.id, chapterKey(q)]));
  for (const a of gradedAttempts) {
    const key = questionChapters.get(a.questionId)!;
    historyExposures.set(key, (historyExposures.get(key) ?? 0) + 1);
  }
  const chapterExposure = (q: Question) => {
    if (options.exposures) {
      const value = options.exposures[chapterKey(q)];
      return Number.isSafeInteger(value) && value! >= 0 ? value! : 0;
    }
    // Read-only callers can still rotate from history; the repository supplies
    // durable selection counts so skipped questions and reopened dialogs count.
    return historyExposures.get(chapterKey(q)) ?? 0;
  };
  const turn = gradedAttempts.length;
  const recentlySeen = new Set(
    gradedAttempts.slice(-3).map((a) => a.questionId),
  );
  const dueReviews = reviewed.filter((q) => !recentlySeen.has(q.id));
  let kind: "unseen" | "explore" | "review" = "unseen";
  // Allocate scopes across both kinds first. Otherwise review slots can always
  // occupy the same position in a scope cycle and starve that chapter's new items.
  let pool = [...unseen, ...reviewed];
  if (turn % 4 !== 3 || !reviewed.length) {
    const unexplored = unseen.filter(
      (q) => subjects.get(subjectKey(q))!.attempted === 0,
    );
    // Periodically explore whole subjects with no history instead of trapping the user in one chapter.
    if (
      channel === "practice" &&
      unexplored.length &&
      (turn % 6 === 5 || overall.graded === 0)
    ) {
      kind = "explore";
      pool = unexplored;
    }
  }
  if (options.kind) {
    kind = options.kind;
    pool =
      kind === "review" ? (dueReviews.length ? dueReviews : reviewed) : unseen;
    if (kind === "explore")
      pool = pool.filter((q) => subjects.get(subjectKey(q))!.attempted === 0);
  } else if (channel === "accumulation") {
    // Choose the new/review slot across the whole range BEFORE allocating a
    // chapter. Exhausted chapters must not turn every visit into another review.
    // Durable selection counts advance on a successful pin, including skips,
    // but never on an answer, reload, AI candidate or failed request.
    const selections = options.exposures
      ? Object.values(options.exposures).reduce((sum, count) => sum + count, 0)
      : turn;
    const reviewSlot = selections % 9 === 8;
    if ((reviewSlot || !unseen.length) && reviewed.length) {
      kind = "review";
      pool = reviewed;
    } else {
      kind = "unseen";
      pool = unseen;
    }
  }
  if (!pool.length) return result(null);
  const prior = (overall.incorrect + 2) / (overall.graded + 6);
  const priority = (q: Question) => {
    const s = subjects.get(subjectKey(q))!,
      c = chapters.get(chapterKey(q))!;
    const subjectRisk = (s.incorrect + 8 * prior) / (s.graded + 8);
    const chapterRisk = (c.incorrect + 4 * subjectRisk) / (c.graded + 4);
    const correctionRisk =
      0.2 * correctionPressure(c.correction!) +
      0.1 * correctionPressure(s.correction!);
    const gap = c.total ? c.unattempted / c.total : 0;
    if (kind === "review") {
      const h = histories.get(q.id)!;
      const ownRisk = (h.incorrect + 2 * chapterRisk) / (h.graded + 2);
      const days = Math.max(
        0,
        (now.getTime() - Date.parse(h.last?.createdAt ?? now.toISOString())) /
          86400000,
      );
      return (
        ownRisk +
        correctionRisk +
        ((options.pending
          ? options.pending.has(q.id)
          : h.last?.correct === false) &&
        (corrections.get(q.id)?.latestCorrection === false ||
          corrections.get(q.id)?.relapsed)
          ? 0.4
          : 0) +
        (h.last?.correct === false ? 0.3 : 0) +
        Math.min(days / 30, 0.15)
      );
    }
    return (
      0.7 * chapterRisk +
      correctionRisk +
      0.2 * subjectRisk +
      0.1 * gap +
      0.05 / Math.sqrt(c.graded + 1)
    );
  };
  // Allocate opportunity before comparing error rates: no chapter can win every
  // slot simply because its questions are harder. The AI uses this same scope.
  const weight = (q: Question) =>
    channel === "accumulation" ? 1 : recommendationWeight(q, preferences);
  if (channel === "accumulation") {
    // The configured scope union becomes one set of actual chapters. Allocate
    // to the least selected chapter before comparing question difficulty, so
    // large subjects, repeated answers and excluded IDs cannot skew coverage.
    pool = grouped(pool, chapterKey).sort(
      (a, b) =>
        (kind === "review"
          ? (options.reviewExposures?.[chapterKey(a[0]!)] ?? 0) -
            (options.reviewExposures?.[chapterKey(b[0]!)] ?? 0)
          : 0) ||
        chapterExposure(a[0]!) - chapterExposure(b[0]!) ||
        chapterKey(a[0]!).localeCompare(chapterKey(b[0]!)),
    )[0]!;
    if (kind === "review") {
      const due = pool.filter((q) => !recentlySeen.has(q.id));
      if (due.length) pool = due;
    }
  } else {
    const subjectPool = rotateGroups(
      grouped(pool, subjectKey),
      turn + exclude.length,
      (group) =>
        Math.max(...group.map(weight)) *
        (1 +
          0.25 *
            correctionPressure(
              subjects.get(subjectKey(group[0]!))!.correction!,
            )),
      subjectKey,
    );
    const sk = subjectKey(subjectPool[0]!);
    const idsInSubject = new Set(
      questions.filter((q) => subjectKey(q) === sk).map((q) => q.id),
    );
    const subjectTurn =
      gradedAttempts.filter((a) => idsInSubject.has(a.questionId)).length +
      exclude.filter((id) => idsInSubject.has(id)).length;
    pool = rotateGroups(
      grouped(subjectPool, chapterKey),
      subjectTurn,
      (group) =>
        weight(group[0]!) *
        (1 +
          0.25 *
            correctionPressure(
              chapters.get(chapterKey(group[0]!))!.correction!,
            )),
      chapterKey,
    );
  }
  if (channel === "practice" && !options.kind && kind !== "explore") {
    const localUnseen = pool.filter((q) => !histories.has(q.id));
    const localReviews = pool.filter((q) => histories.has(q.id));
    const ck = chapterKey(pool[0]!);
    const idsInChapter = new Set(
      questions.filter((q) => chapterKey(q) === ck).map((q) => q.id),
    );
    const chapterTurn =
      gradedAttempts.filter((a) => idsInChapter.has(a.questionId)).length +
      exclude.filter((id) => idsInChapter.has(id)).length;
    if ((chapterTurn % 4 === 3 || !localUnseen.length) && localReviews.length) {
      kind = "review";
      const due = localReviews.filter((q) => !recentlySeen.has(q.id));
      pool = due.length ? due : localReviews;
    } else {
      kind = "unseen";
      pool = localUnseen;
    }
  }
  pool.sort(
    (a, b) =>
      priority(b) - priority(a) ||
      hash(`${turn}:${a.id}`) - hash(`${turn}:${b.id}`) ||
      a.id.localeCompare(b.id),
  );
  const q = pool[0]!,
    chapter = chapters.get(chapterKey(q))!,
    subject = subjects.get(subjectKey(q))!;
  const h = histories.get(q.id);
  const reasons: string[] = [
    channel === "accumulation"
      ? "来自你选定的积累范围：通常每 8 道未做题穿插 1 道历史错题或收藏题；在有候选题的章节间按推荐次数均衡分配，不受主推荐降频影响。"
      : `按科目与章节权重轮换，在本章筛选未作答题目或历史错题。本章相对权重 ${weight(q)}（正常为 1），降低权重仍保留推荐机会。`,
  ];
  if (kind === "review") {
    reasons.push(
      h!.incorrect > 0
        ? `这道题曾答错 ${h!.incorrect} 次，共有 ${h!.graded} 次判分记录。${h!.last?.correct === false ? "最近一次判分仍为错误。" : channel === "accumulation" ? "已有订正记录，本次按历史错题纳入积累。" : "已有订正记录，距上次作答至少一天。"}`
        : "这道题已作答并被你收藏，本次安排收藏题复习。",
    );
    reasons.push(
      unseen.length
        ? "在补未做题的过程中穿插错题复习，避免只做新题。"
        : "当前可推荐的未做题已用完，转为复习历史错题或收藏题。",
    );
  } else {
    reasons.push("这道题还没有作答记录，优先补齐未做题。");
    if (kind === "explore")
      reasons.push(
        `你还没有练过“${subject.name}”，先用一道题建立这一科的学习记录。`,
      );
  }
  if (chapter.graded)
    reasons.push(
      `本章首次判分 ${chapter.graded} 道题，错 ${chapter.incorrect} 道，错误率 ${percent(chapter.errorRate!)}；还有 ${chapter.unattempted} 道未做。`,
    );
  else
    reasons.push(
      `本章尚无可用的判分样本，还有 ${chapter.unattempted} 道未做，作答后将更新判分统计。`,
    );
  if (chapter.correction?.unstable)
    reasons.push(
      `本章有 ${chapter.correction.unstable} 道反复错题待订正，已适度提高复习优先级；科目和章节仍按设置轮换。`,
    );
  if (subject.graded)
    reasons.push(
      `本科首次判分错误率 ${percent(subject.errorRate!)}（${subject.incorrect} / ${subject.graded}）。推荐同时考虑章节表现和未做题覆盖，少量样本不会直接当作确定的错题概率。`,
    );
  return result({
    question: {
      id: q.id,
      banks: q.banks,
      subject: q.subject,
      chapter: q.chapter,
      stem: q.stem,
      type: q.type,
    },
    kind,
    ...(kind === "review"
      ? {
          reviewSource:
            h!.incorrect > 0 ? ("wrong" as const) : ("favorite" as const),
        }
      : {}),
    selection: {
      bankId: contextBank(q).id,
      subjectId: q.subjectId,
      chapterId: q.chapterId,
      weight: weight(q) as 1 | 0.5 | 0.25,
    },
    reasons,
    chapter,
    subject,
    overall,
    history: {
      attempts: h?.attempts ?? 0,
      graded: h?.graded ?? 0,
      incorrect: h?.incorrect ?? 0,
      latestCorrect: h?.last?.correct ?? null,
    },
  });
}
