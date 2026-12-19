const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

export function getWeekdayIndex(dateStr: string): number {
  if (!dateStr || dateStr.length < 10) return -1;
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return -1;
  return new Date(y, m - 1, d).getDay();
}

export function getWeekdayLabel(dateStr: string): string {
  const idx = getWeekdayIndex(dateStr);
  return idx >= 0 ? WEEKDAYS[idx] : '';
}

// 날짜 옆에 붙이는 요일 표기: 토 = 파랑, 일 = 빨강, 평일 = 회색
export function WeekdayTag({ date, className = '' }: { date: string; className?: string }) {
  const idx = getWeekdayIndex(date);
  if (idx < 0) return null;
  const color = idx === 0 ? 'text-rose-600' : idx === 6 ? 'text-blue-600' : 'text-gray-800';
  return (
    <span className={`font-bold ${color} ${className}`}>({WEEKDAYS[idx]})</span>
  );
}
