"use client";

import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';

export const GOMTANG_SUPPLY_STORAGE_DATE = '1970-01-14';

export interface GomtangSupplyEntry {
  date: string; // YYYY-MM-DD (날짜당 1건)
  boneKg: number;
  boneAmount: number;
  meatKg: number;
  meatAmount: number;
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

  // 선택 날짜 입력 폼 상태
  const [boneKg, setBoneKg] = useState('');
  const [boneAmount, setBoneAmount] = useState('');
  const [meatKg, setMeatKg] = useState('');
  const [meatAmount, setMeatAmount] = useState('');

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

  // 선택 날짜가 바뀌거나 records가 로드되면 해당 날짜의 저장값을 입력창에 반영
  useEffect(() => {
    const found = records.find((r) => r.date === targetDate);
    if (found) {
      setBoneKg(found.boneKg > 0 ? String(found.boneKg) : '');
      setBoneAmount(found.boneAmount > 0 ? formatNumber(found.boneAmount) : '');
      setMeatKg(found.meatKg > 0 ? String(found.meatKg) : '');
      setMeatAmount(found.meatAmount > 0 ? formatNumber(found.meatAmount) : '');
    } else {
      setBoneKg('');
      setBoneAmount('');
      setMeatKg('');
      setMeatAmount('');
    }
  }, [targetDate, records]);

  // 월 변경 시 내역 1페이지로 리셋
  useEffect(() => {
    setHistoryPage(1);
  }, [currentMonth]);

  // 현재 입력 중인 당일 합계
  const dailyTotal = useMemo(() => {
    return parseAmount(boneAmount) + parseAmount(meatAmount);
  }, [boneAmount, meatAmount]);

  // 해당 월 기록 + 누계 계산 (계산서 발행용)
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

    monthRecords.forEach((r) => {
      totalBoneKg += Number(r.boneKg) || 0;
      totalBoneAmount += Number(r.boneAmount) || 0;
      totalMeatKg += Number(r.meatKg) || 0;
      totalMeatAmount += Number(r.meatAmount) || 0;
    });

    const totalAmount = totalBoneAmount + totalMeatAmount;

    let allTimeTotal = 0;
    records.forEach((r) => {
      allTimeTotal += (Number(r.boneAmount) || 0) + (Number(r.meatAmount) || 0);
    });

