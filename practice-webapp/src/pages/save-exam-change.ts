import type { ExamCheckpoint, ExamSession } from "../../shared/simulation";
import { ApiError, request } from "../http";

type Checkpoint = Omit<ExamCheckpoint, "version">;
export type ExamChange = Checkpoint | "resume" | "submit";

function compareCheckpoint(
  base: ExamSession,
  latest: ExamSession,
  change: Checkpoint,
) {
  const number = change.question;
  if (number === undefined)
    return latest.current === change.current ? "saved" : "retry";

  let saved = true;
  if (change.selected !== undefined) {
    const ordered =
      latest.paper.questions.find((q) => q.number === number)?.type ===
      "ordered";
    const key = (keys: string[] = []) =>
      JSON.stringify(ordered ? keys : [...keys].sort());
    const current = key(latest.selections[number]);
    if (current !== key(change.selected)) {
      if (current !== key(base.selections[number])) return "conflict";
      saved = false;
    }
  }
  if (
    change.starred !== undefined &&
    latest.starred.includes(number) !== change.starred
  )
    saved = false;
  return saved ? "saved" : "retry";
}

export async function saveExamChange(
  base: ExamSession,
  change: ExamChange,
): Promise<{ session: ExamSession; notice?: string }> {
  const url = `/simulations/sessions/${encodeURIComponent(base.id)}`;
  let version = base.version;
  for (let attempt = 0; ; attempt++) {
    try {
      const session =
        typeof change === "string"
          ? await request<ExamSession>(`${url}/${change}`, {
              method: "POST",
              body: JSON.stringify({ version }),
            })
          : await request<ExamSession>(url, {
              method: "PATCH",
              body: JSON.stringify({ ...change, version }),
            });
      return { session };
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status < 500 &&
        error.status !== 409
      )
        throw error;
      // A lost reply can mean the original write already committed.
      const session = await request<ExamSession>(url);
      if (typeof change === "string") {
        if (
          session.status === "submitted" ||
          (change === "resume" && session.status === "active")
        )
          return { session };
        return {
          session,
          notice:
            change === "submit"
              ? "已同步最新考试进度，请核对后再交卷。"
              : "考试仍在暂停，请再点一次恢复计时。",
        };
      }
      if (session.status !== "active") return { session };
      const comparison = compareCheckpoint(base, session, change);
      if (comparison === "saved") return { session };
      if (comparison === "conflict")
        return {
          session,
          notice: `第 ${change.question} 题的答案已更新，已显示最新选择。你可以重新选择。`,
        };
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        session.version === version
      )
        throw error;
      if (attempt === 1)
        return {
          session,
          notice: "本次修改尚未保存，已显示最新进度，请重试。",
        };
      version = session.version;
    }
  }
}
