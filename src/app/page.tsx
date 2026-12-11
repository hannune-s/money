"use client";

import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import {
  GOMTANG_SUPPLY_STORAGE_DATE,
  GomtangSupplyEntry,
} from '@/components/GomtangSupplySection';

const QUICK_LINKS_STORAGE_DATE = '1970-01-08';
const PINNED_MEMO_STORAGE_DATE = '1970-01-09';

interface QuickLinkItem {
  id: string;
  title: string;
  url: string;
}

const formatExternalUrl = (rawUrl: string) => {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '#';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
};

const renderTextWithLinks = (text: string) => {
  return String(text)
    .split(/(https?:\/\/[^\s]+|www\.[^\s]+)/gi)
    .map((part, idx) => {
      if (/^(https?:\/\/[^\s]+|www\.[^\s]+)$/i.test(part)) {
        const href = /^https?:\/\//i.test(part) ? part : `https://${part}`;
        return (
          <a
            key={idx}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-indigo-600 hover:text-indigo-800 underline underline-offset-2 font-semibold break-all"
          >
            {part}
          </a>
        );
      }
      return <span key={idx}>{part}</span>;
    });
};

export default function FinancesDashboardPage() {
  const [data, setData] = useState<any>(null);
  const [quickLinks, setQuickLinks] = useState<QuickLinkItem[]>([]);
  const [pinnedMemo, setPinnedMemo] = useState('');
  const [gomtangRecords, setGomtangRecords] = useState<GomtangSupplyEntry[]>([]);
  const [isGomtangHistoryOpen, setIsGomtangHistoryOpen] = useState(false);
  const [gomtangPage, setGomtangPage] = useState(1);
  const [loading, setLoading] = useState(true);
  
  const getKstDate = () => {
    const now = new Date();
    const kst = new Date(now.getTime() + (9 * 60 * 60 * 1000));
    return kst.toISOString().split('T')[0];
  };
  const targetDate = getKstDate();
  
  const dateOptions: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' };
  const displayDate = new Date(new Date().getTime() + (9 * 60 * 60 * 1000)).toLocaleDateString('ko-KR', dateOptions);

  const formatNumber = (num: number) => num.toLocaleString('ko-KR');

  const loadQuickLinks = async () => {
    try {
      const { data: qlData } = await supabase
        .from('money_finances')
        .select('memo')
        .eq('target_date', QUICK_LINKS_STORAGE_DATE)
        .maybeSingle();

      if (qlData && qlData.memo) {
        const parsed = JSON.parse(qlData.memo);
        if (Array.isArray(parsed)) {
          setQuickLinks(parsed);
          return;
        }
      }
      const local = localStorage.getItem('money_quick_links');
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) {
          setQuickLinks(parsed);
          return;
        }
      }
      setQuickLinks([{ id: 'ql-default-1', title: '일품한우', url: 'https://www.ilpoomhanwoo.com/' }]);
    } catch {
      setQuickLinks([{ id: 'ql-default-1', title: '일품한우', url: 'https://www.ilpoomhanwoo.com/' }]);
    }
  };

  const loadPinnedMemo = async () => {
    try {
      const local = localStorage.getItem('money_pinned_memo');
      if (local !== null) {
        setPinnedMemo(local);
      }
      const { data: pmData } = await supabase
        .from('money_finances')
        .select('memo')
        .eq('target_date', PINNED_MEMO_STORAGE_DATE)
        .maybeSingle();

      if (pmData && typeof pmData.memo === 'string') {
        setPinnedMemo(pmData.memo);
        localStorage.setItem('money_pinned_memo', pmData.memo);
      }
    } catch {
      // ignore
    }
  };

  const loadGomtangSupply = async () => {
    try {
      const local = localStorage.getItem('money_gomtang_supply_data');
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) setGomtangRecords(parsed);
      }
      const { data: gsData } = await supabase
        .from('money_finances')
        .select('memo')
        .eq('target_date', GOMTANG_SUPPLY_STORAGE_DATE)
        .maybeSingle();

      if (gsData?.memo) {
        const parsed = JSON.parse(gsData.memo);
        if (Array.isArray(parsed)) {
          setGomtangRecords(parsed);
          localStorage.setItem('money_gomtang_supply_data', JSON.stringify(parsed));
        }
      }
    } catch {
      // ignore
    }
  };

  const todayMonth = targetDate.slice(0, 7);
  const [selectedGomtangMonth, setSelectedGomtangMonth] = useState<string>(todayMonth);

  const availableGomtangMonths = useMemo(() => {
    const set = new Set<string>([todayMonth]);
    gomtangRecords.forEach((r) => {
      if (r.date && r.date.length >= 7) set.add(r.date.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [gomtangRecords, todayMonth]);

  const currentMonth = selectedGomtangMonth;
  const currentMonthLabel =
    currentMonth === 'all'
      ? '전체'
      : currentMonth.length === 7
      ? `${Number(currentMonth.split('-')[1])}월`
      : '이번 달';

  const gomtangMonthRecords = useMemo(() => {
    const filtered =
      currentMonth === 'all'
        ? gomtangRecords
        : gomtangRecords.filter((r) => r.date.startsWith(currentMonth));
    return [...filtered].sort((a, b) => b.date.localeCompare(a.date));
  }, [gomtangRecords, currentMonth]);

  const gomtangTodayRecord = useMemo(() => {
    return gomtangRecords.find((r) => r.date === targetDate) || null;
  }, [gomtangRecords, targetDate]);

  const gomtangSummary = useMemo(() => {
    let totalBoneKg = 0;
    let totalBoneAmount = 0;
    let totalMeatKg = 0;
    let totalMeatAmount = 0;
    let totalYuksuPacks = 0;
    let totalYuksuSales = 0;
    let totalGogiPacks = 0;
    let totalGogiSales = 0;
    gomtangMonthRecords.forEach((r) => {
      totalBoneKg += Number(r.boneKg) || 0;
      totalBoneAmount += Number(r.boneAmount) || 0;
      totalMeatKg += Number(r.meatKg) || 0;
      totalMeatAmount += Number(r.meatAmount) || 0;
      totalYuksuPacks += Number(r.yuksuPacks) || 0;
      totalYuksuSales += Number(r.yuksuSales) || 0;
      totalGogiPacks += Number(r.gogiPacks) || 0;
      totalGogiSales += Number(r.gogiSales) || 0;
    });
    return {
      totalBoneKg: Number(totalBoneKg.toFixed(1)),
      totalBoneAmount,
      totalMeatKg: Number(totalMeatKg.toFixed(1)),
      totalMeatAmount,
      totalPurchase: totalBoneAmount + totalMeatAmount,
      totalYuksuPacks,
      totalYuksuSales,
      totalGogiPacks,
      totalGogiSales,
      totalSales: totalYuksuSales + totalGogiSales,
      count: gomtangMonthRecords.length,
    };
  }, [gomtangMonthRecords]);

  const GOMTANG_PAGE_SIZE = 5;
  const gomtangTotalPages = Math.max(1, Math.ceil(gomtangMonthRecords.length / GOMTANG_PAGE_SIZE));
  const safeGomtangPage = Math.min(gomtangPage, gomtangTotalPages);
  const paginatedGomtangRecords = useMemo(() => {
    const start = (safeGomtangPage - 1) * GOMTANG_PAGE_SIZE;
    return gomtangMonthRecords.slice(start, start + GOMTANG_PAGE_SIZE);
  }, [gomtangMonthRecords, safeGomtangPage]);

  const loadDashboard = async () => {
    try {
      const { data: financeData, error } = await supabase
        .from('money_finances')
        .select('*')
        .eq('target_date', targetDate)
        .single();
        
      if (error || !financeData) {
        setData(null);
      } else {
        setData(financeData);
      }
    } catch (e) {
      console.error(e);
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  const [isAuthed, setIsAuthed] = useState(false);
  const [pin, setPin] = useState('');
  const [checkingPin, setCheckingPin] = useState(false);
  const [isBalanceVisible, setIsBalanceVisible] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckingPin(true);
    const { verifyDashboardPin } = await import('./admin/actions');
    const isValid = await verifyDashboardPin(pin);
    if (isValid) {
      setIsAuthed(true);
      sessionStorage.setItem('finance_dashboard_authed', 'true');
    } else {
      alert('비밀번호가 일치하지 않습니다.');
      setPin('');
    }
    setCheckingPin(false);
  };

  useEffect(() => {
    if (sessionStorage.getItem('finance_dashboard_authed') === 'true') {
      setIsAuthed(true);
    }
  }, []);

  useEffect(() => {
    if (!isAuthed) return;
    loadDashboard();
    loadQuickLinks();
    loadPinnedMemo();
    loadGomtangSupply();

    // 실시간 구독
    const channel = supabase
      .channel('schema-db-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'money_finances' },
        (payload) => {
          const changedDate = payload.new ? (payload.new as any).target_date : null;
          if (changedDate === targetDate) {
            loadDashboard();
          } else if (changedDate === QUICK_LINKS_STORAGE_DATE) {
            loadQuickLinks();
          } else if (changedDate === PINNED_MEMO_STORAGE_DATE) {
            loadPinnedMemo();
          } else if (changedDate === GOMTANG_SUPPLY_STORAGE_DATE) {
            loadGomtangSupply();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isAuthed]);

  if (!isAuthed) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4 font-sans pb-24">
        <form onSubmit={handleLogin} className="bg-white p-8 rounded-3xl shadow-xl border border-gray-100 w-full max-w-sm flex flex-col items-center">
          <div className="w-12 h-12 bg-indigo-100 rounded-full flex items-center justify-center mb-4">
            <span className="text-2xl">🔒</span>
          </div>
          <h2 className="text-2xl font-extrabold text-gray-900 mb-2">일일잔고현황</h2>
          <p className="text-sm text-gray-500 mb-8 text-center">보호된 페이지입니다.<br/>비밀번호 4자리를 입력해주세요.</p>
          
          <input 
            type="password" 
            maxLength={4}
            value={pin}
            onChange={e => setPin(e.target.value.replace(/[^0-9]/g, ''))}
            className="w-full text-center text-3xl tracking-[0.5em] p-4 bg-gray-50 border border-gray-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-indigo-500 mb-6 font-mono transition-shadow"
            placeholder="****"
            autoFocus
          />
          <button type="submit" disabled={checkingPin || pin.length < 4} className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-300 text-white font-bold rounded-2xl transition-colors shadow-sm">
            확인
          </button>
        </form>
        <style>{`nav { display: none !important; }`}</style>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 p-4 sm:p-8 font-sans pb-24">
      <div className="max-w-3xl mx-auto bg-white rounded-2xl shadow-xl overflow-hidden border border-gray-100">
        {/* 헤더 영역 */}
        <div className="bg-indigo-600 p-6 sm:p-8 text-white text-center relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-full bg-indigo-700 opacity-20 transform -skew-y-3 origin-top-left"></div>
          <h1 className="text-2xl sm:text-3xl font-extrabold relative z-10">📊 일일잔고현황</h1>
          <p className="mt-2 text-indigo-100 font-medium relative z-10">{displayDate}</p>
        </div>

        <div className="p-4 sm:p-8">
          {/* 곰탕 매입 · 매출 요약 카드 (읽기 전용 · 월 누계) */}
          <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden mb-5 sm:mb-6 shadow-2xs">
            <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-gray-100 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-gray-900 tracking-tight">
                  곰탕 매입 · 매출
                </h2>
                <span className="hidden sm:inline text-xs font-semibold text-gray-400">
                  {currentMonth === 'all'
                    ? '전체 누적 합계'
                    : `${currentMonth.split('-')[0]}년 ${currentMonthLabel} 누계`}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <select
                  value={selectedGomtangMonth}
                  onChange={(e) => {
                    setSelectedGomtangMonth(e.target.value);
                    setGomtangPage(1);
                  }}
                  className="text-xs font-semibold text-gray-700 px-2 sm:px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 outline-none cursor-pointer"
                >
                  {availableGomtangMonths.map((m) => (
                    <option key={m} value={m}>
                      {m.split('-')[0]}년 {Number(m.split('-')[1])}월
                    </option>
                  ))}
                  <option value="all">전체 누계</option>
                </select>

                {gomtangSummary.count > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsGomtangHistoryOpen((prev) => !prev)}
                    className="text-xs font-semibold text-gray-600 hover:text-gray-900 px-2 sm:px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 transition-colors whitespace-nowrap"
                  >
                    {isGomtangHistoryOpen
                      ? '내역 닫기'
                      : `일별 내역 (${gomtangSummary.count})`}
                  </button>
                )}
              </div>
            </div>

            {(() => {
              const todayYuksuPacks = Number(gomtangTodayRecord?.yuksuPacks) || 0;
              const todayYuksuSales = Number(gomtangTodayRecord?.yuksuSales) || 0;
              const todayGogiPacks = Number(gomtangTodayRecord?.gogiPacks) || 0;
              const todayGogiSales = Number(gomtangTodayRecord?.gogiSales) || 0;
              const todayTotalPacks = todayYuksuPacks + todayGogiPacks;
              const todaySales = todayYuksuSales + todayGogiSales;
              const todayPurchase =
                (Number(gomtangTodayRecord?.boneAmount) || 0) +
                (Number(gomtangTodayRecord?.meatAmount) || 0);

              return (
                <div className="px-3.5 sm:px-5 py-2.5 sm:py-3.5 bg-emerald-50/45 border-b border-emerald-100 tabular-nums">
                  <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                    <div className="flex items-center gap-1.5 sm:gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[11px] font-bold tracking-tight">
                        오늘 {targetDate.slice(5).replace('-', '/')}
                      </span>
                      <span className="text-xs sm:text-sm font-extrabold text-emerald-950 tracking-tight">
                        당일 매출
                      </span>
                    </div>
                    {todayPurchase > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200/90 text-[11px] sm:text-xs font-bold text-amber-900">
                        <span className="text-amber-700 font-semibold">당일 매입</span>
                        <span>{formatNumber(todayPurchase)}원</span>
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
                    {/* 모바일에서는 당일 매출 합계를 맨 위 1줄로 강조, PC에서는 오른쪽 3번째 칸 */}
                    <div className="col-span-2 sm:col-span-1 sm:order-3 bg-emerald-100/75 border border-emerald-300/80 rounded-xl px-3 sm:px-3.5 py-2 sm:py-2.5 shadow-2xs flex items-center justify-between sm:block">
                      <div className="flex items-center sm:justify-between gap-1.5">
                        <span className="text-xs font-bold text-emerald-900">당일 매출 합계</span>
                        <span className="text-[11px] font-bold text-emerald-800 bg-white/80 px-1.5 py-0.5 rounded-md">
                          총 {todayTotalPacks}팩
                        </span>
                      </div>
                      <div className="sm:mt-1 text-lg sm:text-2xl font-extrabold text-emerald-800 tracking-tight">
                        {formatNumber(todaySales)}
                        <span className="text-xs font-bold text-emerald-700 ml-0.5">원</span>
                      </div>
                    </div>

                    <div className="sm:order-1 bg-white border border-sky-200/80 rounded-xl px-3 sm:px-3.5 py-2 sm:py-2.5 shadow-2xs">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] sm:text-xs font-bold text-sky-800">육수곰탕</span>
                        <span className="text-[10px] sm:text-[11px] font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded-md">
                          {todayYuksuPacks}팩
                        </span>
                      </div>
                      <div className="mt-0.5 sm:mt-1 text-base sm:text-xl font-extrabold text-sky-950">
                        {formatNumber(todayYuksuSales)}
                        <span className="text-[11px] sm:text-xs font-semibold text-sky-700/80 ml-0.5">원</span>
                      </div>
                    </div>

                    <div className="sm:order-2 bg-white border border-indigo-200/80 rounded-xl px-3 sm:px-3.5 py-2 sm:py-2.5 shadow-2xs">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] sm:text-xs font-bold text-indigo-800">고기곰탕</span>
                        <span className="text-[10px] sm:text-[11px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded-md">
                          {todayGogiPacks}팩
                        </span>
                      </div>
                      <div className="mt-0.5 sm:mt-1 text-base sm:text-xl font-extrabold text-indigo-950">
                        {formatNumber(todayGogiSales)}
                        <span className="text-[11px] sm:text-xs font-semibold text-indigo-700/80 ml-0.5">원</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="px-3.5 sm:px-5 py-1.5 bg-gray-50/70 border-b border-gray-100 flex items-center justify-between">
              <span className="text-[11px] font-bold text-gray-500">
                {currentMonth === 'all'
                  ? '전체 누계 현황'
                  : `${currentMonth.split('-')[0]}년 ${currentMonthLabel} 누계 현황`}
              </span>
            </div>

            {/* 1행: 매입 누계 (모바일 2칸+1줄 합계, PC 3칸) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 border-b border-gray-100">
              <div className="px-3 sm:px-5 py-2 sm:py-3 bg-amber-50/50 border-b sm:border-b-0 border-r border-gray-100">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] sm:text-xs font-bold text-amber-800">사골 매입</span>
                  <span className="text-[10px] sm:text-[11px] font-semibold text-amber-700/80 tabular-nums">
                    {gomtangSummary.totalBoneKg}kg
                  </span>
                </div>
                <div className="mt-0.5 sm:mt-1 text-base sm:text-xl font-extrabold text-amber-950 tabular-nums">
                  {formatNumber(gomtangSummary.totalBoneAmount)}
                  <span className="text-[11px] sm:text-xs font-semibold text-amber-700/80 ml-0.5">원</span>
                </div>
              </div>

              <div className="px-3 sm:px-5 py-2 sm:py-3 bg-rose-50/45 border-b sm:border-b-0 sm:border-r border-gray-100">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] sm:text-xs font-bold text-rose-800">고기 매입</span>
                  <span className="text-[10px] sm:text-[11px] font-semibold text-rose-700/80 tabular-nums">
                    {gomtangSummary.totalMeatKg}kg
                  </span>
                </div>
                <div className="mt-0.5 sm:mt-1 text-base sm:text-xl font-extrabold text-rose-950 tabular-nums">
                  {formatNumber(gomtangSummary.totalMeatAmount)}
                  <span className="text-[11px] sm:text-xs font-semibold text-rose-700/80 ml-0.5">원</span>
                </div>
              </div>

              <div className="col-span-2 sm:col-span-1 px-3 sm:px-5 py-2 sm:py-3 bg-stone-100/75 flex items-center justify-between sm:block">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold text-stone-700">
                    {currentMonthLabel} 매입 누계 (계산서)
                  </span>
                </div>
                <div className="sm:mt-1 text-base sm:text-2xl font-extrabold text-stone-900 tabular-nums tracking-tight">
                  {formatNumber(gomtangSummary.totalPurchase)}
                  <span className="text-xs font-semibold text-stone-500 ml-0.5">원</span>
                </div>
              </div>
            </div>

            {/* 2행: 매출 누계 (모바일 2칸+1줄 합계, PC 3칸) */}
            <div className="grid grid-cols-2 sm:grid-cols-3">
              <div className="px-3 sm:px-5 py-2 sm:py-3 bg-sky-50/45 border-b sm:border-b-0 border-r border-gray-100">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] sm:text-xs font-bold text-sky-800">육수 매출 누계</span>
                  {gomtangSummary.totalYuksuPacks > 0 && (
                    <span className="text-[10px] sm:text-[11px] font-semibold text-sky-700/80 tabular-nums">
                      {formatNumber(gomtangSummary.totalYuksuPacks)}팩
                    </span>
                  )}
                </div>
                <div className="mt-0.5 sm:mt-1 text-base sm:text-xl font-extrabold text-sky-950 tabular-nums">
                  {formatNumber(gomtangSummary.totalYuksuSales)}
                  <span className="text-[11px] sm:text-xs font-semibold text-sky-700/80 ml-0.5">원</span>
                </div>
              </div>

              <div className="px-3 sm:px-5 py-2 sm:py-3 bg-indigo-50/45 border-b sm:border-b-0 sm:border-r border-gray-100">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] sm:text-xs font-bold text-indigo-800">고기 매출 누계</span>
                  {gomtangSummary.totalGogiPacks > 0 && (
                    <span className="text-[10px] sm:text-[11px] font-semibold text-indigo-700/80 tabular-nums">
                      {formatNumber(gomtangSummary.totalGogiPacks)}팩
                    </span>
                  )}
                </div>
                <div className="mt-0.5 sm:mt-1 text-base sm:text-xl font-extrabold text-indigo-950 tabular-nums">
                  {formatNumber(gomtangSummary.totalGogiSales)}
                  <span className="text-[11px] sm:text-xs font-semibold text-indigo-700/80 ml-0.5">원</span>
                </div>
              </div>

              <div className="col-span-2 sm:col-span-1 px-3 sm:px-5 py-2 sm:py-3 bg-emerald-50/55 flex items-center justify-between sm:block">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold text-emerald-800">
                    {currentMonthLabel} 매출 누계 합계
                  </span>
                </div>
                <div className="sm:mt-1 text-lg sm:text-2xl font-extrabold text-emerald-700 tabular-nums tracking-tight">
                  {formatNumber(gomtangSummary.totalSales)}
                  <span className="text-xs font-semibold text-emerald-600/80 ml-0.5">원</span>
                </div>
              </div>
            </div>

            {isGomtangHistoryOpen && gomtangMonthRecords.length > 0 && (
              <div className="border-t border-gray-100 bg-gray-50/50 p-4 space-y-2.5">
                <div className="overflow-x-auto bg-white border border-gray-200 rounded-xl">
                  <table className="w-full text-xs text-left tabular-nums">
                    <thead className="bg-gray-50 text-gray-500 border-b border-gray-100">
                      <tr>
                        <th className="py-2 pl-3.5 pr-2 font-semibold">날짜</th>
                        <th className="py-2 px-2 font-semibold text-right">매입 (사골/고기)</th>
                        <th className="py-2 pl-2 pr-3.5 font-semibold text-right">매출 (육수/고기)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {paginatedGomtangRecords.map((r) => {
                        const rowPurchase = (r.boneAmount || 0) + (r.meatAmount || 0);
                        const rowSales = (r.yuksuSales || 0) + (r.gogiSales || 0);
                        return (
                          <tr key={r.date}>
                            <td className="py-2.5 pl-3.5 pr-2 font-bold text-gray-900 whitespace-nowrap">
                              {r.date}
                            </td>
                            <td className="py-2.5 px-2 text-right whitespace-nowrap">
                              {rowPurchase > 0 || r.boneKg > 0 || r.meatKg > 0 ? (
                                <div>
                                  <div className="font-bold text-gray-900">
                                    {formatNumber(rowPurchase)}원
                                  </div>
                                  <div className="text-[11px] text-gray-400">
                                    {r.boneAmount > 0 || r.boneKg > 0
                                      ? `사골 ${r.boneKg}kg(${formatNumber(r.boneAmount)})`
                                      : ''}
                                    {(r.boneAmount > 0 || r.boneKg > 0) &&
                                    (r.meatAmount > 0 || r.meatKg > 0)
                                      ? ' · '
                                      : ''}
                                    {r.meatAmount > 0 || r.meatKg > 0
                                      ? `고기 ${r.meatKg}kg(${formatNumber(r.meatAmount)})`
                                      : ''}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-gray-300">-</span>
                              )}
                            </td>
                            <td className="py-2.5 pl-2 pr-3.5 text-right whitespace-nowrap">
                              {rowSales > 0 || (r.yuksuPacks || 0) > 0 || (r.gogiPacks || 0) > 0 ? (
                                <div>
                                  <div className="font-bold text-emerald-700">
                                    {formatNumber(rowSales)}원
                                  </div>
                                  <div className="text-[11px] text-gray-400">
                                    {(r.yuksuSales || 0) > 0 || (r.yuksuPacks || 0) > 0
                                      ? `육수 ${r.yuksuPacks || 0}팩(${formatNumber(r.yuksuSales || 0)})`
                                      : ''}
                                    {((r.yuksuSales || 0) > 0 || (r.yuksuPacks || 0) > 0) &&
                                    ((r.gogiSales || 0) > 0 || (r.gogiPacks || 0) > 0)
                                      ? ' · '
                                      : ''}
                                    {(r.gogiSales || 0) > 0 || (r.gogiPacks || 0) > 0
                                      ? `고기 ${r.gogiPacks || 0}팩(${formatNumber(r.gogiSales || 0)})`
                                      : ''}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-gray-300">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {gomtangTotalPages > 1 && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-gray-400 tabular-nums">
                      {safeGomtangPage} / {gomtangTotalPages} 페이지
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={safeGomtangPage <= 1}
                        onClick={() => setGomtangPage((p) => Math.max(1, p - 1))}
                        className="px-2.5 h-7 rounded-md text-xs font-semibold border border-gray-200 bg-white disabled:opacity-35"
                      >
                        이전
                      </button>
                      <button
                        type="button"
                        disabled={safeGomtangPage >= gomtangTotalPages}
                        onClick={() =>
                          setGomtangPage((p) => Math.min(gomtangTotalPages, p + 1))
                        }
                        className="px-2.5 h-7 rounded-md text-xs font-semibold border border-gray-200 bg-white disabled:opacity-35"
                      >
                        다음
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 고정 전달사항 카드 (날짜와 무관하게 상시 표시) */}
          {pinnedMemo.trim() && (
            <div className="bg-orange-50/90 border border-orange-200 rounded-2xl p-5 sm:p-6 mb-6 shadow-sm">
              <div className="flex items-center gap-2 mb-3 flex-wrap">
                <h2 className="text-orange-900 text-base sm:text-lg font-extrabold tracking-wide flex items-center">
                  <span className="mr-2">📌</span> 고정 전달사항
                </h2>
                <span className="text-[11px] font-bold bg-orange-100 text-orange-800 border border-orange-200/80 px-2 py-0.5 rounded-full">
                  상시 확인 · 미해결
                </span>
              </div>
              <div className="text-gray-800 whitespace-pre-wrap leading-relaxed text-sm sm:text-base">
                {renderTextWithLinks(pinnedMemo)}
              </div>
            </div>
          )}

          {loading ? (
            <div className="text-center py-16">
              <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
              <p className="text-gray-500 font-medium animate-pulse">데이터를 불러오는 중입니다...</p>
            </div>
          ) : data ? (
            <div>
              {/* 일일 전달사항 메모 카드 */}
              {data.memo && (
                <div className="bg-yellow-50 border border-yellow-200 rounded-2xl p-5 sm:p-6 mb-6 shadow-sm">
                  <h2 className="text-yellow-800 text-base sm:text-lg font-extrabold mb-3 tracking-wide flex items-center">
                    <span className="mr-2">📝</span> 일일 전달사항
                  </h2>
                  <div className="text-gray-800 whitespace-pre-wrap leading-relaxed text-sm sm:text-base">
                    {renderTextWithLinks(data.memo)}
                  </div>
                </div>
              )}

              {/* 최종 잔고 하이라이트 */}
              <div className="bg-gradient-to-br from-green-50 to-green-100 border border-green-200 rounded-2xl p-8 mb-8 text-center shadow-sm">
                <h2 className="text-green-800 text-lg font-bold mb-3 tracking-wide">오늘의 최종 현잔고</h2>
                <p className="text-xs text-green-600 mb-2 font-medium opacity-80">(금액을 누르면 보입니다)</p>
                <div 
                  onClick={() => setIsBalanceVisible(!isBalanceVisible)}
                  className={`text-4xl sm:text-5xl font-semibold text-green-600 cursor-pointer transition-all duration-300 select-none ${
                    !isBalanceVisible ? 'blur-[10px] opacity-70' : 'drop-shadow-sm'
                  }`}
                >
                  {formatNumber(data.final_balance)} <span className="text-2xl sm:text-3xl font-medium">원</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                {/* 계좌 현황 표 */}
                <div className="bg-white border border-gray-100 rounded-xl overflow-hidden shadow-sm">
                  <div className="bg-blue-50 flex justify-between items-center p-4 border-b border-blue-100">
                    <h3 className="text-lg font-bold text-blue-800">🏦 법인계좌 잔고</h3>
                    <span className="text-sm font-bold text-blue-600 bg-blue-100 px-3 py-1 rounded-full">
                      총액 {formatNumber(data.total_account_balance)}원
                    </span>
                  </div>
                  <table className="w-full text-left border-collapse">
                    <tbody className="divide-y divide-gray-100">
                      {data.accounts && data.accounts.length > 0 ? (
                        data.accounts.map((acc: any, i: number) => (
                          <tr key={i} className="hover:bg-gray-50 transition-colors">
                            <td className="py-4 px-5 text-gray-600 font-medium">{acc.name}</td>
                            <td className="py-4 px-5 text-right font-bold text-gray-900">{formatNumber(acc.balance)}</td>
                          </tr>
                        ))
                      ) : (
                        <tr><td colSpan={2} className="py-8 text-center text-gray-400">등록된 계좌가 없습니다.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* 지출 현황 표 */}
                <div className="bg-white border border-gray-100 rounded-xl overflow-hidden shadow-sm">
                  <div className="bg-red-50 flex justify-between items-center p-4 border-b border-red-100">
                    <h3 className="text-lg font-bold text-red-800">💳 당일 지출 내역</h3>
                    <span className="text-sm font-bold text-red-600 bg-red-100 px-3 py-1 rounded-full">
                      합계 {formatNumber(data.total_expenditure)}원
                    </span>
                  </div>
                  <table className="w-full text-left border-collapse">
                    <tbody className="divide-y divide-gray-100">
                      {data.expenditures && data.expenditures.length > 0 ? (
                        data.expenditures.map((exp: any, i: number) => (
                          <tr key={i} className="hover:bg-gray-50 transition-colors">
                            <td className="py-4 px-5 text-gray-600 font-medium">{exp.name}</td>
                            <td className="py-4 px-5 text-right font-bold text-gray-900">{formatNumber(exp.amount)}</td>
                          </tr>
                        ))
                      ) : (
                        <tr><td colSpan={2} className="py-8 text-center text-gray-400">지출 내역이 없습니다.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              
              <div className="mt-8 pt-4 border-t border-gray-100 text-right flex justify-between items-center text-sm">
                <span className="text-indigo-500 font-semibold flex items-center gap-1">
                  <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-indigo-500"></span>
                  </span>
                  실시간 연동 중
                </span>
                <span className="text-gray-400 font-medium">마지막 업데이트: {new Date(data.created_at).toLocaleTimeString('ko-KR')}</span>
              </div>
            </div>
          ) : (
            <div className="text-center py-20 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
              <div className="text-5xl mb-4">📭</div>
              <p className="text-xl text-gray-700 font-bold mb-2">오늘 입력된 자금 현황이 없습니다.</p>
              <p className="text-gray-500">관리자가 데이터를 등록하면 자동으로 반영됩니다.</p>
            </div>
          )}
        </div>
      </div>
      <style>{`nav { display: none !important; }`}</style>
    </div>
  );
}