    return {
      totalBoneKg: Number(totalBoneKg.toFixed(1)),
      totalBoneAmount,
      totalMeatKg: Number(totalMeatKg.toFixed(1)),
      totalMeatAmount,
      totalAmount,
      allTimeTotal,
      count: monthRecords.length,
    };
  }, [monthRecords, records]);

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

    let nextRecords: GomtangSupplyEntry[];
    if (bKg === 0 && bAmt === 0 && mKg === 0 && mAmt === 0) {
      // 전부 0이면 해당 날짜 기록 제거
      nextRecords = records.filter((r) => r.date !== targetDate);
    } else {
      const entry: GomtangSupplyEntry = {
        date: targetDate,
        boneKg: bKg,
        boneAmount: bAmt,
        meatKg: mKg,
        meatAmount: mAmt,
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
    if (!confirm(`${dateToDelete} 곰탕매출 기록을 삭제하시겠습니까?`)) return;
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
            곰탕매출
          </h2>
          <span className="text-xs font-semibold text-gray-400">
            {currentMonth.split('-')[0]}년 {currentMonthLabel} 계산서 누계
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

      {/* 월 누계 요약 3칸 (은은한 파스텔 틴트) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-gray-100 border-b border-gray-100">
        <div className="px-4 sm:px-5 py-3.5 bg-amber-50/50">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-bold text-amber-800">사골 누계</span>
            <span className="text-[11px] font-semibold text-amber-700/80 tabular-nums">
              {monthSummary.totalBoneKg}kg
            </span>
          </div>
          <div className="mt-1 text-lg sm:text-xl font-extrabold text-amber-950 tabular-nums">
            {formatNumber(monthSummary.totalBoneAmount)}
            <span className="text-xs font-semibold text-amber-700/80 ml-0.5">원</span>
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3.5 bg-rose-50/45">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-bold text-rose-800">고기 누계</span>
            <span className="text-[11px] font-semibold text-rose-700/80 tabular-nums">
              {monthSummary.totalMeatKg}kg
            </span>
          </div>
          <div className="mt-1 text-lg sm:text-xl font-extrabold text-rose-950 tabular-nums">
            {formatNumber(monthSummary.totalMeatAmount)}
            <span className="text-xs font-semibold text-rose-700/80 ml-0.5">원</span>
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3.5 bg-emerald-50/55">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-bold text-emerald-800">
              {currentMonthLabel} 누계 합계
            </span>
            <span className="text-[11px] font-semibold text-emerald-700/80 tabular-nums">
              {monthSummary.count}건
            </span>
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-extrabold text-emerald-700 tabular-nums tracking-tight">
            {formatNumber(monthSummary.totalAmount)}
            <span className="text-xs font-semibold text-emerald-600/80 ml-0.5">원</span>
          </div>
          {monthSummary.allTimeTotal !== monthSummary.totalAmount && (
            <div className="mt-0.5 text-[11px] text-emerald-800/70 tabular-nums">
              전체 누계 {formatNumber(monthSummary.allTimeTotal)}원
            </div>
          )}
        </div>
      </div>

      {/* 당일 일별 입력 폼 */}
      <form onSubmit={handleSave} className="p-4 sm:p-5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* 사골 입력 칸 */}
          <div className="p-3 rounded-xl bg-amber-50/35 border border-amber-200/70 space-y-2">
            <div className="text-xs font-bold text-amber-800">사골</div>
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
                  금액 (원)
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

          {/* 고기 입력 칸 */}
          <div className="p-3 rounded-xl bg-rose-50/35 border border-rose-200/70 space-y-2">
            <div className="text-xs font-bold text-rose-800">고기</div>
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
                  금액 (원)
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

        {/* 당일 합계 + 저장 버튼 */}
        <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
          <div className="flex items-center gap-2 tabular-nums">
            <span className="text-xs font-semibold text-gray-500">
              {targetDate} 일 합계
            </span>
            <span className="text-base sm:text-lg font-extrabold text-gray-900">
              {formatNumber(dailyTotal)}원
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
              {saving ? '저장 중...' : hasSavedForDate ? '수정 저장' : '곰탕매출 저장'}
            </button>
          </div>
        </div>
      </form>

      {/* 펼쳤을 때 보이는 해당 월 일별 내역 표 */}
      {isHistoryOpen && (
        <div className="border-t border-gray-100 bg-gray-50/50 p-4 sm:p-5 space-y-3">
          {monthRecords.length === 0 ? (
            <div className="py-6 text-center text-xs text-gray-400">
              {currentMonthLabel}에 저장된 곰탕매출 내역이 없습니다.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto bg-white border border-gray-200 rounded-xl">
                <table className="w-full text-xs text-left tabular-nums">
                  <thead className="bg-gray-50 text-gray-500 border-b border-gray-100">
                    <tr>
                      <th className="py-2 pl-3.5 pr-2 font-semibold">날짜</th>
                      <th className="py-2 px-2 font-semibold text-right">사골</th>
                      <th className="py-2 px-2 font-semibold text-right">고기</th>
                      <th className="py-2 px-2 font-semibold text-right">합계</th>
                      <th className="py-2 pl-2 pr-3.5 font-semibold text-right">관리</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {paginatedMonthRecords.map((r) => {
                      const rowTotal = (r.boneAmount || 0) + (r.meatAmount || 0);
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
                          <td className="py-2.5 px-2 text-right text-gray-700 whitespace-nowrap">
                            {r.boneAmount > 0 || r.boneKg > 0 ? (
                              <>
                                <span className="text-gray-400 mr-1">{r.boneKg}kg</span>
                                <span className="font-semibold">
                                  {formatNumber(r.boneAmount)}원
                                </span>
                              </>
                            ) : (
                              <span className="text-gray-300">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right text-gray-700 whitespace-nowrap">
                            {r.meatAmount > 0 || r.meatKg > 0 ? (
                              <>
                                <span className="text-gray-400 mr-1">{r.meatKg}kg</span>
                                <span className="font-semibold">
                                  {formatNumber(r.meatAmount)}원
                                </span>
                              </>
                            ) : (
                              <span className="text-gray-300">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right font-bold text-emerald-700 whitespace-nowrap">
                            {formatNumber(rowTotal)}원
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
