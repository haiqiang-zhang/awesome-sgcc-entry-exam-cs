import type { Catalog, CatalogSubject } from "../../shared/types";
import {
  targetKey,
  type RecommendationPreferences,
  type RecommendationTarget,
  type RecommendationWeight,
} from "../../shared/recommendations";

export type ScopeBank = Catalog["banks"][number];
type Checked = boolean | "indeterminate";
const chapterOrder = new Intl.Collator("zh-CN", { numeric: true });

export function scopeChapters(subject: CatalogSubject) {
  const chapters: { id: string | null; name: string; count: number }[] = [
    ...subject.chapters,
  ].sort((a, b) => chapterOrder.compare(a.name, b.name));
  if (subject.unchapteredCount > 0)
    chapters.push({
      id: null,
      name: "不分章节",
      count: subject.unchapteredCount,
    });
  return chapters;
}

const bankTargets = (bank: ScopeBank) =>
  bank.subjects.map(({ id }) => ({ bankId: bank.id, subjectId: id }));

function combine(states: Checked[]): Checked {
  if (!states.some(Boolean)) return false;
  return states.every((state) => state === true) ? true : "indeterminate";
}

export function accumulationState(
  prefs: RecommendationPreferences,
  bank: ScopeBank,
  target?: RecommendationTarget,
): Checked {
  if (!target)
    return combine(
      bankTargets(bank).map((t) => accumulationState(prefs, bank, t)),
    );

  const selected = prefs.accumulation.filter(
    (t) => t.bankId === target.bankId && t.subjectId === target.subjectId,
  );
  if (selected.some((t) => t.chapterId === undefined)) return true;
  const includes = (id: string | null) =>
    selected.some((t) => t.chapterId === id);
  if (target.chapterId !== undefined) return includes(target.chapterId);
  const subject = bank.subjects.find((s) => s.id === target.subjectId);
  return subject
    ? combine(scopeChapters(subject).map(({ id }) => includes(id)))
    : false;
}

/** Pass the complete bank, even when the UI only shows search results. */
export function setAccumulation(
  prefs: RecommendationPreferences,
  bank: ScopeBank,
  checked: boolean,
  target?: RecommendationTarget,
): RecommendationPreferences {
  if (!target) {
    const accumulation = prefs.accumulation.filter((t) => t.bankId !== bank.id);
    if (checked) accumulation.push(...bankTargets(bank));
    return { ...prefs, accumulation };
  }

  const sameSubject = (t: RecommendationTarget) =>
    t.bankId === target.bankId && t.subjectId === target.subjectId;
  const whole = prefs.accumulation.some(
    (t) => sameSubject(t) && t.chapterId === undefined,
  );
  if (target.chapterId !== undefined && whole) {
    if (checked) return prefs;
    // Removing one inherited chapter keeps every other chapter in scope.
    const subject = bank.subjects.find((s) => s.id === target.subjectId);
    if (!subject) return prefs;
    const accumulation = prefs.accumulation.filter((t) => !sameSubject(t));
    for (const { id } of scopeChapters(subject))
      if (id !== target.chapterId)
        accumulation.push({ ...target, chapterId: id });
    return { ...prefs, accumulation };
  }

  // Individually selected chapters stay explicit, even when all are selected.
  const accumulation = prefs.accumulation.filter(
    (t) =>
      !sameSubject(t) ||
      (target.chapterId !== undefined && target.chapterId !== t.chapterId),
  );
  if (checked) accumulation.push(target);
  return { ...prefs, accumulation };
}

export function setFrequency(
  prefs: RecommendationPreferences,
  scope: RecommendationTarget | ScopeBank,
  weight: RecommendationWeight | undefined,
): RecommendationPreferences {
  if ("subjects" in scope) {
    const weights = prefs.weights.filter((t) => t.bankId !== scope.id);
    if (weight !== undefined && weight !== 1)
      weights.push(...bankTargets(scope).map((t) => ({ ...t, weight })));
    return { ...prefs, weights };
  }
  const key = targetKey(scope);
  const weights = prefs.weights.filter((t) => targetKey(t) !== key);
  // An explicit 100% chapter overrides a reduced subject frequency.
  if (weight !== undefined && (weight !== 1 || scope.chapterId !== undefined))
    weights.push({ ...scope, weight });
  return { ...prefs, weights };
}

// Keep the complete bank alongside its filtered rows. Edits always address the
// original scope, including siblings hidden by the search or the custom filter.
export function filterScopes(
  banks: ScopeBank[],
  prefs: RecommendationPreferences,
  search: string,
  customOnly: boolean,
) {
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (path: string) =>
    terms.every((term) => path.toLowerCase().includes(term));
  const custom = new Set([
    ...prefs.weights.map(targetKey),
    ...prefs.accumulation.map(targetKey),
  ]);
  return banks.flatMap((bank) => {
    const subjects = bank.subjects.flatMap((subject) => {
      const target = { bankId: bank.id, subjectId: subject.id };
      const path = bank.name + " " + subject.name;
      const whole = custom.has(targetKey(target));
      const all = scopeChapters(subject);
      const chapters = all.filter(
        (chapter) =>
          matches(path + " " + chapter.name) &&
          (!customOnly ||
            whole ||
            custom.has(targetKey({ ...target, chapterId: chapter.id }))),
      );
      const showSubject = matches(path) && (!customOnly || whole);
      if (!showSubject && !chapters.length) return [];
      // Papers without chapters only need one row. Keep legacy chapter-level
      // exceptions accessible if they were saved for unchaptered questions.
      const subjectOnly =
        !subject.chapters.length &&
        showSubject &&
        !custom.has(targetKey({ ...target, chapterId: null }));
      return [
        {
          subject,
          target,
          chapters: subjectOnly ? [] : chapters,
          total: subjectOnly ? 0 : all.length,
          reveal: !showSubject,
        },
      ];
    });
    return subjects.length ? [{ bank, subjects }] : [];
  });
}
