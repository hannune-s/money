"use client";

import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { HQ_SALES_STORAGE_DATE, HqDailySaleLog } from '@/components/HqSalesSection';

export const HQ_WORKLOG_STORAGE_DATE = '1970-01-13';

export type WeatherType = '' | '맑음' | '흐림' | '비' | '추움·눈';
export type FootTrafficType = '' | '한산' | '보통' | '많음';

export interface HqWorkLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  weather: WeatherType;
  footTraffic: FootTrafficType;
  visitedCount: number; // 다녀간 손님 (명)
  buyerCount: number; // 구매한 손님 (명)
  tags: string[]; // 체크한 항목 태그
  memo: string; // 간단 메모
  createdAt: string;
}

interface HqWorkLogPayload {
  entries: HqWorkLogEntry[];
  customTags: string[];
}

const DEFAULT_TAGS = [
  '곰탕 끓임',
  '고기육수 끓임',
  '고객 체크',
  '거리 유동',
  '소분·포장',
  '일반 메모',
];

const WEATHER_OPTIONS: WeatherType[] = ['맑음', '흐림', '비', '추움·눈'];
const TRAFFIC_OPTIONS: FootTrafficType[] = ['한산', '보통', '많음'];

const cleanTagLabel = (raw: string) => {
  const stripped = (raw || '')
    .replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\s]+/u, '')
    .trim();
  if (stripped === '거리·유동 패턴') return '거리 유동';
  return stripped || raw;
};

const getTagStyle = (tag: string, active: boolean) => {
  const label = cleanTagLabel(tag);
  if (label === '곰탕 끓임') {
    return active
      ? 'bg-amber-500 text-white border-amber-500'
      : 'bg-amber-50/75 text-amber-800 border-amber-200/80 hover:bg-amber-100/70';
  }
  if (label === '고기육수 끓임') {
    return active
      ? 'bg-rose-500 text-white border-rose-500'
      : 'bg-rose-50/75 text-rose-800 border-rose-200/80 hover:bg-rose-100/70';
  }
  if (label === '고객 체크') {
    return active
      ? 'bg-emerald-600 text-white border-emerald-600'
      : 'bg-emerald-50/75 text-emerald-800 border-emerald-200/80 hover:bg-emerald-100/70';
  }
  if (label === '거리 유동') {
    return active
      ? 'bg-sky-600 text-white border-sky-600'
      : 'bg-sky-50/75 text-sky-800 border-sky-200/80 hover:bg-sky-100/70';
  }
  if (label === '소분·포장') {
    return active
      ? 'bg-violet-600 text-white border-violet-600'
      : 'bg-violet-50/75 text-violet-800 border-violet-200/80 hover:bg-violet-100/70';
  }
  return active
    ? 'bg-slate-700 text-white border-slate-700'
    : 'bg-slate-100/75 text-slate-700 border-slate-200/80 hover:bg-slate-200/60';
};

interface HqWorkLogSectionProps {
  onCountChange?: (count: number) => void;
}

