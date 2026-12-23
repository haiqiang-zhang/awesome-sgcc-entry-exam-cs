import { app, BrowserWindow, dialog, Menu, session, shell } from "electron";
import { mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { desktopTarget, installDesktop } from "./installer.mjs";
import { startLocalServer } from "./local-server.mjs";
import { linkedQuestionId } from "../shared/question-link.ts";

const smoke = process.argv.includes("--sgcc-smoke");
const macWindow = process.platform === "darwin";
const smokePath = process.env.SGCC_DESKTOP_SMOKE_DATA;
app.setName("SGCC Practice Desktop");
if (smoke) {
  // A bare --sgcc-smoke must never write test data into the normal profile.
  const restart = process.env.SGCC_DESKTOP_SMOKE_RESTART === "1";
  if (
    !smokePath ||
    !isAbsolute(smokePath) ||
    !basename(smokePath).startsWith("sgcc-smoke-") ||
    existsSync(join(smokePath, "study", "study.sqlite")) !== restart
  ) {
    console.error("Use the smoke runner with an isolated temporary profile.");
    process.exit(1);
  }
  app.setPath("userData", smokePath);
}
app.setAppUserModelId("io.github.haiqiangzhang.sgccpractice");

let service;
let local;
let mainWindow;
let profile;
let phase = "running";
// Windows supplies the URL on the command line. On macOS it can arrive
// before app.ready, while the bank is loading, or after the last window closes.
const fromArgs = (args) => args.map(linkedQuestionId).find(Boolean);
let pendingQuestion = fromArgs(process.argv);
const dataDir = join(app.getPath("userData"), "study");
const resources = app.isPackaged ? process.resourcesPath : import.meta.dirname;
const root = join(import.meta.dirname, "site");

// Draw the loading screen before importing the server or indexing the bank.
// It needs no local server, injected scripts, or access to file: URLs.
async function loadingPage() {
  const [styles, logo, scene] = await Promise.all([
    readFile(join(root, "dist", "launch.css"), "utf8"),
    readFile(join(root, "dist", "grid-logo.svg"), "base64"),
    readFile(join(root, "dist", "icons", "launch-scene.svg"), "base64"),
  ]);
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
    <title>SGCC 刷题</title><style>${styles}
      ${macWindow ? ".launch-screen { -webkit-app-region: drag; user-select: none; }" : ""}
    </style>
    <div class="launch-screen" role="status">
      <img class="launch-screen__scene" alt="" width="252" height="190" src="data:image/svg+xml;base64,${scene}">
      <strong><img alt="" width="32" height="32" src="data:image/svg+xml;base64,${logo}">SGCC 刷题</strong>
      <div class="launch-screen__dots" aria-hidden="true"><i></i><i></i><i></i></div>
      <span>正在加载本地题库…</span>
    </div></html>`;
  return "data:text/html;charset=utf-8," + encodeURIComponent(html);
}

function accepts(url) {
  try {
    return new URL(url).origin === local?.origin;
  } catch {
    return false;
  }
}

function initialUrl() {
  const id = pendingQuestion;
  pendingQuestion = undefined;
  return id ? local.origin + "/#/practice?id=" + id : local.origin;
}

function dispatchQuestion() {
  const contents = mainWindow?.webContents;
  if (!pendingQuestion || !contents || !accepts(contents.getURL())) return;
  const id = pendingQuestion;
  pendingQuestion = undefined;
  // Pass only the validated ID to the existing page so it can protect edits.
  void contents
    .executeJavaScript(`window.openSgccQuestion(${JSON.stringify(id)})`)
    .catch(() => {
      if (!contents.isDestroyed())
        dialog.showErrorBox("无法打开题目", "请稍后重新点击题目链接。");
    });
}

function activate(id) {
  if (phase !== "running") return;
  if (id) pendingQuestion = id;
  if (!mainWindow) {
    if (local) void makeWindow().catch(fail);
    return;
  }
  if (!smoke) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  if (!mainWindow.webContents.isLoadingMainFrame()) dispatchQuestion();
}

function openLink(url) {
  const id = linkedQuestionId(url);
  if (id) return activate(id);
  try {
    const parsed = new URL(url);
    if (
      ["https:", "http:"].includes(parsed.protocol) &&
      !["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)
    ) {
      void shell.openExternal(parsed.href).catch(() => {
        dialog.showErrorBox("无法打开浏览器", "请检查默认浏览器设置后重试。");
      });
    }
  } catch {
    /* Ignore malformed and unsupported links. */
  }
}

async function makeWindow() {
  if (mainWindow) return;
  const win = new BrowserWindow({
    title: "SGCC 刷题桌面版",
    width: 1240,
    height: 850,
    minWidth: 800,
    minHeight: 600,
    // Keep AppKit's controls and expose their bounds through titlebar-area-*.
    ...(macWindow && {
      titleBarStyle: "hidden",
      titleBarOverlay: true,
      trafficLightPosition: { x: 16, y: 21 },
    }),
    show: false,
    backgroundColor: "#ffffff",
    icon: join(resources, "icon.png"),
    webPreferences: {
      session: profile,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
    },
  });
  mainWindow = win;
  win.on("closed", () => {
    mainWindow = undefined;
  });
  if (!smoke) win.once("ready-to-show", () => win.show());
  win.webContents.on("will-navigate", (event) => {
    if (accepts(event.url)) return;
    event.preventDefault();
    openLink(event.url);
  });
  win.webContents.on("will-frame-navigate", (event) => {
    if (!event.isMainFrame && !accepts(event.url)) event.preventDefault();
  });
  win.webContents.on("will-redirect", (event) => {
    if (accepts(event.url)) return;
    event.preventDefault();
    if (
      event.isMainFrame &&
      event.url.startsWith("https://auth.openai.com/api/accounts/authorize?")
    )
      openLink(event.url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (accepts(url)) void win.loadURL(url).catch(console.error);
    else openLink(url);
    return { action: "deny" };
  });
  win.webContents.on("did-finish-load", dispatchQuestion);
  await win.loadURL(local ? initialUrl() : await loadingPage());
  return win;
}

async function boot() {
  profile = session.fromPartition("persist:sgcc-desktop");
  const canCopy = (contents, permission, url) =>
    permission === "clipboard-sanitized-write" &&
    contents === mainWindow?.webContents &&
    accepts(url);
  profile.setPermissionCheckHandler(canCopy);
  profile.setPermissionRequestHandler((contents, permission, done, details) =>
    done(canCopy(contents, permission, details.requestingUrl)),
  );
  profile.webRequest.onBeforeRequest((details, done) => {
    // Keep lesson content offline; external links open in the default browser.
    const allowed = accepts(details.url) || /^(?:data|blob):/.test(details.url);
    done({ cancel: !allowed });
  });
  profile.webRequest.onBeforeSendHeaders(
    { urls: ["http://127.0.0.1/*"] },
    ({ url, requestHeaders }, done) =>
      done({
        requestHeaders: accepts(url)
          ? { ...requestHeaders, ...local.requestHeaders }
          : requestHeaders,
      }),
  );
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "文件",
        submenu: [
          {
            label: "打开学习数据目录",
            click: () => void shell.openPath(dataDir),
          },
          { type: "separator" },
          { role: "quit", label: "退出" },
        ],
      },
      {
        label: "编辑",
        submenu: [
          { role: "undo", label: "撤销" },
          { role: "redo", label: "重做" },
          { type: "separator" },
          { role: "cut", label: "剪切" },
          { role: "copy", label: "复制" },
          { role: "paste", label: "粘贴" },
          { role: "selectAll", label: "全选" },
        ],
      },
      {
        label: "显示",
        submenu: [
          { role: "resetZoom", label: "恢复比例" },
          { role: "zoomIn", label: "放大" },
          { role: "zoomOut", label: "缩小" },
          { role: "togglefullscreen", label: "全屏" },
        ],
      },
    ]),
  );
  const win = await makeWindow();
  const editableContentDir = join(dataDir, "content");
  await mkdir(join(editableContentDir, "questions"), { recursive: true });
  const { createApp } = await import(
    pathToFileURL(join(root, "server.mjs")).href
  );
  if (phase !== "running") return;
  service = createApp({
    root,
    dataDir,
    editableContentDir,
    overlayContent: true,
    nativePlatform: "desktop",
    updates: app.isPackaged ? {
      target: desktopTarget(process.platform, process.arch),
      directory: join(app.getPath("userData"), "updates"),
      install: (file, version) => installDesktop(file, version, {
        app, shell, dialog, window: mainWindow,
      }),
    } : undefined,
    codexExecutable: "",
  });
  service.repo.catalog();
  // Stable origin preserves WebApp preferences stored in localStorage.
  local = await startLocalServer(service.app, smoke ? 0 : 4319);
  if (win.isDestroyed()) return;
  await win.loadURL(initialUrl());
  win.webContents.navigationHistory.clear(); // Never go back to the splash.
  if (smoke) {
    const blocked = await fetch(local.origin + "/api/health");
    const restart = process.env.SGCC_DESKTOP_SMOKE_RESTART === "1";
    const result = await win.webContents.executeJavaScript(`(async () => {
      const request = async (path, options) => {
        const response = await fetch(path, options);
        if (!response.ok) throw new Error(path + " returned " + response.status);
        return response.json();
      };
      const health = await request("/api/health");
      await request("/api/catalog");
      const waitFor = async (selector) => {
        const until = Date.now() + 30000;
        while (Date.now() < until) {
          const element = document.querySelector(selector);
          if (element && !element.disabled) return element;
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        throw new Error("Missing " + selector);
      };
      if (!${restart}) {
        const date = await waitFor('input[type="date"]');
        // Trigger the change through the controlled React input.
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setValue.call(date, "2099-12-31");
        date.dispatchEvent(new Event("input", { bubbles: true }));
        (await waitFor('[data-testid="save-exam"]')).click();
        (await waitFor('[data-testid="skip-assistant"]')).click();
      }
      await waitFor('.app-shell .exam-countdown[data-date="2099-12-31"]');
      await waitFor('.practice-layout [data-question-id="q-000001"]');
      if (document.documentElement.classList.contains("mac-desktop") !== ${macWindow})
        throw new Error("Incorrect desktop title bar");
      if (${macWindow}) {
        const header = await waitFor(".app-header");
        const toggle = await waitFor(".window-navigation .sidebar-brand-trigger");
        const back = await waitFor(".practice-back");
        const x = toggle.getBoundingClientRect().left;
        if (x < 80 || getComputedStyle(header).webkitAppRegion !== "drag" ||
            [toggle, back].some(button => getComputedStyle(button).webkitAppRegion !== "no-drag"))
          throw new Error("Window controls overlap or toolbar actions are not clickable");
        toggle.click();
        await waitFor('.app-shell[data-sidebar-collapsed="true"]');
        if (toggle.getBoundingClientRect().left !== x)
          throw new Error("Sidebar toggle moved when collapsed");
        toggle.click();
        await waitFor('.app-shell[data-sidebar-collapsed="false"]');
      }
      const listed = await request("/api/questions?pageSize=1");
      const id = encodeURIComponent((listed.items ?? listed.questions)[0].id);
      const path = "/api/questions/" + id;
      if (!${restart}) await request(path + "/state", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ favorite: true, note: "desktop smoke" }),
      });
      const details = await request(path);
      return { health, details, node: typeof window.require };
    })()`);
    if (
      blocked.status !== 403 ||
      !result.health.questions ||
      result.node !== "undefined" ||
      result.details.state?.favorite !== true ||
      result.details.state?.note !== "desktop smoke"
    )
      throw new Error("Desktop smoke failed");
    const link = "sgcc-practice://question/q-000003";
    if (process.platform === "darwin")
      app.emit("open-url", { preventDefault() {} }, link);
    else app.emit("second-instance", {}, ["app", "--", link]);
    await win.webContents.executeJavaScript(`(async () => {
      const until = Date.now() + 15000;
      while (!document.querySelector('.practice-layout [data-question-id="q-000003"]')) {
        if (Date.now() >= until) throw new Error("Warm question link failed");
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    })()`);
    console.log("DESKTOP_QUESTION_LINKS_OK cold and warm");
    console.log(
      "DESKTOP_SMOKE_OK",
      result.health.questions,
      restart ? "reopened" : "first run",
    );
    app.quit();
  }
}

function fail(error) {
  console.error(error);
  if (smoke) return app.exit(1);
  const detail =
    error?.code === "EADDRINUSE"
      ? "本机 4319 端口已被其他程序占用。关闭占用程序后再启动，学习数据未被覆盖。"
      : String(error?.message ?? error);
  dialog.showErrorBox("刷题应用未能启动", detail);
  app.quit();
}

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on("open-url", (event, url) => {
    event.preventDefault();
    const id = linkedQuestionId(url);
    if (id) activate(id);
  });
  app.on("second-instance", (_event, args) => activate(fromArgs(args)));
  app.on("activate", () => {
    if (!smoke && local && phase === "running") void makeWindow().catch(fail);
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("before-quit", (event) => {
    if (phase === "closed") return;
    event.preventDefault();
    if (phase !== "running") return;
    phase = "stopping";
    void (async () => {
      try {
        await local?.close();
      } finally {
        try {
          service?.close();
        } finally {
          phase = "closed";
          app.quit();
        }
      }
    })().catch(console.error);
  });
  app.whenReady().then(boot).catch(fail);
}
