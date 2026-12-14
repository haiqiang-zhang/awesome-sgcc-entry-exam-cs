import { useState } from "react";
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Snackbar,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import { Textarea } from "./ui/textarea";
import { FilePenLine, FileText, Link2 } from "lucide-react";
import { questionMarkdownLink, questionUrl } from "../../shared/question-link";
import "./QuestionLinkActions.css";

const native = import.meta.env.MODE === "native";

// Some WebViews deny the async Clipboard API but allow a user-triggered copy.
function copyInWebView(text: string) {
  let copied = false;
  const write = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.clipboardData.setData("text/plain", text);
    event.preventDefault();
    copied = true;
  };
  document.addEventListener("copy", write);
  try {
    return document.execCommand("copy") && copied;
  } catch {
    return false;
  } finally {
    document.removeEventListener("copy", write);
  }
}

export function QuestionLinkActions({
  id,
  onEdit,
  editDisabled = false,
}: {
  id: string;
  onEdit?: () => void;
  editDisabled?: boolean;
}) {
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState("");

  async function copy(markdown: boolean) {
    let text: string;
    try {
      text = markdown ? questionMarkdownLink(id, native) : questionUrl(id, native);
    } catch {
      setMessage("此题没有可用的题目链接");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      if (!native || !copyInWebView(text)) {
        setMessage("");
        setManual(text);
        return;
      }
    }
    setMessage(markdown ? "已复制 Obsidian 格式链接" : "已复制题目链接");
  }

  return (
    <div className="question-link-actions" role="group" aria-label="题目链接">
      <Button
        variant="ghost"
        size="sm"
        type="button"
        onClick={() => void copy(false)}
      >
        <Link2 size={15} aria-hidden="true" />
        复制题目链接
      </Button>
      <Button
        variant="ghost"
        size="sm"
        type="button"
        onClick={() => void copy(true)}
      >
        <FileText size={15} aria-hidden="true" />
        复制 Obsidian 格式链接
      </Button>
      {onEdit && (
        <Button
          variant="ghost"
          size="sm"
          type="button"
          className="question-edit-trigger"
          disabled={editDisabled}
          onClick={onEdit}
        >
          <FilePenLine size={15} aria-hidden="true" />
          编辑题目/答案
        </Button>
      )}
      {message && (
        <Snackbar
          open
          message={message}
          autoHideDuration={2000}
          onClose={() => setMessage("")}
        />
      )}
      {manual && (
        <Dialog
          open
          fullWidth
          maxWidth="sm"
          onClose={() => setManual("")}
          aria-label="手动复制题目链接"
        >
          <DialogTitle>手动复制题目链接</DialogTitle>
          <DialogContent>
            <p>无法自动写入剪贴板，请复制下面的文字。</p>
            <Textarea
              className="question-link-manual"
              aria-label="待复制的链接"
              value={manual}
              readOnly
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              rows={4}
            />
          </DialogContent>
          <DialogActions>
            <Button variant="ghost" onClick={() => setManual("")}>
              关闭
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </div>
  );
}
