import type { DatabaseSync } from "node:sqlite";
import type { StudyPlan } from "../shared/types.ts";
import { HttpError, objectBody } from "./errors.ts";

export function readStudyPlan(db: DatabaseSync): StudyPlan {
  const row = db
    .prepare("SELECT value FROM settings WHERE key = 'studyPlan'")
    .get();
  return row
    ? JSON.parse(String(row.value))
    : { examDate: "", onboardingComplete: false };
}

export function saveStudyPlan(db: DatabaseSync, input: unknown): StudyPlan {
  const body = objectBody(input);
  const { examDate, onboardingComplete } = body;
  if (
    Object.keys(body).some(
      (key) => !["examDate", "onboardingComplete"].includes(key),
    ) ||
    typeof onboardingComplete !== "boolean" ||
    typeof examDate !== "string"
  )
    throw new HttpError(400, "请填写有效的考试日期");
  if (examDate) {
    const date = new Date(examDate + "T00:00:00Z");
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(examDate) ||
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== examDate
    )
      throw new HttpError(400, "考试日期无效");
  }
  const plan = { examDate, onboardingComplete };
  db.prepare(
    "INSERT INTO settings(key,value) VALUES('studyPlan',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  ).run(JSON.stringify(plan));
  return plan;
}
