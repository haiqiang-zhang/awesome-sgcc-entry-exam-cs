import type { Question } from "../shared/types.ts";
import {
  targetKey,
  matchesTarget,
  type RecommendationPreferences,
  type RecommendationTarget,
  type RecommendationWeight,
} from "../shared/recommendations.ts";
import { HttpError, objectBody } from "./errors.ts";

export function validateRecommendationPreferences(
  value: unknown,
  questions: Question[],
): RecommendationPreferences {
  const body = objectBody(value);
  if (
    Object.keys(body).some(
      (k) => !["weights", "accumulation", "engine"].includes(k),
    ) ||
    !Array.isArray(body.weights) ||
    !Array.isArray(body.accumulation)
  )
    throw new HttpError(400, "需要推荐权重和积累范围");
  if (
    body.engine !== undefined &&
    !["algorithm", "codex"].includes(body.engine as string)
  )
    throw new HttpError(400, "推荐方式只能是直接推荐或 Codex 推荐");
  const validate = (entries: unknown[], weighted: boolean) => {
    if (entries.length > 1000) throw new HttpError(400, "推荐范围过多");
    const seen = new Set<string>();
    return entries.map((value) => {
      const rule = objectBody(value);
      const allowed = [
        "bankId",
        "subjectId",
        "chapterId",
        ...(weighted ? ["weight"] : []),
      ];
      if (
        Object.keys(rule).some((k) => !allowed.includes(k)) ||
        typeof rule.bankId !== "string" ||
        typeof rule.subjectId !== "string" ||
        (rule.chapterId !== undefined &&
          rule.chapterId !== null &&
          typeof rule.chapterId !== "string") ||
        (weighted && ![0, 1, 0.5, 0.25].includes(rule.weight as number))
      )
        throw new HttpError(
          400,
          "推荐范围无效；推荐权重只能是 0、0.25、0.5 或 1",
        );
      const target: RecommendationTarget = {
        bankId: rule.bankId,
        subjectId: rule.subjectId,
        ...(rule.chapterId === undefined
          ? {}
          : { chapterId: rule.chapterId as string | null }),
      };
      if (!questions.some((q) => matchesTarget(q, target)))
        throw new HttpError(400, "科目或章节不属于当前题库，请刷新设置");
      const key = targetKey(target);
      if (seen.has(key)) throw new HttpError(400, "同一推荐范围不能重复设置");
      seen.add(key);
      return weighted
        ? { ...target, weight: rule.weight as RecommendationWeight }
        : target;
    });
  };
  return {
    engine: body.engine ?? "algorithm",
    weights: validate(body.weights, true),
    accumulation: validate(body.accumulation, false),
  } as RecommendationPreferences;
}
