import { useLayoutEffect } from "react";

const viewportClass = "pwa-viewport";
const viewportProperties = [
  "--app-viewport-height",
  "--app-viewport-top",
  "--app-viewport-bottom",
] as const;

/** Keep the installed touch app's shell within the visible, unzoomed viewport. */
export function useStandaloneViewport() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const standalone = window.matchMedia("(display-mode: standalone)");
    const touch = window.matchMedia("(any-pointer: coarse)");
    const narrow = window.matchMedia("(max-width: 760px)");
    const viewport = window.visualViewport;
    const previousClass = root.classList.contains(viewportClass);
    const previousStyles = viewportProperties.map((property) => ({
      property,
      value: root.style.getPropertyValue(property),
      priority: root.style.getPropertyPriority(property),
    }));
    let active = false;
    let frame: number | null = null;

    const restoreStyles = () => {
      for (const { property, value, priority } of previousStyles) {
        if (value) root.style.setProperty(property, value, priority);
        else root.style.removeProperty(property);
      }
    };
    const updateGeometry = () => {
      if (!active) return;
      // Pinch zoom changes the visual viewport too. Leave its native pan/zoom
      // behavior alone instead of continually shrinking and moving the shell.
      if (viewport && viewport.scale !== 1) return;
      const height = Math.max(0, viewport?.height ?? window.innerHeight);
      const top = Math.max(0, viewport?.offsetTop ?? 0);
      const bottom = Math.max(0, window.innerHeight - top - height);
      const values = [height, top, bottom];
      viewportProperties.forEach((property, index) => {
        const value = `${values[index]}px`;
        if (root.style.getPropertyValue(property) !== value)
          root.style.setProperty(property, value);
      });
    };
    const scheduleGeometry = () => {
      if (!active || frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        updateGeometry();
      });
    };
    const setMode = () => {
      const installedWindow =
        standalone.matches ||
        !!(navigator as Navigator & { standalone?: boolean }).standalone;
      const nextActive = installedWindow && (touch.matches || narrow.matches);
      if (nextActive === active) {
        scheduleGeometry();
        return;
      }
      const content = document.querySelector<HTMLElement>(".main-content");
      const scrollTop = active ? (content?.scrollTop ?? 0) : window.scrollY;
      active = nextActive;
      root.classList.toggle(viewportClass, active);
      if (active) {
        updateGeometry();
        if (window.scrollY !== 0)
          window.scrollTo({ top: 0, behavior: "instant" });
        if (content && scrollTop !== 0)
          content.scrollTo({ top: scrollTop, behavior: "instant" });
      } else {
        restoreStyles();
        if (scrollTop !== 0)
          window.scrollTo({ top: scrollTop, behavior: "instant" });
      }
    };

    setMode();
    standalone.addEventListener("change", setMode);
    touch.addEventListener("change", setMode);
    narrow.addEventListener("change", setMode);
    window.addEventListener("resize", setMode);
    viewport?.addEventListener("resize", scheduleGeometry);
    viewport?.addEventListener("scroll", scheduleGeometry);
    return () => {
      standalone.removeEventListener("change", setMode);
      touch.removeEventListener("change", setMode);
      narrow.removeEventListener("change", setMode);
      window.removeEventListener("resize", setMode);
      viewport?.removeEventListener("resize", scheduleGeometry);
      viewport?.removeEventListener("scroll", scheduleGeometry);
      if (frame !== null) window.cancelAnimationFrame(frame);
      const scrollTop = active
        ? (document.querySelector<HTMLElement>(".main-content")?.scrollTop ?? 0)
        : window.scrollY;
      root.classList.toggle(viewportClass, previousClass);
      restoreStyles();
      if (active && !previousClass && scrollTop !== 0)
        window.scrollTo({ top: scrollTop, behavior: "instant" });
    };
  }, []);
}
