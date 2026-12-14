import { createContext, useContext, useEffect, useState } from "react";
import { CalendarDays, ChevronRight } from "lucide-react";
import type { StudyPlan } from "../../shared/types";
import { navigate } from "../api";
import { beijingDate, daysUntilExam } from "../lib/study-date";

export const StudyPlanContext = createContext<{
  plan?: StudyPlan;
  error: string;
  retry: () => void;
  save: (plan: StudyPlan) => Promise<void>;
} | null>(null);

export function useToday() {
  const [today, setToday] = useState(() => beijingDate());
  useEffect(() => {
    const refresh = () => setToday(beijingDate());
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return today;
}

export function ExamCountdown({
  plan,
  today,
}: {
  plan: StudyPlan;
  today: string;
}) {
  const days = daysUntilExam(plan.examDate, today);
  if (days === null) return null;
  return (
    <span
      className="exam-countdown"
      data-date={plan.examDate}
      title={plan.examDate}
    >
      {days > 0 ? (
        <>
          <span>距考试</span> <strong>{days}</strong> 天
        </>
      ) : days === 0 ? (
        "今天考试"
      ) : (
        "考试已结束"
      )}
    </span>
  );
}

export function StudyDate({ mobileHome = false }: { mobileHome?: boolean }) {
  const plan = useContext(StudyPlanContext)?.plan;
  const today = useToday();
  if (mobileHome) {
    if (!plan?.examDate) return null;
    return (
      <button className="home-exam-date" onClick={() => navigate("settings")}>
        <CalendarDays size={16} />
        <ExamCountdown plan={plan} today={today} />
        <time>{plan.examDate}</time>
        <ChevronRight size={15} />
      </button>
    );
  }
  return (
    <div className="study-date">
      <span className="date-label">
        {new Date(today).toLocaleDateString("zh-CN", {
          timeZone: "Asia/Shanghai",
          month: "long",
          day: "numeric",
          weekday: "long",
        })}
      </span>
      {plan && <ExamCountdown plan={plan} today={today} />}
    </div>
  );
}
