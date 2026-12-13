import { Markdown } from "./Markdown";
import { useState } from "react";
import {
  Alert,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  useMediaQuery,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import { Check, FileText, Save } from "lucide-react";
import type { ObsidianNoteResult } from "../../shared/obsidian";
import { api, useResource } from "../api";
import { useObsidianStatus } from "../obsidian/useObsidianStatus";
import { ErrorState, Loading } from "./Common";
import "./Obsidian.css";

export { useObsidianStatus } from "../obsidian/useObsidianStatus";

export function ObsidianDialog({
  questionId,
  close,
}: {
  questionId: string;
  close: () => void;
}) {
  const preview = useResource(
    (signal) => api.obsidianPreview(questionId, signal),
    [questionId],
  );
  const [saved, setSaved] = useState<ObsidianNoteResult>();
  const [saveStartedAt, setSaveStartedAt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const status = useObsidianStatus(Boolean(saved));
  const sync = status.data ?? saved?.sync;
  const mobile = useMediaQuery("(max-width:600px)");
  const save = async () => {
    setSaving(true);
    setSaveStartedAt(Date.now());
    setError("");
    try {
      setSaved(await api.obsidianSave(questionId));
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog
      open
      onClose={saving ? undefined : close}
      fullWidth
      maxWidth="md"
      fullScreen={mobile}
      className="obsidian-dialog"
    >
      <DialogTitle>
        <span className="dialog-heading">
          <FileText size={21} />
          保存到 Obsidian
        </span>
      </DialogTitle>
      <DialogContent dividers>
        <p className="muted">
          将题目、解析与已保存的学习记录整理为 Markdown 笔记，通过服务器上的
          Obsidian Headless 同步到你的仓库。同一道题的已有笔记会保留，不会覆盖。
        </p>
        {error && <Alert severity="error">{error}</Alert>}
        {saved && (
          <div className="obsidian-save-result" role="status">
            <Alert severity="success">
              {saved.created
                ? "学习笔记已保存。"
                : "这道题的笔记已存在，已保留原文及你在 Obsidian 中的修改。"}
            </Alert>
            {status.statusUncertain ? (
              <Alert severity="warning">
                笔记已保存在服务器，同步状态待确认。
                {status.online
                  ? "可稍后在设置中刷新状态。"
                  : "联网后将自动更新同步状态。"}
              </Alert>
            ) : sync?.syncError ? (
              <Alert severity="warning">
                笔记已保存在服务器，但同步未完成：{sync.syncError}
                。可在设置中重试同步。
              </Alert>
            ) : sync?.syncing ? (
              <Alert severity="info">
                正在同步到 Obsidian，关闭窗口不会中断同步。
              </Alert>
            ) : sync?.lastSyncedAt &&
              new Date(sync.lastSyncedAt).getTime() >= saveStartedAt ? (
              <Alert severity="success">Obsidian 同步已完成。</Alert>
            ) : (
              <Alert severity="info">
                笔记已保存，可在设置中查看同步状态。
              </Alert>
            )}
            {status.error && (
              <Alert severity="warning">无法读取同步状态：{status.error}</Alert>
            )}
          </div>
        )}
        {preview.loading ? (
          <Loading />
        ) : preview.error ? (
          <ErrorState message={preview.error} retry={preview.reload} />
        ) : (
          preview.data && (
            <>
              <div className="obsidian-note-path">
                <span>笔记位置</span>
                <code>{saved?.path ?? preview.data.path}</code>
              </div>
              <article
                className="obsidian-preview"
                aria-label="Obsidian 笔记预览"
              >
                <p className="muted">
                  待保存内容预览 · 如果已有同题笔记，将保留已有内容。
                </p>
                <Markdown>
                  {preview.data.markdown.replace(
                    /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,
                    "",
                  )}
                </Markdown>
              </article>
            </>
          )
        )}
      </DialogContent>
      <DialogActions>
        <Button variant="ghost" onClick={close} disabled={saving}>
          关闭
        </Button>
        <Button
          variant="default"
          onClick={save}
          disabled={
            saving ||
            Boolean(saved) ||
            preview.loading ||
            !preview.data ||
            Boolean(preview.error)
          }
        >
          {saving ? (
            <CircularProgress size={16} color="inherit" />
          ) : saved ? (
            <Check size={16} />
          ) : (
            <Save size={16} />
          )}

          {saving
            ? "正在保存…"
            : saved
              ? saved.created
                ? "已保存笔记"
                : "已保留笔记"
              : "保存并同步"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
