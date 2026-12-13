import { roundCompletedCount } from "../../shared/practice-round";
import { useEffect, useState, type ReactNode } from "react";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { ArrowRight, History, Play } from "lucide-react";
import { PracticeHistoryDialog } from "./PracticeHistoryDialog";
import { isRoundDeleted, onPracticeRoundDeleted } from "./round-deletion";
import { api, formatDate, navigate, useResource } from "../api";
import type { PracticeRoundSummary } from "../../shared/practice-round";
import "./practice-round.css";

/** Shared entry point for all persisted round sources. */
export function PracticeResume({
  hero = false,
  revision = 0,
  fallback,
}: {
  hero?: boolean;
  revision?: number;
  fallback?: ReactNode;
}) {
  const { data, reload } = useResource(api.rounds, [revision]);
  useEffect(() => onPracticeRoundDeleted(() => reload()), [reload]);
  const [open, setOpen] = useState(false);
  const latest = data?.find((round) => !isRoundDeleted(round.id));
  const resume = (round: PracticeRoundSummary) =>
    navigate("practice", {
      round: round.id,
      ...(round.bankId ? { bank: round.bankId } : {}),
    });
  const percent = Math.min(
    100,
    ((latest ? roundCompletedCount(latest) : 0) /
      Math.max(1, latest?.total ?? 0)) *
      100,
  );
  return (
    <>
      {latest ? (
        <section
          className={`practice-resume ${hero ? "resume-hero" : "resume-strip"}`}
          aria-label="恢复练习"
        >
          <div className="resume-copy">
            <header className="resume-heading">
              <h2>{hero ? "当前练习进度" : "恢复练习"}</h2>
            </header>
            <div className="resume-scope">
              <strong>{latest.title}</strong>
              <span>{latest.scopeLabels.join(" · ")}</span>
            </div>
            <p className="resume-position">
              <span>
                本轮{latest.activity === "recitation" ? "已读" : "已作答"}{" "}
                <strong>{roundCompletedCount(latest)}</strong> / {latest.total}{" "}
                道
              </span>
              <span>停在第 {latest.currentIndex + 1} 题</span>
            </p>
            <Progress
              aria-valuenow={Math.round(percent)}
              value={percent}
              aria-label="上次练习进度"
            />
            {hero && (
              <small>
                {latest.activity === "recitation"
                  ? "题目顺序与阅读进度已保留"
                  : "题目顺序与作答草稿已保留"}{" "}
                · {formatDate(latest.updatedAt)}
              </small>
            )}
          </div>
          <div className="resume-actions">
            <Button variant="default" onClick={() => resume(latest)}>
              <Play size={16} fill="currentColor" />
              继续这轮
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
              <History size={15} />
              练习历史
            </Button>
            {hero && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  navigate("practice", {
                    mode: "coverage",
                    attemptStatus: "unattempted",
                  })
                }
              >
                新建未作答练习
                <ArrowRight size={15} />
              </Button>
            )}
          </div>
        </section>
      ) : (
        <>
          {fallback}
          <div className="round-history-entry">
            <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
              <History size={15} />
              练习历史
            </Button>
          </div>
        </>
      )}
      <PracticeHistoryDialog
        open={open}
        close={() => setOpen(false)}
        deleted={() => reload()}
      />
    </>
  );
}
