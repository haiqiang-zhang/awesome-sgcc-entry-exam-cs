import {
  createContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  CalendarDays,
  Check,
  ChevronRight,
  Ellipsis,
  Pencil,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import type { Route } from "../api";
import { StudyDate } from "./StudyDate";
import { Button } from "@/components/ui/button";
import { MobileNavigationEditor } from "./MobileNavigationEditor";
import {
  mobileNavStorageKey,
  readMobileNavLayout,
  saveMobileNavLayout,
  type MobileNavLayout,
} from "./mobile-navigation-layout";

// Practice has its own dock. Mount the same menu trigger there when it is visible.
export const MobileMenuSlot = createContext<
  ((node: HTMLSpanElement | null) => void) | null
>(null);

export interface NavigationItem {
  id: Route;
  label: string;
  icon: LucideIcon;
  tabLabel?: string;
}

export function MobileNavigation({
  items,
  active,
  go,
  open,
  setOpen,
  dock,
  recommendation,
}: {
  items: NavigationItem[];
  active: Route;
  go: (route: Route) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  dock: HTMLSpanElement | null;
  recommendation: ReactNode;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [layout, setLayout] = useState(() => readMobileNavLayout(items));
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === mobileNavStorageKey || event.key === null) {
        setLayout(readMobileNavLayout(items));
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [items]);
  const byId = new Map(items.map((item) => [String(item.id), item]));
  const tabs = layout.bottom.map((id) => byId.get(id)!);
  const extraItems = layout.more.map((id) => byId.get(id)!);
  const inMore = !tabs.some((item) => item.id === active);
  const trigger = (
    <SheetTrigger asChild>
      <button
        ref={triggerRef}
        type="button"
        className={dock ? "dock-more" : open || inMore ? "active" : undefined}
      >
        <Ellipsis size={20} aria-hidden="true" />
        <span className={dock ? "sr-only" : undefined}>更多</span>
      </button>
    </SheetTrigger>
  );
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {dock ? (
        createPortal(trigger, dock)
      ) : (
        <nav className="mobile-bottom-nav" aria-label="移动导航">
          {tabs.map((item) => (
            <button
              type="button"
              key={item.id}
              className={active === item.id ? "active" : undefined}
              aria-current={active === item.id ? "page" : undefined}
              onClick={() => go(item.id)}
            >
              <item.icon size={20} aria-hidden="true" />
              <span>{item.tabLabel ?? item.label}</span>
            </button>
          ))}
          {trigger}
        </nav>
      )}
      <SheetContent
        side="bottom"
        className="mobile-more-sheet"
        showCloseButton={false}
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!document.querySelector('[role="dialog"][data-state="open"]'))
            triggerRef.current?.focus({ preventScroll: true });
        }}
      >
        <MoreMenuPanel
          items={items}
          menuItems={dock ? [...tabs, ...extraItems] : extraItems}
          active={active}
          go={go}
          layout={layout}
          onSave={(next) => {
            setLayout(next);
            return saveMobileNavLayout(next);
          }}
          recommendation={recommendation}
        />
      </SheetContent>
    </Sheet>
  );
}

function MoreMenuPanel({
  items,
  menuItems,
  active,
  go,
  layout,
  onSave,
  recommendation,
}: {
  items: NavigationItem[];
  menuItems: NavigationItem[];
  active: Route;
  go: (route: Route) => void;
  layout: MobileNavLayout;
  onSave: (next: MobileNavLayout) => boolean;
  recommendation: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [storageNotice, setStorageNotice] = useState(false);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (!editing && restoreFocus.current) {
      restoreFocus.current = false;
      editTrigger.current?.focus({ preventScroll: true });
    }
  }, [editing]);
  const finish = () => {
    restoreFocus.current = true;
    setEditing(false);
  };
  if (editing)
    return (
      <MobileNavigationEditor
        items={items}
        layout={layout}
        onCancel={finish}
        onSave={(next) => {
          setStorageNotice(!onSave(next));
          finish();
        }}
      />
    );
  return (
    <>
      <div className="mobile-more-heading">
        <img
          src="/grid-logo.svg"
          className="app-grid-logo"
          width={28}
          height={28}
          alt=""
        />
        <span className="brand-name">
          <strong>SGCC Entry Exam</strong>
          <small>学习平台</small>
        </span>
        <SheetTitle className="sr-only">更多</SheetTitle>
        <Button
          ref={editTrigger}
          variant="ghost"
          size="sm"
          className="mobile-menu-edit"
          aria-label="编辑菜单"
          onClick={() => setEditing(true)}
        >
          <Pencil size={15} />
          编辑
        </Button>
        <SheetClose className="mobile-more-close" aria-label="关闭菜单">
          <X size={19} />
        </SheetClose>
      </div>
      <div className="mobile-more-body">
        {storageNotice && (
          <p className="nav-editor-note" role="status">
            本次已应用，当前设备无法保存菜单。
          </p>
        )}
        <nav aria-label="更多导航">
          {menuItems.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-current={active === item.id ? "page" : undefined}
              onClick={() => go(item.id)}
            >
              <item.icon size={19} aria-hidden="true" />
              <span>{item.label}</span>
              {active === item.id ? (
                <Check size={16} aria-hidden="true" />
              ) : (
                <ChevronRight size={15} aria-hidden="true" />
              )}
            </button>
          ))}
        </nav>
        <div className="mobile-more-recommendation">{recommendation}</div>
        <div className="mobile-more-date">
          <CalendarDays size={15} aria-hidden="true" />
          <StudyDate />
        </div>
      </div>
    </>
  );
}
