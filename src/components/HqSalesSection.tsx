"use client";

import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { WeekdayTag, getWeekdayLabel } from '@/lib/weekday';

export const HQ_SALES_STORAGE_DATE = '1970-01-12';

export interface HqMenuItem {
  id: string;
  name: string;
  price: number; // 정상 판매가 (원)
  salePrice?: number; // 세일 판매가 (원, 선택)
}

export interface HqDailySaleEntry {
  menuId: string;
  menuName: string;
  unitPrice: number; // 실제 판매 단가 (정상가 또는 세일가)
  regularPrice?: number; // 원래 정상가
  isSalePrice?: boolean; // 세일가 적용 여부
  prevStockQty?: number; // 전날 이월 재고 수량 (팩, 총 생산 누계에는 미합산)
  producedQty?: number; // 당일 실제 생산(만든) 수량 (팩)
  soldQty: number;
  wasteQty: number;
}

export interface HqDailySaleAddLogItem {
  menuId: string;
  menuName: string;
  unitPrice: number;
  prevStockQty?: number;
  producedQty?: number;
  soldQty?: number;
  wasteQty?: number;
}

export interface HqDailySaleAddLog {
  id: string;
  time: string; // HH:mm
  items: HqDailySaleAddLogItem[];
  discountAmount?: number; // 해당 건 추가할인 금액 (원)
  memo?: string;
}

export interface HqDailySaleLog {
  id: string;
  date: string; // YYYY-MM-DD
  items: HqDailySaleEntry[];
  discountAmount?: number; // 당일 총 추가할인 금액 (원)
  addLogs?: HqDailySaleAddLog[]; // 당일 누적 추가 이력 (건별 취소용)
  memo?: string;
  createdAt: string;
}

export interface HqBrewBatchItem {
  menuId: string;
  menuName: string;
  unitPrice: number;
  qty: number;
}

export type BrewBatchType = 'bone' | 'meat';

export interface HqBrewBatch {
  id: string;
  date: string; // YYYY-MM-DD
  brewType?: BrewBatchType; // 'bone' = 사골, 'meat' = 고기 (기존 데이터는 기본 'bone')
  boneWeightKg: number; // 투입 중량 (kg)
  boneCost: number; // 주재료 원가 (원)
  extraCost: number; // 추가 원가 (원)
  frozenPacks?: number; // 냉동 소분 큰 팩 수 (봉지/개)
  estimatedPacks?: number; // 예상 판매 팩 수 (참고용)
  items: HqBrewBatchItem[]; // (구버전 호환용)
  totalPacks: number;
  totalRevenue: number;
  totalCost: number;
  netProfit: number;
  marginRate: number;
  costPerPack: number;
  memo?: string;
  createdAt: string;
}

interface HqSalesPayload {
  menus: HqMenuItem[];
  dailyLogs: HqDailySaleLog[];
  brewBatches: HqBrewBatch[];
}

const DEFAULT_MENUS: HqMenuItem[] = [
  { id: 'menu-yuksu', name: '육수곰탕', price: 4900 },
  { id: 'menu-gogi', name: '고기곰탕', price: 9900 },
];

interface HqSalesSectionProps {
  onCountChange?: (count: number) => void;
}

