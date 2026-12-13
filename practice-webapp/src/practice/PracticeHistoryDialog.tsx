import { roundCompletedCount } from "../../shared/practice-round";
import { useEffect, useState } from "react";
import {
  Alert,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Pagination,
  Tooltip,
  ToggleButton,
  ToggleButtonGroup,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import { ArrowRight, CheckCheck, History, Play, Trash2, X } from "lucide-react";
import type { PracticeRoundSummary } from "../../shared/practice-round";
import { usePwa } from "../pwa/PwaProvider";
import { api, formatDate, navigate, useResource } from "../api";
import {
  forgetPracticeRound,
  isRoundDeleted,
  onPracticeRoundDeleted,
} from "./round-deletion";

export type RoundHistoryFilter = "all" | "active" | "completed";
export function PracticeHistoryDialog({
  open,
  close,
  initialFilter = "all",
  deleted,
}: {
  open: boolean;
  close: () => void;
  initialFilter?: RoundHistoryFilter;
  deleted: (id: string) => void;
}) {
  const { offline } = usePwa();
  const [filter, setFilter] = useState<RoundHistoryFilter>(initialFilter);
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState<PracticeRoundSummary>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const history = useResource(
    (signal) =>
      open
        ? api.roundHistory({ status: filter, page, pageSize: 10 }, signal)
        : Promise.resolve(undefined),
    [open, filter, page],
  );
  useEffect(
    () => (open ? onPracticeRoundDeleted(() => history.reload()) : undefined),
    [open, history.reload],
  );
  useEffect(() => {
    if (open) {
      setFilter(initialFilter);
      setPage(1);
      setError("");
      setNotice("");
    }
  }, [open, initialFilter]);
  useEffect(() => {
    if (
      !history.loading &&
      history.data &&
      page > Math.max(1, Math.ceil(history.data.total / history.data.pageSize))
    )
      setPage(
        Math.max(1, Math.ceil(history.data.total / history.data.pageSize)),
      );
  }, [history.data, history.loading, page]);
  const remove = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteRound(pending.id);
      await forgetPracticeRound(pending.id);
      setHidden((previous) => new Set([...previous, pending.id]));
      deleted(pending.id);
      setPending(undefined);
      setNotice("练习轮已删除，作答记录已保留。");
      history.reload();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const items =
    history.data?.items.filter(
      (round) => !hidden.has(round.id) && !isRoundDeleted(round.id),
    ) ?? [];
  return (
    <>
      <Dialog
        open={open}
        onClose={() => {
          if (!busy) close();
        }}
        fullWidth
        maxWidth="sm"
        className="practice-history-dialog"
      >
        <DialogTitle component="div" className="round-list-title">
          <div>
            <span className="round-history-kicker">
              <History size={15} /> 练习轮次与保存进度
            </span>
            <h2>练习历史</h2>
          </div>
          <IconButton aria-label="关闭练习历史" disabled={busy} onClick={close}>
            <X size={20} />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <ToggleButtonGroup
            className="round-history-filters"
            value={filter}
            exclusive
            fullWidth
            size="small"
            disabled={busy}
            aria-label="练习历史状态"
            onChange={(_, value: RoundHistoryFilter | null) => {
              if (value) {
                setFilter(value);
                setPage(1);
              }
            }}
          >
            {(
              [
                ["all", "全部"],
                ["active", "未完成"],
                ["completed", "已完成"],
              ] as const
            ).map(([value, label]) => (
              <ToggleButton key={value} value={value}>
                {label}
                <span className="round-history-count">
                  {history.data?.counts[value] ?? "—"}
                </span>
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          {notice && (
            <Alert
              severity="success"
              className="round-history-notice"
              onClose={() => setNotice("")}
            >
              {notice}
            </Alert>
          )}
          {history.error && (
            <Alert
              severity="error"
              action={
                <Button variant="ghost" onClick={history.reload}>
                  重试
                </Button>
              }
            >
              {history.error}
            </Alert>
          )}
          {history.loading && (
            <LinearProgress
              className="round-history-loading"
              aria-label="加载练习历史"
            />
          )}
          <div
            className="round-resume-list round-history-list"
            aria-busy={history.loading}
          >
            {items.map((round) => (
              <article
                className="round-history-item"
                key={round.id}
                data-round-id={round.id}
              >
                <div className="round-history-item-header">
                  <div className="round-history-title">
                    <strong>{round.title}</strong>
                    <Chip
                      size="small"
                      variant="outlined"
                      icon={
                        round.status === "completed" ? (
                          <CheckCheck size={12} />
                        ) : undefined
                      }
                      label={round.status === "completed" ? "已完成" : "未完成"}
                    />
                  </div>
                  <Tooltip title="删除这轮练习">
                    <span>
                      <IconButton
                        className="round-delete-button"
                        aria-label="删除这轮练习"
                        disabled={offline || busy || history.loading}
                        onClick={() => {
                          setPending(round);
                          setError("");
                        }}
                      >
                        <Trash2 size={17} />
                      </IconButton>
                    </span>
                  </Tooltip>
                </div>
                <p className="round-history-scope">
                  {round.scopeLabels.join(" · ")}
                </p>
                <div className="round-history-progress">
                  <span>
                    {round.activity === "recitation" ? "已读" : "已作答"}{" "}
                    <strong>{roundCompletedCount(round)}</strong> /{" "}
                    {round.total} 道
                  </span>
                  <small>{formatDate(round.updatedAt)}</small>
                </div>
                <LinearProgress
                  variant="determinate"
                  value={Math.min(
                    100,
                    (roundCompletedCount(round) / Math.max(1, round.total)) *
                      100,
                  )}
                  aria-label={`${round.title}进度`}
                />
                <div className="round-history-item-footer">
                  <small>
                    {round.total
                      ? round.status === "active"
                        ? `停在第 ${round.currentIndex + 1} 题`
                        : "本轮作答已完成"
                      : "本轮题目已不在题库中"}
                  </small>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!round.total || busy || history.loading}
                    onClick={() =>
                      navigate("practice", {
                        round: round.id,
                        ...(round.bankId ? { bank: round.bankId } : {}),
                      })
                    }
                    className="round-resume-open"
                  >
                    {round.status === "active" ? "继续练习" : "查看本轮"}

                    {round.status === "active" ? (
                      <Play size={13} />
                    ) : (
                      <ArrowRight size={14} />
                    )}
                  </Button>
                </div>
              </article>
            ))}
          </div>
          {!history.loading && !history.error && !items.length && (
            <div className="round-history-empty">
              <History size={30} strokeWidth={1.2} />
              <h3>
                {filter === "all"
                  ? "还没有练习历史"
                  : filter === "active"
                    ? "没有未完成的练习"
                    : "还没有完成的练习"}
              </h3>
              <p>
                {filter === "all"
                  ? "开始新的一轮后，可以在这里恢复或管理。"
                  : "可以切换状态查看其他轮次。"}
              </p>
            </div>
          )}
          {!!history.data && history.data.total > history.data.pageSize && (
            <Pagination
              count={Math.ceil(history.data.total / history.data.pageSize)}
              page={page}
              onChange={(_event, value) => setPage(value)}
              size="small"
              disabled={offline || busy || history.loading}
              className="round-history-pagination"
              aria-label="练习历史分页"
            />
          )}
        </DialogContent>
        <DialogActions className="round-history-bottom">
          <span>删除练习轮不会删除题目的学习记录。</span>
          <Button variant="ghost" disabled={busy} onClick={close}>
            完成
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={!!pending}
        onClose={() => {
          if (!busy) setPending(undefined);
        }}
        fullWidth
        maxWidth="xs"
        className="round-delete-dialog"
      >
        <DialogTitle component="div">
          <span className="round-delete-symbol">
            <Trash2 size={21} />
          </span>
          <h2>删除这轮练习？</h2>
        </DialogTitle>
        <DialogContent>
          <div className="round-delete-preview">
            <strong>{pending?.title}</strong>
            <p>{pending?.scopeLabels.join(" · ")}</p>
            <small>
              {pending?.activity === "recitation" ? "已读" : "已作答"}{" "}
              {pending ? roundCompletedCount(pending) : 0} / {pending?.total} 道
            </small>
          </div>
          <p className="round-delete-description">
            本轮的题目队列、恢复进度和未保存草稿将被删除。
          </p>
          <p className="round-delete-preserved">
            已提交的答案、错题、收藏和已保存的笔记会保留。
          </p>
          {offline && <Alert severity="info">联网后可以删除练习轮。</Alert>}
          {error && <Alert severity="error">{error}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => setPending(undefined)}
          >
            保留这轮
          </Button>
          <Button
            variant="default"
            disabled={offline || busy}
            onClick={remove}
            className="round-confirm-delete"
          >
            {busy ? "正在删除…" : "删除练习轮"}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
