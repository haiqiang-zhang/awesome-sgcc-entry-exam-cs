// China Standard Time has a fixed offset. Compare local dates, independent
// of the user's device time zone and the time of the scheduled exam.
const day = 86_400_000;

export function beijingDate(now = Date.now()) {
  return new Date(now + 8 * 3_600_000).toISOString().slice(0, 10);
}

export function daysUntilExam(examDate: string, today = beijingDate()) {
  if (!examDate) return null;
  return (Date.parse(examDate) - Date.parse(today)) / day;
}
