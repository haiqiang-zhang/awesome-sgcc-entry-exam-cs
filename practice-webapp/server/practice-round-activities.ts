import type { PracticeActivity } from "../shared/practice-round.ts";
import { inRecitationScope } from "../shared/recommendations.ts";
import { HttpError } from "./errors.ts";
import type { Repository } from "./repository.ts";
import type { PracticeRoundPlan } from "./practice-round-sources.ts";

/** Activity policy wraps any queue source. The source still owns ordering and filters. */
export function prepareRoundActivity(
  repo: Repository,
  activity: PracticeActivity,
  plan: PracticeRoundPlan,
): PracticeRoundPlan {
  if (activity === "practice") return plan;
  const targets = repo.recommendationPreferences().accumulation;
  // Read cached content once instead of issuing one full question query for
  // every member of a potentially bank-sized queue.
  const questions = new Map(
    repo.all().map((question) => [question.id, question]),
  );
  const ids = plan.ids.filter((id) => {
    const question = questions.get(repo.canonicalId(id));
    if (!question) throw new HttpError(404, "题目不存在");
    return inRecitationScope(question, targets, { bankId: plan.parameters.bank, subjectId: plan.parameters.subject });
  });
  if (!ids.length)
    throw new HttpError(
      400,
      "当前范围没有积累背诵题目，请在设置中管理范围，或调整筛选条件。",
    );
  return {
    ...plan,
    ids,
    title: plan.parameters.random === "true" ? "随机背诵" : "顺序背诵",
    scopeLabels: [...plan.scopeLabels, "已启用背诵的范围"],
  };
}
