export function waitForWorker(
  worker: ServiceWorker,
  target: "installed" | "activated",
) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: string) => {
      clearTimeout(timeout);
      worker.removeEventListener("statechange", check);
      if (error) reject(new Error(error));
      else resolve();
    };
    const check = () => {
      if (worker.state === "redundant") finish("更新已中断，请再检查一次。");
      else if (
        worker.state === target ||
        worker.state === "activated" ||
        (target === "installed" && worker.state === "activating")
      )
        finish();
    };
    const timeout = window.setTimeout(
      () => finish("更新仍在进行，请稍后重试。"),
      30_000,
    );
    worker.addEventListener("statechange", check);
    check();
  });
}

// A tab can have an old document even when the current worker is up to date.
// The non-precache query requests the deployed HTML instead of the offline shell.
export async function pageAssetsChanged() {
  const response = await fetch("/index.html?sgcc-update-check=1", {
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new Error("无法确认线上版本，请检查网络连接。");
  const html = new DOMParser().parseFromString(
    await response.text(),
    "text/html",
  );
  const selector = 'script[type="module"][src]';
  const entry = html.querySelector(selector)?.getAttribute("src");
  if (!entry) throw new Error("未能读取线上版本，请稍后重试。");
  if (document.querySelector(selector)?.getAttribute("src") !== entry)
    return true;
  const styles = 'link[rel="stylesheet"][href]';
  const loaded = new Set(
    Array.from(document.querySelectorAll(styles), (link) =>
      link.getAttribute("href"),
    ),
  );
  return Array.from(html.querySelectorAll(styles)).some(
    (link) => !loaded.has(link.getAttribute("href")),
  );
}
