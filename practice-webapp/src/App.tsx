import { canReadOffline } from "./site-session";
import {
  MobileMenuSlot,
  MobileNavigation,
  type NavigationItem,
} from "./components/MobileNavigation";
import { SETTINGS_LABEL } from "./navigation-labels";
import { practiceViewKey } from "./questions/browse-navigation";
import { Suspense, useEffect, useState, type CSSProperties } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  BookMarked,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardList,
  LayoutDashboard,
  Settings as SettingsIcon,
  Star,
} from "lucide-react";
import { api, navigate, type Route, useResource, useRoute } from "./api";
import { ErrorState, Loading } from "./components/Common";
import { PageBoundary } from "./components/PageBoundary";
import { PageHeaderSlot } from "./components/PageHeaderContent";
import { usePracticeRecommendations } from "./components/PracticeRecommendations";
import { StudyDate } from "./components/StudyDate";
import { AppUpdates } from "./components/AppUpdates";
import { StudySetup } from "./components/StudySetup";
import "./components/Sidebar.css";
import { LaunchScreen } from "./pwa/LaunchScreen";
import { PwaUpdateNotice, usePwa } from "./pwa/PwaProvider";
import { useStandaloneViewport } from "./pwa/useStandaloneViewport";
import { scrollAppToTop } from "./pwa/app-scroll";
import {
  Overview,
  Simulation,
  Analytics,
  Collections,
  Library,
  WrongQuestions,
  Practice,
  Settings,
} from "./pages/lazy";

const navigationGroups: {
  title: string;
  items: NavigationItem[];
}[] = [
  {
    title: "学习",
    items: [
      {
        id: "overview",
        label: "学习总览",
        tabLabel: "总览",
        icon: LayoutDashboard,
      },
      { id: "library", label: "全部题库", tabLabel: "题库", icon: BookOpen },
      {
        id: "exams",
        label: "模拟考试",
        tabLabel: "模拟考试",
        icon: ClipboardList,
      },
    ],
  },
  {
    title: "个人记录",
    items: [
      { id: "wrong", label: "我的错题", tabLabel: "错题", icon: BookMarked },
      { id: "favorites", label: "收藏和笔记", icon: Star },
      { id: "analytics", label: "统计分析", icon: ChartNoAxesCombined },
    ],
  },
];
const navigation = navigationGroups.flatMap((group) => group.items);
const mobileDestinations: NavigationItem[] = [
  ...navigation,
  { id: "settings", label: SETTINGS_LABEL, icon: SettingsIcon },
];
const sidebarPreference = "sgcc.sidebar.collapsed";

export default function App() {
  return (
    <StudySetup>
      <StudyApp />
    </StudySetup>
  );
}

function StudyApp() {
  const location = useRoute();
  const examReader =
    location.route === "exams" && Boolean(location.params.get("run"));
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      return localStorage.getItem(sidebarPreference) !== "true";
    } catch {
      return true;
    }
  });
  function rememberSidebar(open: boolean) {
    setSidebarOpen(open);
    try {
      localStorage.setItem(sidebarPreference, String(!open));
    } catch {
      // The sidebar also works without persistent browser storage.
    }
  }
  return (
    <SidebarProvider
      open={sidebarOpen}
      keyboardShortcutEnabled={!examReader}
      onOpenChange={rememberSidebar}
      style={{ "--sidebar-width-icon": "4rem" } as CSSProperties}
    >
      <AppShell {...location} examReader={examReader} />
    </SidebarProvider>
  );
}

