"use client";

import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';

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
  tags: string[]; // 체크한 작업/패턴 태그
  memo: string; // 간단 메모 (고객 특징, 거리 유동 패턴, 조리 메모 등)
  createdAt: string;
}

interface HqWorkLogPayload {
  entries: HqWorkLogEntry[];
  customTags: string[];
}

const DEFAULT_TAGS = [
  '🍲 곰탕 끓임',
  '🍖 고기육수 끓임',
  '👤 고객 체크',
  '🚶 거리·유동 패턴',
  '📦 소분·포장',
  '📝 일반 메모',
];

const WEATHER_OPTIONS: { value: WeatherType; icon: string; label: string }[] = [
  { value: '맑음', icon: '☀️', label: '맑음' },
  { value: '흐림', icon: '☁️', label: '흐림' },
  { value: '비', icon: '🌧️', label: '비' },
  { value: '추움·눈', icon: '❄️', label: '추움·눈' },
];

const TRAFFIC_OPTIONS: { value: FootTrafficType; label: string; activeClass: string; badgeClass: string }[] = [
  {
    value: '한산',
    label: '유동 한산',
    activeClass: 'bg-slate-700 text-white border-slate-700',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  {
    value: '보통',
    label: '유동 보통',
    activeClass: 'bg-sky-600 text-white border-sky-600',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    value: '많음',
    label: '유동 많음',
    activeClass: 'bg-emerald-600 text-white border-emerald-600',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
];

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
    return Array.from(new Set([...DEFAULT_TAGS, ...customTags]));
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

  useEffect(() => {
    loadData();
  }, []);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleAddCustomTag = async () => {
    const trimmed = newTagInput.trim();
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
      !memo.trim() &&
      selectedTags.length === 0 &&
      !weather &&
      !footTraffic &&
      vNum === 0 &&
      bNum === 0
    ) {
      alert('체크 태그, 손님 인원수, 날씨 또는 간단 메모 중 하나 이상을 입력해주세요.');
      return;
    }

    let nextEntries: HqWorkLogEntry[];
    if (editingId) {
      nextEntries = entries.map((item) =>
        item.id === editingId
          ? {
              ...item,
              date: logDate,
              weather,
              footTraffic,
              visitedCount: vNum,
              buyerCount: bNum,
              tags: selectedTags,
              memo: memo.trim(),
            }
          : item
      );
    } else {
      const newRecord: HqWorkLogEntry = {
        id: `worklog-${Date.now()}`,
        date: logDate,
        weather,
        footTraffic,
        visitedCount: vNum,
        buyerCount: bNum,
        tags: selectedTags,
        memo: memo.trim(),
        createdAt: new Date().toISOString(),
      };
      nextEntries = [newRecord, ...entries];
    }

    nextEntries.sort((a, b) => {
      const cmp = b.date.localeCompare(a.date);
      if (cmp !== 0) return cmp;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });

    await saveToDb({ entries: nextEntries, customTags });
    resetForm();
  };

  const handleEdit = (item: HqWorkLogEntry) => {
    setEditingId(item.id);
    setLogDate(item.date);
    setWeather(item.weather || '');
    setFootTraffic(item.footTraffic || '');
    setVisitedCount(item.visitedCount > 0 ? String(item.visitedCount) : '');
    setBuyerCount(item.buyerCount > 0 ? String(item.buyerCount) : '');
    setSelectedTags(Array.isArray(item.tags) ? item.tags : []);
    setMemo(item.memo || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (id: string) => {
    if (!confirm('이 업무일지 기록을 삭제하시겠습니까?')) return;
    const nextEntries = entries.filter((item) => item.id !== id);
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

  // 기간 필터링된 목록 (상단 요약 기준)
  const monthEntries = useMemo(() => {
    if (selectedMonth === 'all') return entries;
    return entries.filter((e) => e.date.startsWith(selectedMonth));
  }, [entries, selectedMonth]);

  // 핵심 작업별 끓임 주기(패턴) 계산 함수
  const computeTagPattern = (tagKeyword: string) => {
    const todayStr = getKstDate();
    const matchesTag = (tags?: string[]) =>
      Array.isArray(tags) && tags.some((t) => t.includes(tagKeyword));

    // 전체 기록 기준으로 고유 날짜 추출 (최신순)
    const datesAll = Array.from(
      new Set(entries.filter((e) => matchesTag(e.tags)).map((e) => e.date))
    ).sort((a, b) => b.localeCompare(a));

    const monthCount = monthEntries.filter((e) => matchesTag(e.tags)).length;

    const lastDate = datesAll[0] || '';
    const daysSinceLast = lastDate ? diffDays(lastDate, todayStr) : null;

    let avgGap: number | null = null;
    if (datesAll.length >= 2) {
      let gapSum = 0;
      for (let i = 0; i < datesAll.length - 1; i++) {
        gapSum += Math.max(0, diffDays(datesAll[i + 1], datesAll[i]));
      }
      avgGap = Number((gapSum / (datesAll.length - 1)).toFixed(1));
    }

    return {
      totalCount: datesAll.length,
      monthCount,
      lastDate,
      daysSinceLast,
      avgGap,
    };
  };

  const gomtangPattern = useMemo(() => computeTagPattern('곰탕 끓임'), [entries, monthEntries]);
  const meatBrothPattern = useMemo(
    () => computeTagPattern('고기육수 끓임'),
    [entries, monthEntries]
  );

  // 기간 내 손님 방문 · 구매 · 유동 패턴 요약
  const visitorAndTrafficStats = useMemo(() => {
    let totalVisited = 0;
    let totalBuyers = 0;
    let daysWithVisitorData = 0;
    const trafficCounts = { 한산: 0, 보통: 0, 많음: 0 };

    monthEntries.forEach((e) => {
      const v = Number(e.visitedCount) || 0;
      const b = Number(e.buyerCount) || 0;
      totalVisited += v;
      totalBuyers += b;
      if (v > 0 || b > 0) daysWithVisitorData += 1;
      if (e.footTraffic && e.footTraffic in trafficCounts) {
        trafficCounts[e.footTraffic as keyof typeof trafficCounts] += 1;
      }
    });

    const conversionRate =
      totalVisited > 0 ? Math.round((totalBuyers / totalVisited) * 100) : 0;
    const avgVisited =
      daysWithVisitorData > 0 ? Number((totalVisited / daysWithVisitorData).toFixed(1)) : 0;
    const avgBuyers =
      daysWithVisitorData > 0 ? Number((totalBuyers / daysWithVisitorData).toFixed(1)) : 0;

    return {
      totalVisited,
      totalBuyers,
      conversionRate,
      avgVisited,
      avgBuyers,
      trafficCounts,
    };
  }, [monthEntries]);

  // 리스트 필터 적용
  const filteredEntries = useMemo(() => {
    return monthEntries.filter((e) => {
      if (filterTag !== 'all') {
        const tags = Array.isArray(e.tags) ? e.tags : [];
        const matched =
          filterTag === '🍖 고기육수 끓임'
            ? tags.some((t) => t.includes('고기육수 끓임'))
            : tags.includes(filterTag);
        if (!matched) return false;
      }
      if (filterWeather && e.weather !== filterWeather) return false;
      if (filterTraffic && e.footTraffic !== filterTraffic) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const inMemo = (e.memo || '').toLowerCase().includes(q);
        const inDate = (e.date || '').includes(q);
        const inTags = (e.tags || []).some((t) => t.toLowerCase().includes(q));
        const inWeather = (e.weather || '').toLowerCase().includes(q);
        const inTraffic = (e.footTraffic || '').toLowerCase().includes(q);
        return inMemo || inDate || inTags || inWeather || inTraffic;
      }
      return true;
    });
  }, [monthEntries, filterTag, filterWeather, filterTraffic, searchQuery]);

  // 필터·검색 조건 변경 시 1페이지로 초기화
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedMonth, filterTag, filterWeather, filterTraffic, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedEntries = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredEntries.slice(start, start + PAGE_SIZE);
  }, [filteredEntries, safePage]);

  // 현재 입력 중인 손님 구매율 실시간 미리보기
  const previewVisited = parseInt(visitedCount || '0', 10) || 0;
  const previewBuyers = parseInt(buyerCount || '0', 10) || 0;
  const previewConversion =
    previewVisited > 0 ? Math.round((previewBuyers / previewVisited) * 100) : 0;

  const formatDaysAgo = (days: number | null) => {
    if (days === null) return '기록 없음';
    if (days === 0) return '오늘';
    if (days < 0) return `${Math.abs(days)}일 뒤`;
    return `${days}일 전`;
  };

  return (
    <div className="space-y-5">
      {/* ==================== 상단 헤더 배너 ==================== */}
      <div className="bg-gradient-to-r from-teal-950 via-emerald-950 to-slate-900 rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4 text-white shadow-md flex items-center justify-between gap-3">
        <h2 className="text-base sm:text-lg font-extrabold tracking-tight whitespace-nowrap">
          본점업무일지
        </h2>

        <select
          value={selectedMonth}
          onChange={(e) => setSelectedMonth(e.target.value)}
          className="bg-white/15 hover:bg-white/20 text-white border border-white/25 text-xs sm:text-sm font-bold px-3.5 py-2 rounded-xl outline-none cursor-pointer shrink-0"
        >
          <option value="all" className="text-gray-900">
            📅 전체 누적 ({entries.length}건)
          </option>
          {availableMonths.map((m) => (
            <option key={m} value={m} className="text-gray-900">
              📅 {m.split('-')[0]}년 {Number(m.split('-')[1])}월
            </option>
          ))}
        </select>
      </div>

      {/* ==================== 1. 핵심 요약 4칸 (제목 + 핵심 숫자만 심플하게) ==================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 곰탕 끓임 */}
        <button
          type="button"
          onClick={() =>
            setFilterTag(filterTag === '🍲 곰탕 끓임' ? 'all' : '🍲 곰탕 끓임')
          }
          className={`text-left rounded-2xl p-4 border-2 transition-all shadow-2xs flex flex-col justify-between min-h-[96px] ${
            filterTag === '🍲 곰탕 끓임'
              ? 'bg-amber-50 border-amber-500'
              : 'bg-white border-amber-200/80 hover:border-amber-400'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs sm:text-sm font-extrabold text-amber-900 whitespace-nowrap">
              🍲 곰탕 끓임
            </span>
            {gomtangPattern.lastDate && (
              <span className="text-[11px] font-bold text-amber-700 whitespace-nowrap tabular-nums">
                {gomtangPattern.lastDate.slice(5)}
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl sm:text-3xl font-black text-gray-900 leading-none">
              {gomtangPattern.monthCount}
              <span className="text-sm sm:text-base font-extrabold text-gray-500 ml-0.5">회</span>
            </span>
            {gomtangPattern.avgGap !== null && (
              <span className="text-[11px] font-bold text-amber-700 bg-amber-100/80 px-1.5 py-0.5 rounded-md whitespace-nowrap">
                평균 {gomtangPattern.avgGap}일
              </span>
            )}
          </div>
        </button>

        {/* 고기육수 끓임 */}
        <button
          type="button"
          onClick={() =>
            setFilterTag(
              filterTag === '🍖 고기육수 끓임' ? 'all' : '🍖 고기육수 끓임'
            )
          }
          className={`text-left rounded-2xl p-4 border-2 transition-all shadow-2xs flex flex-col justify-between min-h-[96px] ${
            filterTag === '🍖 고기육수 끓임'
              ? 'bg-rose-50 border-rose-500'
              : 'bg-white border-rose-200/80 hover:border-rose-400'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs sm:text-sm font-extrabold text-rose-900 whitespace-nowrap">
              🍖 고기육수 끓임
            </span>
            {meatBrothPattern.lastDate && (
              <span className="text-[11px] font-bold text-rose-600 whitespace-nowrap tabular-nums">
                {meatBrothPattern.lastDate.slice(5)}
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl sm:text-3xl font-black text-gray-900 leading-none">
              {meatBrothPattern.monthCount}
              <span className="text-sm sm:text-base font-extrabold text-gray-500 ml-0.5">회</span>
            </span>
            {meatBrothPattern.avgGap !== null && (
              <span className="text-[11px] font-bold text-rose-700 bg-rose-100/80 px-1.5 py-0.5 rounded-md whitespace-nowrap">
                평균 {meatBrothPattern.avgGap}일
              </span>
            )}
          </div>
        </button>

        {/* 손님 방문 · 구매 */}
        <div className="rounded-2xl p-4 bg-white border-2 border-emerald-200/80 shadow-2xs flex flex-col justify-between min-h-[96px]">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs sm:text-sm font-extrabold text-emerald-900 whitespace-nowrap">
              👥 손님 · 구매
            </span>
            <span className="text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full tabular-nums whitespace-nowrap shrink-0">
              {visitorAndTrafficStats.conversionRate}%
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2.5 tabular-nums whitespace-nowrap">
            <span className="text-xs font-bold text-gray-500">
              방문{' '}
              <strong className="text-xl sm:text-2xl font-black text-gray-900">
                {formatNumber(visitorAndTrafficStats.totalVisited)}
              </strong>
            </span>
            <span className="text-gray-300 font-bold">/</span>
            <span className="text-xs font-bold text-emerald-700">
              구매{' '}
              <strong className="text-xl sm:text-2xl font-black text-emerald-700">
                {formatNumber(visitorAndTrafficStats.totalBuyers)}
              </strong>
            </span>
          </div>
        </div>

        {/* 거리 유동 */}
        <div className="rounded-2xl p-4 bg-white border-2 border-sky-200/80 shadow-2xs flex flex-col justify-between min-h-[96px]">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs sm:text-sm font-extrabold text-sky-900 whitespace-nowrap">
              🚶 거리 유동
            </span>
            <span className="text-[11px] font-bold text-sky-700 tabular-nums whitespace-nowrap shrink-0">
              {monthEntries.length}일
            </span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1.5 text-center tabular-nums">
            <button
              type="button"
              onClick={() =>
                setFilterTraffic(filterTraffic === '많음' ? '' : '많음')
              }
              className={`py-1 rounded-lg border text-xs font-extrabold transition-colors whitespace-nowrap ${
                filterTraffic === '많음'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              많음 {visitorAndTrafficStats.trafficCounts.많음}
            </button>
            <button
              type="button"
              onClick={() =>
                setFilterTraffic(filterTraffic === '보통' ? '' : '보통')
              }
              className={`py-1 rounded-lg border text-xs font-extrabold transition-colors whitespace-nowrap ${
                filterTraffic === '보통'
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
              }`}
            >
              보통 {visitorAndTrafficStats.trafficCounts.보통}
            </button>
            <button
              type="button"
              onClick={() =>
                setFilterTraffic(filterTraffic === '한산' ? '' : '한산')
              }
              className={`py-1 rounded-lg border text-xs font-extrabold transition-colors whitespace-nowrap ${
                filterTraffic === '한산'
                  ? 'bg-slate-700 text-white border-slate-700'
                  : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
              }`}
            >
              한산 {visitorAndTrafficStats.trafficCounts.한산}
            </button>
          </div>
        </div>
      </div>

      {/* ==================== 2. 초심플 업무일지 입력 카드 ==================== */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 sm:p-6">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-teal-600 shrink-0" />
            <h3 className="text-base sm:text-lg font-extrabold text-gray-900 tracking-tight">
              {editingId ? '업무일지 수정하기' : '오늘의 본점 업무 · 손님 · 거리 기록'}
            </h3>
            <span className="text-xs font-bold text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full">
              {logDate} ({getDayOfWeek(logDate)})
            </span>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-bold text-gray-500 hover:text-gray-800 bg-gray-100 px-3 py-1.5 rounded-lg"
            >
              수정 취소
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* 1열: 날짜 + 날씨 + 거리 유동인구 */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                📅 날짜
              </label>
              <input
                type="date"
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                className="w-full p-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm font-bold text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none"
              />
            </div>

            <div className="md:col-span-5">
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                🌤️ 오늘 날씨 (선택)
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {WEATHER_OPTIONS.map((w) => (
                  <button
                    key={w.value}
                    type="button"
                    onClick={() => setWeather(weather === w.value ? '' : w.value)}
                    className={`py-2 px-1 rounded-xl text-xs font-bold border transition-all whitespace-nowrap ${
                      weather === w.value
                        ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                        : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    {w.icon} {w.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                🚶 거리 유동인구 (선택)
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {TRAFFIC_OPTIONS.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() =>
                      setFootTraffic(footTraffic === t.value ? '' : t.value)
                    }
                    className={`py-2 px-1 rounded-xl text-xs font-bold border transition-all whitespace-nowrap ${
                      footTraffic === t.value
                        ? t.activeClass
                        : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    {t.value}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 2열: 손님 인원수 체크 (다녀간 손님 vs 구매한 손님) */}
          <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-xl p-3 sm:p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4 flex-wrap">
              {/* 다녀간 손님 */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-extrabold text-gray-700 whitespace-nowrap mr-1">
                  👀 다녀간 손님
                </span>
                <button
                  type="button"
                  onClick={() => adjustCount(setVisitedCount, -1)}
                  className="w-7 h-7 rounded-lg bg-white border border-gray-300 hover:bg-gray-100 font-bold text-gray-700"
                >
                  −
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  value={visitedCount}
                  onChange={(e) =>
                    setVisitedCount(e.target.value.replace(/[^0-9]/g, ''))
                  }
                  placeholder="0"
                  className="w-14 h-7 text-center bg-white border border-gray-300 rounded-lg text-sm font-extrabold text-gray-900 tabular-nums outline-none focus:ring-2 focus:ring-teal-500"
                />
                <button
                  type="button"
                  onClick={() => adjustCount(setVisitedCount, 1)}
                  className="w-7 h-7 rounded-lg bg-slate-700 hover:bg-slate-800 font-bold text-white"
                >
                  +
                </button>
                <span className="text-xs font-semibold text-gray-500">명</span>
              </div>

              {/* 구매한 손님 */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-extrabold text-emerald-800 whitespace-nowrap mr-1">
                  🛍️ 구매한 손님
                </span>
                <button
                  type="button"
                  onClick={() => adjustCount(setBuyerCount, -1)}
                  className="w-7 h-7 rounded-lg bg-white border border-gray-300 hover:bg-gray-100 font-bold text-gray-700"
                >
                  −
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  value={buyerCount}
                  onChange={(e) =>
                    setBuyerCount(e.target.value.replace(/[^0-9]/g, ''))
                  }
                  placeholder="0"
                  className="w-14 h-7 text-center bg-white border border-emerald-300 rounded-lg text-sm font-extrabold text-emerald-800 tabular-nums outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => adjustCount(setBuyerCount, 1)}
                  className="w-7 h-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 font-bold text-white"
                >
                  +
                </button>
                <span className="text-xs font-semibold text-gray-500">명</span>
              </div>
            </div>

            {(previewVisited > 0 || previewBuyers > 0) && (
              <div className="text-xs font-extrabold text-emerald-800 bg-white border border-emerald-200 px-3 py-1 rounded-full tabular-nums">
                구매 전환율 {previewConversion}%
              </div>
            )}
          </div>

          {/* 3열: 작업 / 체크 태그 (중복 선택 + 추가) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-gray-600">
                🏷️ 오늘 체크할 항목 (여러 개 선택 가능 · 선택 사항)
              </label>
              <button
                type="button"
                onClick={() => setIsAddingTag((prev) => !prev)}
                className="text-[11px] font-bold text-teal-700 hover:underline"
              >
                {isAddingTag ? '닫기' : '+ 새 태그 추가'}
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
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all whitespace-nowrap ${
                      isSelected
                        ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>

            {isAddingTag && (
              <div className="flex items-center gap-2 pt-1.5">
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
                  placeholder="예: 🧹 대청소, 🥬 김치 담금, 📢 전단지 배포"
                  className="flex-1 px-3 py-1.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-teal-500"
                />
                <button
                  type="button"
                  onClick={handleAddCustomTag}
                  className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl whitespace-nowrap"
                >
                  추가
                </button>
              </div>
            )}
          </div>

          {/* 4열: 간단 메모 */}
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">
              📝 간단 메모 (오늘 다녀간 손님 특징 · 거리 유동 느낌 · 조리 특이사항)
            </label>
            <textarea
              rows={3}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="예: 오전 11시~1시 사이 어르신·주부 유동 많음 / 고기곰탕 단골 손님 재방문, 2팩 구매 / 사골 3kg 2차까지 우림"
              className="w-full p-3 bg-gray-50 border border-gray-300 rounded-xl text-sm text-gray-900 leading-relaxed resize-y focus:bg-white focus:ring-2 focus:ring-teal-500 outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 bg-teal-600 hover:bg-teal-700 disabled:bg-gray-300 text-white font-bold rounded-xl text-sm shadow-sm transition-colors cursor-pointer"
          >
            {saving
              ? '저장 중...'
              : editingId
              ? '수정한 일지 저장하기'
              : '업무일지 저장하기'}
          </button>
        </form>
      </div>

      {/* ==================== 3. 날짜별 업무일지 타임라인 (패턴 필터 + 검색) ==================== */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-gray-900 tracking-tight">
              업무일지 기록 ({filteredEntries.length}건)
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              특정 태그(예: 곰탕 끓임, 고기육수 끓임)를 선택하면 며칠 간격으로 했는지 바로 보입니다
            </p>
          </div>
          {(filterTag !== 'all' || filterWeather || filterTraffic || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setFilterTag('all');
                setFilterWeather('');
                setFilterTraffic('');
                setSearchQuery('');
              }}
              className="text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-3 py-1.5 rounded-lg self-start sm:self-auto whitespace-nowrap"
            >
              필터 초기화 ✕
            </button>
          )}
        </div>

        {/* 태그별 필터 + 날씨 필터 + 검색창 */}
        <div className="space-y-2.5 bg-gray-50/80 p-3 rounded-xl border border-gray-200">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setFilterTag('all')}
              className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors ${
                filterTag === 'all'
                  ? 'bg-slate-800 text-white border-slate-800'
                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
              }`}
            >
              전체
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setFilterTag(filterTag === tag ? 'all' : tag)}
                className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors ${
                  filterTag === tag
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                }`}
              >
                {tag}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="flex items-center gap-1 flex-wrap">
              {WEATHER_OPTIONS.map((w) => (
                <button
                  key={w.value}
                  type="button"
                  onClick={() =>
                    setFilterWeather(filterWeather === w.value ? '' : w.value)
                  }
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                    filterWeather === w.value
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  {w.icon} {w.label}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="메모, 고객, 요일, 키워드 검색 (예: 단골, 어르신, 사골...)"
              className="flex-1 px-3 py-1.5 bg-white border border-gray-300 rounded-xl text-xs sm:text-sm outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>

        {/* 타임라인 리스트 (컴팩트 1줄 요약 · 클릭 시 내용 펼침 · 5건씩 페이지네이션) */}
        {initialLoading ? (
          <div className="py-10 text-center text-xs text-gray-400">
            업무일지를 불러오는 중...
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="py-10 text-center text-xs text-gray-400 bg-gray-50 rounded-xl border border-dashed border-gray-200">
            {entries.length === 0
              ? '아직 작성된 본점 업무일지가 없습니다. 위에서 오늘의 첫 기록을 남겨보세요!'
              : '선택하신 조건에 해당하는 기록이 없습니다.'}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden bg-white">
              {paginatedEntries.map((item, idx) => {
                const isExpanded = expandedIds.includes(item.id);
                const weatherMeta = WEATHER_OPTIONS.find((w) => w.value === item.weather);
                const trafficMeta = TRAFFIC_OPTIONS.find((t) => t.value === item.footTraffic);
                const conv =
                  item.visitedCount > 0
                    ? Math.round((item.buyerCount / item.visitedCount) * 100)
                    : 0;

                // 특정 태그 필터 중일 때 직전(더 오래된) 기록과의 일수 간격 계산
                const globalIdx = (safePage - 1) * PAGE_SIZE + idx;
                const prevOlderItem = filteredEntries[globalIdx + 1];
                const gapDays =
                  filterTag !== 'all' && prevOlderItem
                    ? diffDays(prevOlderItem.date, item.date)
                    : null;

                const firstLineMemo = (item.memo || '').split('\n')[0].trim();

                return (
                  <div
                    key={item.id}
                    className={`transition-colors ${
                      isExpanded ? 'bg-teal-50/25' : 'bg-white hover:bg-gray-50/80'
                    }`}
                  >
                    {/* 1줄 컴팩트 요약 행 (클릭해서 펼치기/접기) */}
                    <button
                      type="button"
                      onClick={() => toggleExpand(item.id)}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left"
                    >
                      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 overflow-hidden">
                        <span className="text-xs sm:text-sm font-extrabold text-gray-900 tabular-nums whitespace-nowrap shrink-0">
                          {item.date} ({getDayOfWeek(item.date)})
                        </span>

                        {gapDays !== null && gapDays > 0 && (
                          <span className="text-[10.5px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded-full tabular-nums whitespace-nowrap shrink-0">
                            +{gapDays}일
                          </span>
                        )}

                        {weatherMeta && (
                          <span className="text-[11px] font-bold bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded-md whitespace-nowrap shrink-0">
                            {weatherMeta.icon} {weatherMeta.label}
                          </span>
                        )}

                        {trafficMeta && (
                          <span
                            className={`text-[11px] font-bold px-1.5 py-0.5 rounded-md border whitespace-nowrap shrink-0 ${trafficMeta.badgeClass}`}
                          >
                            {trafficMeta.value}
                          </span>
                        )}

                        {(item.visitedCount > 0 || item.buyerCount > 0) && (
                          <span className="text-[11px] font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-md tabular-nums whitespace-nowrap shrink-0">
                            방문 {item.visitedCount} · 구매 {item.buyerCount}
                            {item.visitedCount > 0 ? ` (${conv}%)` : ''}
                          </span>
                        )}

                        {Array.isArray(item.tags) && item.tags.length > 0 && (
                          <span className="hidden sm:inline-block text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200/80 px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                            {item.tags[0]}
                            {item.tags.length > 1 ? ` +${item.tags.length - 1}` : ''}
                          </span>
                        )}

                        {firstLineMemo && !isExpanded && (
                          <span className="text-xs text-gray-500 truncate min-w-0">
                            {firstLineMemo}
                          </span>
                        )}
                      </div>

                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                          isExpanded
                            ? 'bg-teal-600 text-white border-teal-600'
                            : 'bg-gray-50 text-gray-500 border-gray-200'
                        }`}
                      >
                        {isExpanded ? '접기 ▲' : '내용 ▼'}
                      </span>
                    </button>

                    {/* 펼쳤을 때 보이는 상세 내용 + 수정/삭제 */}
                    {isExpanded && (
                      <div className="px-3.5 pb-3.5 pt-1 border-t border-gray-100/90 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {Array.isArray(item.tags) && item.tags.length > 0 ? (
                              item.tags.map((t) => (
                                <span
                                  key={t}
                                  className="text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200/80 px-2.5 py-0.5 rounded-full"
                                >
                                  {t}
                                </span>
                              ))
                            ) : (
                              <span className="text-[11px] text-gray-400">선택된 태그 없음</span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleEdit(item)}
                              className="text-[11px] font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-md"
                            >
                              수정
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item.id)}
                              className="text-[11px] font-bold text-red-600 bg-red-50 hover:bg-red-100 px-2.5 py-1 rounded-md"
                            >
                              삭제
                            </button>
                          </div>
                        </div>

                        {item.memo ? (
                          <div className="text-xs sm:text-sm text-gray-800 leading-relaxed whitespace-pre-wrap bg-white border border-gray-200/80 rounded-xl px-3.5 py-2.5">
                            {item.memo}
                          </div>
                        ) : (
                          <div className="text-xs text-gray-400 italic px-1">
                            작성된 메모 내용이 없습니다.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 페이지네이션 (5건 단위) */}
            <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
              <span className="text-xs font-semibold text-gray-500 tabular-nums">
                총 {filteredEntries.length}건 · {safePage} / {totalPages} 페이지
              </span>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  이전
                </button>

                {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => setCurrentPage(pageNum)}
                    className={`min-w-[30px] h-[30px] px-2 rounded-lg text-xs font-extrabold border tabular-nums transition-colors ${
                      pageNum === safePage
                        ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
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
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  다음
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
