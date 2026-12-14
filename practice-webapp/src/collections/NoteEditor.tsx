import { useState } from "react";
import {
  Alert,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  TextField,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import { Save, Trash2, X } from "lucide-react";
import type { QuestionState, QuestionListItem } from "../../shared/types";
import { usePwa } from "../pwa/PwaProvider";
import { api, plain } from "../api";

/** Edits the same SQLite note used by practice; never creates an answer or round. */
export function NoteEditor({
  question,
  onClose,
  onSaved,
  saveNote,
}: {
  question: Pick<QuestionListItem, "id" | "subject" | "stem"> & {
    chapter?: string | null;
    state: Pick<QuestionState, "note">;
  };
  saveNote?: (note: string) => Promise<QuestionState>;
  onClose: () => void;
  onSaved?: (state: QuestionState) => void;
}) {
  const { offline } = usePwa();
  const [note, setNote] = useState(question.state.note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"discard" | "clear" | null>(null);
  const dirty = note !== question.state.note;
  const close = () => {
    if (busy) return;
    if (dirty) setConfirm("discard");
    else onClose();
  };
  const save = async (value = note) => {
    if (busy || offline) return;
    if (!value.trim() && question.state.note.trim() && confirm !== "clear") {
      setConfirm("clear");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const note = value.trim() ? value : "";
      const state = await (saveNote
        ? saveNote(note)
        : api.state(question.id, { note }));
      onSaved?.(state);
      onClose();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={close}
      fullWidth
      maxWidth="sm"
      aria-labelledby="collection-note-title"
      className="collection-note-dialog"
    >
      <DialogTitle
        id="collection-note-heading"
        className="collection-dialog-title"
      >
        <span id="collection-note-title">
          {question.state.note.trim() ? "编辑笔记" : "添加笔记"}
        </span>
        <IconButton aria-label="关闭笔记编辑" onClick={close} disabled={busy}>
          <X size={20} />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <div className="collection-note-context" data-pending-edit={dirty || busy || undefined}>
          <small>
            {question.subject}
            {question.chapter !== undefined &&
              ` · ${question.chapter ?? "不分章节"}`}
          </small>
          <p>{plain(question.stem) || "图片题"}</p>
          <code>{question.id}</code>
        </div>
        <TextField
          label="我的笔记"
          placeholder="记录解题步骤、易错点或复习要点"
          multiline
          minRows={7}
          fullWidth
          value={note}
          disabled={busy}
          onChange={(e) => {
            setNote(e.target.value);
            setConfirm(null);
            setError("");
          }}
          slotProps={{ htmlInput: { maxLength: 50000 } }}
          helperText="支持 Markdown。保存后也会显示在这道题的练习页中。"
        />
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
        {confirm && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            {confirm === "discard"
              ? "笔记有未保存的更改。关闭后将丢弃这些更改。"
              : "清空这道题的笔记？收藏和作答记录会保留。"}
          </Alert>
        )}
      </DialogContent>
      <DialogActions className="collection-note-actions">
        {confirm ? (
          <>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              继续编辑
            </Button>
            <Button
              disabled={busy || (confirm === "clear" && offline)}
              variant="destructive"
              onClick={() => (confirm === "discard" ? onClose() : save(""))}
            >
              {busy
                ? "正在保存…"
                : confirm === "discard"
                  ? "放弃更改"
                  : "确认清空"}
            </Button>
          </>
        ) : (
          <>
            {question.state.note.trim() && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setConfirm("clear")}
                className="text-destructive"
              >
                <Trash2 size={15} />
                清空笔记
              </Button>
            )}
            <span className="collection-action-spacer" />
            <Button variant="ghost" disabled={busy} onClick={close}>
              取消
            </Button>
            <Button
              variant="default"
              disabled={busy || offline || !dirty}
              onClick={() => save()}
            >
              <Save size={16} />

              {busy ? "正在保存…" : "保存笔记"}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
