import { AssistantSetup, ManageUsage } from "./AssistantSetup";
import { ChatGPTModelPicker } from "./ChatGPTModelPicker";
import { Markdown } from "./Markdown";
import { useEffect, useState } from "react";
import {
  Alert,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import {
  Check,
  ChevronDown,
  Copy,
  Send,
  Sparkles,
  Terminal,
} from "lucide-react";
import type { CodexJob } from "../../shared/types";
import { api, useResource } from "../api";

const initialMessage = "请结合这道题，解释解题思路、正确答案，以及容易混淆的知识点。";

export function CodexDialog({
  questionId,
  kind,
  close,
}: {
  questionId: string;
  kind: "explain" | "yanki";
  close: () => void;
}) {
  const [handoff, setHandoff] = useState<{ prompt: string; command: string }>();
  const [message, setMessage] = useState(initialMessage);
  const [job, setJob] = useState<CodexJob>();
  const [busy, setBusy] = useState(false);
  const [showModels, setShowModels] = useState(false);
  const [modelSaving, setModelSaving] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const health = useResource(api.health, [], { domains: ["settings"] });
  const cli =
    import.meta.env.MODE !== "native" && health.data?.assistantMode === "cli";
  const assistant = cli ? "Codex CLI" : "ChatGPT";
  useEffect(() => {
    if (!cli || !health.data?.assistantAllowed) return;
    let active = true;
    api
      .handoff(questionId, kind)
      .then((value) => {
        if (active) setHandoff(value);
      })
      .catch((reason) => {
        if (active) setError(reason.message);
      });
    return () => {
      active = false;
    };
  }, [questionId, kind, cli, health.data?.assistantAllowed]);
  useEffect(() => {
    if (!job || job.status !== "running") return;
    let active = true;
    const timer = setInterval(
      () =>
        api
          .job(job.id)
          .then((value) => {
            if (active) setJob(value);
          })
          .catch((reason) => {
            if (active) {
              setError(reason.message);
              clearInterval(timer);
            }
          }),
      1600,
    );
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [job?.id, job?.status]);
  const ask = async () => {
    setBusy(true);
    setError("");
    try {
      setJob(await api.codex(questionId, message));
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!handoff) return;
    try {
      await navigator.clipboard.writeText(handoff.prompt);
      setCopied(true);
    } catch {
      setError("浏览器不允许自动复制，请在下方选中并复制上下文。");
    }
  };
  return (
    <Dialog
      open
      onClose={modelSaving ? undefined : close}
      fullWidth
      maxWidth="md"
    >
      <DialogTitle>
        <span className="dialog-heading">
          <Sparkles size={21} />
          {kind === "yanki" ? "制作 Yanki 卡片" : "题目讲解"}
        </span>
      </DialogTitle>
      <DialogContent
        dividers
        data-pending-edit={busy || job?.status === "running" || message !== initialMessage || undefined}
      >
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        {kind === "yanki" ? (
          <Alert severity="info" sx={{ mb: 2 }}>
            Yanki 制卡需要先在服务器配置插件和 add-yanki-flashcards 技能。
            配置就绪后，将下面的请求交给
            Codex，按技能流程检查重复内容、确认卡组，再创建卡片。 Obsidian
            Headless 同步学习笔记不代表已创建或同步 Anki 卡片。
          </Alert>
        ) : (
          <>
            <p className="muted">
              {cli ? (
                "讲解时会把题目文字、参考答案、解析和你的问题提供给服务器上的 Codex CLI。"
              ) : (
                <>
                  讲解时会把题目文字、参考答案、解析和你的问题发给 ChatGPT。
                  {health.data?.codexAvailable && (
                    <>
                      使用 ChatGPT 套餐额度。
                      <ManageUsage />
                    </>
                  )}
                </>
              )}
            </p>
            <TextField
              fullWidth
              multiline
              minRows={2}
              label="提问内容"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            {!cli && health.data?.assistantAllowed && health.data.codexAvailable && (
              <div className="mt-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-3 text-muted-foreground"
                  aria-expanded={showModels}
                  disabled={modelSaving}
                  onClick={() => setShowModels((open) => !open)}
                >
                  模型与推理强度
                  <ChevronDown
                    className={showModels ? "rotate-180" : undefined}
                  />
                </Button>
                {showModels && (
                  <ChatGPTModelPicker
                    disabled={busy || job?.status === "running"}
                    onSavingChange={setModelSaving}
                  />
                )}
              </div>
            )}
            {health.data?.codexAvailable ? (
              <Button
                variant="default"
                disabled={
                  busy ||
                  modelSaving ||
                  job?.status === "running" ||
                  !message.trim()
                }
                onClick={ask}
                className="my-4"
              >
                {busy || job?.status === "running" ? (
                  <CircularProgress size={16} color="inherit" />
                ) : (
                  <Send size={16} />
                )}
                请 {assistant} 讲解
              </Button>
            ) : health.loading ? (
              <CircularProgress size={18} />
            ) : (
              <div className="my-4">
                <AssistantSetup />
              </div>
            )}
            {job && (
              <div className="codex-output">
                <div className="eyebrow">
                  {assistant}{" "}
                  {job.status === "running"
                    ? "正在生成讲解"
                    : job.status === "completed"
                      ? "回答完成"
                      : "运行失败"}
                </div>
                {job.output ? (
                  <Markdown>{job.output}</Markdown>
                ) : job.status === "running" ? (
                  <p className="muted">正在生成讲解…</p>
                ) : null}
                {job.error && <Alert severity="error">{job.error}</Alert>}
              </div>
            )}
          </>
        )}
        {cli && health.data?.assistantAllowed && (
          <details className="handoff-details" open={kind === "yanki"}>
            <summary>
              <Terminal size={16} />
              完整上下文与服务器命令
            </summary>
            {handoff ? (
              <>
                <TextField
                  fullWidth
                  multiline
                  minRows={6}
                  maxRows={14}
                  value={handoff.prompt}
                  slotProps={{ input: { readOnly: true } }}
                  sx={{ mt: 2 }}
                />
                <p className="muted">
                  也可以在已配置 Codex 的服务器终端中运行：
                </p>
                <pre className="command-block">{handoff.command}</pre>
              </>
            ) : error ? (
              <p className="muted">
                暂时无法生成交接内容。请根据上方提示检查设置后重试。
              </p>
            ) : (
              <CircularProgress size={22} />
            )}
          </details>
        )}
      </DialogContent>
      <DialogActions>
        <Button variant="ghost" disabled={modelSaving} onClick={close}>
          关闭
        </Button>
        {cli && health.data?.assistantAllowed && (
          <Button variant="default" onClick={copy} disabled={!handoff}>
            {copied ? <Check size={16} /> : <Copy size={16} />}

            {copied ? "已复制" : "复制到 Codex"}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
