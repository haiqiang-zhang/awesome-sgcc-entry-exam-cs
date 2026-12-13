import { useEffect, useState } from "react";

const examDate = import.meta.env.VITE_EXAM_DATE;
const examTime = Date.parse(`${examDate}T00:00:00+08:00`);
const dayMs = 24 * 60 * 60 * 1000;

export function StudyDate() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  // Count calendar days in Shanghai; the exam day itself is day zero.
  const days = Math.ceil((examTime - now.getTime()) / dayMs);

  return (
    <div className="study-date">
      <span className="date-label">
        {now.toLocaleDateString("zh-CN", {
          timeZone: "Asia/Shanghai",
          month: "long",
          day: "numeric",
          weekday: "long",
        })}
      </span>
      {Number.isFinite(days) && (
        <span className="exam-countdown" title={examDate}>
          {days > 0 ? (
            <>
              距考试 <strong>{days}</strong> 天
            </>
          ) : days === 0 ? (
            "今天考试"
          ) : (
            "考试已结束"
          )}
        </span>
      )}
    </div>
  );
}
