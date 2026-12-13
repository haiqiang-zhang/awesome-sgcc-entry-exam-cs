import { app, BrowserWindow, dialog, Menu, session, shell } from "electron";
import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { startLocalServer } from "./local-server.mjs";

const smoke = process.argv.includes("--sgcc-smoke");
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
const dataDir = join(app.getPath("userData"), "study");
const resources = app.isPackaged ? process.resourcesPath : import.meta.dirname;

function accepts(url) {
  try {
    return new URL(url).origin === local.origin;
  } catch {
    return false;
  }
}

function openLink(url) {
  try {
    const parsed = new URL(url);
    if (
      ["https:", "http:"].includes(parsed.protocol) &&
      !["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)
    ) {
      void shell.openExternal(parsed.href).catch(console.error);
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
    show: false,
    backgroundColor: "#f1f5ef",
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
    if (!accepts(event.url)) {
      event.preventDefault();
      openLink(event.url);
    }
  });
  win.webContents.on("will-frame-navigate", (event) => {
    if (!event.isMainFrame && !accepts(event.url)) event.preventDefault();
  });
  win.webContents.on("will-redirect", (event) => {
    if (!accepts(event.url)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (accepts(url)) void win.loadURL(url).catch(console.error);
    else openLink(url);
    return { action: "deny" };
  });
  await win.loadURL(local.origin);
  return win;
}

async function boot() {
  const root = join(import.meta.dirname, "site");
  const editableContentDir = join(dataDir, "content");
  await mkdir(join(editableContentDir, "questions"), { recursive: true });
  const { createApp } = await import(
    pathToFileURL(join(root, "server.mjs")).href
  );
  service = createApp({
    root,
    dataDir,
    editableContentDir,
    overlayContent: true,
  });
  service.repo.catalog();
  // Stable origin preserves WebApp preferences stored in localStorage.
  local = await startLocalServer(service.app, smoke ? 0 : 4319);
  profile = session.fromPartition("persist:sgcc-desktop");
  profile.setPermissionCheckHandler(() => false);
  profile.setPermissionRequestHandler((_contents, _permission, done) =>
    done(false),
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
  app.on("second-instance", () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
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
