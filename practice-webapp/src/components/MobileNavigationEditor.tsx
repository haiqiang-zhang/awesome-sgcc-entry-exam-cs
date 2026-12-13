import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SheetTitle } from "@/components/ui/sheet";
import type { NavigationItem } from "./MobileNavigation";
import {
  createMobileNavLayout,
  mobileNavLimit,
  moveMobileNavItem,
  replaceMobileNavItem,
  type MobileNavLayout,
} from "./mobile-navigation-layout";
import "./MobileNavigationEditor.css";

export function MobileNavigationEditor({
  items,
  layout,
  onCancel,
  onSave,
}: {
  items: NavigationItem[];
  layout: MobileNavLayout;
  onCancel: () => void;
  onSave: (next: MobileNavLayout) => void;
}) {
  const [draft, setDraft] = useState(layout);
  const [replacement, setReplacement] = useState<NavigationItem | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const swapTitle = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const focusItem = useRef<string | null>(null);
  const byId = new Map(items.map((item) => [String(item.id), item]));
  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    if (replacement) {
      swapTitle.current?.focus();
    } else if (focusItem.current) {
      const row = list.current?.querySelector<HTMLElement>(
        `[data-nav-item="${CSS.escape(focusItem.current)}"]`,
      );
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "nearest" });
      focusItem.current = null;
    }
  }, [draft, replacement]);

  function move(id: string, group: keyof MobileNavLayout, index?: number) {
    focusItem.current = id;
    setDraft(moveMobileNavItem(draft, id, group, index));
  }
  return (
    <>
      <header className="nav-editor-header">
        <SheetTitle ref={title} tabIndex={-1}>
          编辑菜单
        </SheetTitle>
        <Button variant="ghost" onClick={onCancel}>
          取消
        </Button>
      </header>
      <div className="mobile-more-body nav-editor-body" ref={list}>
        {replacement ? (
          <section role="group" aria-label="选择替换项">
            <h3 ref={swapTitle} tabIndex={-1}>
              将「{replacement.label}」放到底栏
            </h3>
            <p className="nav-editor-note">
              底栏已满，选择要与它交换位置的菜单。
            </p>
            <ul className="nav-editor-list">
              {draft.bottom.map((id) => {
                const item = byId.get(id)!;
                return (
                  <li key={id}>
                    <button
                      className="nav-editor-replacement"
                      onClick={() => {
                        focusItem.current = replacement.id;
                        setDraft(
                          replaceMobileNavItem(draft, replacement.id, id),
                        );
                        setReplacement(null);
                      }}
                    >
                      <item.icon size={18} aria-hidden="true" />
                      <span>{item.label}</span>
                      <ArrowLeftRight size={16} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          (["bottom", "more"] as const).map((group) => {
            const bottom = group === "bottom";
            const label = bottom ? "底部导航" : "更多菜单";
            return (
              <section key={group} role="group" aria-label={label}>
                <div className="nav-editor-section-title">
                  <h3>{label}</h3>
                  {bottom && (
                    <span>
                      {draft.bottom.length} / {mobileNavLimit}
                    </span>
                  )}
                </div>
                {draft[group].length === 0 ? (
                  <p className="nav-editor-note">底栏仅显示「更多」。</p>
                ) : (
                  <ul className="nav-editor-list">
                    {draft[group].map((id, index) => {
                      const item = byId.get(id)!;
                      return (
                        <li
                          className="nav-editor-row"
                          key={id}
                          data-nav-item={id}
                          tabIndex={-1}
                          aria-label={item.label}
                        >
                          <item.icon size={17} aria-hidden="true" />
                          <span className="nav-editor-label">{item.label}</span>
                          <button
                            type="button"
                            disabled={index === 0}
                            aria-label={`上移${item.label}`}
                            onClick={() => move(id, group, index - 1)}
                          >
                            <ArrowUp />
                          </button>
                          <button
                            type="button"
                            disabled={index === draft[group].length - 1}
                            aria-label={`下移${item.label}`}
                            onClick={() => move(id, group, index + 1)}
                          >
                            <ArrowDown />
                          </button>
                          <button
                            type="button"
                            className="nav-editor-transfer"
                            aria-label={
                              bottom
                                ? `将${item.label}移到更多`
                                : `将${item.label}放到底栏`
                            }
                            onClick={() => {
                              if (
                                !bottom &&
                                draft.bottom.length >= mobileNavLimit
                              ) {
                                setReplacement(item);
                              } else {
                                move(id, bottom ? "more" : "bottom");
                              }
                            }}
                          >
                            {bottom ? <Minus /> : <Plus />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })
        )}
      </div>
      <footer className="nav-editor-footer">
        {replacement ? (
          <Button
            variant="outline"
            onClick={() => {
              focusItem.current = replacement.id;
              setReplacement(null);
            }}
          >
            返回编辑
          </Button>
        ) : (
          <>
            <Button
              variant="ghost"
              onClick={() => setDraft(createMobileNavLayout(items))}
            >
              <RotateCcw />
              恢复默认
            </Button>
            <Button onClick={() => onSave(draft)}>保存</Button>
          </>
        )}
      </footer>
    </>
  );
}
