import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, LoaderCircle } from "lucide-react";
import { Button } from "./ui/button";
import { ChatGPTModelPicker } from "./ChatGPTModelPicker";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { api } from "../api";
import { invalidateReads } from "../read-cache";
import type { AssistantAction, AssistantStatus } from "../../shared/types";

const native = import.meta.env.MODE === "native";

export function ManageUsage() {
  return (
    <a
      href="https://chatgpt.com/settings/usage"
      target={native ? "_self" : "_blank"}
      className="inline-flex items-center gap-1 underline underline-offset-4"
      rel="noreferrer"
    >
      管理用量 <ExternalLink size={13} />
    </a>
  );
}

export function AssistantSetup({
  onboarding,
  onConnectedChange,
  onBusyChange,
}: {
  onboarding?: boolean;
  onConnectedChange?: (connected: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [status, setStatus] = useState<AssistantStatus>();
  const [accountBusy, setAccountBusy] = useState(false);
  const [modelSaving, setModelSaving] = useState(false);
  const busy = accountBusy || modelSaving;
  const [error, setError] = useState("");
  const [loginUrl, setLoginUrl] = useState("");
  const [selected, setSelected] = useState<string>();
  const [retry, setRetry] = useState(0);
  const cli = !native && status?.mode === "cli";
  const connected = !!(cli ? status?.cliAvailable : status?.connected);
  const account = status?.accounts.find((a) => a.id === status.active);
  const id = selected ?? status?.active ?? status?.accounts[0]?.id ?? "";

  useEffect(() => {
    onBusyChange?.(busy || Boolean(status?.authorizing));
  }, [busy, status?.authorizing, onBusyChange]);
  useEffect(() => {
    onConnectedChange?.(connected);
  }, [onConnectedChange, connected]);

  useEffect(() => {
    if (busy || (status && !status.authorizing)) return;
    const controller = new AbortController();
    let timer: number;
    async function poll() {
      try {
        const next = await api.assistant(controller.signal);
        if (controller.signal.aborted) return;
        setStatus(next);
        setError("");
        if (next.authorizing) timer = window.setTimeout(poll, 1500);
        else if (status?.authorizing) {
          setLoginUrl("");
          setSelected(undefined);
          if (!next.welcome) invalidateReads(true, "settings");
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError((err as Error).message);
        if (status?.authorizing) timer = window.setTimeout(poll, 3500);
      }
    }
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [busy, status?.authorizing, retry]);

  async function act(action: AssistantAction) {
    setAccountBusy(true);
    setError("");
    // Reserve a tab while the click is still trusted. Native shells hand this
    // navigation to the system browser and keep the study view in place.
    const tab =
      action.action === "login" && !native
        ? window.open("about:blank", "_blank")
        : null;
    if (tab) tab.opener = null;
    try {
      const { authorizationUrl, ...next } = await api.assistantAction(action);
      setStatus(next);
      setLoginUrl(authorizationUrl ?? "");
      if (authorizationUrl) {
        if (native) window.location.assign(authorizationUrl);
        else if (tab) tab.location.replace(authorizationUrl);
      } else {
        tab?.close();
        setSelected(undefined);
        invalidateReads(true, "settings");
      }
    } catch (reason) {
      tab?.close();
      setError((reason as Error).message);
      // A disconnected browser may have missed a completed sign-out.
      if (action.action === "logout" || action.action === "login") {
        setStatus(await api.assistant().catch(() => status));
      }
    } finally {
      setAccountBusy(false);
    }
  }

  if (!status)
    return error ? (
      <div role="alert">
        {error}{" "}
        <Button variant="link" onClick={() => setRetry((x) => x + 1)}>
          重试
        </Button>
      </div>
    ) : (
      <p role="status" className="flex items-center gap-2 text-sm">
        <LoaderCircle className="animate-spin" size={16} />
        正在检查连接…
      </p>
    );
  if (!status.assistantAllowed)
    return <p>请先登录刷题网站，再使用学习助手。</p>;

  return (
    <div className="flex min-w-0 flex-col items-start gap-4 text-sm leading-relaxed">
      {!native && !status.native && (
        <div
          role="group"
          aria-label="学习助手连接方式"
          className="flex max-w-full gap-1 rounded-lg bg-muted p-1"
        >
          {(["chatgpt", "cli"] as const).map((mode) => (
            <Button
              key={mode}
              type="button"
              size="sm"
              className={
                status.mode === mode
                  ? "bg-background shadow-sm"
                  : "text-muted-foreground"
              }
              variant="ghost"
              aria-pressed={status.mode === mode}
              disabled={busy}
              onClick={() => void act({ action: "mode", mode })}
            >
              {mode === "cli" ? "Codex CLI" : "ChatGPT Plan"}
            </Button>
          ))}
        </div>
      )}
      {cli ? (
        <p>
          {connected
            ? "已连接服务器上的 Codex CLI，可用于题目讲解和 AI 推荐。"
            : status.cliInstalled
              ? "请在服务器终端运行 codex login，登录后重启刷题服务。"
              : "请在服务器安装并登录 Codex CLI，然后重启刷题服务。也可以切换到 ChatGPT Plan。"}
        </p>
      ) : (
        <>
          {account && (
            <p className="flex flex-wrap items-center gap-2 break-all">
              {connected && (
                <CheckCircle2 className="text-emerald-700" size={18} />
              )}
              {account.label}{" "}
              {connected ? "已连接 ChatGPT Plan" : "需要重新授权"}
            </p>
          )}
          <p className="text-muted-foreground">
            {connected ? (
              <>
                题目讲解和 AI 推荐使用你的 ChatGPT 套餐额度。
                <ManageUsage />
              </>
            ) : (
              <>
                登录后可以请 ChatGPT 讲解题目，也可以在设置中开启 AI
                推荐。这些功能会使用你的 ChatGPT 套餐额度。
                {onboarding && "跳过也能正常刷题。"}
              </>
            )}
          </p>
          {!native && !status.local && (!connected || id !== status.active) && (
            <details className="w-full text-muted-foreground">
              <summary className="cursor-pointer text-foreground">
                连接服务器上的 ChatGPT Plan 前，先设置授权回调
              </summary>
              <p className="mt-2">
                在打开浏览器的电脑上运行以下命令，替换用户名和服务器地址，再点击下方登录按钮。
              </p>
              <code className="my-2 block break-all rounded-md bg-muted p-2">
                ssh -N -L 1455:127.0.0.1:1455 用户名@服务器地址
              </code>
              <p>
                授权完成后即可关闭终端。之后用手机或电脑登录网站，均可直接使用已连接的账号。
              </p>
            </details>
          )}
          {status.authorizing ? (
            <div className="flex flex-wrap items-center gap-2">
              <LoaderCircle className="animate-spin" size={16} />
              <span role="status">请在浏览器完成授权，随后返回这里。</span>
              {loginUrl && (
                <a
                  className="underline"
                  href={loginUrl}
                  target={native ? "_self" : "_blank"}
                  rel="noreferrer"
                >
                  重新打开
                </a>
              )}
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void act({ action: "cancel" })}
              >
                取消登录
              </Button>
            </div>
          ) : (
            <div className="flex w-full flex-wrap items-center gap-2">
              {status.accounts.length > 0 && (
                <select
                  aria-label="ChatGPT 账号"
                  value={id}
                  disabled={busy}
                  onChange={(e) => setSelected(e.currentTarget.value)}
                  className="h-10 max-w-full rounded-lg border bg-background px-3"
                >
                  {status.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                  <option value="">添加其他账号</option>
                </select>
              )}
              {(!connected || status.active !== id) && (
                <Button
                  type="button"
                  className={
                    onboarding
                      ? "h-11 w-full rounded-full"
                      : "h-10 rounded-full"
                  }
                  disabled={busy}
                  onClick={() =>
                    void act({ action: "login", account: id || undefined })
                  }
                >
                  {busy ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <img
                      width="21"
                      height="21"
                      src="/chatgpt-logo-white.svg"
                      alt=""
                    />
                  )}
                  Continue with ChatGPT
                </Button>
              )}
              {account && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void act({ action: "logout" })}
                >
                  退出 ChatGPT 登录
                </Button>
              )}
            </div>
          )}
          {connected && account && id === account.id && !status.authorizing && (
            <ChatGPTModelPicker
              key={account.id}
              account={account.id}
              disabled={busy}
              onSavingChange={setModelSaving}
            />
          )}
        </>
      )}
      {(error || status.error) && (
        <p role="alert" className="text-destructive">
          {error || status.error} {!cli && <ManageUsage />}
        </p>
      )}
      {status.welcome && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) void act({ action: "acknowledge" });
          }}
        >
          <DialogContent>
            <DialogTitle>已连接 ChatGPT Plan</DialogTitle>
            <DialogDescription>
              使用题目讲解和 AI 推荐时，将消耗你的 ChatGPT 套餐额度。你可以在
              ChatGPT 设置中
              <ManageUsage />。
            </DialogDescription>
            <Button
              disabled={busy}
              onClick={() => void act({ action: "acknowledge" })}
            >
              知道了
            </Button>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