function AppShell({
  route,
  params,
  examReader,
}: ReturnType<typeof useRoute> & { examReader: boolean }) {
  useStandaloneViewport();
  const { offline } = usePwa();
  const { open, openMobile, setOpenMobile, isMobile } = useSidebar();
  const mini = !isMobile && !open;
  const sidebarAction = mini ? "展开侧栏" : "收起侧栏";
  useEffect(() => {
    setOpenMobile(false);
  }, [isMobile, route, examReader, setOpenMobile]);
  const [menuDock, setMenuDock] = useState<HTMLSpanElement | null>(null);
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);
  const [revision, setRevision] = useState(0);
  const [
    recommendationPreferencesRevision,
    setRecommendationPreferencesRevision,
  ] = useState(0);
  const catalog = useResource(api.catalog, [], { domains: ["content"] });
  const legacyId =
    route === "practice" && /^sgcc-/.test(params.get("id") ?? "")
      ? params.get("id")!
      : "";
  const legacyQuestion = useResource(
    async (signal) =>
      legacyId
        ? {
            requestedId: legacyId,
            question: await api.question(legacyId, signal),
          }
        : undefined,
    [legacyId],
  );
  const resolvedLegacy =
    legacyQuestion.data?.requestedId === legacyId
      ? legacyQuestion.data.question
      : undefined;
  useEffect(() => {
    const canonical = resolvedLegacy?.id;
    if (!legacyId || !canonical || canonical === legacyId) return;
    const next = new URLSearchParams(params);
    next.set("id", canonical);
    window.history.replaceState(null, "", `#/practice?${next}`);
    window.dispatchEvent(new Event("hashchange"));
  }, [legacyId, resolvedLegacy]);
  const changed = () => setRevision((value) => value + 1);
  const recommendations = usePracticeRecommendations(
    catalog.data,
    recommendationPreferencesRevision,
    revision,
    changed,
    () => setOpenMobile(false),
  );
  const accumulation = usePracticeRecommendations(
    catalog.data,
    recommendationPreferencesRevision,
    revision,
    changed,
    () => setOpenMobile(false),
    "accumulation",
  );
  if (catalog.loading && !catalog.data) return <LaunchScreen />;
  const active = route === "practice" ? "library" : route;
  const current =
    route === "practice"
      ? "题目练习"
      : navigation.find((item) => item.id === route)?.label || SETTINGS_LABEL;
  const go = (target: Route) => {
    navigate(target);
    setOpenMobile(false);
    scrollAppToTop();
  };
  const macWindow = document.documentElement.classList.contains("mac-desktop");
  const sidebarTrigger = (
    <SidebarTrigger
      className="sidebar-brand-trigger"
      aria-label={sidebarAction}
      title={sidebarAction}
      aria-controls="sidebar-navigation"
      aria-expanded={open}
    />
  );
  const header = !examReader && (
    <header className="app-header">
      {macWindow && !isMobile && (
        <div className="window-navigation">
          {sidebarTrigger}
          {!mini && (
            <button
              type="button"
              className="window-home"
              aria-label="SGCC 刷题，返回学习总览"
              onClick={() => go("overview")}
            >
              <img src="/grid-logo.svg" alt="" width={21} height={21} />
              SGCC 刷题
            </button>
          )}
        </div>
      )}
      <div className="page-toolbar">
        {route !== "practice" && (
          <h1 className="toolbar-title">{current}</h1>
        )}
        <div className="page-header-slot" ref={setHeaderSlot} />
        {route === "practice" && (
          <h1 className="toolbar-title practice-heading-fallback">
            {current}
          </h1>
        )}
      </div>
      {offline && (
        <div className="offline-banner" role="status">
          {canReadOffline()
            ? "已离线，可浏览已缓存的题目。提交、收藏和同步需要联网。"
            : "已离线，请恢复网络连接后继续学习。"}
        </div>
      )}
    </header>
  );
  return (
    <div
      className={`app-shell ${route === "practice" ? "is-practicing" : ""} ${examReader ? "is-examining" : ""}`}
      data-sidebar-collapsed={mini}
    >
      {macWindow && header}
      {!examReader && !isMobile && (
        <Sidebar collapsible="icon">
          {!macWindow && (
            <SidebarHeader className="sidebar-brand-row">
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    className="nav-brand"
                    size="lg"
                    tooltip="SGCC Entry Exam 学习平台"
                    aria-label="SGCC Entry Exam 学习平台"
                    onClick={() => go("overview")}
                  >
                    <img
                      className="app-grid-logo shrink-0"
                      src="/grid-logo.svg"
                      alt=""
                      width={28}
                      height={28}
                    />
                    <span className="brand-name">
                      <strong>SGCC Entry Exam</strong>
                      <small>学习平台</small>
                    </span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
              {sidebarTrigger}
            </SidebarHeader>
          )}
          <SidebarContent>
            <nav id="sidebar-navigation" aria-label="主导航">
              {navigationGroups.map((group) => (
                <SidebarGroup key={group.title} aria-label={group.title}>
                  <SidebarGroupLabel>{group.title}</SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {group.items.map((item) => (
                        <SidebarMenuItem key={item.id}>
                          <SidebarMenuButton
                            tooltip={item.label}
                            isActive={active === item.id}
                            aria-label={item.label}
                            aria-current={
                              active === item.id ? "page" : undefined
                            }
                            onClick={() => go(item.id)}
                          >
                            <item.icon aria-hidden="true" />
                            <span>{item.label}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      ))}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              ))}
            </nav>
            <SidebarGroup className="sidebar-recommendation">
              <Tooltip>
                <TooltipTrigger asChild>
                  <div>{recommendations.card}</div>
                </TooltipTrigger>
                {mini && (
                  <TooltipContent side="right">
                    {recommendations.cardLabel}
                  </TooltipContent>
                )}
              </Tooltip>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <Tooltip>
              <TooltipTrigger asChild>
                <div
                  className="sidebar-calendar"
                  tabIndex={mini ? 0 : undefined}
                  aria-label={mini ? "日期和考试倒计时" : undefined}
                >
                  <CalendarDays size={17} aria-hidden="true" />
                  {!mini && <StudyDate />}
                </div>
              </TooltipTrigger>
              {mini && (
                <TooltipContent side="right">
                  <StudyDate />
                </TooltipContent>
              )}
            </Tooltip>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={SETTINGS_LABEL}
                  isActive={active === "settings"}
                  aria-label={SETTINGS_LABEL}
                  aria-current={active === "settings" ? "page" : undefined}
                  onClick={() => go("settings")}
                >
                  <SettingsIcon aria-hidden="true" />
                  <span>{SETTINGS_LABEL}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
      )}
      <SidebarInset className="main-shell">
        {!macWindow && header}
        <PageHeaderSlot.Provider value={headerSlot}>
          <div className="main-content">
            {import.meta.env.MODE === "native" && <AppUpdates route={route} />}
            {((!examReader && route !== "settings") ||
              catalog.error ||
              !catalog.data) && (
              <PwaUpdateNotice
                hint={route === "practice" ? "可在答完本题后刷新" : undefined}
              />
            )}
            {isMobile && route === "overview" && <StudyDate mobileHome />}
            <PageBoundary route={route}>
              <Suspense fallback={<Loading />}>
                {catalog.error || !catalog.data ? (
                  <ErrorState message={catalog.error} retry={catalog.reload} />
                ) : route === "overview" ? (
                  <Overview
                    revision={revision}
                    catalog={catalog.data}
                    accumulation={accumulation.card}
                  />
                ) : route === "exams" ? (
                  <Simulation params={params} catalog={catalog.data} revision={revision} changed={changed} />
                ) : route === "analytics" ? (
                  <Analytics
                    revision={revision}
                    catalog={catalog.data}
                    changed={changed}
                    params={params}
                  />
                ) : route === "settings" ? (
                  <Settings
                    catalog={catalog.data}
                    changed={() =>
                      setRecommendationPreferencesRevision((value) => value + 1)
                    }
                  />
                ) : route === "practice" ? (
                  legacyId && legacyQuestion.error ? (
                    <ErrorState
                      message={legacyQuestion.error}
                      retry={legacyQuestion.reload}
                    />
                  ) : legacyId &&
                    (legacyQuestion.loading ||
                      resolvedLegacy?.id !== legacyId) ? (
                    <LaunchScreen />
                  ) : (
                    <MobileMenuSlot.Provider
                      value={isMobile ? setMenuDock : null}
                    >
                      <Practice
                        key={practiceViewKey(params)}
                        params={params}
                        catalog={catalog.data}
                        changed={changed}
                      />
                    </MobileMenuSlot.Provider>
                  )
                ) : route === "favorites" ? (
                  <Collections
                    catalog={catalog.data}
                    params={params}
                    revision={revision}
                    changed={changed}
                  />
                ) : route === "wrong" ? (
                  <WrongQuestions
                    key={`wrong-${params.toString()}`}
                    catalog={catalog.data}
                    params={params}
                    revision={revision}
                  />
                ) : route === "library" ? (
                  <Library
                    key={`${route}-${params.toString()}`}
                    kind={route as "library" | "wrong"}
                    catalog={catalog.data}
                    params={params}
                    revision={revision}
                  />
                ) : (
                  <Overview
                    revision={revision}
                    catalog={catalog.data}
                    accumulation={accumulation.card}
                  />
                )}
              </Suspense>
            </PageBoundary>
            <footer className="page-footer">
              <span>SGCC Entry Exam 学习平台</span>
              <span>{import.meta.env.MODE === "native" ? "学习记录保存在本机" : "学习记录保存在服务器"}</span>
            </footer>
          </div>
        </PageHeaderSlot.Provider>
      </SidebarInset>
      {recommendations.dialog}
      {accumulation.dialog}
      {isMobile && !examReader && (
        <MobileNavigation
          items={mobileDestinations}
          active={active}
          go={go}
          open={openMobile}
          setOpen={setOpenMobile}
          dock={route === "practice" ? menuDock : null}
          recommendation={recommendations.card}
        />
      )}
    </div>
  );
}
