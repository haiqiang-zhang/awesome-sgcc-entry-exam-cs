export interface MobileNavLayout {
  bottom: string[];
  more: string[];
}

type Destination = { id: string; tabLabel?: string };
type Group = keyof MobileNavLayout;
export const mobileNavLimit = 4;
export const mobileNavStorageKey = "sgcc.mobile-navigation.v1";

export function createMobileNavLayout(
  items: readonly Destination[],
): MobileNavLayout {
  const bottom = items
    .filter((item) => item.tabLabel)
    .slice(0, mobileNavLimit)
    .map((item) => item.id);
  return {
    bottom,
    more: items.map((item) => item.id).filter((id) => !bottom.includes(id)),
  };
}

export function readMobileNavLayout(
  items: readonly Destination[],
  storage?: Pick<Storage, "getItem">,
): MobileNavLayout {
  try {
    const raw = (storage ?? window.localStorage).getItem(mobileNavStorageKey);
    const saved = raw && JSON.parse(raw);
    if (
      saved?.version === 1 &&
      Array.isArray(saved.bottom) &&
      Array.isArray(saved.more)
    ) {
      // Consume each available destination once. New routes go into More without
      // taking a slot from a user's existing tabs.
      const remaining = new Set(items.map((item) => item.id));
      const take = (id: unknown): id is string =>
        typeof id === "string" && remaining.delete(id);
      const pinned: string[] = saved.bottom.filter(take);
      const more: string[] = saved.more.filter(take);
      if (pinned.length || more.length) {
        return {
          bottom: pinned.slice(0, mobileNavLimit),
          more: [...pinned.slice(mobileNavLimit), ...more, ...remaining],
        };
      }
    }
  } catch {
    // The PWA may have blocked storage or an incomplete preference.
  }
  return createMobileNavLayout(items);
}

export function saveMobileNavLayout(
  layout: MobileNavLayout,
  storage?: Pick<Storage, "setItem">,
): boolean {
  try {
    (storage ?? window.localStorage).setItem(
      mobileNavStorageKey,
      JSON.stringify({ version: 1, ...layout }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Index is the final position within the destination group. */
export function moveMobileNavItem(
  layout: MobileNavLayout,
  id: string,
  to: Group,
  index?: number,
): MobileNavLayout {
  const from = layout.bottom.includes(id) ? "bottom" : "more";
  const currentIndex = layout[from].indexOf(id);
  if (
    currentIndex === -1 ||
    (from === "more" &&
      to === "bottom" &&
      layout.bottom.length >= mobileNavLimit)
  ) {
    return layout;
  }

  const next = { bottom: [...layout.bottom], more: [...layout.more] };
  next[from].splice(currentIndex, 1);
  const position =
    index === undefined
      ? next[to].length
      : Math.max(0, Math.min(index, next[to].length));
  next[to].splice(position, 0, id);
  return next;
}

export function replaceMobileNavItem(
  layout: MobileNavLayout,
  incomingId: string,
  outgoingId: string,
): MobileNavLayout {
  const intoBottom = layout.bottom.indexOf(outgoingId);
  const intoMore = layout.more.indexOf(incomingId);
  if (intoBottom === -1 || intoMore === -1) return layout;
  const next = { bottom: [...layout.bottom], more: [...layout.more] };
  next.bottom[intoBottom] = incomingId;
  next.more[intoMore] = outgoingId;
  return next;
}
