import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Save } from "lucide-react";
import type { StudyPlan } from "../../shared/types";
import { api, useResource } from "../api";
import { LaunchScreen } from "../pwa/LaunchScreen";
import { usePwa } from "../pwa/PwaProvider";
import { AssistantSetup } from "./AssistantSetup";
import { ErrorState, Panel } from "./Common";
import { ExamCountdown, StudyPlanContext, useToday } from "./StudyDate";
import { Button } from "./ui/button";
import "./StudySetup.css";

export function StudySetup({ children }: { children: ReactNode }) {
  const { offline } = usePwa();
  const { data, loading, error, reload } = useResource(api.studyPlan, [], {
    domains: ["settings"],
  });
  const [saved, setSaved] = useState<StudyPlan>();
  // The save response can arrive before the settings cache refreshes.
  useEffect(() => setSaved(undefined), [data]);
  const plan = saved ?? data;
  const save = async (next: StudyPlan) =>
    setSaved(await api.saveStudyPlan(next));

  // A failed preferences request must not lock readers out of cached questions.
  if (!offline && !plan && loading) return <LaunchScreen />;
  return (
    <StudyPlanContext.Provider value={{ plan, save, error, retry: reload }}>
      {!offline && plan && !plan.onboardingComplete ? (
        <FirstRun initial={plan} />
      ) : (
        children
      )}
    </StudyPlanContext.Provider>
  );
}

function ExamDateField({
  draft,
  update,
  today,
  busy,
  required,
}: {
  draft: StudyPlan;
  update: (draft: StudyPlan) => void;
  today: string;
  busy: boolean;
  required?: boolean;
}) {
  return (
    <div className="exam-field">
      <label>
        考试日期
        <input
          type="date"
          required={required}
          disabled={busy}
          min={today}
          max="9999-12-31"
          value={draft.examDate}
          onChange={(event) =>
            update({ ...draft, examDate: event.target.value })
          }
        />
        {!draft.examDate && (
          <span className="exam-placeholder" aria-hidden="true">
            选择日期
          </span>
        )}
      </label>
    </div>
  );
}

function FirstRun({ initial }: { initial: StudyPlan }) {
  const { save } = useContext(StudyPlanContext)!;
  const today = useToday();
  const [draft, setDraft] = useState(initial);
  const [assistant, setAssistant] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [assistant]);

  async function advance(next: StudyPlan) {
    setBusy(true);
    setError("");
    try {
      // Save before the optional sign-in leaves the app.
      if (assistant || next.examDate || initial.examDate)
        await save({ ...next, onboardingComplete: assistant });
      setDraft(next);
      setAssistant(true);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="study-setup">
      <div className="study-setup-sheet">
        <div className="study-setup-art">
          <div className="study-brand">
            <img width="34" height="34" src="/grid-logo.svg" alt="" />
            SGCC 刷题
          </div>
          <div className="study-setup-count" aria-live="polite">
            {draft.examDate ? (
              <ExamCountdown plan={draft} today={today} />
            ) : (
              <>
                国家电网<span>计算机类招聘考试</span>
              </>
            )}
          </div>
        </div>
        <section className="study-setup-content" aria-labelledby="setup-title">
          <div
            className="study-setup-steps"
            aria-label={assistant ? "第二步，共两步" : "第一步，共两步"}
          >
            <span />
            <span className={assistant ? "is-current" : ""} />
            {assistant ? "2" : "1"} / 2
          </div>
          <h1 id="setup-title" tabIndex={-1} ref={title}>
            {assistant
              ? import.meta.env.MODE === "native"
                ? "连接 ChatGPT"
                : "连接学习助手"
              : "设置考试日期"}
          </h1>
          {assistant ? (
            <>
              <AssistantSetup
                onboarding
                onConnectedChange={setConnected}
                onBusyChange={setAuthBusy}
              />
              <div className="study-setup-actions">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy || authBusy}
                  onClick={() => {
                    setAssistant(false);
                    setError("");
                  }}
                >
                  <ArrowLeft />
                  上一步
                </Button>
                <Button
                  type="button"
                  variant={connected ? "default" : "outline"}
                  data-testid="skip-assistant"
                  onClick={() => void advance(draft)}
                  disabled={busy || authBusy}
                >
                  {busy ? "保存中…" : connected ? "开始练习" : "跳过，开始练习"}
                  <ArrowRight />
                </Button>
              </div>
            </>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void advance(draft);
              }}
            >
              <p>选择日期后，首页会显示考试倒计时。</p>
              <ExamDateField
                draft={draft}
                today={today}
                update={setDraft}
                busy={busy}
                required
              />
              <div className="study-setup-actions">
                <Button
                  variant="ghost"
                  type="button"
                  data-testid="defer-exam"
                  onClick={() => void advance({ ...draft, examDate: "" })}
                  disabled={busy}
                >
                  稍后设置
                </Button>
                <Button
                  className="study-next"
                  type="submit"
                  data-testid="save-exam"
                  disabled={!draft.examDate || busy}
                >
                  下一步 <ArrowRight />
                </Button>
              </div>
            </form>
          )}
          {error && (
            <p className="exam-form-error" role="alert">
              {error}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

export function ExamSettings() {
  const { plan, retry, error, save } = useContext(StudyPlanContext)!;
  const [draft, setDraft] = useState<StudyPlan>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const today = useToday();
  const current = draft ?? plan;

  const update = (next: StudyPlan) => {
    setDraft(next);
    setFailure("");
    setMessage("");
  };
  async function submit(next: StudyPlan) {
    setBusy(true);
    setFailure("");
    try {
      await save({ ...next, onboardingComplete: true });
      setDraft(undefined);
      setMessage(next.examDate ? "考试日期已保存" : "倒计时已关闭");
    } catch (reason) {
      setFailure((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="考试日期"
      subtitle="按北京时间计算"
      action={current && <ExamCountdown plan={current} today={today} />}
    >
      {current ? (
        <form
          className="exam-settings"
          data-pending-edit={busy || current.examDate !== plan?.examDate || undefined}
          onSubmit={(event) => {
            event.preventDefault();
            void submit(current);
          }}
        >
          <ExamDateField
            draft={current}
            update={update}
            busy={busy}
            today={today}
          />
          <div className="exam-settings-actions">
            <Button type="submit" disabled={!draft || busy}>
              <Save />
              {busy ? "正在保存…" : "保存考试日期"}
            </Button>
            {current.examDate && (
              <Button
                variant="ghost"
                type="button"
                disabled={busy}
                onClick={() => update({ ...current, examDate: "" })}
              >
                清空
              </Button>
            )}
            {message && (
              <span role="status">
                <Check size={16} />
                {message}
              </span>
            )}
          </div>
          {failure && (
            <p className="exam-form-error" role="alert">
              {failure}
            </p>
          )}
        </form>
      ) : (
        <ErrorState message={error || "暂时无法加载考试日期。"} retry={retry} />
      )}
    </Panel>
  );
}
