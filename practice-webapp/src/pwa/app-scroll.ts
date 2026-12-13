/** Route and question navigation share the PWA's content scroll container. */
export function scrollAppToTop(options: { behavior?: ScrollBehavior } = {}) {
  const target = { top: 0, behavior: options.behavior ?? "instant" } as const;
  const content = document.documentElement.classList.contains("pwa-viewport")
    ? document.querySelector<HTMLElement>(".main-content")
    : null;
  if (content) content.scrollTo(target);
  else window.scrollTo(target);
}
