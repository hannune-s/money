"use client";

import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';

export const GOMTANG_SUPPLY_STORAGE_DATE = '1970-01-14';

export interface GomtangSupplyLogItem {
  id: string;
  time: string; // HH:mm
  boneKg?: number;
  boneAmount?: number;
  meatKg?: number;
  meatAmount?: number;
  yuksuPacks?: number;
  yuksuSales?: number;
  gogiPacks?: number;
  gogiSales?: number;
}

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
  // 당일 건별 누적 추가 기록 (어드민 취소/확인용)
  logs?: GomtangSupplyLogItem[];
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
  const roundKg = (val: number) => Math.max(0, Number(val.toFixed(2)));
  const getKstTimeHHMM = () => {
    const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return kst.toISOString().slice(11, 16);
  };

  const [records, setRecords] = useState<GomtangSupplyEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);
  const pendingEditRef = useRef<GomtangSupplyEntry | null>(null);

  // 'add': 팔릴 때마다 누적 추가(+) 모드 (기본), 'edit': 당일 합계 덮어쓰기 수정 모드
  const [inputMode, setInputMode] = useState<'add' | 'edit'>('add');

  // 입력 폼 상태 (add 모드에서는 추가분, edit 모드에서는 당일 총합)
  const [boneKg, setBoneKg] = useState('');
  const [boneAmount, setBoneAmount] = useState('');
  const [meatKg, setMeatKg] = useState('');
  const [meatAmount, setMeatAmount] = useState('');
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

  const clearInputs = () => {
    setBoneKg('');
    setBoneAmount('');
    setMeatKg('');
    setMeatAmount('');
    setYuksuPacks('');
    setYuksuSales('');
    setGogiPacks('');
    setGogiSales('');
  };

  const fillInputsFromEntry = (entry?: GomtangSupplyEntry | null) => {
    if (!entry) {
      clearInputs();
      return;
    }
    setBoneKg(entry.boneKg > 0 ? String(entry.boneKg) : '');
    setBoneAmount(entry.boneAmount > 0 ? formatNumber(entry.boneAmount) : '');
    setMeatKg(entry.meatKg > 0 ? String(entry.meatKg) : '');
    setMeatAmount(entry.meatAmount > 0 ? formatNumber(entry.meatAmount) : '');
    setYuksuPacks((entry.yuksuPacks || 0) > 0 ? String(entry.yuksuPacks) : '');
    setYuksuSales((entry.yuksuSales || 0) > 0 ? formatNumber(entry.yuksuSales || 0) : '');
    setGogiPacks((entry.gogiPacks || 0) > 0 ? String(entry.gogiPacks) : '');
    setGogiSales((entry.gogiSales || 0) > 0 ? formatNumber(entry.gogiSales || 0) : '');
  };

  const showToast = (msg: string) => {
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(null), 2200);
  };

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

  const currentEntry = useMemo(
    () => records.find((r) => r.date === targetDate) || null,
    [records, targetDate]
  );

  // 날짜가 바뀌면 기본 누적 추가 모드로 초기화 (이력 표에서 '수정'으로 넘어온 경우 제외)
  useEffect(() => {
    if (pendingEditRef.current && pendingEditRef.current.date === targetDate) {
      const target = pendingEditRef.current;
      pendingEditRef.current = null;
      setInputMode('edit');
      fillInputsFromEntry(target);
      return;
    }
    setInputMode('add');
    clearInputs();
  }, [targetDate]);

  useEffect(() => {
    setHistoryPage(1);
  }, [currentMonth]);

  // 현재 입력 중인 금액 합계
  const inputPurchaseTotal = useMemo(
    () => parseAmount(boneAmount) + parseAmount(meatAmount),
    [boneAmount, meatAmount]
  );
  const inputSalesTotal = useMemo(
    () => parseAmount(yuksuSales) + parseAmount(gogiSales),
    [yuksuSales, gogiSales]
  );
  const hasAnyInput = useMemo(() => {
    return (
      (parseFloat(boneKg) || 0) > 0 ||
      parseAmount(boneAmount) > 0 ||
      (parseFloat(meatKg) || 0) > 0 ||
      parseAmount(meatAmount) > 0 ||
      parseAmount(yuksuPacks) > 0 ||
      parseAmount(yuksuSales) > 0 ||
      parseAmount(gogiPacks) > 0 ||
      parseAmount(gogiSales) > 0
    );
  }, [boneKg, boneAmount, meatKg, meatAmount, yuksuPacks, yuksuSales, gogiPacks, gogiSales]);

  // 저장된 당일 누적 합계
  const savedDailyPurchase =
    (Number(currentEntry?.boneAmount) || 0) + (Number(currentEntry?.meatAmount) || 0);
  const savedDailySales =
    (Number(currentEntry?.yuksuSales) || 0) + (Number(currentEntry?.gogiSales) || 0);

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

  const enterEditMode = (entryOverride?: GomtangSupplyEntry | null) => {
    const target = entryOverride !== undefined ? entryOverride : currentEntry;
    setInputMode('edit');
    fillInputsFromEntry(target);
  };

  const exitEditMode = () => {
    setInputMode('add');
    clearInputs();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || saving) return;

    const bKg = parseFloat(boneKg) || 0;
    const bAmt = parseAmount(boneAmount);
    const mKg = parseFloat(meatKg) || 0;
    const mAmt = parseAmount(meatAmount);
    const yPacks = parseAmount(yuksuPacks);
    const ySales = parseAmount(yuksuSales);
    const gPacks = parseAmount(gogiPacks);
    const gSales = parseAmount(gogiSales);

    if (inputMode === 'add') {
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
        return;
      }

      isSubmittingRef.current = true;
      try {
        const prev = records.find((r) => r.date === targetDate);
        const logItem: GomtangSupplyLogItem = {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          time: getKstTimeHHMM(),
          ...(bKg > 0 ? { boneKg: bKg } : {}),
          ...(bAmt > 0 ? { boneAmount: bAmt } : {}),
          ...(mKg > 0 ? { meatKg: mKg } : {}),
          ...(mAmt > 0 ? { meatAmount: mAmt } : {}),
          ...(yPacks > 0 ? { yuksuPacks: yPacks } : {}),
          ...(ySales > 0 ? { yuksuSales: ySales } : {}),
          ...(gPacks > 0 ? { gogiPacks: gPacks } : {}),
          ...(gSales > 0 ? { gogiSales: gSales } : {}),
        };

        const nextEntry: GomtangSupplyEntry = {
          date: targetDate,
          boneKg: roundKg((Number(prev?.boneKg) || 0) + bKg),
          boneAmount: (Number(prev?.boneAmount) || 0) + bAmt,
          meatKg: roundKg((Number(prev?.meatKg) || 0) + mKg),
          meatAmount: (Number(prev?.meatAmount) || 0) + mAmt,
          yuksuPacks: (Number(prev?.yuksuPacks) || 0) + yPacks,
          yuksuSales: (Number(prev?.yuksuSales) || 0) + ySales,
          gogiPacks: (Number(prev?.gogiPacks) || 0) + gPacks,
          gogiSales: (Number(prev?.gogiSales) || 0) + gSales,
          logs: [logItem, ...(prev?.logs || [])],
          updatedAt: new Date().toISOString(),
        };

        const exists = Boolean(prev);
        const nextRecords = exists
          ? records.map((r) => (r.date === targetDate ? nextEntry : r))
          : [nextEntry, ...records];
        nextRecords.sort((a, b) => b.date.localeCompare(a.date));

        clearInputs();
        await saveAllToDb(nextRecords);
        showToast('합계에 추가 완료');
      } finally {
        isSubmittingRef.current = false;
      }
      return;
    }

    // 'edit' 모드: 당일 합계 덮어쓰기 저장
    isSubmittingRef.current = true;
    try {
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
          logs: [], // 직접 합계 수정 시 개별 추가 로그는 초기화하여 정합성 유지
          updatedAt: new Date().toISOString(),
        };
        const exists = records.some((r) => r.date === targetDate);
        nextRecords = exists
          ? records.map((r) => (r.date === targetDate ? entry : r))
          : [entry, ...records];
        nextRecords.sort((a, b) => b.date.localeCompare(a.date));
      }

      await saveAllToDb(nextRecords);
      setInputMode('add');
      clearInputs();
      showToast('당일 합계 수정 완료');
    } finally {
      isSubmittingRef.current = false;
    }
  };

  // 개별 누적 추가 로그 1건 취소 (합계에서 자동 차감)
  const handleRemoveLogItem = async (logId: string) => {
    if (isSubmittingRef.current || saving) return;
    const prev = records.find((r) => r.date === targetDate);
    if (!prev || !prev.logs) return;
    const targetLog = prev.logs.find((l) => l.id === logId);
    if (!targetLog) return;

    isSubmittingRef.current = true;
    try {
      const nextBoneKg = roundKg((Number(prev.boneKg) || 0) - (targetLog.boneKg || 0));
      const nextBoneAmount = Math.max(0, (Number(prev.boneAmount) || 0) - (targetLog.boneAmount || 0));
      const nextMeatKg = roundKg((Number(prev.meatKg) || 0) - (targetLog.meatKg || 0));
      const nextMeatAmount = Math.max(0, (Number(prev.meatAmount) || 0) - (targetLog.meatAmount || 0));
      const nextYuksuPacks = Math.max(0, (Number(prev.yuksuPacks) || 0) - (targetLog.yuksuPacks || 0));
      const nextYuksuSales = Math.max(0, (Number(prev.yuksuSales) || 0) - (targetLog.yuksuSales || 0));
      const nextGogiPacks = Math.max(0, (Number(prev.gogiPacks) || 0) - (targetLog.gogiPacks || 0));
      const nextGogiSales = Math.max(0, (Number(prev.gogiSales) || 0) - (targetLog.gogiSales || 0));
      const nextLogs = prev.logs.filter((l) => l.id !== logId);

      let nextRecords: GomtangSupplyEntry[];
      if (
        nextBoneKg === 0 &&
        nextBoneAmount === 0 &&
        nextMeatKg === 0 &&
        nextMeatAmount === 0 &&
        nextYuksuPacks === 0 &&
        nextYuksuSales === 0 &&
        nextGogiPacks === 0 &&
        nextGogiSales === 0
      ) {
        nextRecords = records.filter((r) => r.date !== targetDate);
      } else {
        const nextEntry: GomtangSupplyEntry = {
          ...prev,
          boneKg: nextBoneKg,
          boneAmount: nextBoneAmount,
          meatKg: nextMeatKg,
          meatAmount: nextMeatAmount,
          yuksuPacks: nextYuksuPacks,
          yuksuSales: nextYuksuSales,
          gogiPacks: nextGogiPacks,
          gogiSales: nextGogiSales,
          logs: nextLogs,
          updatedAt: new Date().toISOString(),
        };
        nextRecords = records.map((r) => (r.date === targetDate ? nextEntry : r));
      }

      await saveAllToDb(nextRecords);
      showToast('선택 건 취소됨');
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleDeleteEntry = async (dateToDelete: string) => {
    if (!confirm(`${dateToDelete} 곰탕 매입·매출 기록을 삭제하시겠습니까?`)) return;
    const nextRecords = records.filter((r) => r.date !== dateToDelete);
    await saveAllToDb(nextRecords);
    if (dateToDelete === targetDate) {
      setInputMode('add');
      clearInputs();
    }
  };

  const formatLogSummary = (log: GomtangSupplyLogItem) => {
    const parts: string[] = [];
    if ((log.yuksuPacks || 0) > 0 || (log.yuksuSales || 0) > 0) {
      parts.push(
        `육수 ${log.yuksuPacks ? `${log.yuksuPacks}팩 ` : ''}${formatNumber(log.yuksuSales || 0)}원`
      );
    }
    if ((log.gogiPacks || 0) > 0 || (log.gogiSales || 0) > 0) {
      parts.push(
        `고기 ${log.gogiPacks ? `${log.gogiPacks}팩 ` : ''}${formatNumber(log.gogiSales || 0)}원`
      );
    }
    if ((log.boneKg || 0) > 0 || (log.boneAmount || 0) > 0) {
      parts.push(
        `사골매입 ${log.boneKg ? `${log.boneKg}kg ` : ''}${formatNumber(log.boneAmount || 0)}원`
      );
    }
    if ((log.meatKg || 0) > 0 || (log.meatAmount || 0) > 0) {
      parts.push(
        `고기매입 ${log.meatKg ? `${log.meatKg}kg ` : ''}${formatNumber(log.meatAmount || 0)}원`
      );
    }
    return parts.join(' · ');
  };

  const hasSavedForDate = Boolean(currentEntry);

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

      {/* 월 누계: 매입 카드(앰버) / 매출 카드(블루) 확실히 분리 */}
      <div className="p-3.5 sm:p-4 bg-white border-b border-gray-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 tabular-nums">
        {/* 매입 누계 카드 (앰버 1색 통일) */}
        <div className="rounded-xl border border-amber-200 bg-amber-50/55 overflow-hidden">
          <div className="px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              <span className="text-xs sm:text-sm font-extrabold text-amber-950">
                {currentMonthLabel} 매입 누계
              </span>
              <span className="text-[10px] sm:text-[11px] font-semibold text-amber-700/80">
                계산서
              </span>
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-amber-950 tracking-tight">
              {formatNumber(monthSummary.totalPurchase)}
              <span className="text-xs font-semibold text-amber-800/80 ml-0.5">원</span>
            </div>
          </div>

          <div className="grid grid-cols-2 border-t border-amber-200/70 bg-white divide-x divide-amber-100">
            <div className="px-3.5 py-2">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-gray-500">사골</span>
                <span className="text-[11px] font-semibold text-amber-700">
                  {monthSummary.totalBoneKg}kg
                </span>
              </div>
              <div className="mt-0.5 text-sm sm:text-base font-extrabold text-gray-900">
                {formatNumber(monthSummary.totalBoneAmount)}
                <span className="text-[11px] font-semibold text-gray-400 ml-0.5">원</span>
              </div>
            </div>

            <div className="px-3.5 py-2">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-gray-500">고기</span>
                <span className="text-[11px] font-semibold text-amber-700">
                  {monthSummary.totalMeatKg}kg
                </span>
              </div>
              <div className="mt-0.5 text-sm sm:text-base font-extrabold text-gray-900">
                {formatNumber(monthSummary.totalMeatAmount)}
                <span className="text-[11px] font-semibold text-gray-400 ml-0.5">원</span>
              </div>
            </div>
          </div>
        </div>

        {/* 매출 누계 카드 (블루 1색 통일) */}
        <div className="rounded-xl border border-blue-200 bg-blue-50/55 overflow-hidden">
          <div className="px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
              <span className="text-xs sm:text-sm font-extrabold text-blue-950">
                {currentMonthLabel} 매출 누계
              </span>
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-blue-800 tracking-tight">
              {formatNumber(monthSummary.totalSales)}
              <span className="text-xs font-semibold text-blue-700/80 ml-0.5">원</span>
            </div>
          </div>

          <div className="grid grid-cols-2 border-t border-blue-200/70 bg-white divide-x divide-blue-100">
            <div className="px-3.5 py-2">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-gray-500">육수곰탕</span>
                <span className="text-[11px] font-semibold text-blue-700">
                  {formatNumber(monthSummary.totalYuksuPacks)}팩
                </span>
              </div>
              <div className="mt-0.5 text-sm sm:text-base font-extrabold text-gray-900">
                {formatNumber(monthSummary.totalYuksuSales)}
                <span className="text-[11px] font-semibold text-gray-400 ml-0.5">원</span>
              </div>
            </div>

            <div className="px-3.5 py-2">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-gray-500">고기곰탕</span>
                <span className="text-[11px] font-semibold text-blue-700">
                  {formatNumber(monthSummary.totalGogiPacks)}팩
                </span>
              </div>
              <div className="mt-0.5 text-sm sm:text-base font-extrabold text-gray-900">
                {formatNumber(monthSummary.totalGogiSales)}
                <span className="text-[11px] font-semibold text-gray-400 ml-0.5">원</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 선택 날짜 당일 누적 현황 바 */}
      <div className="px-4 sm:px-5 py-2.5 bg-emerald-50/35 border-b border-gray-100 flex items-center justify-between gap-2 flex-wrap tabular-nums">
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap text-xs">
          <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-bold">
            {targetDate.slice(5).replace('-', '/')} 당일 누적
          </span>
          <span className="text-emerald-950 font-bold">
            매출{' '}
            <strong className="text-sm sm:text-base font-extrabold text-emerald-700">
              {formatNumber(savedDailySales)}원
            </strong>
          </span>
          <span className="text-gray-500">
            (육수 {currentEntry?.yuksuPacks || 0}팩 · {formatNumber(currentEntry?.yuksuSales || 0)}원 / 고기{' '}
            {currentEntry?.gogiPacks || 0}팩 · {formatNumber(currentEntry?.gogiSales || 0)}원)
          </span>
          {savedDailyPurchase > 0 && (
            <span className="text-amber-800 font-semibold">
              · 매입 {formatNumber(savedDailyPurchase)}원
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {inputMode === 'add' ? (
            <button
              type="button"
              onClick={() => enterEditMode()}
              className="px-2.5 py-1 rounded-md text-xs font-semibold text-gray-600 bg-white border border-gray-200 hover:bg-gray-100 transition-colors"
            >
              합계 직접 수정
            </button>
          ) : (
            <button
              type="button"
              onClick={exitEditMode}
              className="px-2.5 py-1 rounded-md text-xs font-semibold text-emerald-700 bg-white border border-emerald-200 hover:bg-emerald-50 transition-colors"
            >
              누적 추가 모드로
            </button>
          )}
          {hasSavedForDate && (
            <button
              type="button"
              onClick={() => handleDeleteEntry(targetDate)}
              className="px-2.5 py-1 rounded-md text-xs font-semibold text-rose-600 bg-white border border-rose-200 hover:bg-rose-50 transition-colors"
            >
              당일 삭제
            </button>
          )}
        </div>
      </div>

      {/* 당일 일별 입력 폼 (기본: 팔릴 때마다 누적 추가 / 전환 시: 합계 직접 수정) */}
      <form onSubmit={handleSave} className="p-4 sm:p-5 space-y-3">
        {inputMode === 'edit' && (
          <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200/80 text-xs font-semibold text-amber-900 flex items-center justify-between gap-2">
            <span>
              합계 직접 수정 모드 — 입력한 숫자로 {targetDate} 당일 합계를 덮어씁니다.
            </span>
          </div>
        )}

        {/* 매출 입력 먼저 배치 (블루 1색 통일) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-blue-50/35 border border-blue-200/75 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-blue-900">
                육수곰탕 매출 {inputMode === 'add' ? '(+ 추가)' : '(총합 수정)'}
              </span>
              {inputMode === 'add' && (
                <span className="text-[11px] font-semibold text-blue-700/80 tabular-nums">
                  누적 {currentEntry?.yuksuPacks || 0}팩 · {formatNumber(currentEntry?.yuksuSales || 0)}원
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  {inputMode === 'add' ? '추가 수량 (팩)' : '총 수량 (팩)'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={yuksuPacks}
                  onChange={(e) => setYuksuPacks(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-blue-600 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  {inputMode === 'add' ? '추가 금액 (원)' : '총 금액 (원)'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={yuksuSales}
                  onChange={(e) => setYuksuSales(formatAmountInput(e.target.value))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-blue-600 outline-none"
                />
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-blue-50/35 border border-blue-200/75 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-blue-900">
                고기곰탕 매출 {inputMode === 'add' ? '(+ 추가)' : '(총합 수정)'}
              </span>
              {inputMode === 'add' && (
                <span className="text-[11px] font-semibold text-blue-700/80 tabular-nums">
                  누적 {currentEntry?.gogiPacks || 0}팩 · {formatNumber(currentEntry?.gogiSales || 0)}원
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  {inputMode === 'add' ? '추가 수량 (팩)' : '총 수량 (팩)'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={gogiPacks}
                  onChange={(e) => setGogiPacks(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-blue-600 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  {inputMode === 'add' ? '추가 금액 (원)' : '총 금액 (원)'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={gogiSales}
                  onChange={(e) => setGogiSales(formatAmountInput(e.target.value))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-blue-600 outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* 매입 입력 (앰버 1색 통일) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-amber-50/35 border border-amber-200/75 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-900">
                사골 매입 {inputMode === 'add' ? '(+ 추가)' : '(총합 수정)'}
              </span>
              {inputMode === 'add' && ((currentEntry?.boneKg || 0) > 0 || (currentEntry?.boneAmount || 0) > 0) && (
                <span className="text-[11px] font-semibold text-amber-700/80 tabular-nums">
                  누적 {currentEntry?.boneKg || 0}kg · {formatNumber(currentEntry?.boneAmount || 0)}원
                </span>
              )}
            </div>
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
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-amber-600 outline-none"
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
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-amber-600 outline-none"
                />
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-amber-50/35 border border-amber-200/75 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-900">
                고기 매입 {inputMode === 'add' ? '(+ 추가)' : '(총합 수정)'}
              </span>
              {inputMode === 'add' && ((currentEntry?.meatKg || 0) > 0 || (currentEntry?.meatAmount || 0) > 0) && (
                <span className="text-[11px] font-semibold text-amber-700/80 tabular-nums">
                  누적 {currentEntry?.meatKg || 0}kg · {formatNumber(currentEntry?.meatAmount || 0)}원
                </span>
              )}
            </div>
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
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-amber-600 outline-none"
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
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-amber-600 outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* 하단 입력 요약 + 저장 버튼 */}
        <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
          <div className="flex items-center gap-2.5 flex-wrap tabular-nums text-xs sm:text-sm">
            {inputMode === 'add' ? (
              <>
                <span className="text-gray-500 font-semibold">이번 입력</span>
                {inputSalesTotal > 0 && (
                  <span className="text-emerald-700 font-bold">
                    +{formatNumber(inputSalesTotal)}원 매출
                  </span>
                )}
                {inputPurchaseTotal > 0 && (
                  <span className="text-amber-800 font-bold">
                    +{formatNumber(inputPurchaseTotal)}원 매입
                  </span>
                )}
                {inputSalesTotal === 0 && inputPurchaseTotal === 0 && !savedNotice && (
                  <span className="text-gray-400">
                    팔릴 때마다 수량·금액만 넣고 추가 누르면 자동 합산됩니다
                  </span>
                )}
              </>
            ) : (
              <>
                <span className="text-gray-500 font-semibold">{targetDate} 수정 합계</span>
                <span className="text-gray-700">
                  매입 <strong className="text-gray-900">{formatNumber(inputPurchaseTotal)}원</strong>
                </span>
                <span className="text-gray-300">·</span>
                <span className="text-emerald-700">
                  매출 <strong className="font-extrabold">{formatNumber(inputSalesTotal)}원</strong>
                </span>
              </>
            )}
            {savedNotice && (
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                {savedNotice}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {inputMode === 'edit' && (
              <button
                type="button"
                onClick={exitEditMode}
                className="h-9 px-3 rounded-lg text-xs font-semibold text-gray-600 border border-gray-200 hover:bg-gray-50"
              >
                취소
              </button>
            )}
            <button
              type="submit"
              disabled={saving || (inputMode === 'add' && !hasAnyInput)}
              className={`h-9 px-5 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap disabled:bg-gray-300 ${
                inputMode === 'add'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-gray-900 hover:bg-black'
              }`}
            >
              {saving
                ? '저장 중...'
                : inputMode === 'add'
                ? '+ 당일 합계에 추가'
                : '당일 합계 덮어쓰기'}
            </button>
          </div>
        </div>

        {/* 오늘 건별 누적 추가 내역 (오타 시 한 클릭으로 차감 취소) */}
        {currentEntry?.logs && currentEntry.logs.length > 0 && (
          <div className="pt-2.5 border-t border-gray-100">
            <div className="text-[11px] font-bold text-gray-400 mb-1.5">
              오늘 추가 기록 ({currentEntry.logs.length}건 · 잘못 넣은 건 × 눌러 바로 취소)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {currentEntry.logs.map((log) => (
                <span
                  key={log.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-50 border border-gray-200/80 text-xs text-gray-700 tabular-nums"
                >
                  <span className="text-[11px] font-semibold text-gray-400">{log.time}</span>
                  <span className="font-semibold text-gray-800">{formatLogSummary(log)}</span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleRemoveLogItem(log.id)}
                    title="이 건 취소 (합계에서 자동 차감)"
                    className="ml-0.5 text-gray-400 hover:text-rose-600 font-bold leading-none px-0.5"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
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
                              onClick={() => {
                                if (r.date !== targetDate) {
                                  pendingEditRef.current = r;
                                  onSelectDate?.(r.date);
                                } else {
                                  enterEditMode(r);
                                }
                              }}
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
