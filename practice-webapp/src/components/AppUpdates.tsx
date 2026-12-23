import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDownToLine, Check, RefreshCw, X } from "lucide-react";
import type { UpdateAction, UpdateState } from "../../shared/app-update";
import { ApiError, navigate, request, type Route } from "../api";
import { Button } from "./ui/button";
import { Progress } from "./ui/progress";
import { Switch } from "./ui/switch";
import { Panel } from "./Common";
import "./AppUpdates.css";

const preference = "sgcc.updates.auto";
const megabytes = (value: number) => (value / 1048576).toFixed(1) + " MB";
const platform = {
  "Android.apk": "Android",
  "Windows-x64.exe": "Windows",
  "macOS-x64.dmg": "macOS (Intel)",
  "macOS-arm64.dmg": "macOS (Apple 芯片)",
};

export function AppUpdates({ route }: { route: Route }) {
  const [automatic, setAutomatic] = useState(() => {
    try {
      return localStorage.getItem(preference) !== "off";
    } catch {
      return true;
    }
  });
  const [state, setState] = useState<UpdateState>();
  const [unsupported, setUnsupported] = useState(false);
  const [warning, setWarning] = useState("");
  const [dismissed, setDismissed] = useState<string>();
  const sequence = useRef(0);
  const query = useCallback(async (action?: UpdateAction, version?: string) => {
    const id = ++sequence.current;
    try {
      const next = await request<UpdateState>(
        "/app-update",
        action
          ? {
              method: "POST",
              body: JSON.stringify({ action, version }),
            }
          : {},
      );
      if (id === sequence.current) {
        setState(next);
        setWarning("");
      }
    } catch (error) {
      if (id !== sequence.current) return;
      if (error instanceof ApiError && error.status === 404)
        setUnsupported(true);
      else setWarning("无法连接本机更新服务，请重试。");
    }
  }, []);

  useEffect(() => {
    if (unsupported) return;
    const refresh = () => {
      if (!document.hidden) void query(automatic ? "auto" : undefined);
    };
    refresh();
    // The native process enforces the six-hour interval even across reloads.
    const timer = automatic ? setInterval(refresh, 15 * 60 * 1000) : undefined;
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [query, automatic, unsupported]);

  const busy =
    state?.phase === "checking" ||
    state?.phase === "downloading" ||
    state?.phase === "installing";
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => void query(), warning ? 3000 : 450);
    return () => clearTimeout(timer);
  }, [busy, state, query, warning]);

  const retryAt = state?.retryAt;
  const waiting = !!retryAt && retryAt > Date.now();
  useEffect(() => {
    if (!waiting || !retryAt) return;
    const timer = setTimeout(
      () => {
        void query(automatic && !document.hidden ? "auto" : undefined);
      },
      Math.min(retryAt - Date.now() + 100, 2_147_483_647),
    );
    return () => clearTimeout(timer);
  }, [automatic, query, retryAt, waiting]);

  if (unsupported) return null;
  const version = state?.version;
  const ready = state?.phase === "ready";
  const downloading = state?.phase === "downloading";
  const checking = state?.phase === "checking";
  const installing = state?.phase === "installing";
  const label = ready ? "版本 " + version + " 已下载" : "发现新版本 " + version;
  if (route !== "settings") {
    if (route !== "overview" || !version || version === dismissed || busy)
      return null;
    return (
      <div className="app-update-notice" role="status">
        <ArrowDownToLine size={18} aria-hidden />
        <span>{label}</span>
        <Button size="sm" variant="ghost" onClick={() => navigate("settings")}>
          查看更新
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="稍后提醒"
          onClick={() => setDismissed(version)}
        >
          <X />
        </Button>
      </div>
    );
  }
  const latest = !!state?.checkedAt && !version && !state.error;
  const date =
    state?.checkedAt &&
    new Date(state.checkedAt).toLocaleString("zh-CN", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  const message = checking
    ? "正在检查更新…"
    : downloading
      ? "正在下载 " + version
      : installing
        ? "正在准备安装…"
        : version
          ? label
          : latest
            ? "已是最新版本"
            : "检查新版本";
  const error = warning || (retryAt ? undefined : state?.error);
  return (
    <div className="settings-workspace">
      <Panel title="应用更新" className="app-update">
        <div className="app-update-row">
          <div className="app-update-copy">
            <strong aria-live="polite">{message}</strong>
            {state && (
              <p>
                {platform[state.target]} 版 v{state.current}
                {!version && date ? "，上次检查于 " + date : ""}
              </p>
            )}
          </div>
          <div className="app-update-buttons">
            {downloading ? (
              <Button variant="outline" onClick={() => void query("cancel")}>
                取消下载
              </Button>
            ) : (
              <>
                <Button
                  variant="outline"
                  disabled={busy || waiting}
                  onClick={() => void query("check")}
                >
                  <RefreshCw className={checking ? "animate-spin" : ""} />
                  检查更新
                </Button>
                {version &&
                  !checking &&
                  (ready && state.target === "Android.apk" ? (
                    <Button asChild>
                      <a href={"/native/install/" + version}>安装更新</a>
                    </Button>
                  ) : (
                    <Button
                      disabled={busy || (waiting && !ready)}
                      onClick={() =>
                        void query(ready ? "install" : "download", version)
                      }
                    >
                      {ready || installing ? (
                        <>
                          <Check />
                          退出并安装
                        </>
                      ) : (
                        <>
                          <ArrowDownToLine />
                          下载更新
                          {state?.size
                            ? " (" + megabytes(state.size) + ")"
                            : ""}
                        </>
                      )}
                    </Button>
                  ))}
              </>
            )}
          </div>
        </div>
        {downloading && !!state.size && (
          <div className="app-update-download">
            <Progress
              value={Math.floor((state.received * 100) / state.size)}
              aria-label="更新下载进度"
            />
            <p>
              {megabytes(state.received)} / {megabytes(state.size)}
            </p>
          </div>
        )}
        {error && (
          <p className="app-update-error" role="alert">
            {error}
          </p>
        )}
        {retryAt && !warning && (
          <p role="status">
            {waiting
              ? `GitHub 暂时限制了请求，${new Date(retryAt).toLocaleString(
                  "zh-CN",
                  {
                    month: "numeric",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                    hour12: false,
                  },
                )} 后可重试。`
              : "现在可以重新检查更新。"}
          </p>
        )}
        {state?.notice && <p role="status">{state.notice}</p>}
        {ready && state.target === "Android.apk" && (
          <p>首次安装更新时，请按系统提示允许本应用安装新版。</p>
        )}
        <div className="app-update-row app-update-auto">
          <label htmlFor="auto-update">
            自动检查更新
            <small>每 6 小时检查一次，仅提醒。</small>
          </label>
          <Switch
            id="auto-update"
            checked={automatic}
            onCheckedChange={(on) => {
              setAutomatic(on);
              try {
                localStorage.setItem(preference, on ? "on" : "off");
              } catch {
                /* Still respect the setting for this session. */
              }
            }}
          />
        </div>
      </Panel>
    </div>
  );
}