export default function HqSalesSection({ onCountChange }: HqSalesSectionProps) {
  const getKstDate = () => {
    const now = new Date();
    const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    return kst.toISOString().split('T')[0];
  };

  const formatNumber = (num: number) => Math.round(num || 0).toLocaleString('ko-KR');
  const parseNumber = (str: string) => parseInt(String(str || '0').replace(/[^0-9]/g, '') || '0', 10);
  const formatAmountInput = (val: string) => {
    const clean = val.replace(/[^0-9]/g, '');
    if (!clean) return '';
    return parseInt(clean, 10).toLocaleString('ko-KR');
  };

  // 데이터 상태
  const [menus, setMenus] = useState<HqMenuItem[]>(DEFAULT_MENUS);
  const [dailyLogs, setDailyLogs] = useState<HqDailySaleLog[]>([]);
  const [brewBatches, setBrewBatches] = useState<HqBrewBatch[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // 탭 전환 (판매·폐기 vs 사골 끓임)
  const [activeTab, setActiveTab] = useState<'sales' | 'brew'>('sales');

  // 메뉴 관리 토글 & 폼
  const [isMenuManagerOpen, setIsMenuManagerOpen] = useState(false);
  const [newMenuName, setNewMenuName] = useState('');
  const [newMenuPrice, setNewMenuPrice] = useState('');
  const [newMenuSalePrice, setNewMenuSalePrice] = useState('');
  const [editingMenuId, setEditingMenuId] = useState<string | null>(null);
  const [editMenuName, setEditMenuName] = useState('');
  const [editMenuPrice, setEditMenuPrice] = useState('');
  const [editMenuSalePrice, setEditMenuSalePrice] = useState('');

  // 공통 기간 필터 (전체 누적 또는 월별)
  const [overviewMonth, setOverviewMonth] = useState<string>('all');

  // 일일 전재고 · 생산 · 판매 · 폐기 입력 폼
  const [saleDate, setSaleDate] = useState(getKstDate());
  const [prevStockQtyMap, setPrevStockQtyMap] = useState<Record<string, string>>({});
  const [producedQtyMap, setProducedQtyMap] = useState<Record<string, string>>({});
  const [soldQtyMap, setSoldQtyMap] = useState<Record<string, string>>({});
  const [wasteQtyMap, setWasteQtyMap] = useState<Record<string, string>>({});
  const [unitPriceMap, setUnitPriceMap] = useState<Record<string, string>>({});
  const [discountInput, setDiscountInput] = useState('');
  const [saleMemo, setSaleMemo] = useState('');
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [saleNotice, setSaleNotice] = useState<string | null>(null);
  const isSubmittingSaleRef = useRef(false);
  const [filterLogDate, setFilterLogDate] = useState<string>('');
  const [salesPage, setSalesPage] = useState(1);

  // 사골 · 고기 끓임 · 원가 · 냉동 소분 폼
  const [brewType, setBrewType] = useState<BrewBatchType>('bone');
  const [brewDate, setBrewDate] = useState(getKstDate());
  const [boneWeightKg, setBoneWeightKg] = useState('3');
  const [boneCost, setBoneCost] = useState('');
  const [extraCost, setExtraCost] = useState('');
  const [frozenPacksInput, setFrozenPacksInput] = useState('');
  const [estimatedPacksInput, setEstimatedPacksInput] = useState('');
  const [brewMemo, setBrewMemo] = useState('');
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null);
  const [filterBrewType, setFilterBrewType] = useState<'all' | BrewBatchType>('all');
  const [brewPage, setBrewPage] = useState(1);

  const PAGE_SIZE = 5;

  useEffect(() => {
    onCountChange?.(dailyLogs.length);
  }, [dailyLogs.length, onCountChange]);

  const saveAllToDb = async (next: HqSalesPayload) => {
    setMenus(next.menus);
    setDailyLogs(next.dailyLogs);
    setBrewBatches(next.brewBatches);
    try {
      localStorage.setItem('money_hq_sales_data', JSON.stringify(next));
    } catch {
      // ignore
    }
    setSaving(true);
    try {
      const { error } = await supabase.from('money_finances').upsert(
        {
          target_date: HQ_SALES_STORAGE_DATE,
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
        console.error('Failed to sync HQ sales data to DB:', error);
      }
    } catch (e) {
      console.error('Failed to sync HQ sales data:', e);
    } finally {
      setSaving(false);
    }
  };

  const loadSalesData = async () => {
    let localParsed: HqSalesPayload | null = null;
    try {
      const raw = localStorage.getItem('money_hq_sales_data');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          localParsed = {
            menus: Array.isArray(parsed.menus) && parsed.menus.length > 0 ? parsed.menus : DEFAULT_MENUS,
            dailyLogs: Array.isArray(parsed.dailyLogs) ? parsed.dailyLogs : [],
            brewBatches: Array.isArray(parsed.brewBatches) ? parsed.brewBatches : [],
          };
          setMenus(localParsed.menus);
          setDailyLogs(localParsed.dailyLogs);
          setBrewBatches(localParsed.brewBatches);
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
        .eq('target_date', HQ_SALES_STORAGE_DATE)
        .maybeSingle();

      if (data?.memo) {
        const parsed = JSON.parse(data.memo);
        if (parsed && typeof parsed === 'object') {
          const dbData: HqSalesPayload = {
            menus: Array.isArray(parsed.menus) && parsed.menus.length > 0 ? parsed.menus : DEFAULT_MENUS,
            dailyLogs: Array.isArray(parsed.dailyLogs) ? parsed.dailyLogs : [],
            brewBatches: Array.isArray(parsed.brewBatches) ? parsed.brewBatches : [],
          };
          setMenus(dbData.menus);
          setDailyLogs(dbData.dailyLogs);
          setBrewBatches(dbData.brewBatches);
          localStorage.setItem('money_hq_sales_data', JSON.stringify(dbData));
        }
      } else if (localParsed) {
        await saveAllToDb(localParsed);
      }
    } catch {
      // ignore
    } finally {
      setInitialLoading(false);
    }
  };

  useEffect(() => {
    loadSalesData();
  }, []);

  // ==================== 메뉴 추가 / 수정 / 삭제 ====================
  const handleAddMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMenuName.trim();
    const priceNum = parseNumber(newMenuPrice);
    const salePriceNum = parseNumber(newMenuSalePrice);
    if (!trimmed) {
      alert('메뉴 이름을 입력해주세요.');
      return;
    }
    if (priceNum <= 0) {
      alert('정상 판매가를 올바르게 입력해주세요.');
      return;
    }
    const newItem: HqMenuItem = {
      id: `menu-${Date.now()}`,
      name: trimmed,
      price: priceNum,
      ...(salePriceNum > 0 ? { salePrice: salePriceNum } : {}),
    };
    await saveAllToDb({
      menus: [...menus, newItem],
      dailyLogs,
      brewBatches,
    });
    setNewMenuName('');
    setNewMenuPrice('');
    setNewMenuSalePrice('');
  };

  const handleSaveEditMenu = async (menuId: string) => {
    const trimmed = editMenuName.trim();
    const priceNum = parseNumber(editMenuPrice);
    const salePriceNum = parseNumber(editMenuSalePrice);
    if (!trimmed || priceNum <= 0) {
      alert('메뉴명과 정상 판매가를 올바르게 입력해주세요.');
      return;
    }
    const nextMenus = menus.map((m) =>
      m.id === menuId
        ? {
            ...m,
            name: trimmed,
            price: priceNum,
            salePrice: salePriceNum > 0 ? salePriceNum : undefined,
          }
        : m
    );
    await saveAllToDb({ menus: nextMenus, dailyLogs, brewBatches });
    setEditingMenuId(null);
  };

  const handleDeleteMenu = async (menu: HqMenuItem) => {
    if (menus.length <= 1) {
      alert('최소 1개 이상의 메뉴가 필요합니다.');
      return;
    }
    if (!confirm(`'${menu.name}' 메뉴를 삭제하시겠습니까?\n(기존 기록은 유지됩니다.)`)) {
      return;
    }
    const nextMenus = menus.filter((m) => m.id !== menu.id);
    await saveAllToDb({ menus: nextMenus, dailyLogs, brewBatches });
  };

  // ==================== 일별 판매 · 폐기 로직 ====================
  const lastStepClickRef = useRef<Record<string, number>>({});

  const adjustQty = (
    fieldKey: string,
    setter: React.Dispatch<React.SetStateAction<Record<string, string>>>,
    menuId: string,
    delta: number
  ) => {
    const now = Date.now();
    const lockKey = `${fieldKey}:${menuId}:${delta}`;
    // PC 마우스 미세 더블클릭(채터링)으로 2씩 튀는 현상 방어 (120ms)
    if (now - (lastStepClickRef.current[lockKey] || 0) < 120) {
      return;
    }
    lastStepClickRef.current[lockKey] = now;
    setter((prev) => {
      const current = parseInt(prev[menuId] || '0', 10) || 0;
      const next = Math.max(0, current + delta);
      return { ...prev, [menuId]: next === 0 ? '' : String(next) };
    });
  };

  const getAppliedUnitPrice = (menu: HqMenuItem) => {
    const raw = unitPriceMap[menu.id];
    if (raw === undefined) return menu.price;
    return parseNumber(raw);
  };

  const applyPriceModeAll = (mode: 'regular' | 'sale') => {
    if (mode === 'regular') {
      setUnitPriceMap({});
      return;
    }
    const next: Record<string, string> = {};
    menus.forEach((m) => {
      if (m.salePrice && m.salePrice > 0) {
        next[m.id] = formatNumber(m.salePrice);
      }
    });
    setUnitPriceMap(next);
  };

  const getKstTimeHHMM = () => {
    const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return kst.toISOString().slice(11, 16);
  };

  const showSaleToast = (msg: string) => {
    setSaleNotice(msg);
    setTimeout(() => setSaleNotice(null), 2200);
  };

  const clearSaleInputs = () => {
    setPrevStockQtyMap({});
    setProducedQtyMap({});
    setSoldQtyMap({});
    setWasteQtyMap({});
    setUnitPriceMap({});
    setDiscountInput('');
    setSaleMemo('');
  };

  const resetSaleForm = (keepDate = false) => {
    setEditingLogId(null);
    if (!keepDate) {
      setSaleDate(getKstDate());
    }
    clearSaleInputs();
  };

  // 현재 선택한 날짜(saleDate)에 이미 저장된 당일 누적 기록 (날짜당 1건 병합 기준)
  const currentDateLog = useMemo(() => {
    return dailyLogs.find((l) => l.date === saleDate) || null;
  }, [dailyLogs, saleDate]);

  // 선택 날짜 직전 기록에서 남은 이월 재고 자동 계산 (메뉴별)
  const prevDayCarryover = useMemo(() => {
    const earlier = dailyLogs
      .filter((l) => l.date < saleDate)
      .sort((a, b) => b.date.localeCompare(a.date));
    if (earlier.length === 0) return { date: '', map: {} as Record<string, number>, total: 0 };
    const latest = earlier[0];
    const map: Record<string, number> = {};
    let total = 0;
    (latest.items || []).forEach((it) => {
      const avail = (Number(it.prevStockQty) || 0) + (Number(it.producedQty) || 0);
      const remain = avail - (Number(it.soldQty) || 0) - (Number(it.wasteQty) || 0);
      if (remain > 0) {
        map[it.menuId] = remain;
        total += remain;
      }
    });
    return { date: latest.date, map, total };
  }, [dailyLogs, saleDate]);

  const handleLoadPrevCarryover = () => {
    if (prevDayCarryover.total <= 0) return;
    const next: Record<string, string> = {};
    Object.entries(prevDayCarryover.map).forEach(([menuId, qty]) => {
      if (qty > 0) next[menuId] = String(qty);
    });
    setPrevStockQtyMap(next);
    showSaleToast(`${prevDayCarryover.date.slice(5)} 잔여 ${prevDayCarryover.total}팩 불러옴`);
  };

  const saleFormPreview = useMemo(() => {
    let prevStockPacks = 0;
    let producedPacks = 0;
    let soldPacks = 0;
    let wastePacks = 0;
    let grossRevenue = 0;
    let wasteLoss = 0;
    menus.forEach((m) => {
      const psq = parseInt(prevStockQtyMap[m.id] || '0', 10) || 0;
      const pq = parseInt(producedQtyMap[m.id] || '0', 10) || 0;
      const sq = parseInt(soldQtyMap[m.id] || '0', 10) || 0;
      const wq = parseInt(wasteQtyMap[m.id] || '0', 10) || 0;
      const appliedPrice = getAppliedUnitPrice(m);
      prevStockPacks += psq;
      producedPacks += pq;
      soldPacks += sq;
      wastePacks += wq;
      grossRevenue += sq * appliedPrice;
      wasteLoss += wq * m.price;
    });
    const discountAmount = parseNumber(discountInput);
    const revenue = Math.max(0, grossRevenue - discountAmount);
    return {
      prevStockPacks,
      producedPacks,
      soldPacks,
      wastePacks,
      grossRevenue,
      discountAmount,
      revenue,
      wasteLoss,
    };
  }, [menus, prevStockQtyMap, producedQtyMap, soldQtyMap, wasteQtyMap, unitPriceMap, discountInput]);

  const handleAddQuickDiscount = (delta: number) => {
    const now = Date.now();
    const lockKey = `discount:${delta}`;
    if (now - (lastStepClickRef.current[lockKey] || 0) < 120) return;
    lastStepClickRef.current[lockKey] = now;
    const current = parseNumber(discountInput);
    const next = Math.max(0, current + delta);
    setDiscountInput(next > 0 ? formatNumber(next) : '');
  };

  const handleSaveSaleLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingSaleRef.current || saving) return;

    const discountNum = parseNumber(discountInput);

    const items: HqDailySaleEntry[] = menus
      .map((m) => {
        const appliedPrice = getAppliedUnitPrice(m);
        const isSale = appliedPrice !== m.price;
        return {
          menuId: m.id,
          menuName: m.name,
          unitPrice: appliedPrice,
          regularPrice: m.price,
          isSalePrice: isSale,
          prevStockQty: Math.max(0, parseInt(prevStockQtyMap[m.id] || '0', 10) || 0),
          producedQty: Math.max(0, parseInt(producedQtyMap[m.id] || '0', 10) || 0),
          soldQty: Math.max(0, parseInt(soldQtyMap[m.id] || '0', 10) || 0),
          wasteQty: Math.max(0, parseInt(wasteQtyMap[m.id] || '0', 10) || 0),
        };
      })
      .filter(
        (it) =>
          (it.prevStockQty || 0) > 0 ||
          (it.producedQty || 0) > 0 ||
          it.soldQty > 0 ||
          it.wasteQty > 0
      );

    if (items.length === 0 && discountNum === 0) {
      alert('전재고, 생산, 판매, 폐기 수량 또는 추가할인을 입력해주세요.');
      return;
    }

    isSubmittingSaleRef.current = true;
    try {
      let nextLogs: HqDailySaleLog[];

      if (editingLogId) {
        // 수정 모드: 해당 날짜 기록을 입력된 총합으로 덮어쓰기
        nextLogs = dailyLogs.map((log) =>
          log.id === editingLogId
            ? {
                ...log,
                date: saleDate,
                items,
                discountAmount: discountNum > 0 ? discountNum : undefined,
                addLogs: [], // 직접 합계 수정 시 개별 추가 로그 초기화로 정합성 유지
                memo: saleMemo.trim(),
              }
            : log
        );
        nextLogs.sort((a, b) => b.date.localeCompare(a.date));
        await saveAllToDb({ menus, dailyLogs: nextLogs, brewBatches });
        resetSaleForm(true);
        showSaleToast('당일 합계 수정 완료');
      } else {
        // 기본 누적 추가(+) 모드: 같은 날짜 기록이 있으면 자동 합산, 없으면 새로 생성
        const addLogEntry: HqDailySaleAddLog = {
          id: `add-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          time: getKstTimeHHMM(),
          items: items.map((it) => ({
            menuId: it.menuId,
            menuName: it.menuName,
            unitPrice: it.unitPrice,
            ...(it.prevStockQty ? { prevStockQty: it.prevStockQty } : {}),
            ...(it.producedQty ? { producedQty: it.producedQty } : {}),
            ...(it.soldQty ? { soldQty: it.soldQty } : {}),
            ...(it.wasteQty ? { wasteQty: it.wasteQty } : {}),
          })),
          ...(discountNum > 0 ? { discountAmount: discountNum } : {}),
          ...(saleMemo.trim() ? { memo: saleMemo.trim() } : {}),
        };

        const existingForDate = dailyLogs.find((l) => l.date === saleDate);

        if (existingForDate) {
          const mergedItems: HqDailySaleEntry[] = existingForDate.items.map((it) => ({ ...it }));

          items.forEach((incoming) => {
            const idx = mergedItems.findIndex((it) => it.menuId === incoming.menuId);
            if (idx >= 0) {
              const prev = mergedItems[idx];
              const prevSold = Number(prev.soldQty) || 0;
              const addSold = Number(incoming.soldQty) || 0;
              const totalSold = prevSold + addSold;

              let nextUnitPrice = prev.unitPrice;
              if (addSold > 0) {
                if (prevSold === 0) {
                  nextUnitPrice = incoming.unitPrice;
                } else if (prev.unitPrice !== incoming.unitPrice) {
                  nextUnitPrice = Math.round(
                    (prevSold * prev.unitPrice + addSold * incoming.unitPrice) / totalSold
                  );
                }
              }

              const regPrice = prev.regularPrice ?? incoming.regularPrice ?? nextUnitPrice;
              mergedItems[idx] = {
                ...prev,
                menuName: incoming.menuName,
                unitPrice: nextUnitPrice,
                regularPrice: regPrice,
                isSalePrice: nextUnitPrice !== regPrice,
                prevStockQty: (Number(prev.prevStockQty) || 0) + (Number(incoming.prevStockQty) || 0),
                producedQty: (Number(prev.producedQty) || 0) + (Number(incoming.producedQty) || 0),
                soldQty: totalSold,
                wasteQty: (Number(prev.wasteQty) || 0) + (Number(incoming.wasteQty) || 0),
              };
            } else {
              mergedItems.push(incoming);
            }
          });

          const trimmedMemo = saleMemo.trim();
          const prevMemo = (existingForDate.memo || '').trim();
          const nextMemo =
            trimmedMemo && prevMemo
              ? prevMemo.includes(trimmedMemo)
                ? prevMemo
                : `${prevMemo} / ${trimmedMemo}`
              : trimmedMemo || prevMemo;

          const nextDiscountTotal = (Number(existingForDate.discountAmount) || 0) + discountNum;

          const mergedLog: HqDailySaleLog = {
            ...existingForDate,
            items: mergedItems,
            discountAmount: nextDiscountTotal > 0 ? nextDiscountTotal : undefined,
            addLogs: [addLogEntry, ...(existingForDate.addLogs || [])],
            memo: nextMemo,
          };

          nextLogs = dailyLogs.map((l) => (l.id === existingForDate.id ? mergedLog : l));
        } else {
          const newLog: HqDailySaleLog = {
            id: `sale-${Date.now()}`,
            date: saleDate,
            items,
            ...(discountNum > 0 ? { discountAmount: discountNum } : {}),
            addLogs: [addLogEntry],
            memo: saleMemo.trim(),
            createdAt: new Date().toISOString(),
          };
          nextLogs = [newLog, ...dailyLogs];
        }

        nextLogs.sort((a, b) => b.date.localeCompare(a.date));
        clearSaleInputs();
        await saveAllToDb({ menus, dailyLogs: nextLogs, brewBatches });
        showSaleToast('당일 합계에 추가 완료');
      }
    } finally {
      isSubmittingSaleRef.current = false;
    }
  };

  // 당일 개별 누적 추가 기록 1건 취소 (합계에서 자동 차감)
  const handleRemoveAddLog = async (logId: string, addLogId: string) => {
    if (isSubmittingSaleRef.current || saving) return;
    const targetDayLog = dailyLogs.find((l) => l.id === logId);
    if (!targetDayLog || !targetDayLog.addLogs) return;
    const targetAdd = targetDayLog.addLogs.find((a) => a.id === addLogId);
    if (!targetAdd) return;

    isSubmittingSaleRef.current = true;
    try {
      const updatedItems: HqDailySaleEntry[] = targetDayLog.items
        .map((it) => {
          const delta = targetAdd.items.find((d) => d.menuId === it.menuId);
          if (!delta) return it;
          return {
            ...it,
            prevStockQty: Math.max(0, (Number(it.prevStockQty) || 0) - (delta.prevStockQty || 0)),
            producedQty: Math.max(0, (Number(it.producedQty) || 0) - (delta.producedQty || 0)),
            soldQty: Math.max(0, (Number(it.soldQty) || 0) - (delta.soldQty || 0)),
            wasteQty: Math.max(0, (Number(it.wasteQty) || 0) - (delta.wasteQty || 0)),
          };
        })
        .filter(
          (it) =>
            (it.prevStockQty || 0) > 0 ||
            (it.producedQty || 0) > 0 ||
            it.soldQty > 0 ||
            it.wasteQty > 0
        );

      const nextDiscount = Math.max(
        0,
        (Number(targetDayLog.discountAmount) || 0) - (Number(targetAdd.discountAmount) || 0)
      );
      const remainingAddLogs = targetDayLog.addLogs.filter((a) => a.id !== addLogId);

      let nextLogs: HqDailySaleLog[];
      if (updatedItems.length === 0 && nextDiscount === 0) {
        nextLogs = dailyLogs.filter((l) => l.id !== logId);
      } else {
        nextLogs = dailyLogs.map((l) =>
          l.id === logId
            ? {
                ...l,
                items: updatedItems,
                discountAmount: nextDiscount > 0 ? nextDiscount : undefined,
                addLogs: remainingAddLogs,
              }
            : l
        );
      }

      await saveAllToDb({ menus, dailyLogs: nextLogs, brewBatches });
      showSaleToast('선택 건 취소됨');
    } finally {
      isSubmittingSaleRef.current = false;
    }
  };

  const formatAddLogSummary = (addLog: HqDailySaleAddLog) => {
    const itemParts = addLog.items.map((it) => {
      const parts: string[] = [];
      if (it.prevStockQty) parts.push(`전재고 ${it.prevStockQty}`);
      if (it.producedQty) parts.push(`생산 ${it.producedQty}`);
      if (it.soldQty) parts.push(`판매 ${it.soldQty}`);
      if (it.wasteQty) parts.push(`폐기 ${it.wasteQty}`);
      return `${it.menuName} ${parts.join(' ')}`;
    });
    if ((addLog.discountAmount || 0) > 0) {
      itemParts.push(`추가할인 -${formatNumber(addLog.discountAmount || 0)}원`);
    }
    return itemParts.join(' · ');
  };

  const handleEditSaleLog = (log: HqDailySaleLog) => {
    setActiveTab('sales');
    setEditingLogId(log.id);
    setSaleDate(log.date);
    const nextPrevStock: Record<string, string> = {};
    const nextProd: Record<string, string> = {};
    const nextSold: Record<string, string> = {};
    const nextWaste: Record<string, string> = {};
    const nextPrice: Record<string, string> = {};
    log.items.forEach((it) => {
      if ((it.prevStockQty || 0) > 0) nextPrevStock[it.menuId] = String(it.prevStockQty);
      if ((it.producedQty || 0) > 0) nextProd[it.menuId] = String(it.producedQty);
      if (it.soldQty > 0) nextSold[it.menuId] = String(it.soldQty);
      if (it.wasteQty > 0) nextWaste[it.menuId] = String(it.wasteQty);
      if (typeof it.unitPrice === 'number') {
        nextPrice[it.menuId] = formatNumber(it.unitPrice);
      }
    });
    setPrevStockQtyMap(nextPrevStock);
    setProducedQtyMap(nextProd);
    setSoldQtyMap(nextSold);
    setWasteQtyMap(nextWaste);
    setUnitPriceMap(nextPrice);
    setDiscountInput(
      (log.discountAmount || 0) > 0 ? formatNumber(log.discountAmount || 0) : ''
    );
    setSaleMemo(log.memo || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteSaleLog = async (id: string) => {
    if (!confirm('이 일일 생산·판매·폐기 기록을 삭제하시겠습니까?')) return;
    const nextLogs = dailyLogs.filter((l) => l.id !== id);
    await saveAllToDb({ menus, dailyLogs: nextLogs, brewBatches });
    if (editingLogId === id) resetSaleForm(true);
  };

  // ==================== 사골 · 고기 끓임 · 냉동 소분 · 원가 계산 로직 ====================
  const brewCalc = useMemo(() => {
    const kg = parseFloat(boneWeightKg) || 0;
    const bCost = parseNumber(boneCost);
    const eCost = parseNumber(extraCost);
    const totalCost = bCost + eCost;
    const frozenPacks = Math.max(0, parseInt(frozenPacksInput || '0', 10) || 0);
    const estimatedPacks = Math.max(0, parseInt(estimatedPacksInput || '0', 10) || 0);

    const costPerFrozenPack = frozenPacks > 0 ? Math.round(totalCost / frozenPacks) : 0;
    const costPerEstPack = estimatedPacks > 0 ? Math.round(totalCost / estimatedPacks) : 0;
    const packsPerKg =
      kg > 0 && estimatedPacks > 0 ? Number((estimatedPacks / kg).toFixed(1)) : 0;

    return {
      kg,
      bCost,
      eCost,
      totalCost,
      frozenPacks,
      estimatedPacks,
      costPerFrozenPack,
      costPerEstPack,
      packsPerKg,
    };
  }, [boneWeightKg, boneCost, extraCost, frozenPacksInput, estimatedPacksInput]);

  const resetBrewForm = (nextType: BrewBatchType = brewType) => {
    setEditingBatchId(null);
    setBrewType(nextType);
    setBrewDate(getKstDate());
    setBoneWeightKg(nextType === 'meat' ? '1' : '3');
    setBoneCost('');
    setExtraCost('');
    setFrozenPacksInput('');
    setEstimatedPacksInput('');
    setBrewMemo('');
  };

  const handleSaveBrewBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (brewCalc.totalCost <= 0 && brewCalc.kg <= 0 && brewCalc.frozenPacks <= 0) {
      alert(`${brewType === 'meat' ? '고기' : '사골'} 중량 또는 원가를 입력해주세요.`);
      return;
    }

    const record: HqBrewBatch = {
      id: editingBatchId || `brew-${Date.now()}`,
      date: brewDate,
      brewType,
      boneWeightKg: brewCalc.kg,
      boneCost: brewCalc.bCost,
      extraCost: brewCalc.eCost,
      frozenPacks: brewCalc.frozenPacks,
      estimatedPacks: brewCalc.estimatedPacks,
      items: [], // 실제 판매용 팩 생산은 매일 [일일 생산·판매·폐기]에서 별도 체크
      totalPacks: brewCalc.estimatedPacks,
      totalRevenue: 0,
      totalCost: brewCalc.totalCost,
      netProfit: 0,
      marginRate: 0,
      costPerPack: brewCalc.costPerEstPack,
      memo: brewMemo.trim(),
      createdAt: new Date().toISOString(),
    };

    let nextBatches: HqBrewBatch[];
    if (editingBatchId) {
      nextBatches = brewBatches.map((b) => (b.id === editingBatchId ? record : b));
    } else {
      nextBatches = [record, ...brewBatches];
    }

    nextBatches.sort((a, b) => b.date.localeCompare(a.date));
    await saveAllToDb({ menus, dailyLogs, brewBatches: nextBatches });
    resetBrewForm(brewType);
  };

  const handleEditBrewBatch = (batch: HqBrewBatch) => {
    setActiveTab('brew');
    setEditingBatchId(batch.id);
    setBrewType(batch.brewType === 'meat' ? 'meat' : 'bone');
    setBrewDate(batch.date);
    setBoneWeightKg(batch.boneWeightKg ? String(batch.boneWeightKg) : '');
    setBoneCost(batch.boneCost ? formatNumber(batch.boneCost) : '');
    setExtraCost(batch.extraCost ? formatNumber(batch.extraCost) : '');
    setFrozenPacksInput(batch.frozenPacks && batch.frozenPacks > 0 ? String(batch.frozenPacks) : '');
    const est = batch.estimatedPacks ?? batch.totalPacks ?? 0;
    setEstimatedPacksInput(est > 0 ? String(est) : '');
    setBrewMemo(batch.memo || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteBrewBatch = async (id: string) => {
    if (!confirm('이 끓임 기록을 삭제하시겠습니까?')) return;
    const nextBatches = brewBatches.filter((b) => b.id !== id);
    await saveAllToDb({ menus, dailyLogs, brewBatches: nextBatches });
    if (editingBatchId === id) resetBrewForm();
  };

  // ==================== 필터 및 종합 집계 ====================
  const availableAllMonths = useMemo(() => {
    const set = new Set<string>();
    dailyLogs.forEach((l) => {
      if (l.date && l.date.length >= 7) set.add(l.date.slice(0, 7));
    });
    brewBatches.forEach((b) => {
      if (b.date && b.date.length >= 7) set.add(b.date.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [dailyLogs, brewBatches]);

  const filteredSalesLogs = useMemo(() => {
    return dailyLogs.filter((l) => {
      if (overviewMonth !== 'all' && !l.date.startsWith(overviewMonth)) return false;
      if (filterLogDate && l.date !== filterLogDate) return false;
      return true;
    });
  }, [dailyLogs, overviewMonth, filterLogDate]);

  const monthBrewBatches = useMemo(() => {
    if (overviewMonth === 'all') return brewBatches;
    return brewBatches.filter((b) => b.date.startsWith(overviewMonth));
  }, [brewBatches, overviewMonth]);

  const filteredBrewBatches = useMemo(() => {
    if (filterBrewType === 'all') return monthBrewBatches;
    return monthBrewBatches.filter(
      (b) => (b.brewType === 'meat' ? 'meat' : 'bone') === filterBrewType
    );
  }, [monthBrewBatches, filterBrewType]);

  const brewFilterSummary = useMemo(() => {
    let totalKg = 0;
    let totalFrozenPacks = 0;
    let totalEstimatedPacks = 0;
    let totalCost = 0;
    filteredBrewBatches.forEach((b) => {
      totalKg += Number(b.boneWeightKg) || 0;
      totalFrozenPacks += Number(b.frozenPacks) || 0;
      totalEstimatedPacks += Number(b.estimatedPacks ?? b.totalPacks) || 0;
      totalCost += Number(b.totalCost) || 0;
    });
    return {
      count: filteredBrewBatches.length,
      totalKg: Number(totalKg.toFixed(1)),
      totalFrozenPacks,
      totalEstimatedPacks,
      totalCost,
    };
  }, [filteredBrewBatches]);

  useEffect(() => {
    setSalesPage(1);
    setBrewPage(1);
  }, [overviewMonth, filterLogDate, filterBrewType]);

  const salesTotalPages = Math.max(1, Math.ceil(filteredSalesLogs.length / PAGE_SIZE));
  const safeSalesPage = Math.min(salesPage, salesTotalPages);
  const paginatedSalesLogs = useMemo(() => {
    const start = (safeSalesPage - 1) * PAGE_SIZE;
    return filteredSalesLogs.slice(start, start + PAGE_SIZE);
  }, [filteredSalesLogs, safeSalesPage]);

  const brewTotalPages = Math.max(1, Math.ceil(filteredBrewBatches.length / PAGE_SIZE));
  const safeBrewPage = Math.min(brewPage, brewTotalPages);
  const paginatedBrewBatches = useMemo(() => {
    const start = (safeBrewPage - 1) * PAGE_SIZE;
    return filteredBrewBatches.slice(start, start + PAGE_SIZE);
  }, [filteredBrewBatches, safeBrewPage]);

  const overviewSummary = useMemo(() => {
    const targetLogs =
      overviewMonth === 'all'
        ? dailyLogs
        : dailyLogs.filter((l) => l.date.startsWith(overviewMonth));
    const targetBatches =
      overviewMonth === 'all'
        ? brewBatches
        : brewBatches.filter((b) => b.date.startsWith(overviewMonth));

    const perMenu: Record<
      string,
      {
        menuId: string;
        menuName: string;
        unitPrice: number;
        producedQty: number;
        soldQty: number;
        wasteQty: number;
        salesRevenue: number;
        wasteLoss: number;
      }
    > = {};

    menus.forEach((m) => {
      perMenu[m.id] = {
        menuId: m.id,
        menuName: m.name,
        unitPrice: m.price,
        producedQty: 0,
        soldQty: 0,
        wasteQty: 0,
        salesRevenue: 0,
        wasteLoss: 0,
      };
    });

    let totalProducedPacks = 0;
    let totalFrozenPacks = 0;
    let totalBoneKg = 0;
    let totalMeatKg = 0;
    let boneBatchCount = 0;
    let meatBatchCount = 0;
    let totalBrewCost = 0;

    targetBatches.forEach((b) => {
      const kg = Number(b.boneWeightKg) || 0;
      if (b.brewType === 'meat') {
        totalMeatKg += kg;
        meatBatchCount += 1;
      } else {
        totalBoneKg += kg;
        boneBatchCount += 1;
      }
      totalFrozenPacks += Number(b.frozenPacks) || 0;
      totalBrewCost += Number(b.totalCost) || 0;
      // 구버전 끓임 기록에 메뉴별 생산 수량이 들어있던 경우 호환 합산
      (b.items || []).forEach((it) => {
        const qty = Number(it.qty) || 0;
        if (qty <= 0) return;
        totalProducedPacks += qty;
        if (!perMenu[it.menuId]) {
          perMenu[it.menuId] = {
            menuId: it.menuId,
            menuName: it.menuName,
            unitPrice: Number(it.unitPrice) || 0,
            producedQty: 0,
            soldQty: 0,
            wasteQty: 0,
            salesRevenue: 0,
            wasteLoss: 0,
          };
        }
        perMenu[it.menuId].producedQty += qty;
      });
    });

    let totalSoldPacks = 0;
    let totalWastePacks = 0;
    let totalGrossRevenue = 0;
    let totalDiscountAmount = 0;
    let totalWasteLoss = 0;

    targetLogs.forEach((log) => {
      totalDiscountAmount += Number(log.discountAmount) || 0;
      (log.items || []).forEach((it) => {
        const pq = Number(it.producedQty) || 0;
        const sq = Number(it.soldQty) || 0;
        const wq = Number(it.wasteQty) || 0;
        const price = Number(it.unitPrice) || 0;
        const wastePrice = Number(it.regularPrice) || price;
        if (!perMenu[it.menuId]) {
          perMenu[it.menuId] = {
            menuId: it.menuId,
            menuName: it.menuName,
            unitPrice: wastePrice,
            producedQty: 0,
            soldQty: 0,
            wasteQty: 0,
            salesRevenue: 0,
            wasteLoss: 0,
          };
        }
        perMenu[it.menuId].producedQty += pq;
        perMenu[it.menuId].soldQty += sq;
        perMenu[it.menuId].wasteQty += wq;
        perMenu[it.menuId].salesRevenue += sq * price;
        perMenu[it.menuId].wasteLoss += wq * wastePrice;

        totalProducedPacks += pq;
        totalSoldPacks += sq;
        totalWastePacks += wq;
        totalGrossRevenue += sq * price;
        totalWasteLoss += wq * wastePrice;
      });
    });

    const totalSalesRevenue = Math.max(0, totalGrossRevenue - totalDiscountAmount);
    const actualNetProfit = totalSalesRevenue - totalBrewCost;
    const actualProfitRate =
      totalSalesRevenue > 0 ? Math.round((actualNetProfit / totalSalesRevenue) * 100) : 0;
    const remainingPacks = totalProducedPacks - totalSoldPacks - totalWastePacks;
    const wasteRate =
      totalSoldPacks + totalWastePacks > 0
        ? Math.round((totalWastePacks / (totalSoldPacks + totalWastePacks)) * 100)
        : 0;
    const avgCostPerPack =
      totalProducedPacks > 0 ? Math.round(totalBrewCost / totalProducedPacks) : 0;

    return {
      batchCount: targetBatches.length,
      boneBatchCount,
      meatBatchCount,
      totalProducedPacks,
      totalFrozenPacks,
      totalBoneKg: Number(totalBoneKg.toFixed(1)),
      totalMeatKg: Number(totalMeatKg.toFixed(1)),
      totalBrewCost,
      totalSoldPacks,
      totalWastePacks,
      totalDiscountAmount,
      totalSalesRevenue,
      totalWasteLoss,
      actualNetProfit,
      actualProfitRate,
      remainingPacks,
      wasteRate,
      avgCostPerPack,
      menuBreakdown: Object.values(perMenu),
    };
  }, [overviewMonth, dailyLogs, brewBatches, menus]);

  return (
    <div className="space-y-5">
      {/* ==================== 1. 상단 종합 현황 (단일 화이트 카드) ==================== */}
      <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        {/* 상단 바: 제목 + 기간 선택 + 메뉴 관리 */}
        <div className="px-5 py-3.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-base font-bold text-gray-900 tracking-tight">
              본점판매관리
            </h2>
            <div className="hidden sm:flex items-center gap-2 text-xs text-gray-400">
              {menus.map((m, i) => (
                <span key={m.id} className="tabular-nums">
                  {i > 0 && <span className="mr-2 text-gray-200">·</span>}
                  <span className="text-gray-600 font-medium">{m.name}</span>{' '}
                  {formatNumber(m.price)}원
                  {m.salePrice && m.salePrice > 0 && (
                    <span className="text-rose-600 ml-1">
                      (세일 {formatNumber(m.salePrice)})
                    </span>
                  )}
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={overviewMonth}
              onChange={(e) => {
                setOverviewMonth(e.target.value);
                setFilterLogDate('');
              }}
              className="bg-gray-50 hover:bg-gray-100 text-gray-800 border border-gray-200 text-xs font-semibold px-3 py-1.5 rounded-lg outline-none cursor-pointer"
            >
              <option value="all">전체 누적</option>
              {availableAllMonths.map((m) => (
                <option key={m} value={m}>
                  {m.split('-')[0]}년 {Number(m.split('-')[1])}월
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setIsMenuManagerOpen((prev) => !prev)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                isMenuManagerOpen
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
              }`}
            >
              {isMenuManagerOpen ? '메뉴 관리 닫기' : `메뉴 관리 (${menus.length})`}
            </button>
          </div>
        </div>

        {/* 메뉴 관리 펼침 영역 */}
        {isMenuManagerOpen && (
          <div className="px-5 py-4 bg-gray-50/70 border-b border-gray-200 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {menus.map((m) => {
                const isEditing = editingMenuId === m.id;
                return (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl border border-gray-200 bg-white flex items-center justify-between gap-2"
                  >
                    {isEditing ? (
                      <div className="space-y-2 w-full">
                        <input
                          type="text"
                          value={editMenuName}
                          onChange={(e) => setEditMenuName(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-semibold"
                          placeholder="메뉴명"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={editMenuPrice}
                            onChange={(e) => setEditMenuPrice(formatAmountInput(e.target.value))}
                            className="w-full px-2 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-semibold text-right tabular-nums"
                            placeholder="정상가"
                          />
                          <input
                            type="text"
                            inputMode="numeric"
                            value={editMenuSalePrice}
                            onChange={(e) =>
                              setEditMenuSalePrice(formatAmountInput(e.target.value))
                            }
                            className="w-full px-2 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-semibold text-right tabular-nums"
                            placeholder="세일가 (선택)"
                          />
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSaveEditMenu(m.id)}
                            className="px-3 py-1 bg-gray-900 text-white rounded-md text-xs font-semibold"
                          >
                            저장
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingMenuId(null)}
                            className="px-2.5 py-1 bg-gray-100 text-gray-600 rounded-md text-xs font-semibold"
                          >
                            취소
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-gray-900 truncate">
                            {m.name}
                          </div>
                          <div className="text-xs text-gray-500 tabular-nums mt-0.5">
                            정상 {formatNumber(m.price)}원
                            {m.salePrice && m.salePrice > 0 && (
                              <span className="text-rose-600 ml-1.5">
                                세일 {formatNumber(m.salePrice)}원
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMenuId(m.id);
                              setEditMenuName(m.name);
                              setEditMenuPrice(formatNumber(m.price));
                              setEditMenuSalePrice(
                                m.salePrice && m.salePrice > 0 ? formatNumber(m.salePrice) : ''
                              );
                            }}
                            className="font-semibold text-gray-600 hover:text-gray-900"
                          >
                            수정
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMenu(m)}
                            className="font-semibold text-rose-600 hover:text-rose-700"
                          >
                            삭제
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleAddMenu}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1"
            >
              <input
                type="text"
                value={newMenuName}
                onChange={(e) => setNewMenuName(e.target.value)}
                placeholder="새 메뉴 이름"
                className="flex-1 h-9 px-3 bg-white border border-gray-200 rounded-lg text-xs sm:text-sm outline-none focus:border-gray-900"
              />
              <input
                type="text"
                inputMode="numeric"
                value={newMenuPrice}
                onChange={(e) => setNewMenuPrice(formatAmountInput(e.target.value))}
                placeholder="정상가 (원)"
                className="w-full sm:w-32 h-9 px-3 bg-white border border-gray-200 rounded-lg text-xs sm:text-sm font-semibold text-right tabular-nums outline-none focus:border-gray-900"
              />
              <input
                type="text"
                inputMode="numeric"
                value={newMenuSalePrice}
                onChange={(e) => setNewMenuSalePrice(formatAmountInput(e.target.value))}
                placeholder="세일가 (선택)"
                className="w-full sm:w-32 h-9 px-3 bg-white border border-gray-200 rounded-lg text-xs sm:text-sm font-semibold text-right tabular-nums outline-none focus:border-gray-900"
              />
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 bg-gray-900 hover:bg-black text-white font-semibold text-xs rounded-lg whitespace-nowrap"
              >
                메뉴 추가
              </button>
            </form>
          </div>
        )}

        {/* 핵심 4대 지표 (은은한 파스텔 틴트 + 또렷한 핵심 숫자) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-gray-100">
          <div className="px-5 py-4 bg-amber-50/50">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs sm:text-sm font-bold text-amber-800 whitespace-nowrap">
                총 생산
              </span>
              <span className="text-[11px] font-semibold text-amber-700/80 tabular-nums whitespace-nowrap">
                사골 {overviewSummary.totalBoneKg}kg · 고기 {overviewSummary.totalMeatKg}kg
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl sm:text-3xl font-extrabold text-amber-950 tracking-tight">
                {formatNumber(overviewSummary.totalProducedPacks)}
                <span className="text-sm font-semibold text-amber-700/80 ml-0.5">팩</span>
              </span>
              {overviewSummary.totalFrozenPacks > 0 && (
                <span className="text-xs font-semibold text-amber-700/80">
                  큰팩 {formatNumber(overviewSummary.totalFrozenPacks)}개
                </span>
              )}
            </div>
            <div className="mt-1 text-xs font-medium text-amber-800/80 tabular-nums">
              원가 {formatNumber(overviewSummary.totalBrewCost)}원 ({overviewSummary.batchCount}회)
            </div>
          </div>

          <div className="px-5 py-4 bg-blue-50/45">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs sm:text-sm font-bold text-blue-800">총 매출</span>
              <span className="text-[11px] font-semibold text-blue-700/75 tabular-nums">
                {formatNumber(overviewSummary.totalSoldPacks)}팩 판매
              </span>
            </div>
            <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-blue-950 tabular-nums tracking-tight whitespace-nowrap">
              {formatNumber(overviewSummary.totalSalesRevenue)}
              <span className="text-sm font-semibold text-blue-700/80 ml-0.5">원</span>
            </div>
            <div className="mt-1 text-xs font-medium text-blue-800/80 tabular-nums">
              잔여 {formatNumber(overviewSummary.remainingPacks)}팩
              {overviewSummary.totalDiscountAmount > 0 && (
                <span className="text-rose-600 ml-1.5">
                  · 추가할인 -{formatNumber(overviewSummary.totalDiscountAmount)}원
                </span>
              )}
            </div>
          </div>

          <div className="px-5 py-4 bg-rose-50/45">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs sm:text-sm font-bold text-rose-800">폐기 손실</span>
              <span className="text-[11px] font-semibold text-rose-700/75 tabular-nums">
                {formatNumber(overviewSummary.totalWastePacks)}팩 ({overviewSummary.wasteRate}%)
              </span>
            </div>
            <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-rose-600 tabular-nums tracking-tight whitespace-nowrap">
              {overviewSummary.totalWasteLoss > 0 ? '-' : ''}
              {formatNumber(overviewSummary.totalWasteLoss)}
              <span className="text-sm font-semibold text-rose-400 ml-0.5">원</span>
            </div>
            <div className="mt-1 text-xs font-medium text-rose-700/70">정상가 기준</div>
          </div>

          <div
            className={`px-5 py-4 ${
              overviewSummary.actualNetProfit >= 0 ? 'bg-emerald-50/55' : 'bg-rose-50/60'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span
                className={`text-xs sm:text-sm font-bold ${
                  overviewSummary.actualNetProfit >= 0 ? 'text-emerald-800' : 'text-rose-800'
                }`}
              >
                실제 수익
              </span>
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                  overviewSummary.actualNetProfit >= 0
                    ? 'bg-emerald-100/90 text-emerald-800'
                    : 'bg-rose-100/90 text-rose-700'
                }`}
              >
                수익률 {overviewSummary.actualProfitRate}%
              </span>
            </div>
            <div
              className={`mt-2 text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight whitespace-nowrap ${
                overviewSummary.actualNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {overviewSummary.actualNetProfit > 0 ? '+' : ''}
              {formatNumber(overviewSummary.actualNetProfit)}
              <span className="text-sm font-semibold opacity-75 ml-0.5">원</span>
            </div>
            <div className="mt-1 text-xs font-medium text-gray-600 tabular-nums">
              팩당 원가 {formatNumber(overviewSummary.avgCostPerPack)}원
            </div>
          </div>
        </div>

        {/* 메뉴별 현황 심플 테이블 */}
        <div className="border-t border-gray-100 overflow-x-auto">
          <table className="w-full text-xs text-left tabular-nums">
            <thead className="bg-gray-50/70 text-gray-500 border-b border-gray-100">
              <tr>
                <th className="py-2.5 pl-5 pr-3 font-semibold">메뉴</th>
                <th className="py-2.5 px-3 font-semibold text-right">생산</th>
                <th className="py-2.5 px-3 font-semibold text-right">판매</th>
                <th className="py-2.5 px-3 font-semibold text-right">폐기</th>
                <th className="py-2.5 px-3 font-semibold text-right">잔여</th>
                <th className="py-2.5 pl-3 pr-5 font-semibold text-right">매출</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {overviewSummary.menuBreakdown.map((m) => {
                const remain = m.producedQty - m.soldQty - m.wasteQty;
                return (
                  <tr key={m.menuId} className="hover:bg-gray-50/50">
                    <td className="py-2.5 pl-5 pr-3 font-semibold text-gray-900 whitespace-nowrap">
                      {m.menuName}
                      <span className="text-gray-400 font-normal ml-1.5">
                        {formatNumber(m.unitPrice)}원
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right text-gray-600">
                      {formatNumber(m.producedQty)}팩
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-gray-900">
                      {formatNumber(m.soldQty)}팩
                    </td>
                    <td className="py-2.5 px-3 text-right text-rose-600">
                      {formatNumber(m.wasteQty)}팩
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-gray-700">
                      {m.producedQty > 0 ? `${formatNumber(remain)}팩` : '-'}
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-right font-bold text-gray-900 whitespace-nowrap">
                      {formatNumber(m.salesRevenue)}원
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* ==================== 2. 탭 전환 바 (일일 생산·판매·폐기 / 사골·고기 끓임) ==================== */}
      <div className="inline-flex p-1 bg-gray-100 rounded-xl border border-gray-200/80">
        <button
          type="button"
          onClick={() => setActiveTab('sales')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
            activeTab === 'sales'
              ? 'bg-white text-gray-900 shadow-2xs'
              : 'text-gray-500 hover:text-gray-800'
          }`}
        >
          일일 생산 · 판매 · 폐기 ({filteredSalesLogs.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('brew')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
            activeTab === 'brew'
              ? 'bg-white text-gray-900 shadow-2xs'
              : 'text-gray-500 hover:text-gray-800'
          }`}
        >
          사골 · 고기 끓임 · 원가 ({monthBrewBatches.length})
        </button>
      </div>

      {/* ==================== 3. [탭 1] 일일 생산 · 판매 · 폐기 입력 + 기록 ==================== */}
      {activeTab === 'sales' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* 입력 폼 (좌측 7칸) */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-gray-200 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-gray-100 flex-wrap">
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-gray-900">
                  {editingLogId ? '일일 합계 직접 수정' : '일일 전재고 · 생산 · 판매 · 폐기'}
                </h3>
                {!editingLogId && (
                  <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-md">
                    누적 추가
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {!editingLogId && prevDayCarryover.total > 0 && (
                  <button
                    type="button"
                    onClick={handleLoadPrevCarryover}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200/80 transition-colors"
                  >
                    어제 재고 불러오기 ({prevDayCarryover.total}팩)
                  </button>
                )}
                {menus.some((m) => m.salePrice && m.salePrice > 0) && (
                  <>
                    <button
                      type="button"
                      onClick={() => applyPriceModeAll('regular')}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700"
                    >
                      전체 정상가
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPriceModeAll('sale')}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-600"
                    >
                      전체 세일가
                    </button>
                  </>
                )}
                {editingLogId && (
                  <button
                    type="button"
                    onClick={() => resetSaleForm(true)}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold text-gray-500 hover:bg-gray-100"
                  >
                    취소
                  </button>
                )}
              </div>
            </div>

            <form onSubmit={handleSaveSaleLog} className="pt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-gray-500 mb-1.5">
                    날짜 <WeekdayTag date={saleDate} />
                  </label>
                  <input
                    type="date"
                    value={saleDate}
                    onChange={(e) => setSaleDate(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-gray-200 rounded-lg text-sm font-semibold text-gray-900 focus:border-gray-900 outline-none"
                  />
                </div>
                <div className="sm:col-span-7">
                  <label className="block text-xs font-medium text-gray-500 mb-1.5">
                    메모 (선택)
                  </label>
                  <input
                    type="text"
                    value={saleMemo}
                    onChange={(e) => setSaleMemo(e.target.value)}
                    placeholder="예: 세일 판매, 포장 불량 폐기"
                    className="w-full h-9 px-3 bg-white border border-gray-200 rounded-lg text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-900 outline-none"
                  />
                </div>
              </div>

              {/* 수정 모드 안내 배너 또는 당일 누적 현황 요약 바 */}
              {editingLogId ? (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200/80 text-xs font-semibold text-amber-900">
                  합계 직접 수정 모드 — 입력한 숫자로 {saleDate} 기록을 덮어씁니다.
                </div>
              ) : currentDateLog ? (
                <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/45 border border-emerald-200/75 flex items-center justify-between gap-2 flex-wrap tabular-nums">
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-bold">
                      {saleDate.slice(5).replace('-', '/')}({getWeekdayLabel(saleDate)}) 당일 누적
                    </span>
                    <span className="font-bold text-emerald-950">
                      매출{' '}
                      <strong className="text-emerald-700 font-extrabold">
                        {formatNumber(
                          Math.max(
                            0,
                            currentDateLog.items.reduce(
                              (acc, it) => acc + (Number(it.soldQty) || 0) * (Number(it.unitPrice) || 0),
                              0
                            ) - (Number(currentDateLog.discountAmount) || 0)
                          )
                        )}
                        원
                      </strong>
                    </span>
                    {(Number(currentDateLog.discountAmount) || 0) > 0 && (
                      <span className="text-rose-600 font-semibold">
                        (추가할인 -{formatNumber(currentDateLog.discountAmount || 0)}원)
                      </span>
                    )}
                    <span className="text-gray-500">
                      · 판매{' '}
                      {currentDateLog.items.reduce((acc, it) => acc + (Number(it.soldQty) || 0), 0)}팩
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleEditSaleLog(currentDateLog)}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold text-gray-600 bg-white border border-gray-200 hover:bg-gray-100 transition-colors"
                  >
                    합계 직접 수정
                  </button>
                </div>
              ) : null}

              {/* 메뉴별 입력 리스트 (전재고 · 생산 · 판매 · 폐기) */}
              <div className="divide-y divide-gray-100 border-t border-b border-gray-200">
                {menus.map((m) => {
                  const psq = prevStockQtyMap[m.id] || '';
                  const pq = producedQtyMap[m.id] || '';
                  const sq = soldQtyMap[m.id] || '';
                  const wq = wasteQtyMap[m.id] || '';
                  const sqNum = parseInt(sq || '0', 10) || 0;
                  const appliedPrice = getAppliedUnitPrice(m);
                  const isSaleApplied = appliedPrice !== m.price;
                  const priceInputVal =
                    unitPriceMap[m.id] !== undefined
                      ? unitPriceMap[m.id]
                      : formatNumber(m.price);

                  // 당일 누적된 이 메뉴의 실시간 재고 현황 (추가 모드에서만 참고 표시)
                  const savedItem = !editingLogId
                    ? currentDateLog?.items.find((it) => it.menuId === m.id) || null
                    : null;
                  const savedPrev = Number(savedItem?.prevStockQty) || 0;
                  const savedProd = Number(savedItem?.producedQty) || 0;
                  const savedSold = Number(savedItem?.soldQty) || 0;
                  const savedWaste = Number(savedItem?.wasteQty) || 0;
                  const savedRemain = savedPrev + savedProd - savedSold - savedWaste;

                  return (
                    <div key={m.id} className="py-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                          <span className="text-sm font-bold text-gray-900">{m.name}</span>
                          {isSaleApplied && (
                            <span className="text-[11px] font-semibold text-rose-600">
                              세일 적용
                            </span>
                          )}
                          {savedItem && (
                            <span className="text-[11px] text-gray-500 tabular-nums">
                              {savedPrev > 0 ? `전재고 ${savedPrev} · ` : ''}
                              {savedProd > 0 ? `생산 ${savedProd} · ` : ''}
                              {savedSold > 0 ? `판매 ${savedSold} · ` : ''}
                              {savedWaste > 0 ? `폐기 ${savedWaste} · ` : ''}
                              <strong
                                className={
                                  savedRemain > 0
                                    ? 'text-sky-700'
                                    : savedRemain === 0
                                    ? 'text-gray-600'
                                    : 'text-rose-600'
                                }
                              >
                                남은 {savedRemain}팩
                              </strong>
                            </span>
                          )}
                        </div>
                        {sqNum > 0 && (
                          <div className="text-xs font-bold text-emerald-700 tabular-nums">
                            +{formatNumber(sqNum * appliedPrice)}원
                            {isSaleApplied && (
                              <span className="text-gray-400 font-normal line-through ml-1.5">
                                {formatNumber(sqNum * m.price)}원
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 4칸 스텝퍼: 전재고 · 생산 · 판매 · 폐기 */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {/* 전재고 (이월 재고) */}
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] font-bold text-sky-700">전재고</span>
                          <div className="inline-flex items-center justify-between border border-sky-200 bg-sky-50/35 rounded-lg overflow-hidden">
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => adjustQty('prev', setPrevStockQtyMap, m.id, -1)}
                              className="w-7 h-7 text-sky-800 hover:bg-sky-100/70 font-semibold shrink-0 select-none touch-manipulation"
                            >
                              −
                            </button>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={psq}
                              onChange={(e) =>
                                setPrevStockQtyMap((prev) => ({
                                  ...prev,
                                  [m.id]: e.target.value.replace(/[^0-9]/g, ''),
                                }))
                              }
                              placeholder="0"
                              className="w-full min-w-0 h-7 text-center text-sm font-bold text-sky-950 bg-white tabular-nums outline-none border-x border-sky-100"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => adjustQty('prev', setPrevStockQtyMap, m.id, 1)}
                              className="w-7 h-7 text-sky-900 hover:bg-sky-100/70 font-semibold shrink-0 select-none touch-manipulation"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        {/* 생산 (오늘 만든 팩) */}
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] font-bold text-amber-700">생산</span>
                          <div className="inline-flex items-center justify-between border border-amber-200 bg-amber-50/35 rounded-lg overflow-hidden">
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => adjustQty('prod', setProducedQtyMap, m.id, -1)}
                              className="w-7 h-7 text-amber-800 hover:bg-amber-100/70 font-semibold shrink-0 select-none touch-manipulation"
                            >
                              −
                            </button>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={pq}
                              onChange={(e) =>
                                setProducedQtyMap((prev) => ({
                                  ...prev,
                                  [m.id]: e.target.value.replace(/[^0-9]/g, ''),
                                }))
                              }
                              placeholder="0"
                              className="w-full min-w-0 h-7 text-center text-sm font-bold text-amber-950 bg-white tabular-nums outline-none border-x border-amber-100"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => adjustQty('prod', setProducedQtyMap, m.id, 1)}
                              className="w-7 h-7 text-amber-900 hover:bg-amber-100/70 font-semibold shrink-0 select-none touch-manipulation"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        {/* 판매 */}
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] font-bold text-emerald-700">판매</span>
                          <div className="inline-flex items-center justify-between border border-emerald-200 bg-emerald-50/35 rounded-lg overflow-hidden">
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => adjustQty('sold', setSoldQtyMap, m.id, -1)}
                              className="w-7 h-7 text-emerald-800 hover:bg-emerald-100/70 font-semibold shrink-0 select-none touch-manipulation"
                            >
                              −
                            </button>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={sq}
                              onChange={(e) =>
                                setSoldQtyMap((prev) => ({
                                  ...prev,
                                  [m.id]: e.target.value.replace(/[^0-9]/g, ''),
                                }))
                              }
                              placeholder="0"
                              className="w-full min-w-0 h-7 text-center text-sm font-bold text-emerald-950 bg-white tabular-nums outline-none border-x border-emerald-100"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => adjustQty('sold', setSoldQtyMap, m.id, 1)}
                              className="w-7 h-7 text-emerald-900 hover:bg-emerald-100/70 font-semibold shrink-0 select-none touch-manipulation"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        {/* 폐기 */}
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] font-bold text-rose-500">폐기</span>
                          <div className="inline-flex items-center justify-between border border-rose-200/80 bg-rose-50/30 rounded-lg overflow-hidden">
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => adjustQty('waste', setWasteQtyMap, m.id, -1)}
                              className="w-7 h-7 text-rose-700 hover:bg-rose-100/70 font-semibold shrink-0 select-none touch-manipulation"
                            >
                              −
                            </button>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={wq}
                              onChange={(e) =>
                                setWasteQtyMap((prev) => ({
                                  ...prev,
                                  [m.id]: e.target.value.replace(/[^0-9]/g, ''),
                                }))
                              }
                              placeholder="0"
                              className="w-full min-w-0 h-7 text-center text-sm font-bold text-rose-600 bg-white tabular-nums outline-none border-x border-rose-100"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => adjustQty('waste', setWasteQtyMap, m.id, 1)}
                              className="w-7 h-7 text-rose-700 hover:bg-rose-100/70 font-semibold shrink-0 select-none touch-manipulation"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* 적용 단가 1줄 */}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-gray-400">단가</span>
                          <button
                            type="button"
                            onClick={() =>
                              setUnitPriceMap((prev) => {
                                const next = { ...prev };
                                delete next[m.id];
                                return next;
                              })
                            }
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                              !isSaleApplied
                                ? 'bg-gray-900 text-white border-gray-900'
                                : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'
                            }`}
                          >
                            정상 {formatNumber(m.price)}
                          </button>
                          {m.salePrice && m.salePrice > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setUnitPriceMap((prev) => ({
                                  ...prev,
                                  [m.id]: formatNumber(m.salePrice || m.price),
                                }))
                              }
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                                appliedPrice === m.salePrice
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-white text-rose-600 border-rose-200 hover:bg-rose-50'
                              }`}
                            >
                              세일 {formatNumber(m.salePrice)}
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1 ml-auto">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={priceInputVal}
                            onChange={(e) =>
                              setUnitPriceMap((prev) => ({
                                ...prev,
                                [m.id]: formatAmountInput(e.target.value),
                              }))
                            }
                            aria-label={`${m.name} 단가`}
                            className={`w-24 h-7 px-2 rounded-md text-xs font-bold text-right tabular-nums border outline-none ${
                              isSaleApplied
                                ? 'border-rose-300 text-rose-600'
                                : 'border-gray-200 text-gray-800 focus:border-gray-900'
                            }`}
                          />
                          <span className="text-xs text-gray-400">원</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 추가할인 1줄 */}
              <div className="flex items-center justify-between gap-2 flex-wrap px-3.5 py-2.5 rounded-xl bg-rose-50/40 border border-rose-200/75">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-rose-700">추가할인</span>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleAddQuickDiscount(1000)}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold bg-white text-rose-600 border border-rose-200 hover:bg-rose-50 transition-colors select-none touch-manipulation"
                  >
                    -1,000원
                  </button>
                  {saleFormPreview.discountAmount > 0 && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setDiscountInput('')}
                      className="px-2 py-1 rounded-md text-[11px] font-semibold text-gray-500 hover:text-gray-800 select-none"
                    >
                      초기화
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1 ml-auto">
                  <span className="text-xs font-bold text-rose-500">-</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(formatAmountInput(e.target.value))}
                    placeholder="0"
                    aria-label="추가할인 금액"
                    className="w-24 h-8 px-2.5 bg-white border border-rose-200 rounded-lg text-sm font-bold text-right tabular-nums text-rose-600 focus:border-rose-500 outline-none"
                  />
                  <span className="text-xs text-gray-500">원</span>
                </div>
              </div>

              {/* 합계 + 저장 */}
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm tabular-nums pt-1 flex-wrap">
                <div className="flex items-center gap-3 flex-wrap">
                  {saleFormPreview.prevStockPacks > 0 && (
                    <span className="text-sky-700 font-semibold">
                      전재고 {formatNumber(saleFormPreview.prevStockPacks)}팩
                    </span>
                  )}
                  {saleFormPreview.producedPacks > 0 && (
                    <span className="text-amber-800 font-semibold">
                      생산 {formatNumber(saleFormPreview.producedPacks)}팩
                    </span>
                  )}
                  <span className="text-gray-500">
                    판매{' '}
                    <strong className="text-gray-900">
                      {formatNumber(saleFormPreview.soldPacks)}팩
                    </strong>{' '}
                    <strong className="text-emerald-700 ml-1">
                      {formatNumber(saleFormPreview.revenue)}원
                    </strong>
                  </span>
                  {saleFormPreview.discountAmount > 0 && (
                    <span className="text-rose-600 font-semibold">
                      추가할인 -{formatNumber(saleFormPreview.discountAmount)}원
                    </span>
                  )}
                  {saleFormPreview.wastePacks > 0 && (
                    <span className="text-rose-600 font-semibold">
                      폐기 {formatNumber(saleFormPreview.wastePacks)}팩 (
                      {formatNumber(saleFormPreview.wasteLoss)}원)
                    </span>
                  )}
                  {saleNotice && (
                    <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                      {saleNotice}
                    </span>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={
                  saving ||
                  (!editingLogId &&
                    saleFormPreview.prevStockPacks === 0 &&
                    saleFormPreview.producedPacks === 0 &&
                    saleFormPreview.soldPacks === 0 &&
                    saleFormPreview.wastePacks === 0 &&
                    saleFormPreview.discountAmount === 0)
                }
                className={`w-full py-3 disabled:bg-gray-300 text-white font-semibold rounded-xl text-sm transition-colors ${
                  editingLogId
                    ? 'bg-gray-900 hover:bg-black'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {saving
                  ? '저장 중...'
                  : editingLogId
                  ? '당일 합계 수정 저장'
                  : '+ 당일 합계에 추가'}
              </button>

              {/* 당일 건별 누적 추가 기록 (오타 시 한 클릭 취소) */}
              {!editingLogId && currentDateLog?.addLogs && currentDateLog.addLogs.length > 0 && (
                <div className="pt-2.5 border-t border-gray-100">
                  <div className="text-[11px] font-bold text-gray-400 mb-1.5">
                    {saleDate.slice(5)} 추가 기록 ({currentDateLog.addLogs.length}건 · 잘못 누른 건 × 눌러 바로 차감)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {currentDateLog.addLogs.map((addLog) => (
                      <span
                        key={addLog.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-50 border border-gray-200/80 text-xs text-gray-700 tabular-nums"
                      >
                        <span className="text-[11px] font-semibold text-gray-400">
                          {addLog.time}
                        </span>
                        <span className="font-semibold text-gray-800">
                          {formatAddLogSummary(addLog)}
                        </span>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleRemoveAddLog(currentDateLog.id, addLog.id)}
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
          </div>

          {/* 최근 일일 기록 이력 (우측 5칸) */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-gray-900">
                  일일 기록 이력
                </h3>
                <span className="text-xs text-gray-400 tabular-nums">
                  {filteredSalesLogs.length}건
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={filterLogDate}
                  onChange={(e) => setFilterLogDate(e.target.value)}
                  className="h-8 px-2 bg-gray-50 border border-gray-200 rounded-lg text-xs font-medium text-gray-700 outline-none"
                />
                {filterLogDate && (
                  <button
                    type="button"
                    onClick={() => setFilterLogDate('')}
                    className="text-xs font-semibold text-gray-500 hover:text-gray-900 px-2 h-8 border border-gray-200 rounded-lg"
                  >
                    전체
                  </button>
                )}
              </div>
            </div>

            {initialLoading ? (
              <div className="py-10 text-center text-xs text-gray-400">불러오는 중...</div>
            ) : filteredSalesLogs.length === 0 ? (
              <div className="py-10 text-center text-xs text-gray-400 border border-dashed border-gray-200 rounded-xl">
                기록된 일일 내역이 없습니다.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="divide-y divide-gray-100 border-t border-b border-gray-200">
                  {paginatedSalesLogs.map((log) => {
                    const logPrevStock = log.items.reduce(
                      (acc, it) => acc + (Number(it.prevStockQty) || 0),
                      0
                    );
                    const logProduced = log.items.reduce(
                      (acc, it) => acc + (Number(it.producedQty) || 0),
                      0
                    );
                    const logDiscount = Number(log.discountAmount) || 0;
                    const logGrossRevenue = log.items.reduce(
                      (acc, it) => acc + (Number(it.soldQty) || 0) * (Number(it.unitPrice) || 0),
                      0
                    );
                    const logRevenue = Math.max(0, logGrossRevenue - logDiscount);
                    const logWaste = log.items.reduce(
                      (acc, it) => acc + (Number(it.wasteQty) || 0),
                      0
                    );
                    return (
                      <div key={log.id} className="py-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 tabular-nums flex-wrap">
                            <span className="text-xs font-bold text-gray-900">
                              {log.date} <WeekdayTag date={log.date} />
                            </span>
                            {logPrevStock > 0 && (
                              <span className="text-xs font-bold text-sky-700">
                                전재고 {logPrevStock}
                              </span>
                            )}
                            {logProduced > 0 && (
                              <span className="text-xs font-bold text-amber-800">
                                생산 {logProduced}팩
                              </span>
                            )}
                            {logRevenue > 0 && (
                              <span className="text-xs font-bold text-emerald-700">
                                {formatNumber(logRevenue)}원
                              </span>
                            )}
                            {logDiscount > 0 && (
                              <span className="text-xs font-semibold text-rose-500">
                                추가할인 -{formatNumber(logDiscount)}원
                              </span>
                            )}
                            {logWaste > 0 && (
                              <span className="text-xs font-semibold text-rose-600">
                                폐기 {logWaste}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs shrink-0">
                            <button
                              type="button"
                              onClick={() => handleEditSaleLog(log)}
                              className="font-semibold text-gray-500 hover:text-gray-900"
                            >
                              수정
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSaleLog(log.id)}
                              className="font-semibold text-rose-600 hover:text-rose-700"
                            >
                              삭제
                            </button>
                          </div>
                        </div>
                        <div className="text-xs text-gray-600 flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                          {log.items.map((it) => {
                            const isSale =
                              it.isSalePrice ||
                              (it.regularPrice && it.unitPrice !== it.regularPrice);
                            const psq = Number(it.prevStockQty) || 0;
                            const pq = Number(it.producedQty) || 0;
                            const avail = psq + pq;
                            const remain = avail - (Number(it.soldQty) || 0) - (Number(it.wasteQty) || 0);
                            return (
                              <span key={it.menuId}>
                                {it.menuName}
                                {isSale && it.soldQty > 0 && (
                                  <span className="text-rose-600 ml-0.5">
                                    ({formatNumber(it.unitPrice)})
                                  </span>
                                )}
                                {psq > 0 && (
                                  <span className="text-sky-700 font-semibold ml-1">
                                    전재고 {psq}
                                  </span>
                                )}
                                {pq > 0 && (
                                  <span className="text-amber-800 font-semibold ml-1">
                                    생산 {pq}
                                  </span>
                                )}
                                {it.soldQty > 0 && (
                                  <span className="ml-1">판매 {it.soldQty}</span>
                                )}
                                {it.wasteQty > 0 && (
                                  <span className="text-rose-600 ml-1">폐기 {it.wasteQty}</span>
                                )}
                                {avail > 0 && (
                                  <span
                                    className={`ml-1 font-semibold ${
                                      remain > 0
                                        ? 'text-sky-700'
                                        : remain === 0
                                        ? 'text-gray-400'
                                        : 'text-rose-600'
                                    }`}
                                  >
                                    (잔여 {remain})
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                        {log.memo && (
                          <div className="text-xs text-gray-400">{log.memo}</div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {salesTotalPages > 1 && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-gray-400 tabular-nums">
                      {safeSalesPage} / {salesTotalPages}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={safeSalesPage <= 1}
                        onClick={() => setSalesPage((p) => Math.max(1, p - 1))}
                        className="px-2.5 h-7 rounded-md text-xs font-semibold border border-gray-200 disabled:opacity-35"
                      >
                        이전
                      </button>
                      <button
                        type="button"
                        disabled={safeSalesPage >= salesTotalPages}
                        onClick={() => setSalesPage((p) => Math.min(salesTotalPages, p + 1))}
                        className="px-2.5 h-7 rounded-md text-xs font-semibold border border-gray-200 disabled:opacity-35"
                      >
                        다음
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ==================== 4. [탭 2] 사골 · 고기 끓임 수율 · 이익 계산기 + 이력 ==================== */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* 계산기 폼 (좌측 7칸) */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-gray-200 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-gray-100 flex-wrap">
              <div className="flex items-center gap-3">
                <h3 className="text-sm sm:text-base font-bold text-gray-900">
                  {editingBatchId ? '끓임 기록 수정' : '사골 · 고기 끓임 계산'}
                </h3>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setBrewType('bone');
                      if (!editingBatchId && (boneWeightKg === '' || boneWeightKg === '1')) {
                        setBoneWeightKg('3');
                      }
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-bold border transition-colors ${
                      brewType === 'bone'
                        ? 'bg-amber-500 text-white border-amber-500'
                        : 'bg-amber-50/75 text-amber-800 border-amber-200/80 hover:bg-amber-100/70'
                    }`}
                  >
                    사골
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBrewType('meat');
                      if (!editingBatchId && (boneWeightKg === '' || boneWeightKg === '3')) {
                        setBoneWeightKg('1');
                      }
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-bold border transition-colors ${
                      brewType === 'meat'
                        ? 'bg-rose-500 text-white border-rose-500'
                        : 'bg-rose-50/75 text-rose-800 border-rose-200/80 hover:bg-rose-100/70'
                    }`}
                  >
                    고기
                  </button>
                </div>
              </div>
              {editingBatchId && (
                <button
                  type="button"
                  onClick={() => resetBrewForm('bone')}
                  className="text-xs font-semibold text-gray-500 hover:text-gray-900 px-2.5 py-1 rounded-md hover:bg-gray-100"
                >
                  취소
                </button>
              )}
            </div>

            <form onSubmit={handleSaveBrewBatch} className="pt-4 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1.5">
                    날짜 <WeekdayTag date={brewDate} />
                  </label>
                  <input
                    type="date"
                    value={brewDate}
                    onChange={(e) => setBrewDate(e.target.value)}
                    className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-xs sm:text-sm font-semibold text-gray-900 focus:border-gray-900 outline-none"
                  />
                </div>
                <div>
                  <label
                    className={`block text-xs font-semibold mb-1.5 ${
                      brewType === 'meat' ? 'text-rose-700' : 'text-amber-800'
                    }`}
                  >
                    {brewType === 'meat' ? '고기 중량 (kg)' : '사골 중량 (kg)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={boneWeightKg}
                    onChange={(e) => setBoneWeightKg(e.target.value.replace(/[^0-9.]/g, ''))}
                    placeholder={brewType === 'meat' ? '1' : '3'}
                    className="w-full h-9 px-3 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                  />
                </div>
                <div>
                  <label
                    className={`block text-xs font-semibold mb-1.5 ${
                      brewType === 'meat' ? 'text-rose-700' : 'text-amber-800'
                    }`}
                  >
                    {brewType === 'meat' ? '고기 원가 (원)' : '사골 원가 (원)'}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={boneCost}
                    onChange={(e) => setBoneCost(formatAmountInput(e.target.value))}
                    placeholder={brewType === 'meat' ? '36,000' : '25,000'}
                    className="w-full h-9 px-3 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1.5">
                    추가 원가 (원)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={extraCost}
                    onChange={(e) => setExtraCost(formatAmountInput(e.target.value))}
                    placeholder="0"
                    className="w-full h-9 px-3 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                  />
                </div>
              </div>

              {/* 냉동 소분 큰 팩 수 & 대략 예상 팩 수 (심플 2칸) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-100">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                    냉동 소분 큰 팩 수 (개 · 선택)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={frozenPacksInput}
                      onChange={(e) =>
                        setFrozenPacksInput(e.target.value.replace(/[^0-9]/g, ''))
                      }
                      placeholder="예: 5"
                      className="flex-1 h-9 px-3 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                    />
                    <span className="text-xs font-medium text-gray-500">큰 팩</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                    대략 예상 판매 팩 수 (참고용 · 선택)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={estimatedPacksInput}
                      onChange={(e) =>
                        setEstimatedPacksInput(e.target.value.replace(/[^0-9]/g, ''))
                      }
                      placeholder="예: 14"
                      className="flex-1 h-9 px-3 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 focus:border-gray-900 outline-none"
                    />
                    <span className="text-xs font-medium text-gray-500">팩 예상</span>
                  </div>
                </div>
              </div>

              {/* 원가 계산 요약 바 (심플 무채색) */}
              <div className="rounded-xl bg-gray-50 border border-gray-200 p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-gray-500">
                      {brewType === 'meat' ? '고기' : '사골'} 1회 끓임 총 원가
                    </div>
                    <div className="text-xs text-gray-400 tabular-nums mt-0.5">
                      실제 판매용 팩 수량은 매일 [일일 생산 · 판매 · 폐기] 탭에서 체크합니다
                    </div>
                  </div>
                  <div className="text-2xl font-bold text-gray-900 tabular-nums whitespace-nowrap">
                    {formatNumber(brewCalc.totalCost)}원
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-gray-200/80 text-center tabular-nums">
                  <div>
                    <div className="text-[11px] text-gray-400">큰 팩당 원가</div>
                    <div className="text-sm font-bold text-gray-900 mt-0.5">
                      {brewCalc.costPerFrozenPack > 0
                        ? `${formatNumber(brewCalc.costPerFrozenPack)}원`
                        : '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-gray-400">예상 팩당 원가</div>
                    <div className="text-sm font-bold text-gray-900 mt-0.5">
                      {brewCalc.costPerEstPack > 0
                        ? `${formatNumber(brewCalc.costPerEstPack)}원`
                        : '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-gray-400">kg당 예상 수율</div>
                    <div className="text-sm font-bold text-gray-900 mt-0.5">
                      {brewCalc.packsPerKg > 0 ? `${brewCalc.packsPerKg}팩/kg` : '-'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={brewMemo}
                  onChange={(e) => setBrewMemo(e.target.value)}
                  placeholder={
                    brewType === 'meat'
                      ? '메모 (선택 — 부위, 삶은 시간 등)'
                      : '메모 (선택 — 사골 회차 등)'
                  }
                  className="flex-1 h-10 px-3 bg-white border border-gray-200 rounded-xl text-xs sm:text-sm outline-none focus:border-gray-900"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 px-5 bg-gray-900 hover:bg-black disabled:bg-gray-300 text-white font-semibold rounded-xl text-sm whitespace-nowrap"
                >
                  {saving
                    ? '저장 중...'
                    : editingBatchId
                    ? '수정 저장'
                    : brewType === 'meat'
                    ? '고기 끓임 저장'
                    : '사골 끓임 저장'}
                </button>
              </div>
            </form>
          </div>

          {/* 사골 · 고기 끓임 이력 (우측 5칸) */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-gray-900">
                  끓임 이력
                </h3>
                <span className="text-xs text-gray-400 tabular-nums">
                  {filteredBrewBatches.length}회
                </span>
              </div>

              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setFilterBrewType('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
                    filterBrewType === 'all'
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  전체
                </button>
                <button
                  type="button"
                  onClick={() => setFilterBrewType('bone')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
                    filterBrewType === 'bone'
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-amber-50/75 text-amber-800 border-amber-200/80 hover:bg-amber-100/70'
                  }`}
                >
                  사골
                </button>
                <button
                  type="button"
                  onClick={() => setFilterBrewType('meat')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
                    filterBrewType === 'meat'
                      ? 'bg-rose-500 text-white border-rose-500'
                      : 'bg-rose-50/75 text-rose-800 border-rose-200/80 hover:bg-rose-100/70'
                  }`}
                >
                  고기
                </button>
              </div>
            </div>

            {/* 선택된 구분 누적 한 줄 요약 */}
            {brewFilterSummary.count > 0 && (
              <div className="px-3 py-2 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-between gap-2 text-xs text-gray-600 tabular-nums flex-wrap">
                <span>
                  누적 <strong className="text-gray-900">{brewFilterSummary.totalKg}kg</strong>
                  {brewFilterSummary.totalFrozenPacks > 0 && (
                    <>
                      {' '}· 큰팩{' '}
                      <strong className="text-gray-900">
                        {formatNumber(brewFilterSummary.totalFrozenPacks)}개
                      </strong>
                    </>
                  )}
                </span>
                <span>
                  총 원가{' '}
                  <strong className="text-gray-900">
                    {formatNumber(brewFilterSummary.totalCost)}원
                  </strong>
                </span>
              </div>
            )}

            {initialLoading ? (
              <div className="py-10 text-center text-xs text-gray-400">불러오는 중...</div>
            ) : filteredBrewBatches.length === 0 ? (
              <div className="py-10 text-center text-xs text-gray-400 border border-dashed border-gray-200 rounded-xl">
                저장된 {filterBrewType === 'meat' ? '고기 ' : filterBrewType === 'bone' ? '사골 ' : ''}
                끓임 기록이 없습니다.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="divide-y divide-gray-100 border-t border-b border-gray-200">
                  {paginatedBrewBatches.map((batch) => {
                    const isMeat = batch.brewType === 'meat';
                    const estPacks = batch.estimatedPacks ?? batch.totalPacks ?? 0;
                    return (
                      <div key={batch.id} className="py-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 tabular-nums flex-wrap">
                            <span
                              className={`text-[11px] font-bold px-1.5 py-0.5 rounded border ${
                                isMeat
                                  ? 'bg-rose-50 text-rose-700 border-rose-200/80'
                                  : 'bg-amber-50 text-amber-800 border-amber-200/80'
                              }`}
                            >
                              {isMeat ? '고기' : '사골'}
                            </span>
                            <span className="text-xs font-bold text-gray-900">
                              {batch.date} <WeekdayTag date={batch.date} />
                            </span>
                            <span className="text-xs text-gray-500">{batch.boneWeightKg}kg</span>
                            <span className="text-xs font-bold text-gray-900">
                              원가 {formatNumber(batch.totalCost)}원
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-xs shrink-0">
                            <button
                              type="button"
                              onClick={() => handleEditBrewBatch(batch)}
                              className="font-semibold text-gray-500 hover:text-gray-900"
                            >
                              수정
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteBrewBatch(batch.id)}
                              className="font-semibold text-rose-600 hover:text-rose-700"
                            >
                              삭제
                            </button>
                          </div>
                        </div>
                        <div className="text-xs text-gray-500 flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                          {(batch.frozenPacks || 0) > 0 && (
                            <span className="text-gray-700 font-semibold">
                              냉동 큰팩 {batch.frozenPacks}개
                            </span>
                          )}
                          {estPacks > 0 && (
                            <span>예상 {estPacks}팩</span>
                          )}
                          {(batch.items || []).map((it) => (
                            <span key={it.menuId}>
                              {it.menuName} {it.qty}팩
                            </span>
                          ))}
                        </div>
                        {batch.memo && (
                          <div className="text-xs text-gray-400">{batch.memo}</div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {brewTotalPages > 1 && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-gray-400 tabular-nums">
                      {safeBrewPage} / {brewTotalPages}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={safeBrewPage <= 1}
                        onClick={() => setBrewPage((p) => Math.max(1, p - 1))}
                        className="px-2.5 h-7 rounded-md text-xs font-semibold border border-gray-200 disabled:opacity-35"
                      >
                        이전
                      </button>
                      <button
                        type="button"
                        disabled={safeBrewPage >= brewTotalPages}
                        onClick={() => setBrewPage((p) => Math.min(brewTotalPages, p + 1))}
                        className="px-2.5 h-7 rounded-md text-xs font-semibold border border-gray-200 disabled:opacity-35"
                      >
                        다음
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