export default function HqWorkLogSection({ onCountChange }: HqWorkLogSectionProps) {
  const getKstDate = () => {
    const now = new Date();
    const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    return kst.toISOString().split('T')[0];
  };

  const getDayOfWeek = (dateStr: string) => {
    if (!dateStr || dateStr.length < 10) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    const days = ['일', '월', '화', '수', '목', '금', '토'];
    return days[dt.getDay()] || '';
  };

  const diffDays = (fromDateStr: string, toDateStr: string) => {
    const [y1, m1, d1] = fromDateStr.split('-').map(Number);
    const [y2, m2, d2] = toDateStr.split('-').map(Number);
    const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
    const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
    return Math.round((t2 - t1) / (1000 * 60 * 60 * 24));
  };

  const formatNumber = (num: number) => Math.round(num || 0).toLocaleString('ko-KR');

  // 데이터 상태
  const [entries, setEntries] = useState<HqWorkLogEntry[]>([]);
  const [customTags, setCustomTags] = useState<string[]>([]);
  const [salesLogs, setSalesLogs] = useState<HqDailySaleLog[]>([]);
  const [calendarMonth, setCalendarMonth] = useState<string>(() => getKstDate().slice(0, 7));
  const [isCalendarOpen, setIsCalendarOpen] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // 입력 폼 상태
  const [logDate, setLogDate] = useState(getKstDate());
  const [weather, setWeather] = useState<WeatherType>('');
  const [footTraffic, setFootTraffic] = useState<FootTrafficType>('');
  const [visitedCount, setVisitedCount] = useState('');
  const [buyerCount, setBuyerCount] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [memo, setMemo] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  // 태그 직접 추가 상태
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');

  // 필터 / 검색 상태
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [filterTag, setFilterTag] = useState<string>('all');
  const [filterWeather, setFilterWeather] = useState<WeatherType>('');
  const [filterTraffic, setFilterTraffic] = useState<FootTrafficType>('');
  const [searchQuery, setSearchQuery] = useState('');

  // 리스트 접기/펼치기 + 페이지네이션 (한 페이지 5건)
  const PAGE_SIZE = 5;
  const [currentPage, setCurrentPage] = useState(1);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const allTags = useMemo(() => {
    const cleanedCustom = customTags.map(cleanTagLabel).filter(Boolean);
    return Array.from(new Set([...DEFAULT_TAGS, ...cleanedCustom]));
  }, [customTags]);

  useEffect(() => {
    onCountChange?.(entries.length);
  }, [entries.length, onCountChange]);

  const saveToDb = async (next: HqWorkLogPayload) => {
    setEntries(next.entries);
    setCustomTags(next.customTags);
    try {
      localStorage.setItem('money_hq_worklog_data', JSON.stringify(next));
    } catch {
      // ignore
    }
    setSaving(true);
    try {
      const { error } = await supabase.from('money_finances').upsert(
        {
          target_date: HQ_WORKLOG_STORAGE_DATE,
          accounts: [],
          expenditures: [],
          total_account_balance: 0,
          total_expenditure: 0,
          final_balance: 0,
          memo: JSON.stringify(next),
        },
        { onConflict: 'target_date' }
      );
      if (error) {
        console.error('Failed to sync HQ worklog to DB:', error);
      }
    } catch (e) {
      console.error('Failed to sync HQ worklog:', e);
    } finally {
      setSaving(false);
    }
  };

  const loadData = async () => {
    let localParsed: HqWorkLogPayload | null = null;
    try {
      const raw = localStorage.getItem('money_hq_worklog_data');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          localParsed = {
            entries: Array.isArray(parsed.entries) ? parsed.entries : [],
            customTags: Array.isArray(parsed.customTags) ? parsed.customTags : [],
          };
          setEntries(localParsed.entries);
          setCustomTags(localParsed.customTags);
          setInitialLoading(false);
        }
      }
    } catch {
      // ignore
    }

    try {
      const { data } = await supabase
        .from('money_finances')
        .select('memo')
        .eq('target_date', HQ_WORKLOG_STORAGE_DATE)
        .maybeSingle();

      if (data?.memo) {
        const parsed = JSON.parse(data.memo);
        if (parsed && typeof parsed === 'object') {
          const dbData: HqWorkLogPayload = {
            entries: Array.isArray(parsed.entries) ? parsed.entries : [],
            customTags: Array.isArray(parsed.customTags) ? parsed.customTags : [],
          };
          setEntries(dbData.entries);
          setCustomTags(dbData.customTags);
          localStorage.setItem('money_hq_worklog_data', JSON.stringify(dbData));
        }
      } else if (localParsed && localParsed.entries.length > 0) {
        await saveToDb(localParsed);
      }
    } catch {
      // ignore
    } finally {
      setInitialLoading(false);
    }
  };

  const loadSalesLogs = async () => {
    try {
      const raw = localStorage.getItem('money_hq_sales_data');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.dailyLogs)) {
          setSalesLogs(parsed.dailyLogs);
        }
      }
    } catch {
      // ignore
    }
    try {
      const { data } = await supabase
        .from('money_finances')
        .select('memo')
        .eq('target_date', HQ_SALES_STORAGE_DATE)
        .maybeSingle();
      if (data?.memo) {
        const parsed = JSON.parse(data.memo);
        if (parsed && Array.isArray(parsed.dailyLogs)) {
          setSalesLogs(parsed.dailyLogs);
        }
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadData();
    loadSalesLogs();
  }, []);

  // 달력 월 이동 헬퍼
  const shiftCalendarMonth = (delta: number) => {
    const [y, m] = calendarMonth.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1 + delta, 1);
    const nextY = dt.getFullYear();
    const nextM = String(dt.getMonth() + 1).padStart(2, '0');
    setCalendarMonth(`${nextY}-${nextM}`);
  };

  // 본점판매관리 일별 판매 데이터를 날짜별(육수 / 고기 / 일매출) & 요일별로 집계
  const salesCalendarData = useMemo(() => {
    const byDate: Record<
      string,
      {
        yuksu: number;
        gogi: number;
        other: number;
        total: number;
        grossRevenue: number;
        discount: number;
        revenue: number;
      }
    > = {};

    salesLogs.forEach((log) => {
      if (!log.date) return;
      let logSold = 0;
      let logGross = 0;
      (log.items || []).forEach((it) => {
        const sq = Number(it.soldQty) || 0;
        if (sq <= 0) return;
        const price = Number(it.unitPrice) || 0;
        logSold += sq;
        logGross += sq * price;
        if (!byDate[log.date]) {
          byDate[log.date] = {
            yuksu: 0,
            gogi: 0,
            other: 0,
            total: 0,
            grossRevenue: 0,
            discount: 0,
            revenue: 0,
          };
        }
        const name = it.menuName || '';
        if (name.includes('육수')) {
          byDate[log.date].yuksu += sq;
        } else if (name.includes('고기')) {
          byDate[log.date].gogi += sq;
        } else {
          byDate[log.date].other += sq;
        }
        byDate[log.date].total += sq;
      });

      if (logSold > 0 && byDate[log.date]) {
        byDate[log.date].grossRevenue += logGross;
        byDate[log.date].discount += Number(log.discountAmount) || 0;
      }
    });

    Object.values(byDate).forEach((entry) => {
      entry.revenue = Math.max(0, entry.grossRevenue - entry.discount);
    });

    const [y, m] = calendarMonth.split('-').map(Number);
    const year = y || new Date().getFullYear();
    const month = m || 1;
    const firstDow = new Date(year, month - 1, 1).getDay();
    const daysInMonth = new Date(year, month, 0).getDate();

    const cells: (null | {
      day: number;
      dateStr: string;
      dow: number;
      sales: {
        yuksu: number;
        gogi: number;
        other: number;
        total: number;
        grossRevenue: number;
        discount: number;
        revenue: number;
      } | null;
    })[] = [];

    for (let i = 0; i < firstDow; i++) cells.push(null);

    let activeDays = 0;
    let totalYuksu = 0;
    let totalGogi = 0;
    let totalSold = 0;
    let totalRevenue = 0;
    const byDow = [0, 0, 0, 0, 0, 0, 0];

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dow = new Date(year, month - 1, d).getDay();
      const sales = byDate[dateStr] || null;
      if (sales && sales.total > 0) {
        activeDays += 1;
        totalYuksu += sales.yuksu;
        totalGogi += sales.gogi;
        totalSold += sales.total;
        totalRevenue += sales.revenue;
        byDow[dow] += sales.total;
      }
      cells.push({ day: d, dateStr, dow, sales });
    }

    while (cells.length % 7 !== 0) cells.push(null);
    const maxDowCount = Math.max(...byDow);

    return {
      year,
      month,
      cells,
      activeDays,
      totalYuksu,
      totalGogi,
      totalSold,
      totalRevenue,
      byDow,
      maxDowCount,
    };
  }, [salesLogs, calendarMonth]);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleAddCustomTag = async () => {
    const trimmed = cleanTagLabel(newTagInput.trim());
    if (!trimmed) return;
    if (!allTags.includes(trimmed)) {
      const nextCustom = [...customTags, trimmed];
      await saveToDb({ entries, customTags: nextCustom });
    }
    if (!selectedTags.includes(trimmed)) {
      setSelectedTags((prev) => [...prev, trimmed]);
    }
    setNewTagInput('');
    setIsAddingTag(false);
  };

  const adjustCount = (
    setter: React.Dispatch<React.SetStateAction<string>>,
    delta: number
  ) => {
    setter((prev) => {
      const current = parseInt(prev || '0', 10) || 0;
      const next = Math.max(0, current + delta);
      return next === 0 ? '' : String(next);
    });
  };

  const resetForm = () => {
    setEditingId(null);
    setLogDate(getKstDate());
    setWeather('');
    setFootTraffic('');
    setVisitedCount('');
    setBuyerCount('');
    setSelectedTags([]);
    setMemo('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const vNum = Math.max(0, parseInt(visitedCount || '0', 10) || 0);
    const bNum = Math.max(0, parseInt(buyerCount || '0', 10) || 0);

    if (
      selectedTags.length === 0 &&
      !memo.trim() &&
      !weather &&
      !footTraffic &&
      vNum === 0 &&
      bNum === 0
    ) {
      alert('체크할 항목, 손님 수, 또는 메모 중 하나 이상 입력해주세요.');
      return;
    }

    const record: HqWorkLogEntry = {
      id: editingId || `worklog-${Date.now()}`,
      date: logDate,
      weather,
      footTraffic,
      visitedCount: vNum,
      buyerCount: bNum,
      tags: selectedTags.map(cleanTagLabel),
      memo: memo.trim(),
      createdAt: new Date().toISOString(),
    };

    let nextEntries: HqWorkLogEntry[];
    if (editingId) {
      nextEntries = entries.map((item) => (item.id === editingId ? record : item));
    } else {
      nextEntries = [record, ...entries];
    }

    nextEntries.sort((a, b) => {
      const d = b.date.localeCompare(a.date);
      if (d !== 0) return d;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });

    await saveToDb({ entries: nextEntries, customTags });
    resetForm();
  };

  const handleEdit = (entry: HqWorkLogEntry) => {
    setEditingId(entry.id);
    setLogDate(entry.date);
    setWeather(entry.weather || '');
    setFootTraffic(entry.footTraffic || '');
    setVisitedCount(entry.visitedCount > 0 ? String(entry.visitedCount) : '');
    setBuyerCount(entry.buyerCount > 0 ? String(entry.buyerCount) : '');
    setSelectedTags(
      Array.isArray(entry.tags)
        ? Array.from(new Set(entry.tags.map(cleanTagLabel)))
        : []
    );
    setMemo(entry.memo || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (id: string) => {
    if (!confirm('이 업무일지 기록을 삭제하시겠습니까?')) return;
    const nextEntries = entries.filter((e) => e.id !== id);
    await saveToDb({ entries: nextEntries, customTags });
    if (editingId === id) resetForm();
  };

  // 월 목록
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => {
      if (e.date && e.date.length >= 7) set.add(e.date.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [entries]);

  // 기간 필터링된 목록
  const monthEntries = useMemo(() => {
    if (selectedMonth === 'all') return entries;
    return entries.filter((e) => e.date.startsWith(selectedMonth));
  }, [entries, selectedMonth]);

  // 태그 패턴 계산
  const computeTagPattern = (tagKeyword: string) => {
    const matchesTag = (tags?: string[]) =>
      Array.isArray(tags) && tags.some((t) => cleanTagLabel(t).includes(tagKeyword));

    const datesAll = Array.from(
      new Set(entries.filter((e) => matchesTag(e.tags)).map((e) => e.date))
    ).sort((a, b) => b.localeCompare(a));

    const monthCount = monthEntries.filter((e) => matchesTag(e.tags)).length;
    const lastDate = datesAll[0] || '';

    let avgGap: number | null = null;
    if (datesAll.length >= 2) {
      let gapSum = 0;
      for (let i = 0; i < datesAll.length - 1; i++) {
        gapSum += Math.max(0, diffDays(datesAll[i + 1], datesAll[i]));
      }
      avgGap = Number((gapSum / (datesAll.length - 1)).toFixed(1));
    }

    return { monthCount, lastDate, avgGap };
  };

  const gomtangPattern = useMemo(() => computeTagPattern('곰탕 끓임'), [entries, monthEntries]);
  const meatBrothPattern = useMemo(
    () => computeTagPattern('고기육수 끓임'),
    [entries, monthEntries]
  );

  // 손님 방문 · 구매 · 유동 집계
  const visitorAndTrafficStats = useMemo(() => {
    let totalVisited = 0;
    let totalBuyers = 0;
    const trafficCounts = { 한산: 0, 보통: 0, 많음: 0 };

    monthEntries.forEach((e) => {
      totalVisited += Number(e.visitedCount) || 0;
      totalBuyers += Number(e.buyerCount) || 0;
      if (e.footTraffic && e.footTraffic in trafficCounts) {
        trafficCounts[e.footTraffic as keyof typeof trafficCounts] += 1;
      }
    });

    const conversionRate =
      totalVisited > 0 ? Math.round((totalBuyers / totalVisited) * 100) : 0;

    return {
      totalVisited,
      totalBuyers,
      conversionRate,
      trafficCounts,
    };
  }, [monthEntries]);

  // 리스트 필터 적용
  const filteredEntries = useMemo(() => {
    return monthEntries.filter((e) => {
      if (filterTag !== 'all') {
        const cleanedTags = Array.isArray(e.tags) ? e.tags.map(cleanTagLabel) : [];
        if (!cleanedTags.includes(filterTag)) return false;
      }
      if (filterWeather && e.weather !== filterWeather) return false;
      if (filterTraffic && e.footTraffic !== filterTraffic) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const inMemo = (e.memo || '').toLowerCase().includes(q);
        const inDate = (e.date || '').includes(q);
        const inTags = (e.tags || []).some((t) => cleanTagLabel(t).toLowerCase().includes(q));
        const inWeather = (e.weather || '').toLowerCase().includes(q);
        const inTraffic = (e.footTraffic || '').toLowerCase().includes(q);
        return inMemo || inDate || inTags || inWeather || inTraffic;
      }
      return true;
    });
  }, [monthEntries, filterTag, filterWeather, filterTraffic, searchQuery]);

  // 필터 변경 시 1페이지로
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedMonth, filterTag, filterWeather, filterTraffic, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedEntries = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredEntries.slice(start, start + PAGE_SIZE);
  }, [filteredEntries, safePage]);

  const previewVisited = parseInt(visitedCount || '0', 10) || 0;
  const previewBuyers = parseInt(buyerCount || '0', 10) || 0;
  const previewConversion =
    previewVisited > 0 ? Math.round((previewBuyers / previewVisited) * 100) : 0;

  const hasActiveFilter =
    filterTag !== 'all' || Boolean(filterWeather) || Boolean(filterTraffic) || Boolean(searchQuery.trim());

  return (
    <div className="space-y-5">
      {/* ==================== 1. 상단 헤더 + 핵심 지표 통합 카드 ==================== */}
      <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-gray-900 tracking-tight">
            본점업무일지
          </h2>
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="bg-gray-50 hover:bg-gray-100 text-gray-800 border border-gray-200 text-xs font-semibold px-3 py-1.5 rounded-lg outline-none cursor-pointer"
          >
            <option value="all">전체 누적 ({entries.length}건)</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {m.split('-')[0]}년 {Number(m.split('-')[1])}월
              </option>
            ))}
          </select>
        </div>

        {/* 핵심 4칸 숫자판 (은은한 파스텔 틴트 + 또렷한 핵심 숫자) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-gray-100">
          {/* 곰탕 끓임 */}
          <button
            type="button"
            onClick={() =>
              setFilterTag(filterTag === '곰탕 끓임' ? 'all' : '곰탕 끓임')
            }
            className={`text-left px-5 py-4 transition-colors ${
              filterTag === '곰탕 끓임'
                ? 'bg-amber-100/80 ring-1 ring-inset ring-amber-300'
                : 'bg-amber-50/55 hover:bg-amber-50/90'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-bold text-amber-800 whitespace-nowrap">
                곰탕 끓임
              </span>
              {gomtangPattern.lastDate && (
                <span className="text-[11px] font-semibold text-amber-700/75 tabular-nums whitespace-nowrap">
                  최근 {gomtangPattern.lastDate.slice(5)}
                </span>
              )}
            </div>
            <div className="mt-2 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl sm:text-3xl font-extrabold text-amber-950 tracking-tight">
                {gomtangPattern.monthCount}
                <span className="text-sm font-semibold text-amber-700/80 ml-0.5">회</span>
              </span>
              {gomtangPattern.avgGap !== null && (
                <span className="text-xs font-semibold text-amber-700">
                  평균 {gomtangPattern.avgGap}일
                </span>
              )}
            </div>
          </button>

          {/* 고기육수 끓임 */}
          <button
            type="button"
            onClick={() =>
              setFilterTag(filterTag === '고기육수 끓임' ? 'all' : '고기육수 끓임')
            }
            className={`text-left px-5 py-4 transition-colors ${
              filterTag === '고기육수 끓임'
                ? 'bg-rose-100/80 ring-1 ring-inset ring-rose-300'
                : 'bg-rose-50/50 hover:bg-rose-50/85'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-bold text-rose-800 whitespace-nowrap">
                고기육수 끓임
              </span>
              {meatBrothPattern.lastDate && (
                <span className="text-[11px] font-semibold text-rose-700/75 tabular-nums whitespace-nowrap">
                  최근 {meatBrothPattern.lastDate.slice(5)}
                </span>
              )}
            </div>
            <div className="mt-2 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl sm:text-3xl font-extrabold text-rose-950 tracking-tight">
                {meatBrothPattern.monthCount}
                <span className="text-sm font-semibold text-rose-700/80 ml-0.5">회</span>
              </span>
              {meatBrothPattern.avgGap !== null && (
                <span className="text-xs font-semibold text-rose-700">
                  평균 {meatBrothPattern.avgGap}일
                </span>
              )}
            </div>
          </button>

          {/* 방문 · 구매 */}
          <div className="px-5 py-4 bg-emerald-50/50">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-bold text-emerald-800 whitespace-nowrap">
                방문 · 구매
              </span>
              <span className="text-[11px] font-bold bg-emerald-100/90 text-emerald-800 px-2 py-0.5 rounded-full tabular-nums whitespace-nowrap">
                {visitorAndTrafficStats.conversionRate}%
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2 tabular-nums whitespace-nowrap">
              <span className="text-xs font-semibold text-emerald-800/70">
                방문{' '}
                <strong className="text-2xl font-extrabold text-gray-900">
                  {formatNumber(visitorAndTrafficStats.totalVisited)}
                </strong>
              </span>
              <span className="text-emerald-300">/</span>
              <span className="text-xs font-semibold text-emerald-800/70">
                구매{' '}
                <strong className="text-2xl font-extrabold text-emerald-700">
                  {formatNumber(visitorAndTrafficStats.totalBuyers)}
                </strong>
              </span>
            </div>
          </div>

          {/* 거리 유동 */}
          <div className="px-5 py-4 bg-sky-50/50">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-bold text-sky-800 whitespace-nowrap">
                거리 유동
              </span>
              <span className="text-[11px] font-semibold text-sky-700/75 tabular-nums whitespace-nowrap">
                {monthEntries.length}일
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-1.5 tabular-nums">
              {(['많음', '보통', '한산'] as const).map((level) => {
                const active = filterTraffic === level;
                const activeCls =
                  level === '많음'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : level === '보통'
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-slate-600 text-white border-slate-600';
                const idleCls =
                  level === '많음'
                    ? 'bg-white/90 text-emerald-800 border-emerald-200/80 hover:bg-emerald-50'
                    : level === '보통'
                    ? 'bg-white/90 text-sky-800 border-sky-200/80 hover:bg-sky-50'
                    : 'bg-white/90 text-slate-700 border-slate-200/80 hover:bg-slate-100';
                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setFilterTraffic(active ? '' : level)}
                    className={`py-1 rounded-md text-xs font-bold border transition-colors whitespace-nowrap ${
                      active ? activeCls : idleCls
                    }`}
                  >
                    {level} {visitorAndTrafficStats.trafficCounts[level]}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ==================== 1-2. 아담한 판매 패턴 달력 (본점판매관리 자동 연동) ==================== */}
      <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-gray-100 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3 className="text-sm font-bold text-gray-900 whitespace-nowrap">
              판매 패턴 달력
            </h3>
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftCalendarMonth(-1)}
                className="w-6 h-6 rounded-md border border-gray-200 text-xs font-bold text-gray-600 hover:bg-gray-50 flex items-center justify-center"
                aria-label="이전 달"
              >
                ‹
              </button>
              <span className="text-xs font-bold text-gray-800 px-1.5 tabular-nums whitespace-nowrap">
                {salesCalendarData.year}년 {salesCalendarData.month}월
              </span>
              <button
                type="button"
                onClick={() => shiftCalendarMonth(1)}
                className="w-6 h-6 rounded-md border border-gray-200 text-xs font-bold text-gray-600 hover:bg-gray-50 flex items-center justify-center"
                aria-label="다음 달"
              >
                ›
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-2 text-xs tabular-nums flex-wrap">
              <span className="text-gray-400">판매일 {salesCalendarData.activeDays}일</span>
              <span className="text-gray-200">·</span>
              <span className="font-bold text-amber-800">
                육수 {salesCalendarData.totalYuksu}
              </span>
              <span className="font-bold text-rose-700">
                고기 {salesCalendarData.totalGogi}
              </span>
              <span className="text-gray-200">·</span>
              <span className="font-extrabold text-emerald-700">
                총 {formatNumber(salesCalendarData.totalRevenue)}원
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsCalendarOpen((prev) => !prev)}
              className="text-xs font-semibold text-gray-500 hover:text-gray-900 px-2 py-1 rounded-md border border-gray-200 bg-gray-50 hover:bg-gray-100"
            >
              {isCalendarOpen ? '접기' : '펼치기'}
            </button>
          </div>
        </div>

        {isCalendarOpen && (
          <div className="p-3 sm:p-4 space-y-2.5">
            {/* 요일 헤더 */}
            <div className="grid grid-cols-7 text-center text-[11px] font-bold pb-1 border-b border-gray-100">
              {['일', '월', '화', '수', '목', '금', '토'].map((label, idx) => (
                <div
                  key={label}
                  className={
                    idx === 0
                      ? 'text-rose-500'
                      : idx === 6
                      ? 'text-blue-500'
                      : 'text-gray-400'
                  }
                >
                  {label}
                </div>
              ))}
            </div>

            {/* 날짜 그리드 (컴팩트) */}
            <div className="grid grid-cols-7 gap-1">
              {salesCalendarData.cells.map((cell, idx) => {
                if (!cell) {
                  return <div key={`blank-${idx}`} className="min-h-[60px] sm:min-h-[70px]" />;
                }
                const hasSales = Boolean(cell.sales && cell.sales.total > 0);
                const isToday = cell.dateStr === getKstDate();
                const isSelectedDate = cell.dateStr === logDate;

                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    onClick={() => setLogDate(cell.dateStr)}
                    className={`min-h-[60px] sm:min-h-[70px] p-1 sm:p-1.5 rounded-lg border text-left flex flex-col justify-between transition-colors ${
                      hasSales
                        ? 'bg-emerald-50/55 border-emerald-200/80 hover:bg-emerald-50'
                        : 'bg-white border-gray-100 hover:bg-gray-50'
                    } ${isSelectedDate ? 'ring-1 ring-gray-900' : ''}`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-[11px] leading-none tabular-nums ${
                          hasSales
                            ? 'font-extrabold text-gray-900'
                            : cell.dow === 0
                            ? 'font-medium text-rose-400'
                            : cell.dow === 6
                            ? 'font-medium text-blue-400'
                            : 'font-medium text-gray-400'
                        }`}
                      >
                        {cell.day}
                      </span>
                      {isToday && (
                        <span className="w-1.5 h-1.5 rounded-full bg-gray-900 shrink-0" />
                      )}
                    </div>

                    {hasSales && cell.sales && (
                      <div className="mt-1 space-y-0.5 leading-tight tabular-nums">
                        {cell.sales.yuksu > 0 && (
                          <div className="text-[10px] sm:text-[11px] font-bold text-amber-800 whitespace-nowrap">
                            육수 {cell.sales.yuksu}
                          </div>
                        )}
                        {cell.sales.gogi > 0 && (
                          <div className="text-[10px] sm:text-[11px] font-bold text-rose-700 whitespace-nowrap">
                            고기 {cell.sales.gogi}
                          </div>
                        )}
                        {cell.sales.other > 0 && (
                          <div className="text-[10px] font-semibold text-gray-600 whitespace-nowrap">
                            기타 {cell.sales.other}
                          </div>
                        )}
                        {cell.sales.revenue > 0 && (
                          <div className="pt-0.5 mt-0.5 border-t border-emerald-200/60 text-[9.5px] sm:text-[11px] font-extrabold text-emerald-800 tracking-tight sm:tracking-normal whitespace-nowrap">
                            {formatNumber(cell.sales.revenue)}
                            <span className="hidden sm:inline">원</span>
                          </div>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* 요일별 판매 합계 1줄 요약 */}
            <div className="pt-2 border-t border-gray-100 grid grid-cols-7 gap-1 text-center tabular-nums">
              {['일', '월', '화', '수', '목', '금', '토'].map((label, idx) => {
                const cnt = salesCalendarData.byDow[idx];
                const isBest = cnt > 0 && cnt === salesCalendarData.maxDowCount;
                return (
                  <div
                    key={label}
                    className={`py-1 rounded-md text-[11px] ${
                      isBest
                        ? 'bg-emerald-50 text-emerald-800 font-extrabold'
                        : cnt > 0
                        ? 'bg-gray-50 text-gray-700 font-semibold'
                        : 'text-gray-300 font-medium'
                    }`}
                  >
                    {label} {cnt}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* ==================== 2. 심플 기록 입력 카드 ==================== */}
      <section className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-gray-100">
          <div className="flex items-center gap-2.5">
            <h3 className="text-sm sm:text-base font-bold text-gray-900">
              {editingId ? '기록 수정' : '오늘 기록'}
            </h3>
            <span className="text-xs font-medium text-gray-400 tabular-nums">
              {logDate} ({getDayOfWeek(logDate)})
            </span>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-semibold text-gray-500 hover:text-gray-900 px-2.5 py-1 rounded-lg hover:bg-gray-100"
            >
              수정 취소
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="pt-4 space-y-4">
          {/* 1줄: 날짜 · 날씨 · 거리 유동 */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-gray-500 mb-1.5">
                날짜
              </label>
              <input
                type="date"
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                className="w-full h-9 px-3 bg-white border border-gray-200 rounded-lg text-sm font-semibold text-gray-900 focus:border-gray-900 outline-none"
              />
            </div>

            <div className="md:col-span-5">
              <label className="block text-xs font-medium text-gray-500 mb-1.5">
                날씨
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {WEATHER_OPTIONS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setWeather(weather === w ? '' : w)}
                    className={`h-9 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                      weather === w
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-gray-500 mb-1.5">
                거리 유동
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {TRAFFIC_OPTIONS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setFootTraffic(footTraffic === t ? '' : t)}
                    className={`h-9 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                      footTraffic === t
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 2줄: 손님 인원 */}
          <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-gray-600 whitespace-nowrap">
                  다녀간 손님
                </span>
                <div className="inline-flex items-center border border-gray-200 rounded-lg overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => adjustCount(setVisitedCount, -1)}
                    className="w-8 h-8 text-gray-600 hover:bg-gray-50 font-semibold"
                  >
                    −
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={visitedCount}
                    onChange={(e) => setVisitedCount(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="0"
                    className="w-12 h-8 text-center text-sm font-bold text-gray-900 tabular-nums outline-none border-x border-gray-100"
                  />
                  <button
                    type="button"
                    onClick={() => adjustCount(setVisitedCount, 1)}
                    className="w-8 h-8 text-gray-900 hover:bg-gray-50 font-semibold"
                  >
                    +
                  </button>
                </div>
                <span className="text-xs text-gray-400">명</span>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-gray-600 whitespace-nowrap">
                  구매한 손님
                </span>
                <div className="inline-flex items-center border border-gray-200 rounded-lg overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => adjustCount(setBuyerCount, -1)}
                    className="w-8 h-8 text-gray-600 hover:bg-gray-50 font-semibold"
                  >
                    −
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={buyerCount}
                    onChange={(e) => setBuyerCount(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="0"
                    className="w-12 h-8 text-center text-sm font-bold text-emerald-700 tabular-nums outline-none border-x border-gray-100"
                  />
                  <button
                    type="button"
                    onClick={() => adjustCount(setBuyerCount, 1)}
                    className="w-8 h-8 text-gray-900 hover:bg-gray-50 font-semibold"
                  >
                    +
                  </button>
                </div>
                <span className="text-xs text-gray-400">명</span>
              </div>
            </div>

            {(previewVisited > 0 || previewBuyers > 0) && (
              <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                구매율 {previewConversion}%
              </span>
            )}
          </div>

          {/* 3줄: 체크 항목 */}
          <div className="pt-3 border-t border-gray-100 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-gray-500">
                체크 항목
              </label>
              <button
                type="button"
                onClick={() => setIsAddingTag((prev) => !prev)}
                className="text-xs font-semibold text-gray-500 hover:text-gray-900"
              >
                {isAddingTag ? '닫기' : '+ 항목 추가'}
              </button>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {allTags.map((tag) => {
                const isSelected = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${getTagStyle(
                      tag,
                      isSelected
                    )}`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>

            {isAddingTag && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomTag();
                    }
                  }}
                  placeholder="새 항목 이름"
                  className="flex-1 h-9 px-3 bg-white border border-gray-200 rounded-lg text-xs sm:text-sm outline-none focus:border-gray-900"
                />
                <button
                  type="button"
                  onClick={handleAddCustomTag}
                  className="h-9 px-3.5 bg-gray-900 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
                >
                  추가
                </button>
              </div>
            )}
          </div>

          {/* 4줄: 메모 + 저장 */}
          <div className="pt-3 border-t border-gray-100 space-y-3">
            <textarea
              rows={3}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="오늘 손님 특징, 거리 분위기, 끓임 메모 등을 간단히 적어주세요"
              className="w-full p-3 bg-gray-50/70 border border-gray-200 rounded-xl text-sm text-gray-900 placeholder:text-gray-400 focus:bg-white focus:border-gray-900 outline-none resize-y leading-relaxed"
            />
            <button
              type="submit"
              disabled={saving}
              className="w-full py-3 bg-gray-900 hover:bg-black disabled:bg-gray-300 text-white font-semibold rounded-xl text-sm transition-colors"
            >
              {saving ? '저장 중...' : editingId ? '수정 저장' : '업무일지 저장'}
            </button>
          </div>
        </form>
      </section>

      {/* ==================== 3. 기록 목록 (1줄 요약 · 클릭 펼침 · 5건 페이지) ==================== */}
      <section className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm sm:text-base font-bold text-gray-900">
              기록 목록
            </h3>
            <span className="text-xs font-medium text-gray-400 tabular-nums">
              {filteredEntries.length}건
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="검색어 입력"
              className="w-full sm:w-56 h-8 px-3 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-800 placeholder:text-gray-400 focus:bg-white focus:border-gray-900 outline-none"
            />
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setFilterTag('all');
                  setFilterWeather('');
                  setFilterTraffic('');
                  setSearchQuery('');
                }}
                className="text-xs font-semibold text-gray-500 hover:text-gray-900 px-2.5 h-8 rounded-lg border border-gray-200 whitespace-nowrap"
              >
                초기화
              </button>
            )}
          </div>
        </div>

        {/* 심플 필터 바 */}
        <div className="flex items-center gap-1.5 flex-wrap pb-1">
          <button
            type="button"
            onClick={() => setFilterTag('all')}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
              filterTag === 'all'
                ? 'bg-gray-900 text-white'
                : 'text-gray-500 hover:bg-gray-100'
            }`}
          >
            전체
          </button>
          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setFilterTag(filterTag === tag ? 'all' : tag)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${getTagStyle(
                tag,
                filterTag === tag
              )}`}
            >
              {tag}
            </button>
          ))}
          <span className="text-gray-200 mx-1">|</span>
          {WEATHER_OPTIONS.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setFilterWeather(filterWeather === w ? '' : w)}
              className={`px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                filterWeather === w
                  ? 'bg-gray-800 text-white'
                  : 'text-gray-400 hover:text-gray-700 hover:bg-gray-100'
              }`}
            >
              {w}
            </button>
          ))}
        </div>

        {/* 목록 리스트 */}
        {initialLoading ? (
          <div className="py-10 text-center text-xs text-gray-400">
            불러오는 중...
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="py-10 text-center text-xs text-gray-400 border border-dashed border-gray-200 rounded-xl">
            {entries.length === 0
              ? '아직 작성된 기록이 없습니다.'
              : '조건에 맞는 기록이 없습니다.'}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="divide-y divide-gray-100 border-t border-b border-gray-200">
              {paginatedEntries.map((item, idx) => {
                const isExpanded = expandedIds.includes(item.id);
                const conv =
                  item.visitedCount > 0
                    ? Math.round((item.buyerCount / item.visitedCount) * 100)
                    : 0;
                const cleanedTags = Array.isArray(item.tags)
                  ? Array.from(new Set(item.tags.map(cleanTagLabel)))
                  : [];

                const globalIdx = (safePage - 1) * PAGE_SIZE + idx;
                const prevOlderItem = filteredEntries[globalIdx + 1];
                const gapDays =
                  filterTag !== 'all' && prevOlderItem
                    ? diffDays(prevOlderItem.date, item.date)
                    : null;

                const firstLineMemo = (item.memo || '').split('\n')[0].trim();

                return (
                  <div key={item.id} className={isExpanded ? 'bg-gray-50/70' : 'bg-white'}>
                    <button
                      type="button"
                      onClick={() => toggleExpand(item.id)}
                      className="w-full py-3 px-2 flex items-center justify-between gap-3 text-left hover:bg-gray-50/80 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden">
                        <span className="text-xs sm:text-sm font-bold text-gray-900 tabular-nums whitespace-nowrap shrink-0">
                          {item.date} ({getDayOfWeek(item.date)})
                        </span>

                        {gapDays !== null && gapDays > 0 && (
                          <span className="text-[11px] font-semibold text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded tabular-nums whitespace-nowrap shrink-0">
                            +{gapDays}일
                          </span>
                        )}

                        {item.weather && (
                          <span className="text-xs text-gray-500 whitespace-nowrap shrink-0">
                            {item.weather}
                          </span>
                        )}

                        {item.footTraffic && (
                          <span className="text-xs text-gray-500 whitespace-nowrap shrink-0">
                            유동 {item.footTraffic}
                          </span>
                        )}

                        {(item.visitedCount > 0 || item.buyerCount > 0) && (
                          <span className="text-xs font-semibold text-emerald-700 tabular-nums whitespace-nowrap shrink-0">
                            방문 {item.visitedCount} · 구매 {item.buyerCount}
                            {item.visitedCount > 0 ? ` (${conv}%)` : ''}
                          </span>
                        )}

                        {cleanedTags.length > 0 && (
                          <span
                            className={`hidden sm:inline text-[11px] font-semibold border px-2 py-0.5 rounded whitespace-nowrap shrink-0 ${getTagStyle(
                              cleanedTags[0],
                              false
                            )}`}
                          >
                            {cleanedTags[0]}
                            {cleanedTags.length > 1 ? ` +${cleanedTags.length - 1}` : ''}
                          </span>
                        )}

                        {firstLineMemo && !isExpanded && (
                          <span className="text-xs text-gray-400 truncate min-w-0">
                            {firstLineMemo}
                          </span>
                        )}
                      </div>

                      <span className="text-xs font-medium text-gray-400 whitespace-nowrap shrink-0">
                        {isExpanded ? '접기' : '보기'}
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="px-2 pb-4 pt-1 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {cleanedTags.map((t) => (
                              <span
                                key={t}
                                className={`text-[11px] font-semibold border px-2 py-0.5 rounded ${getTagStyle(
                                  t,
                                  false
                                )}`}
                              >
                                {t}
                              </span>
                            ))}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleEdit(item)}
                              className="text-xs font-semibold text-gray-600 hover:text-gray-900"
                            >
                              수정
                            </button>
                            <span className="text-gray-200">|</span>
                            <button
                              type="button"
                              onClick={() => handleDelete(item.id)}
                              className="text-xs font-semibold text-rose-600 hover:text-rose-700"
                            >
                              삭제
                            </button>
                          </div>
                        </div>

                        {item.memo ? (
                          <div className="text-xs sm:text-sm text-gray-800 leading-relaxed whitespace-pre-wrap bg-white border border-gray-200/80 rounded-xl px-3.5 py-3">
                            {item.memo}
                          </div>
                        ) : (
                          <div className="text-xs text-gray-400 px-1">
                            작성된 메모 없음
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 5건 페이지네이션 */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs text-gray-400 tabular-nums">
                {safePage} / {totalPages} 페이지
              </span>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 h-8 rounded-lg text-xs font-semibold border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  이전
                </button>

                {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => setCurrentPage(pageNum)}
                    className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-semibold border tabular-nums ${
                      pageNum === safePage
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 h-8 rounded-lg text-xs font-semibold border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  다음
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
