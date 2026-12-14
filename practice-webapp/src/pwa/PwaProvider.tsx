/// <reference types="vite-plugin-pwa/react" />
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { canReadOffline } from "../site-session";
import { Button } from "@/components/ui/button";
import { CircleAlert, Download, RefreshCw, Smartphone } from "lucide-react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { pageAssetsChanged, waitForWorker } from "./check-update";
import "./update-notice.css";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
const Context = createContext({
  offline: false,
  installed: false,
  canInstall: false,
  install: async () => {},
  checkingForUpdate: false,
  updateMessage: "",
  checkForUpdate: async (_manual?: boolean) => {},
  updateReady: false,
  applying: false,
  applyError: "",
  applyUpdate: async () => {},
  deferUpdate: () => {},
});
export const usePwa = () => useContext(Context);

export function PwaProvider({ children }: { children: ReactNode }) {
  const [offline, setOffline] = useState(!navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt>();
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [checkingForUpdate, setCheckingForUpdate] = useState(false);
  const [updateMessage, setUpdateMessage] = useState("");
  const checking = useRef<Promise<ServiceWorkerRegistration> | null>(null);
  const initialController = useRef(navigator.serviceWorker?.controller);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [deferred, setDeferred] = useState(false);
  const reloadRequested = useRef(false);
  const finishUpdate = useCallback(() => {
    if (!reloadRequested.current) return;
    reloadRequested.current = false;
    window.location.reload();
  }, []);
  const [installed, setInstalled] = useState(
    matchMedia("(display-mode: standalone)").matches ||
      !!(navigator as Navigator & { standalone?: boolean }).standalone,
  );
  const {
    needRefresh: [needRefresh, setNeedRefresh],
  } = useRegisterSW({
    onRegisteredSW: (_url, value) => setRegistration(value),
    onNeedReload: finishUpdate,
  });
  const latestRegistration = useCallback(() => {
    if (checking.current) return checking.current;
    setCheckingForUpdate(true);
    checking.current = (async () => {
      const current =
        registration ?? (await navigator.serviceWorker?.getRegistration());
      if (!current) throw new Error("更新服务尚未就绪，请重新打开应用后再试。");
      // A downloaded release may have been superseded while the app was open.
      await current.update();
      if (current.installing)
        await waitForWorker(current.installing, "installed");
      return current;
    })().finally(() => {
      checking.current = null;
      setCheckingForUpdate(false);
    });
    return checking.current;
  }, [registration]);

  const hasNewController = useCallback(
    () =>
      Boolean(
        initialController.current &&
        navigator.serviceWorker?.controller &&
        initialController.current !== navigator.serviceWorker.controller,
      ),
    [],
  );

  const checkForUpdate = useCallback(
    async (manual = false) => {
      if (!navigator.onLine) {
        if (manual) setUpdateMessage("当前离线，联网后再检查更新。");
        return;
      }
      if (!manual && document.visibilityState !== "visible") return;
      if (manual) setUpdateMessage("");
      try {
        const current = await latestRegistration();
        const ready =
          !!current.waiting ||
          hasNewController() ||
          (manual && (await pageAssetsChanged()));
        if (ready) {
          setNeedRefresh(true);
          if (manual) setDeferred(false);
        }
        if (manual) setUpdateMessage(ready ? "" : "当前已是最新版本。");
      } catch (error) {
        if (manual)
          setUpdateMessage(
            error instanceof TypeError
              ? "暂时无法检查更新，请确认网络连接后重试。"
              : (error as Error).message,
          );
      }
    },
    [hasNewController, latestRegistration, setNeedRefresh],
  );

  const applyUpdate = async () => {
    setApplying(true);
    setApplyError("");
    try {
      const current = navigator.onLine
        ? await latestRegistration()
        : registration;
      if (!current) throw new Error("更新服务尚未就绪，请稍后再试。");
      reloadRequested.current = true;
      const waiting = current.waiting;
      if (waiting) {
        waiting.postMessage({ type: "SKIP_WAITING" });
        await waitForWorker(waiting, "activated");
      }
      // Another window may already have activated this release.
      finishUpdate();
    } catch (error) {
      reloadRequested.current = false;
      setApplyError(
        error instanceof TypeError
          ? "更新失败，请确认网络连接后重试。"
          : (error as Error).message,
      );
    } finally {
      setApplying(false);
    }
  };
  useEffect(() => {
    if (!registration) return;
    const check = () => void checkForUpdate();
    const showWaiting = () => {
      if (registration.waiting) setNeedRefresh(true);
    };
    const workers = new Set<ServiceWorker>();
    const watchInstall = () => {
      const worker = registration.installing;
      if (worker && !workers.has(worker)) {
        workers.add(worker);
        setDeferred(false);
        worker.addEventListener("statechange", showWaiting);
      }
      showWaiting();
    };
    registration.addEventListener("updatefound", watchInstall);
    watchInstall();
    check();
    const interval = window.setInterval(check, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    return () => {
      window.clearInterval(interval);
      registration.removeEventListener("updatefound", watchInstall);
      for (const worker of workers)
        worker.removeEventListener("statechange", showWaiting);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
    };
  }, [registration, checkForUpdate, setNeedRefresh]);
  useEffect(() => {
    const changed = () => {
      if (reloadRequested.current) finishUpdate();
      else if (hasNewController()) setNeedRefresh(true);
    };
    navigator.serviceWorker?.addEventListener("controllerchange", changed);
    changed();
    return () =>
      navigator.serviceWorker?.removeEventListener("controllerchange", changed);
  }, [finishUpdate, hasNewController, setNeedRefresh]);
  useEffect(() => {
    const online = () => setOffline(false);
    const disconnected = () => setOffline(true);
    const prompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPrompt);
    };
    const installed = () => {
      setInstalled(true);
      setInstallPrompt(undefined);
    };
    window.addEventListener("online", online);
    window.addEventListener("offline", disconnected);
    window.addEventListener("beforeinstallprompt", prompt);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", disconnected);
      window.removeEventListener("beforeinstallprompt", prompt);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  const install = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(undefined);
  };
  return (
    <Context.Provider
      value={{
        offline,
        installed,
        canInstall: !!installPrompt,
        install,
        checkingForUpdate,
        updateMessage,
        checkForUpdate,
        updateReady: needRefresh && !deferred,
        applying,
        applyError,
        applyUpdate,
        deferUpdate: () => {
          setDeferred(true);
          setApplyError("");
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function PwaUpdateNotice({ hint }: { hint?: string }) {
  const { updateReady, applying, applyError, applyUpdate, deferUpdate } =
    usePwa();
  if (!updateReady) return null;
  const Icon = applyError ? CircleAlert : RefreshCw;
  return createPortal(
    <section
      className="pwa-update-notice"
      aria-label="应用更新"
      data-error={!!applyError}
    >
      <div className="pwa-update-icon"><Icon size={17} aria-hidden="true" /></div>
      <div className="pwa-update-copy" role="status">
        <strong>{applyError ? "更新未完成" : "新版本已就绪"}</strong>
        {(applyError || hint) && <small>{applyError || hint}</small>}
      </div>
      <div className="pwa-update-actions">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={applying}
          onClick={deferUpdate}
        >
          稍后
        </Button>
        <Button
          type="button"
          size="sm"
          className="pwa-update-apply"
          disabled={applying}
          onClick={applyUpdate}
        >
          {applying ? "正在更新…" : "刷新更新"}
        </Button>
      </div>
    </section>,
    document.body,
  );
}

export function PwaInstall() {
  const {
    installed,
    canInstall,
    install,
    checkingForUpdate,
    updateMessage,
    checkForUpdate,
  } = usePwa();
  return (
    <div className="pwa-install">
      <div className="pwa-install-icon">
        <Smartphone size={25} />
      </div>
      <div>
        <h3>{installed ? "已安装" : "安装到主屏幕"}</h3>
        {installed ? (
          <p>每 5 分钟检查更新，新版需确认刷新。</p>
        ) : !canInstall ? (
          <p>
            iOS：Safari 分享 → 添加到主屏幕。其他设备：浏览器菜单 → 安装应用。
          </p>
        ) : null}
        {!window.isSecureContext && <p>安装需 HTTPS；本机可用 localhost。</p>}
        <small>
          {canReadOffline()
            ? "可离线查看缓存的题目，保存记录需要联网。"
            : "查看题目和保存记录需要联网登录。"}
        </small>
        <div>
          <Button
            variant="ghost"
            disabled={checkingForUpdate}
            onClick={() => void checkForUpdate(true)}
          >
            <RefreshCw size={16} />
            {checkingForUpdate ? "正在检查…" : "检查更新"}
          </Button>
          {updateMessage && <p role="status">{updateMessage}</p>}
        </div>
      </div>
      {canInstall && !installed && (
        <Button onClick={install}>
          <Download size={16} />
          安装应用
        </Button>
      )}
    </div>
  );
}
