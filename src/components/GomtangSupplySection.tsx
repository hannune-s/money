"use client";

import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';

export const GOMTANG_SUPPLY_STORAGE_DATE = '1970-01-14';

export interface GomtangSupplyEntry {
  date: string; // YYYY-MM-DD (날짜당 1건)
  // 매입 (지점 → 곰탕가게 계산서 발행용)
  boneKg: number;
  boneAmount: number;
  meatKg: number;
  meatAmount: number;
  // 매출 (곰탕가게 일별 매출)
  yuksuPacks?: number;
  yuksuSales?: number;
  gogiPacks?: number;
  gogiSales?: number;
  updatedAt: string;
}

interface GomtangSupplySectionProps {
  targetDate: string;
  onSelectDate?: (date: string) => void;
}

export default function GomtangSupplySection({
  targetDate,
  onSelectDate,
}: GomtangSupplySectionProps) {
  const formatNumber = (num: number) => Math.round(num || 0).toLocaleString('ko-KR');
  const parseAmount = (str: string) =>
    parseInt(String(str || '0').replace(/[^0-9]/g, '') || '0', 10);
  const formatAmountInput = (val: string) => {
    const clean = val.replace(/[^0-9]/g, '');
    if (!clean) return '';
    return parseInt(clean, 10).toLocaleString('ko-KR');
  };

  const [records, setRecords] = useState<GomtangSupplyEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  // 선택 날짜 매입 입력 폼 상태
  const [boneKg, setBoneKg] = useState('');
  const [boneAmount, setBoneAmount] = useState('');
  const [meatKg, setMeatKg] = useState('');
  const [meatAmount, setMeatAmount] = useState('');

  // 선택 날짜 매출 입력 폼 상태
  const [yuksuPacks, setYuksuPacks] = useState('');
  const [yuksuSales, setYuksuSales] = useState('');
  const [gogiPacks, setGogiPacks] = useState('');
  const [gogiSales, setGogiSales] = useState('');

  // 일별 내역 펼치기 + 페이지네이션 (5건)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const PAGE_SIZE = 5;

  const currentMonth = targetDate.slice(0, 7); // YYYY-MM
  const currentMonthLabel =
    currentMonth.length === 7
      ? `${Number(currentMonth.split('-')[1])}월`
      : '이번 달';

  const saveAllToDb = async (next: GomtangSupplyEntry[]) => {
    setRecords(next);
    try {
      localStorage.setItem('money_gomtang_supply_data', JSON.stringify(next));
    } catch {
      // ignore
    }
    setSaving(true);
    try {
      const { error } = await supabase.from('money_finances').upsert(
        {
          target_date: GOMTANG_SUPPLY_STORAGE_DATE,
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
        console.error('Failed to sync gomtang supply to DB:', error);
      }
    } catch (e) {
      console.error('Failed to sync gomtang supply:', e);
    } finally {
      setSaving(false);
    }
  };

  const loadData = async () => {
    let localParsed: GomtangSupplyEntry[] | null = null;
    try {
      const raw = localStorage.getItem('money_gomtang_supply_data');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          localParsed = parsed;
          setRecords(parsed);
        }
      }
    } catch {
      // ignore
    }

    try {
      const { data } = await supabase
        .from('money_finances')
        .select('memo')
        .eq('target_date', GOMTANG_SUPPLY_STORAGE_DATE)
        .maybeSingle();

      if (data?.memo) {
        const parsed = JSON.parse(data.memo);
        if (Array.isArray(parsed)) {
          setRecords(parsed);
          localStorage.setItem('money_gomtang_supply_data', JSON.stringify(parsed));
        }
      } else if (localParsed && localParsed.length > 0) {
        await saveAllToDb(localParsed);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // 선택 날짜 변경 시 저장된 값 불러오기
  useEffect(() => {
    const found = records.find((r) => r.date === targetDate);
    if (found) {
      setBoneKg(found.boneKg > 0 ? String(found.boneKg) : '');
      setBoneAmount(found.boneAmount > 0 ? formatNumber(found.boneAmount) : '');
      setMeatKg(found.meatKg > 0 ? String(found.meatKg) : '');
      setMeatAmount(found.meatAmount > 0 ? formatNumber(found.meatAmount) : '');
      setYuksuPacks((found.yuksuPacks || 0) > 0 ? String(found.yuksuPacks) : '');
      setYuksuSales((found.yuksuSales || 0) > 0 ? formatNumber(found.yuksuSales || 0) : '');
      setGogiPacks((found.gogiPacks || 0) > 0 ? String(found.gogiPacks) : '');
      setGogiSales((found.gogiSales || 0) > 0 ? formatNumber(found.gogiSales || 0) : '');
    } else {
      setBoneKg('');
      setBoneAmount('');
      setMeatKg('');
      setMeatAmount('');
      setYuksuPacks('');
      setYuksuSales('');
      setGogiPacks('');
      setGogiSales('');
    }
  }, [targetDate, records]);

  useEffect(() => {
    setHistoryPage(1);
  }, [currentMonth]);

  // 현재 입력 중인 당일 매입/매출 합계
  const dailyPurchaseTotal = useMemo(
    () => parseAmount(boneAmount) + parseAmount(meatAmount),
    [boneAmount, meatAmount]
  );
  const dailySalesTotal = useMemo(
    () => parseAmount(yuksuSales) + parseAmount(gogiSales),
    [yuksuSales, gogiSales]
  );

  // 해당 월 기록 + 매입/매출 누계 계산
  const monthRecords = useMemo(() => {
    return records
      .filter((r) => r.date.startsWith(currentMonth))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [records, currentMonth]);

  const monthSummary = useMemo(() => {
    let totalBoneKg = 0;
    let totalBoneAmount = 0;
    let totalMeatKg = 0;
    let totalMeatAmount = 0;
    let totalYuksuPacks = 0;
    let totalYuksuSales = 0;
    let totalGogiPacks = 0;
    let totalGogiSales = 0;

    monthRecords.forEach((r) => {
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
      count: monthRecords.length,
    };
  }, [monthRecords]);

  const totalHistoryPages = Math.max(1, Math.ceil(monthRecords.length / PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const paginatedMonthRecords = useMemo(() => {
    const start = (safeHistoryPage - 1) * PAGE_SIZE;
    return monthRecords.slice(start, start + PAGE_SIZE);
  }, [monthRecords, safeHistoryPage]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const bKg = parseFloat(boneKg) || 0;
    const bAmt = parseAmount(boneAmount);
    const mKg = parseFloat(meatKg) || 0;
    const mAmt = parseAmount(meatAmount);
    const yPacks = parseAmount(yuksuPacks);
    const ySales = parseAmount(yuksuSales);
    const gPacks = parseAmount(gogiPacks);
    const gSales = parseAmount(gogiSales);

    let nextRecords: GomtangSupplyEntry[];
    if (
      bKg === 0 &&
      bAmt === 0 &&
      mKg === 0 &&
      mAmt === 0 &&
      yPacks === 0 &&
      ySales === 0 &&
      gPacks === 0 &&
      gSales === 0
    ) {
      nextRecords = records.filter((r) => r.date !== targetDate);
    } else {
      const entry: GomtangSupplyEntry = {
        date: targetDate,
        boneKg: bKg,
        boneAmount: bAmt,
        meatKg: mKg,
        meatAmount: mAmt,
        yuksuPacks: yPacks,
        yuksuSales: ySales,
        gogiPacks: gPacks,
        gogiSales: gSales,
        updatedAt: new Date().toISOString(),
      };
      const exists = records.some((r) => r.date === targetDate);
      nextRecords = exists
        ? records.map((r) => (r.date === targetDate ? entry : r))
        : [entry, ...records];
      nextRecords.sort((a, b) => b.date.localeCompare(a.date));
    }

    await saveAllToDb(nextRecords);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleDeleteEntry = async (dateToDelete: string) => {
    if (!confirm(`${dateToDelete} 곰탕 매입·매출 기록을 삭제하시겠습니까?`)) return;
    const nextRecords = records.filter((r) => r.date !== dateToDelete);
    await saveAllToDb(nextRecords);
  };

  const hasSavedForDate = records.some((r) => r.date === targetDate);

  return (
    <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-2xs">
      {/* 상단 헤더 */}
      <div className="px-4 sm:px-5 py-3 border-b border-gray-100 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <h2 className="text-sm sm:text-base font-bold text-gray-900 tracking-tight">
            곰탕 매입 · 매출
          </h2>
          <span className="text-xs font-semibold text-gray-400">
            {currentMonth.split('-')[0]}년 {currentMonthLabel} 누계
          </span>
        </div>

        <button
          type="button"
          onClick={() => setIsHistoryOpen((prev) => !prev)}
          className="text-xs font-semibold text-gray-600 hover:text-gray-900 px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 transition-colors whitespace-nowrap"
        >
          {isHistoryOpen
            ? '일별 내역 닫기'
            : `${currentMonthLabel} 일별 내역 (${monthSummary.count}건)`}
        </button>
      </div>

      {/* 1행: 곰탕 매입 누계 (모바일 2칸+1줄 합계, PC 3칸) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 border-b border-gray-100">
        <div className="px-3 sm:px-5 py-2 sm:py-3 bg-amber-50/50 border-b sm:border-b-0 border-r border-gray-100">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] sm:text-xs font-bold text-amber-800">사골 매입</span>
            <span className="text-[10px] sm:text-[11px] font-semibold text-amber-700/80 tabular-nums">
              {monthSummary.totalBoneKg}kg
            </span>
          </div>
          <div className="mt-0.5 sm:mt-1 text-base sm:text-xl font-extrabold text-amber-950 tabular-nums">
            {formatNumber(monthSummary.totalBoneAmount)}
            <span className="text-[11px] sm:text-xs font-semibold text-amber-700/80 ml-0.5">원</span>
          </div>
        </div>

        <div className="px-3 sm:px-5 py-2 sm:py-3 bg-rose-50/45 border-b sm:border-b-0 sm:border-r border-gray-100">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] sm:text-xs font-bold text-rose-800">고기 매입</span>
            <span className="text-[10px] sm:text-[11px] font-semibold text-rose-700/80 tabular-nums">
              {monthSummary.totalMeatKg}kg
            </span>
          </div>
          <div className="mt-0.5 sm:mt-1 text-base sm:text-xl font-extrabold text-rose-950 tabular-nums">
            {formatNumber(monthSummary.totalMeatAmount)}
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
            {formatNumber(monthSummary.totalPurchase)}
            <span className="text-xs font-semibold text-stone-500 ml-0.5">원</span>
          </div>
        </div>
      </div>

      {/* 2행: 곰탕 매출 누계 (모바일 2칸+1줄 합계, PC 3칸) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 border-b border-gray-100">
        <div className="px-3 sm:px-5 py-2 sm:py-3 bg-sky-50/45 border-b sm:border-b-0 border-r border-gray-100">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] sm:text-xs font-bold text-sky-800">육수 매출 누계</span>
            {monthSummary.totalYuksuPacks > 0 && (
              <span className="text-[10px] sm:text-[11px] font-semibold text-sky-700/80 tabular-nums">
                {formatNumber(monthSummary.totalYuksuPacks)}팩
              </span>
            )}
          </div>
          <div className="mt-0.5 sm:mt-1 text-base sm:text-xl font-extrabold text-sky-950 tabular-nums">
            {formatNumber(monthSummary.totalYuksuSales)}
            <span className="text-[11px] sm:text-xs font-semibold text-sky-700/80 ml-0.5">원</span>
          </div>
        </div>

        <div className="px-3 sm:px-5 py-2 sm:py-3 bg-indigo-50/45 border-b sm:border-b-0 sm:border-r border-gray-100">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] sm:text-xs font-bold text-indigo-800">고기 매출 누계</span>
            {monthSummary.totalGogiPacks > 0 && (
              <span className="text-[10px] sm:text-[11px] font-semibold text-indigo-700/80 tabular-nums">
                {formatNumber(monthSummary.totalGogiPacks)}팩
              </span>
            )}
          </div>
          <div className="mt-0.5 sm:mt-1 text-base sm:text-xl font-extrabold text-indigo-950 tabular-nums">
            {formatNumber(monthSummary.totalGogiSales)}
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
            {formatNumber(monthSummary.totalSales)}
            <span className="text-xs font-semibold text-emerald-600/80 ml-0.5">원</span>
          </div>
        </div>
      </div>

      {/* 당일 일별 입력 폼 (매입 + 매출) */}
      <form onSubmit={handleSave} className="p-4 sm:p-5 space-y-3">
        {/* 매입 입력 (사골 / 고기) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-amber-50/35 border border-amber-200/70 space-y-2">
            <div className="text-xs font-bold text-amber-800">사골 매입</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  중량 (kg)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={boneKg}
                  onChange={(e) => setBoneKg(e.target.value.replace(/[^0-9.]/g, ''))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  매입 금액 (원)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={boneAmount}
                  onChange={(e) => setBoneAmount(formatAmountInput(e.target.value))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                />
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-rose-50/35 border border-rose-200/70 space-y-2">
            <div className="text-xs font-bold text-rose-800">고기 매입</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  중량 (kg)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={meatKg}
                  onChange={(e) => setMeatKg(e.target.value.replace(/[^0-9.]/g, ''))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  매입 금액 (원)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={meatAmount}
                  onChange={(e) => setMeatAmount(formatAmountInput(e.target.value))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* 매출 입력 (육수곰탕 / 고기곰탕) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-sky-50/35 border border-sky-200/70 space-y-2">
            <div className="text-xs font-bold text-sky-800">육수곰탕 매출</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  수량 (팩 · 선택)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={yuksuPacks}
                  onChange={(e) => setYuksuPacks(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  매출 금액 (원)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={yuksuSales}
                  onChange={(e) => setYuksuSales(formatAmountInput(e.target.value))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                />
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-indigo-50/35 border border-indigo-200/70 space-y-2">
            <div className="text-xs font-bold text-indigo-800">고기곰탕 매출</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  수량 (팩 · 선택)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={gogiPacks}
                  onChange={(e) => setGogiPacks(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  매출 금액 (원)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={gogiSales}
                  onChange={(e) => setGogiSales(formatAmountInput(e.target.value))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* 당일 합계 + 저장 버튼 */}
        <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
          <div className="flex items-center gap-3 flex-wrap tabular-nums">
            <span className="text-xs font-semibold text-gray-500">{targetDate}</span>
            <span className="text-xs sm:text-sm text-gray-600">
              매입 <strong className="text-gray-900">{formatNumber(dailyPurchaseTotal)}원</strong>
            </span>
            <span className="text-gray-300">·</span>
            <span className="text-xs sm:text-sm text-emerald-700">
              매출 <strong className="font-extrabold">{formatNumber(dailySalesTotal)}원</strong>
            </span>
            {savedNotice && (
              <span className="text-xs font-semibold text-emerald-700">저장 완료</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {hasSavedForDate && (
              <button
                type="button"
                onClick={() => handleDeleteEntry(targetDate)}
                className="h-9 px-3 rounded-lg text-xs font-semibold text-rose-600 border border-rose-200 hover:bg-rose-50"
              >
                당일 삭제
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-5 bg-gray-900 hover:bg-black disabled:bg-gray-300 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              {saving ? '저장 중...' : hasSavedForDate ? '수정 저장' : '매입 · 매출 저장'}
            </button>
          </div>
        </div>
      </form>

      {/* 펼쳤을 때 보이는 해당 월 일별 내역 표 */}
      {isHistoryOpen && (
        <div className="border-t border-gray-100 bg-gray-50/50 p-4 sm:p-5 space-y-3">
          {monthRecords.length === 0 ? (
            <div className="py-6 text-center text-xs text-gray-400">
              {currentMonthLabel}에 저장된 곰탕 매입·매출 내역이 없습니다.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto bg-white border border-gray-200 rounded-xl">
                <table className="w-full text-xs text-left tabular-nums">
                  <thead className="bg-gray-50 text-gray-500 border-b border-gray-100">
                    <tr>
                      <th className="py-2 pl-3.5 pr-2 font-semibold">날짜</th>
                      <th className="py-2 px-2 font-semibold text-right">매입 (사골/고기)</th>
                      <th className="py-2 px-2 font-semibold text-right">매출 (육수/고기)</th>
                      <th className="py-2 pl-2 pr-3.5 font-semibold text-right">관리</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {paginatedMonthRecords.map((r) => {
                      const rowPurchase = (r.boneAmount || 0) + (r.meatAmount || 0);
                      const rowSales = (r.yuksuSales || 0) + (r.gogiSales || 0);
                      const isCurrent = r.date === targetDate;
                      return (
                        <tr
                          key={r.date}
                          className={isCurrent ? 'bg-emerald-50/40' : 'hover:bg-gray-50/60'}
                        >
                          <td className="py-2.5 pl-3.5 pr-2 font-bold text-gray-900 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onSelectDate?.(r.date)}
                              className="hover:underline"
                            >
                              {r.date}
                            </button>
                          </td>
                          <td className="py-2.5 px-2 text-right whitespace-nowrap">
                            {rowPurchase > 0 || r.boneKg > 0 || r.meatKg > 0 ? (
                              <div className="space-y-0.5">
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
                          <td className="py-2.5 px-2 text-right whitespace-nowrap">
                            {rowSales > 0 || (r.yuksuPacks || 0) > 0 || (r.gogiPacks || 0) > 0 ? (
                              <div className="space-y-0.5">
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
                          <td className="py-2.5 pl-2 pr-3.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onSelectDate?.(r.date)}
                              className="font-semibold text-gray-500 hover:text-gray-900 mr-2"
                            >
                              수정
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteEntry(r.date)}
                              className="font-semibold text-rose-600 hover:text-rose-700"
                            >
                              삭제
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {totalHistoryPages > 1 && (
                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-xs text-gray-400 tabular-nums">
                    {safeHistoryPage} / {totalHistoryPages} 페이지
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safeHistoryPage <= 1}
                      onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 h-7 rounded-md text-xs font-semibold border border-gray-200 bg-white disabled:opacity-35"
                    >
                      이전
                    </button>
                    <button
                      type="button"
                      disabled={safeHistoryPage >= totalHistoryPages}
                      onClick={() =>
                        setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))
                      }
                      className="px-2.5 h-7 rounded-md text-xs font-semibold border border-gray-200 bg-white disabled:opacity-35"
                    >
                      다음
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
