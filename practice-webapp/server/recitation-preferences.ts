import type { Repository } from "./repository.ts";
import { HttpError, objectBody } from "./errors.ts";
import {
  emptyRecitationPreferences,
  type RecitationPreferences,
} from "../shared/recitation.ts";

export function recitationPreferences(repo: Repository): RecitationPreferences {
  const row = repo.db
    .prepare("SELECT value FROM settings WHERE key='recitationPreferences'")
    .get();
  return row ? JSON.parse(String(row.value)) : emptyRecitationPreferences();
}
export function saveRecitationPreferences(
  repo: Repository,
  raw: unknown,
): RecitationPreferences {
  const body = objectBody(raw);
  if (Object.keys(body).some((key) => !["bankIds", "subjectIds"].includes(key)))
    throw new HttpError(400, "背诵设置包含未知字段");
  const catalog = repo.catalog();
  const valid = {
    bankIds: new Set(catalog.banks.map((b) => b.id)),
    subjectIds: new Set(catalog.subjects.map((s) => s.id)),
  };
  const value = emptyRecitationPreferences();
  for (const key of ["bankIds", "subjectIds"] as const) {
    const list = body[key];
    if (
      !Array.isArray(list) ||
      list.length > 1000 ||
      list.some((id) => typeof id !== "string" || !valid[key].has(id))
    )
      throw new HttpError(400, "请选择题库中已有的题库或科目");
    value[key] = [...new Set(list)].sort();
  }
  repo.db
    .prepare(
      "INSERT INTO settings(key,value) VALUES('recitationPreferences',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    )
    .run(JSON.stringify(value));
  return value;
}
