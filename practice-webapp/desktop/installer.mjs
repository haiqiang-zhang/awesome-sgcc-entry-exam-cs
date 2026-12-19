import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const bundle = "SGCC Practice Desktop.app";

// The old process owns the database and the single-instance lock. Replace the
// bundle only after it exits. Pass every path as an argument, never shell text.
export const replaceMac = `
set -eu
pid=$1
app=$2
stage=$3
old="$stage/previous.app"
new="$stage/next.app"
for i in {1..300}; do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 0.1
done
if kill -0 "$pid" 2>/dev/null; then exit 1; fi
/bin/mv "$app" "$old" || exit 1
if /bin/mv "$new" "$app" && /usr/bin/open "$app"; then
  /bin/rm -rf "$old"
else
  if [ -d "$app" ]; then /bin/mv "$app" "$new"; fi
  /bin/mv "$old" "$app"
  /usr/bin/open "$app"
  /bin/rm -rf "$new"
fi
/bin/rmdir "$stage"
`;

export function desktopTarget(platform, arch) {
  if (platform === "win32" && arch === "x64") return "Windows-x64.exe";
  if (platform === "darwin" && (arch === "x64" || arch === "arm64"))
    return "macOS-" + arch + ".dmg";
  throw new Error("Unsupported release target");
}

async function stageMac(file, version, stage) {
  const mount = await mkdtemp(join(tmpdir(), "sgcc-image-"));
  try {
    await run("/usr/bin/hdiutil", [
      "attach",
      "-readonly",
      "-nobrowse",
      "-noautoopen",
      "-mountpoint",
      mount,
      file,
    ]);
    try {
      const next = join(stage, "next.app");
      await run("/usr/bin/ditto", [join(mount, bundle), next]);
      await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", next]);
      for (const [name, expected] of [
        ["CFBundleIdentifier", "io.github.haiqiangzhang.sgccpractice"],
        ["CFBundleShortVersionString", version],
      ]) {
        const { stdout } = await run("/usr/bin/plutil", [
          "-extract",
          name,
          "raw",
          "-o",
          "-",
          join(next, "Contents/Info.plist"),
        ]);
        if (stdout.trim() !== expected)
          throw new Error("Unexpected bundle metadata");
      }
    } finally {
      await run("/usr/bin/hdiutil", ["detach", mount]);
    }
  } finally {
    // Never recurse into a mounted disk image.
    await rmdir(mount).catch(() => {});
  }
}

export async function installDesktop(
  file,
  version,
  { app, shell, dialog, window, platform = process.platform },
) {
  if (!app.isPackaged || !window || window.isDestroyed())
    throw new Error("No active application");
  const { response } = await dialog.showMessageBox(window, {
    type: "question",
    message: "安装 SGCC 刷题 " + version + "？",
    detail: "应用将退出。请先保存正在编辑的内容。学习记录会保留在本机。",
    buttons: ["取消", "退出并安装"],
    defaultId: 1,
    cancelId: 0,
  });
  if (response !== 1) return;
  const openInstaller = async () => {
    const error = await shell.openPath(file);
    if (error) throw new Error(error);
  };
  if (platform === "win32") {
    // Let the NSIS wizard handle UAC and the existing installation scope.
    await openInstaller();
  } else if (platform === "darwin") {
    const current = resolve(dirname(process.execPath), "../..");
    if (!current.endsWith(".app")) throw new Error("Unexpected app path");
    const readOnly =
      current.startsWith("/Volumes/") || current.includes("/AppTranslocation/");
    const stage = readOnly
      ? null
      : await mkdtemp(join(dirname(current), ".sgcc-update-")).catch(
          () => null,
        );
    if (!stage) {
      await openInstaller();
      return "当前位置不可写，已打开安装包。请退出应用，将新版拖入「应用程序」并选择替换。";
    }
    try {
      await stageMac(file, version, stage);
      const helper = spawn(
        "/bin/bash",
        ["-c", replaceMac, "sgcc-update", String(process.pid), current, stage],
        {
          detached: true,
          stdio: "ignore",
          cwd: "/",
        },
      );
      await once(helper, "spawn");
      helper.unref();
    } catch (error) {
      await rm(stage, { recursive: true, force: true });
      throw error;
    }
  } else {
    throw new Error("Unsupported platform");
  }
  app.quit();
}
