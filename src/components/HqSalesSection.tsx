"use client";

import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';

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
  regularPrice?: number; // 원래 정상가 (폐기 손실 기준 및 세일 여부 판단용)
  isSalePrice?: boolean; // 세일가 적용 여부
  soldQty: number;
  wasteQty: number;
}

export interface HqDailySaleLog {
  id: string;
  date: string; // YYYY-MM-DD
  items: HqDailySaleEntry[];
  memo?: string;
  createdAt: string;
}

export interface HqBrewBatchItem {
  menuId: string;
  menuName: string;
  unitPrice: number;
  qty: number;
}

export interface HqBrewBatch {
  id: string;
  date: string; // YYYY-MM-DD
  boneWeightKg: number; // 사골 중량 (kg)
  boneCost: number; // 사골 원가 (원)
  extraCost: number; // 고기·포장·부재료 추가 원가 (원)
  items: HqBrewBatchItem[]; // 나온 팩 수량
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

  // 전체 저장 데이터 상태
  const [menus, setMenus] = useState<HqMenuItem[]>(DEFAULT_MENUS);
  const [dailyLogs, setDailyLogs] = useState<HqDailySaleLog[]>([]);
  const [brewBatches, setBrewBatches] = useState<HqBrewBatch[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // 메뉴 관리 토글 & 폼 상태
  const [isMenuManagerOpen, setIsMenuManagerOpen] = useState(false);
  const [newMenuName, setNewMenuName] = useState('');
  const [newMenuPrice, setNewMenuPrice] = useState('');
  const [newMenuSalePrice, setNewMenuSalePrice] = useState('');
  const [editingMenuId, setEditingMenuId] = useState<string | null>(null);
  const [editMenuName, setEditMenuName] = useState('');
  const [editMenuPrice, setEditMenuPrice] = useState('');
  const [editMenuSalePrice, setEditMenuSalePrice] = useState('');

  // [좌측] 일별 판매 · 폐기 입력 폼 상태
  const [saleDate, setSaleDate] = useState(getKstDate());
  const [soldQtyMap, setSoldQtyMap] = useState<Record<string, string>>({});
  const [wasteQtyMap, setWasteQtyMap] = useState<Record<string, string>>({});
  const [unitPriceMap, setUnitPriceMap] = useState<Record<string, string>>({});
  const [saleMemo, setSaleMemo] = useState('');
  const [editingLogId, setEditingLogId] = useState<string | null>(null);

  // [상단] 종합 현황판 기간 필터 (전체 누적 또는 월별)
  const [overviewMonth, setOverviewMonth] = useState<string>('all');

  // [좌측] 판매 현황 필터
  const [selectedSalesMonth, setSelectedSalesMonth] = useState<string>('all');
  const [filterLogDate, setFilterLogDate] = useState<string>('');

  // [우측] 사골 끓임 수율 · 이익 계산기 상태
  const [brewDate, setBrewDate] = useState(getKstDate());
  const [boneWeightKg, setBoneWeightKg] = useState('3');
  const [boneCost, setBoneCost] = useState('');
  const [extraCost, setExtraCost] = useState('');
  const [brewQtyMap, setBrewQtyMap] = useState<Record<string, string>>({});
  const [brewMemo, setBrewMemo] = useState('');
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null);
  const [selectedBrewMonth, setSelectedBrewMonth] = useState<string>('all');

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
      // ignore storage quota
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
    await saveAllToDb({
      menus: nextMenus,
      dailyLogs,
      brewBatches,
    });
    setEditingMenuId(null);
  };

  const handleDeleteMenu = async (menu: HqMenuItem) => {
    if (menus.length <= 1) {
      alert('최소 1개 이상의 메뉴가 필요합니다.');
      return;
    }
    if (
      !confirm(
        `'${menu.name}' 메뉴를 삭제하시겠습니까?\n(기존에 저장된 판매·끓임 기록은 그대로 유지됩니다.)`
      )
    ) {
      return;
    }
    const nextMenus = menus.filter((m) => m.id !== menu.id);
    await saveAllToDb({
      menus: nextMenus,
      dailyLogs,
      brewBatches,
    });
  };

  // ==================== [좌측] 일별 판매 · 폐기 로직 ====================
  const adjustQty = (
    setter: React.Dispatch<React.SetStateAction<Record<string, string>>>,
    menuId: string,
    delta: number
  ) => {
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

  const resetSaleForm = () => {
    setEditingLogId(null);
    setSaleDate(getKstDate());
    setSoldQtyMap({});
    setWasteQtyMap({});
    setUnitPriceMap({});
    setSaleMemo('');
  };

  // 현재 입력 중인 판매/폐기 실시간 미리보기
  const saleFormPreview = useMemo(() => {
    let soldPacks = 0;
    let wastePacks = 0;
    let revenue = 0;
    let wasteLoss = 0;
    menus.forEach((m) => {
      const sq = parseInt(soldQtyMap[m.id] || '0', 10) || 0;
      const wq = parseInt(wasteQtyMap[m.id] || '0', 10) || 0;
      const appliedPrice = getAppliedUnitPrice(m);
      soldPacks += sq;
      wastePacks += wq;
      revenue += sq * appliedPrice;
      wasteLoss += wq * m.price;
    });
    return { soldPacks, wastePacks, revenue, wasteLoss };
  }, [menus, soldQtyMap, wasteQtyMap, unitPriceMap]);

  const handleSaveSaleLog = async (e: React.FormEvent) => {
    e.preventDefault();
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
          soldQty: Math.max(0, parseInt(soldQtyMap[m.id] || '0', 10) || 0),
          wasteQty: Math.max(0, parseInt(wasteQtyMap[m.id] || '0', 10) || 0),
        };
      })
      .filter((it) => it.soldQty > 0 || it.wasteQty > 0);

    if (items.length === 0) {
      alert('판매 수량 또는 폐기 수량을 1개 이상 입력해주세요.');
      return;
    }

    let nextLogs: HqDailySaleLog[];
    if (editingLogId) {
      nextLogs = dailyLogs.map((log) =>
        log.id === editingLogId
          ? {
              ...log,
              date: saleDate,
              items,
              memo: saleMemo.trim(),
            }
          : log
      );
    } else {
      const newLog: HqDailySaleLog = {
        id: `sale-${Date.now()}`,
        date: saleDate,
        items,
        memo: saleMemo.trim(),
        createdAt: new Date().toISOString(),
      };
      nextLogs = [newLog, ...dailyLogs];
    }

    nextLogs.sort((a, b) => b.date.localeCompare(a.date));
    await saveAllToDb({ menus, dailyLogs: nextLogs, brewBatches });
    resetSaleForm();
  };

  const handleEditSaleLog = (log: HqDailySaleLog) => {
    setEditingLogId(log.id);
    setSaleDate(log.date);
    const nextSold: Record<string, string> = {};
    const nextWaste: Record<string, string> = {};
    const nextPrice: Record<string, string> = {};
    log.items.forEach((it) => {
      if (it.soldQty > 0) nextSold[it.menuId] = String(it.soldQty);
      if (it.wasteQty > 0) nextWaste[it.menuId] = String(it.wasteQty);
      if (typeof it.unitPrice === 'number') {
        nextPrice[it.menuId] = formatNumber(it.unitPrice);
      }
    });
    setSoldQtyMap(nextSold);
    setWasteQtyMap(nextWaste);
    setUnitPriceMap(nextPrice);
    setSaleMemo(log.memo || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteSaleLog = async (id: string) => {
    if (!confirm('이 판매·폐기 기록을 삭제하시겠습니까?')) return;
    const nextLogs = dailyLogs.filter((l) => l.id !== id);
    await saveAllToDb({ menus, dailyLogs: nextLogs, brewBatches });
    if (editingLogId === id) resetSaleForm();
  };

  const availableSalesMonths = useMemo(() => {
    const set = new Set<string>();
    dailyLogs.forEach((l) => {
      if (l.date && l.date.length >= 7) set.add(l.date.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [dailyLogs]);

  const filteredSalesLogs = useMemo(() => {
    return dailyLogs.filter((l) => {
      if (selectedSalesMonth !== 'all' && !l.date.startsWith(selectedSalesMonth)) return false;
      if (filterLogDate && l.date !== filterLogDate) return false;
      return true;
    });
  }, [dailyLogs, selectedSalesMonth, filterLogDate]);

  // 메뉴별 누적 판매/폐기 집계
  const salesSummary = useMemo(() => {
    const perMenu: Record<
      string,
      {
        menuId: string;
        menuName: string;
        soldQty: number;
        wasteQty: number;
        revenue: number;
        wasteLoss: number;
      }
    > = {};

    // 등록된 현재 메뉴는 0건이어도 기본 표시
    menus.forEach((m) => {
      perMenu[m.id] = {
        menuId: m.id,
        menuName: m.name,
        soldQty: 0,
        wasteQty: 0,
        revenue: 0,
        wasteLoss: 0,
      };
    });

    let totalSoldQty = 0;
    let totalWasteQty = 0;
    let totalRevenue = 0;
    let totalWasteLoss = 0;

    filteredSalesLogs.forEach((log) => {
      (log.items || []).forEach((it) => {
        const sq = Number(it.soldQty) || 0;
        const wq = Number(it.wasteQty) || 0;
        const price = Number(it.unitPrice) || 0;
        const wastePrice = Number(it.regularPrice) || price;
        if (!perMenu[it.menuId]) {
          perMenu[it.menuId] = {
            menuId: it.menuId,
            menuName: it.menuName,
            soldQty: 0,
            wasteQty: 0,
            revenue: 0,
            wasteLoss: 0,
          };
        }
        perMenu[it.menuId].soldQty += sq;
        perMenu[it.menuId].wasteQty += wq;
        perMenu[it.menuId].revenue += sq * price;
        perMenu[it.menuId].wasteLoss += wq * wastePrice;

        totalSoldQty += sq;
        totalWasteQty += wq;
        totalRevenue += sq * price;
        totalWasteLoss += wq * wastePrice;
      });
    });

    return {
      totalSoldQty,
      totalWasteQty,
      totalRevenue,
      totalWasteLoss,
      menuStats: Object.values(perMenu),
    };
  }, [filteredSalesLogs, menus]);

  // ==================== [우측] 사골 끓임 수율 · 이익 계산기 로직 ====================
  const brewCalc = useMemo(() => {
    const kg = parseFloat(boneWeightKg) || 0;
    const bCost = parseNumber(boneCost);
    const eCost = parseNumber(extraCost);
    const totalCost = bCost + eCost;

    let totalPacks = 0;
    let totalRevenue = 0;
    const items: HqBrewBatchItem[] = menus
      .map((m) => {
        const qty = Math.max(0, parseInt(brewQtyMap[m.id] || '0', 10) || 0);
        totalPacks += qty;
        totalRevenue += qty * m.price;
        return {
          menuId: m.id,
          menuName: m.name,
          unitPrice: m.price,
          qty,
        };
      })
      .filter((it) => it.qty > 0);

    const netProfit = totalRevenue - totalCost;
    const marginRate = totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 100) : 0;
    const costPerPack = totalPacks > 0 ? Math.round(totalCost / totalPacks) : 0;
    const packsPerKg = kg > 0 && totalPacks > 0 ? Number((totalPacks / kg).toFixed(1)) : 0;

    return {
      kg,
      bCost,
      eCost,
      totalCost,
      totalPacks,
      totalRevenue,
      netProfit,
      marginRate,
      costPerPack,
      packsPerKg,
      items,
    };
  }, [boneWeightKg, boneCost, extraCost, brewQtyMap, menus]);

  const resetBrewForm = () => {
    setEditingBatchId(null);
    setBrewDate(getKstDate());
    setBoneWeightKg('3');
    setBoneCost('');
    setExtraCost('');
    setBrewQtyMap({});
    setBrewMemo('');
  };

  const handleSaveBrewBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (brewCalc.totalPacks <= 0) {
      alert('생산된 곰탕 수량(팩)을 1개 이상 입력해주세요.');
      return;
    }
    if (brewCalc.totalCost <= 0) {
      alert('사골 원가(또는 추가 원가)를 입력해주세요.');
      return;
    }

    const record: HqBrewBatch = {
      id: editingBatchId || `brew-${Date.now()}`,
      date: brewDate,
      boneWeightKg: brewCalc.kg,
      boneCost: brewCalc.bCost,
      extraCost: brewCalc.eCost,
      items: brewCalc.items,
      totalPacks: brewCalc.totalPacks,
      totalRevenue: brewCalc.totalRevenue,
      totalCost: brewCalc.totalCost,
      netProfit: brewCalc.netProfit,
      marginRate: brewCalc.marginRate,
      costPerPack: brewCalc.costPerPack,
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
    resetBrewForm();
  };

  const handleEditBrewBatch = (batch: HqBrewBatch) => {
    setEditingBatchId(batch.id);
    setBrewDate(batch.date);
    setBoneWeightKg(batch.boneWeightKg ? String(batch.boneWeightKg) : '');
    setBoneCost(batch.boneCost ? formatNumber(batch.boneCost) : '');
    setExtraCost(batch.extraCost ? formatNumber(batch.extraCost) : '');
    const nextQty: Record<string, string> = {};
    (batch.items || []).forEach((it) => {
      if (it.qty > 0) nextQty[it.menuId] = String(it.qty);
    });
    setBrewQtyMap(nextQty);
    setBrewMemo(batch.memo || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteBrewBatch = async (id: string) => {
    if (!confirm('이 사골 끓임 기록을 삭제하시겠습니까?')) return;
    const nextBatches = brewBatches.filter((b) => b.id !== id);
    await saveAllToDb({ menus, dailyLogs, brewBatches: nextBatches });
    if (editingBatchId === id) resetBrewForm();
  };

  const availableBrewMonths = useMemo(() => {
    const set = new Set<string>();
    brewBatches.forEach((b) => {
      if (b.date && b.date.length >= 7) set.add(b.date.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [brewBatches]);

  const filteredBrewBatches = useMemo(() => {
    if (selectedBrewMonth === 'all') return brewBatches;
    return brewBatches.filter((b) => b.date.startsWith(selectedBrewMonth));
  }, [brewBatches, selectedBrewMonth]);

  const brewHistorySummary = useMemo(() => {
    let totalBatches = filteredBrewBatches.length;
    let totalKg = 0;
    let totalPacks = 0;
    let totalCost = 0;
    let totalRevenue = 0;
    filteredBrewBatches.forEach((b) => {
      totalKg += Number(b.boneWeightKg) || 0;
      totalPacks += Number(b.totalPacks) || 0;
      totalCost += Number(b.totalCost) || 0;
      totalRevenue += Number(b.totalRevenue) || 0;
    });
    const totalProfit = totalRevenue - totalCost;
    const avgMargin = totalRevenue > 0 ? Math.round((totalProfit / totalRevenue) * 100) : 0;
    const avgCostPerPack = totalPacks > 0 ? Math.round(totalCost / totalPacks) : 0;
    return {
      totalBatches,
      totalKg: Number(totalKg.toFixed(1)),
      totalPacks,
      totalCost,
      totalRevenue,
      totalProfit,
      avgMargin,
      avgCostPerPack,
    };
  }, [filteredBrewBatches]);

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

  // [상단 종합 현황판] 기간(전체/월별) 기준 생산·원가·판매(총매출)·폐기(폐기금액)·실제 순수익 통합 집계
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
    let totalBoneKg = 0;
    let totalBrewCost = 0;
    let totalBrewExpectedRevenue = 0;

    targetBatches.forEach((b) => {
      totalProducedPacks += Number(b.totalPacks) || 0;
      totalBoneKg += Number(b.boneWeightKg) || 0;
      totalBrewCost += Number(b.totalCost) || 0;
      totalBrewExpectedRevenue += Number(b.totalRevenue) || 0;
      (b.items || []).forEach((it) => {
        const qty = Number(it.qty) || 0;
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
    let totalSalesRevenue = 0;
    let totalWasteLoss = 0;

    targetLogs.forEach((log) => {
      (log.items || []).forEach((it) => {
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
        perMenu[it.menuId].soldQty += sq;
        perMenu[it.menuId].wasteQty += wq;
        perMenu[it.menuId].salesRevenue += sq * price;
        perMenu[it.menuId].wasteLoss += wq * wastePrice;

        totalSoldPacks += sq;
        totalWastePacks += wq;
        totalSalesRevenue += sq * price;
        totalWasteLoss += wq * wastePrice;
      });
    });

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
      totalProducedPacks,
      totalBoneKg: Number(totalBoneKg.toFixed(1)),
      totalBrewCost,
      totalBrewExpectedRevenue,
      totalSoldPacks,
      totalWastePacks,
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
      {/* ==================== 상단 안내 배너 & 메뉴 관리 바 ==================== */}
      <div className="bg-gradient-to-r from-amber-950 via-stone-900 to-slate-900 rounded-2xl p-4 sm:p-5 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="bg-amber-400/20 border border-amber-300/40 text-amber-200 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full">
              본점 곰탕 판매 · 수율 관리
            </span>
            <h2 className="text-base sm:text-lg font-extrabold">
              본점판매관리 (좌측 판매·폐기 체크 · 우측 사골 끓임 이익 계산기)
            </h2>
          </div>
          <p className="text-xs text-stone-300 mt-1 break-keep">
            메뉴별 판매·폐기 수량을 매일 체크하고, 사골을 한 번 끓였을 때 몇 팩이 나오고 이익이 얼마인지 한 화면에서 바로 계산·기록합니다.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsMenuManagerOpen((prev) => !prev)}
          className="bg-amber-400 hover:bg-amber-300 text-stone-950 font-extrabold text-xs sm:text-sm px-4 py-2.5 rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm shrink-0 whitespace-nowrap cursor-pointer"
        >
          <span>🍲</span>
          <span>{isMenuManagerOpen ? '메뉴 관리 닫기' : `메뉴 관리 · 추가 (${menus.length}개)`}</span>
        </button>
      </div>

      {/* 현재 등록 메뉴 요약 칩 + 펼치면 메뉴 추가/수정/삭제 */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs p-3.5 sm:p-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-extrabold text-gray-700 whitespace-nowrap">
              등록 메뉴:
            </span>
            {menus.map((m) => (
              <span
                key={m.id}
                className="inline-flex items-center gap-1.5 bg-amber-50/90 text-amber-950 border border-amber-200 px-3 py-1 rounded-full text-xs font-bold tabular-nums"
              >
                <span>{m.name}</span>
                <span className="text-amber-700 font-extrabold">
                  {formatNumber(m.price)}원
                </span>
                {m.salePrice && m.salePrice > 0 && (
                  <span className="text-[11px] font-extrabold text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.2 rounded-full">
                    세일 {formatNumber(m.salePrice)}원
                  </span>
                )}
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setIsMenuManagerOpen((prev) => !prev)}
            className="text-xs font-bold text-indigo-600 hover:text-indigo-800 whitespace-nowrap"
          >
            {isMenuManagerOpen ? '접기 ▲' : '+ 새 메뉴 추가 / 정상가·세일가 수정'}
          </button>
        </div>

        {isMenuManagerOpen && (
          <div className="mt-4 pt-4 border-t border-gray-100 space-y-4">
            {/* 기존 메뉴 가격 수정/삭제 리스트 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {menus.map((m) => {
                const isEditing = editingMenuId === m.id;
                return (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl border border-gray-200 bg-gray-50/70 flex items-center justify-between gap-2"
                  >
                    {isEditing ? (
                      <div className="space-y-2 w-full">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editMenuName}
                            onChange={(e) => setEditMenuName(e.target.value)}
                            className="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-bold"
                            placeholder="메뉴명"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <div>
                            <label className="block text-[10px] font-bold text-gray-500 mb-0.5">
                              정상가 (원)
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={editMenuPrice}
                              onChange={(e) => setEditMenuPrice(formatAmountInput(e.target.value))}
                              className="w-full px-2 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-bold text-right tabular-nums"
                              placeholder="정상가"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-rose-600 mb-0.5">
                              세일가 (선택)
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={editMenuSalePrice}
                              onChange={(e) =>
                                setEditMenuSalePrice(formatAmountInput(e.target.value))
                              }
                              className="w-full px-2 py-1.5 bg-rose-50/40 border border-rose-200 rounded-lg text-xs font-bold text-right tabular-nums"
                              placeholder="비우면 없음"
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSaveEditMenu(m.id)}
                            className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-bold whitespace-nowrap"
                          >
                            저장
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingMenuId(null)}
                            className="px-2.5 py-1.5 bg-gray-200 text-gray-600 rounded-lg text-xs font-bold whitespace-nowrap"
                          >
                            취소
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-gray-900 truncate">
                            {m.name}
                          </div>
                          <div className="text-xs font-bold text-amber-700 tabular-nums flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span>정상가 {formatNumber(m.price)}원</span>
                            {m.salePrice && m.salePrice > 0 && (
                              <span className="text-rose-600">
                                · 세일가 {formatNumber(m.salePrice)}원
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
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
                            className="text-xs font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg"
                          >
                            수정
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMenu(m)}
                            className="text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 px-2.5 py-1 rounded-lg"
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

            {/* 새 메뉴 추가 폼 */}
            <form
              onSubmit={handleAddMenu}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-amber-50/60 border border-amber-200/80 p-3 rounded-xl"
            >
              <span className="text-xs font-extrabold text-amber-900 whitespace-nowrap shrink-0">
                새 메뉴 추가:
              </span>
              <input
                type="text"
                value={newMenuName}
                onChange={(e) => setNewMenuName(e.target.value)}
                placeholder="메뉴 이름 (예: 특곰탕, 수육, 깍두기)"
                className="flex-1 px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs sm:text-sm font-medium outline-none focus:ring-2 focus:ring-amber-500"
              />
              <input
                type="text"
                inputMode="numeric"
                value={newMenuPrice}
                onChange={(e) => setNewMenuPrice(formatAmountInput(e.target.value))}
                placeholder="정상가 (원)"
                className="w-full sm:w-32 px-3 py-2 bg-white border border-gray-300 rounded-xl text-xs sm:text-sm font-bold text-right tabular-nums outline-none focus:ring-2 focus:ring-amber-500"
              />
              <input
                type="text"
                inputMode="numeric"
                value={newMenuSalePrice}
                onChange={(e) => setNewMenuSalePrice(formatAmountInput(e.target.value))}
                placeholder="세일가 (선택)"
                className="w-full sm:w-32 px-3 py-2 bg-rose-50/50 border border-rose-200 rounded-xl text-xs sm:text-sm font-bold text-right tabular-nums outline-none focus:ring-2 focus:ring-rose-400"
              />
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs sm:text-sm rounded-xl transition-colors whitespace-nowrap"
              >
                + 메뉴 등록
              </button>
            </form>
          </div>
        )}
      </div>

      {/* ==================== 상단 종합 성적표 대시보드 (생산 · 총매출 · 폐기금액 · 실제 순수익 한눈에 보기) ==================== */}
      <section className="bg-white rounded-2xl shadow-sm border-2 border-slate-200/90 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-gray-100">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm sm:text-base font-black text-gray-900 tracking-tight">
                📊 곰탕 판매 · 폐기 · 수익 종합 현황
              </span>
              <span className="text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-2.5 py-0.5 rounded-full">
                {overviewMonth === 'all'
                  ? '전체 누적 기준'
                  : `${overviewMonth.split('-')[0]}년 ${Number(
                      overviewMonth.split('-')[1]
                    )}월 기준`}
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5 break-keep">
              끓여서 나온 수량(원가)과 실제 판매 매출·폐기 금액을 합쳐 순수익을 한눈에 확인합니다
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              value={overviewMonth}
              onChange={(e) => {
                setOverviewMonth(e.target.value);
                setSelectedSalesMonth(e.target.value);
                setSelectedBrewMonth(e.target.value);
              }}
              className="bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold px-3.5 py-2 rounded-xl outline-none cursor-pointer shadow-2xs"
            >
              <option value="all">📅 전체 누적 보기</option>
              {availableAllMonths.map((m) => (
                <option key={m} value={m}>
                  📅 {m.split('-')[0]}년 {Number(m.split('-')[1])}월 현황
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 핵심 4대 지표 카드 */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* 1. 총 생산 & 원가 */}
          <div className="rounded-2xl p-3.5 sm:p-4 bg-gradient-to-br from-amber-50 via-amber-50/60 to-white border border-amber-200 shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-extrabold text-amber-900">🍲 총 생산 · 투입 원가</span>
              <span className="text-[10.5px] font-bold bg-white text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full tabular-nums">
                {overviewSummary.batchCount}회 끓임
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5 flex-wrap">
              <span className="text-xl sm:text-2xl font-black text-amber-900 tabular-nums">
                {formatNumber(overviewSummary.totalProducedPacks)}
                <span className="text-xs font-bold text-amber-700 ml-0.5">팩</span>
              </span>
              <span className="text-xs font-semibold text-amber-700/80 tabular-nums">
                (사골 {overviewSummary.totalBoneKg}kg)
              </span>
            </div>
            <div className="mt-1.5 text-xs font-bold text-amber-900/90 tabular-nums flex items-center justify-between gap-1 bg-white/80 px-2.5 py-1 rounded-lg border border-amber-100">
              <span className="text-[11px] text-gray-500">총 원가</span>
              <span>{formatNumber(overviewSummary.totalBrewCost)}원</span>
            </div>
          </div>

          {/* 2. 총 판매 & 총 매출 */}
          <div className="rounded-2xl p-3.5 sm:p-4 bg-gradient-to-br from-blue-50 via-sky-50/60 to-white border border-blue-200 shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-extrabold text-blue-900">💰 총 판매 · 총 매출</span>
              <span className="text-[10.5px] font-bold bg-white text-blue-700 border border-blue-200 px-2 py-0.5 rounded-full tabular-nums">
                {formatNumber(overviewSummary.totalSoldPacks)}팩 판매
              </span>
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-black text-blue-700 tabular-nums tracking-tight whitespace-nowrap">
              {formatNumber(overviewSummary.totalSalesRevenue)}
              <span className="text-xs sm:text-sm font-bold text-blue-600 ml-0.5">원</span>
            </div>
            <div className="mt-1.5 text-xs font-bold text-blue-900/80 tabular-nums flex items-center justify-between gap-1 bg-white/80 px-2.5 py-1 rounded-lg border border-blue-100">
              <span className="text-[11px] text-gray-500">추정 남은 재고</span>
              <span>{formatNumber(overviewSummary.remainingPacks)}팩</span>
            </div>
          </div>

          {/* 3. 총 폐기 & 폐기 금액 */}
          <div className="rounded-2xl p-3.5 sm:p-4 bg-gradient-to-br from-rose-50 via-red-50/50 to-white border border-rose-200 shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-extrabold text-rose-900">🗑️ 총 폐기 · 폐기 금액</span>
              <span className="text-[10.5px] font-bold bg-white text-rose-600 border border-rose-200 px-2 py-0.5 rounded-full tabular-nums">
                {formatNumber(overviewSummary.totalWastePacks)}팩 폐기
              </span>
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-black text-rose-600 tabular-nums tracking-tight whitespace-nowrap">
              {overviewSummary.totalWasteLoss > 0 ? '-' : ''}
              {formatNumber(overviewSummary.totalWasteLoss)}
              <span className="text-xs sm:text-sm font-bold text-rose-500 ml-0.5">원</span>
            </div>
            <div className="mt-1.5 text-xs font-bold text-rose-800/80 tabular-nums flex items-center justify-between gap-1 bg-white/80 px-2.5 py-1 rounded-lg border border-rose-100">
              <span className="text-[11px] text-gray-500">폐기 비중</span>
              <span>{overviewSummary.wasteRate}%</span>
            </div>
          </div>

          {/* 4. 실제 순수익 (총 매출 - 투입 원가) */}
          <div
            className={`rounded-2xl p-3.5 sm:p-4 border-2 shadow-2xs ${
              overviewSummary.actualNetProfit >= 0
                ? 'bg-gradient-to-br from-emerald-50 via-teal-50/70 to-white border-emerald-300'
                : 'bg-gradient-to-br from-red-50 via-rose-50 to-white border-red-300'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span
                className={`text-xs font-extrabold ${
                  overviewSummary.actualNetProfit >= 0
                    ? 'text-emerald-950'
                    : 'text-red-950'
                }`}
              >
                ✨ 실제 수익 (매출−원가)
              </span>
              <span
                className={`text-[10.5px] font-extrabold bg-white px-2 py-0.5 rounded-full border tabular-nums ${
                  overviewSummary.actualNetProfit >= 0
                    ? 'text-emerald-700 border-emerald-200'
                    : 'text-red-600 border-red-200'
                }`}
              >
                수익률 {overviewSummary.actualProfitRate}%
              </span>
            </div>
            <div
              className={`mt-2 text-xl sm:text-2xl font-black tabular-nums tracking-tight whitespace-nowrap ${
                overviewSummary.actualNetProfit >= 0
                  ? 'text-emerald-600'
                  : 'text-red-600'
              }`}
            >
              {overviewSummary.actualNetProfit > 0 ? '+' : ''}
              {formatNumber(overviewSummary.actualNetProfit)}
              <span className="text-xs sm:text-sm font-bold ml-0.5">원</span>
            </div>
            <div className="mt-1.5 text-[11px] font-semibold text-gray-600 tabular-nums flex items-center justify-between gap-1 bg-white/85 px-2.5 py-1 rounded-lg border border-black/5">
              <span>팩당 평균 원가</span>
              <strong className="text-gray-900">
                {formatNumber(overviewSummary.avgCostPerPack)}원
              </strong>
            </div>
          </div>
        </div>

        {/* 메뉴별 수량 · 매출 · 폐기 한눈에 비교 스트립 */}
        <div className="pt-2 border-t border-gray-100">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {overviewSummary.menuBreakdown.map((m) => {
              const remain = m.producedQty - m.soldQty - m.wasteQty;
              return (
                <div
                  key={m.menuId}
                  className="px-3.5 py-2.5 rounded-xl bg-gray-50/90 border border-gray-200/90 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs sm:text-sm font-extrabold text-gray-900 truncate">
                        {m.menuName}
                      </span>
                      <span className="text-[11px] font-semibold text-gray-400 tabular-nums shrink-0">
                        ({formatNumber(m.unitPrice)}원)
                      </span>
                    </div>
                    <span className="text-xs sm:text-sm font-extrabold text-blue-700 tabular-nums shrink-0">
                      매출 {formatNumber(m.salesRevenue)}원
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-semibold flex-wrap tabular-nums">
                    <span className="text-amber-800 bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded-md">
                      생산 {formatNumber(m.producedQty)}팩
                    </span>
                    <span className="text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-md">
                      판매 {formatNumber(m.soldQty)}팩
                    </span>
                    <span className="text-rose-700 bg-rose-50 border border-rose-200/80 px-2 py-0.5 rounded-md">
                      폐기 {formatNumber(m.wasteQty)}팩
                      {m.wasteLoss > 0 ? ` (${formatNumber(m.wasteLoss)}원)` : ''}
                    </span>
                    {m.producedQty > 0 && (
                      <span className="text-gray-600 ml-auto">
                        잔여 <strong className="text-gray-900">{formatNumber(remain)}팩</strong>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ==================== 좌 / 우 50:50 분할 레이아웃 ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6 items-start">
        {/* ==================== [왼쪽 50%] 일별 판매 · 폐기 수량 관리 ==================== */}
        <div className="space-y-5 min-w-0">
          {/* 1. 오늘 판매 · 폐기 수량 입력 카드 */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 sm:p-6">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-base sm:text-lg font-extrabold text-gray-900 flex items-center gap-2 tracking-tight">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 shrink-0" />
                <span>{editingLogId ? '판매·폐기 기록 수정' : '일일 판매 · 폐기 수량 기록'}</span>
              </h3>
              {editingLogId && (
                <button
                  type="button"
                  onClick={resetSaleForm}
                  className="text-xs font-bold text-gray-500 hover:text-gray-800 bg-gray-100 px-3 py-1.5 rounded-lg"
                >
                  수정 취소
                </button>
              )}
            </div>

            <form onSubmit={handleSaveSaleLog} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    📅 판매 날짜
                  </label>
                  <input
                    type="date"
                    value={saleDate}
                    onChange={(e) => setSaleDate(e.target.value)}
                    className="w-full p-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm font-bold text-gray-800 focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
                <div className="sm:col-span-7">
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    메모 (선택 — 날씨, 폐기 사유 등)
                  </label>
                  <input
                    type="text"
                    value={saleMemo}
                    onChange={(e) => setSaleMemo(e.target.value)}
                    placeholder="예: 비 오는 날, 포장 불량 1팩 폐기"
                    className="w-full p-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm text-gray-800 focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
              </div>

              {/* 메뉴별 판매 / 폐기 수량 & 단가(정상가·세일가) 입력 행 */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap px-0.5">
                  <span className="text-[11px] font-bold text-gray-500">
                    💡 세일 판매 시 아래 단가 칸을 직접 수정하거나 [세일가] 버튼을 눌러주세요
                  </span>
                  {menus.some((m) => m.salePrice && m.salePrice > 0) && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => applyPriceModeAll('regular')}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 transition-colors"
                      >
                        전체 정상가
                      </button>
                      <button
                        type="button"
                        onClick={() => applyPriceModeAll('sale')}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-colors"
                      >
                        전체 세일가
                      </button>
                    </div>
                  )}
                </div>

                {menus.map((m) => {
                  const sq = soldQtyMap[m.id] || '';
                  const wq = wasteQtyMap[m.id] || '';
                  const sqNum = parseInt(sq || '0', 10) || 0;
                  const appliedPrice = getAppliedUnitPrice(m);
                  const isSaleApplied = appliedPrice !== m.price;
                  const priceInputVal =
                    unitPriceMap[m.id] !== undefined
                      ? unitPriceMap[m.id]
                      : formatNumber(m.price);

                  return (
                    <div
                      key={m.id}
                      className={`p-3 sm:p-3.5 rounded-xl border space-y-2.5 transition-colors ${
                        isSaleApplied
                          ? 'border-rose-200 bg-rose-50/30'
                          : 'border-gray-200 bg-gray-50/60'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-extrabold text-gray-900">
                              {m.name}
                            </span>
                            {isSaleApplied && (
                              <span className="text-[10px] font-extrabold bg-rose-100 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded-full">
                                세일가 적용
                              </span>
                            )}
                          </div>
                          {sqNum > 0 && (
                            <div className="text-[11px] font-bold text-emerald-700 mt-0.5 tabular-nums">
                              매출 {formatNumber(sqNum * appliedPrice)}원
                              {isSaleApplied && (
                                <span className="text-gray-400 font-normal ml-1 line-through">
                                  ({formatNumber(sqNum * m.price)}원)
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-3 flex-wrap">
                          {/* 판매 수량 */}
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] font-bold text-emerald-700 mr-1 whitespace-nowrap">
                              판매
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustQty(setSoldQtyMap, m.id, -1)}
                              className="w-7 h-7 rounded-lg bg-white border border-gray-300 hover:bg-gray-100 font-bold text-gray-700"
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
                              className="w-14 h-7 text-center bg-white border border-emerald-300 rounded-lg text-sm font-extrabold text-emerald-800 tabular-nums outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                            <button
                              type="button"
                              onClick={() => adjustQty(setSoldQtyMap, m.id, 1)}
                              className="w-7 h-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 font-bold text-white"
                            >
                              +
                            </button>
                          </div>

                          {/* 폐기 수량 */}
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] font-bold text-rose-600 mr-1 whitespace-nowrap">
                              폐기
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustQty(setWasteQtyMap, m.id, -1)}
                              className="w-7 h-7 rounded-lg bg-white border border-gray-300 hover:bg-gray-100 font-bold text-gray-700"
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
                              className="w-12 h-7 text-center bg-white border border-rose-300 rounded-lg text-sm font-extrabold text-rose-700 tabular-nums outline-none focus:ring-2 focus:ring-rose-500"
                            />
                            <button
                              type="button"
                              onClick={() => adjustQty(setWasteQtyMap, m.id, 1)}
                              className="w-7 h-7 rounded-lg bg-rose-500 hover:bg-rose-600 font-bold text-white"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* 판매 단가 선택 (정상가 / 세일가 원클릭 + 단가 직접 수정) */}
                      <div className="pt-2 border-t border-black/5 flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-semibold text-gray-500">
                            적용 단가:
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setUnitPriceMap((prev) => {
                                const next = { ...prev };
                                delete next[m.id];
                                return next;
                              })
                            }
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold border transition-colors ${
                              !isSaleApplied
                                ? 'bg-slate-800 text-white border-slate-800'
                                : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-100'
                            }`}
                          >
                            정상가 {formatNumber(m.price)}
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
                              className={`px-2 py-0.5 rounded-md text-[11px] font-bold border transition-colors ${
                                appliedPrice === m.salePrice
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-white text-rose-600 border-rose-200 hover:bg-rose-50'
                              }`}
                            >
                              세일가 {formatNumber(m.salePrice)}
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
                            aria-label={`${m.name} 판매 단가`}
                            className={`w-24 px-2 py-1 rounded-lg text-xs font-extrabold text-right tabular-nums border outline-none focus:ring-2 ${
                              isSaleApplied
                                ? 'bg-white border-rose-300 text-rose-700 focus:ring-rose-400'
                                : 'bg-white border-gray-300 text-gray-800 focus:ring-emerald-500'
                            }`}
                          />
                          <span className="text-[11px] font-bold text-gray-500">원</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 입력 합계 미리보기 바 */}
              <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2.5 flex-wrap tabular-nums">
                  <span className="text-emerald-900 font-bold">
                    판매 합계:{' '}
                    <strong className="text-emerald-700 text-sm">
                      {formatNumber(saleFormPreview.soldPacks)}팩
                    </strong>{' '}
                    ({formatNumber(saleFormPreview.revenue)}원)
                  </span>
                  {saleFormPreview.wastePacks > 0 && (
                    <>
                      <span className="text-emerald-300">|</span>
                      <span className="text-rose-700 font-bold">
                        폐기: {formatNumber(saleFormPreview.wastePacks)}팩 (
                        {formatNumber(saleFormPreview.wasteLoss)}원)
                      </span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white font-bold rounded-xl text-sm shadow-sm transition-colors"
              >
                {saving
                  ? '저장 중...'
                  : editingLogId
                  ? '수정 내용 저장하기'
                  : '판매 · 폐기 기록 저장하기'}
              </button>
            </form>
          </div>

          {/* 2. 기간별 메뉴 판매 · 폐기 현황 요약 카드 */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-gray-900 tracking-tight">
                  메뉴별 판매 · 폐기 누적 현황
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  어떤 곰탕이 얼마나 팔리고 폐기되었는지 한눈에 확인합니다
                </p>
              </div>
              <select
                value={selectedSalesMonth}
                onChange={(e) => {
                  setSelectedSalesMonth(e.target.value);
                  setFilterLogDate('');
                }}
                className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold px-3 py-1.5 rounded-full outline-none cursor-pointer"
              >
                <option value="all">전체 누적</option>
                {availableSalesMonths.map((m) => (
                  <option key={m} value={m}>
                    {m.split('-')[0]}년 {Number(m.split('-')[1])}월
                  </option>
                ))}
              </select>
            </div>

            {/* 전체 판매 vs 폐기 2단 요약 */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50/70 border border-emerald-200">
                <div className="text-xs font-bold text-emerald-800">총 판매 수량 · 매출</div>
                <div className="mt-1 text-xl sm:text-2xl font-black text-emerald-700 tabular-nums">
                  {formatNumber(salesSummary.totalSoldQty)}
                  <span className="text-xs font-bold text-emerald-600 ml-1">팩</span>
                </div>
                <div className="text-xs font-bold text-emerald-800/80 tabular-nums mt-0.5">
                  {formatNumber(salesSummary.totalRevenue)}원
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-gradient-to-br from-rose-50 to-orange-50/70 border border-rose-200">
                <div className="text-xs font-bold text-rose-800">총 폐기 수량 · 손실</div>
                <div className="mt-1 text-xl sm:text-2xl font-black text-rose-600 tabular-nums">
                  {formatNumber(salesSummary.totalWasteQty)}
                  <span className="text-xs font-bold text-rose-500 ml-1">팩</span>
                </div>
                <div className="text-xs font-bold text-rose-700/80 tabular-nums mt-0.5">
                  판매가 기준 {formatNumber(salesSummary.totalWasteLoss)}원
                </div>
              </div>
            </div>

            {/* 메뉴별 판매 비중 바 */}
            <div className="space-y-2.5">
              {salesSummary.menuStats.map((st) => {
                const share =
                  salesSummary.totalSoldQty > 0
                    ? Math.round((st.soldQty / salesSummary.totalSoldQty) * 100)
                    : 0;
                return (
                  <div
                    key={st.menuId}
                    className="p-3 rounded-xl border border-gray-200/90 bg-gray-50/50 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-gray-900">{st.menuName}</span>
                        <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full tabular-nums">
                          판매 {formatNumber(st.soldQty)}팩 ({share}%)
                        </span>
                        {st.wasteQty > 0 && (
                          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full tabular-nums">
                            폐기 {formatNumber(st.wasteQty)}팩
                          </span>
                        )}
                      </div>
                      <span className="font-extrabold text-gray-800 tabular-nums whitespace-nowrap">
                        {formatNumber(st.revenue)}원
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-gray-200/80 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                        style={{ width: `${st.soldQty > 0 ? Math.max(share, 4) : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 날짜별 판매·폐기 기록 리스트 */}
            <div className="pt-2 border-t border-gray-100 space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-extrabold text-gray-700">
                  최근 판매 · 폐기 기록 ({filteredSalesLogs.length}건)
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={filterLogDate}
                    onChange={(e) => setFilterLogDate(e.target.value)}
                    className="px-2.5 py-1 bg-gray-50 border border-gray-300 rounded-lg text-xs font-bold text-gray-700 outline-none"
                  />
                  {filterLogDate && (
                    <button
                      type="button"
                      onClick={() => setFilterLogDate('')}
                      className="text-[11px] font-bold text-rose-600 bg-rose-50 px-2 py-1 rounded-lg border border-rose-200"
                    >
                      전체 ✕
                    </button>
                  )}
                </div>
              </div>

              {initialLoading ? (
                <div className="py-8 text-center text-xs text-gray-400">
                  판매 데이터를 불러오는 중...
                </div>
              ) : filteredSalesLogs.length === 0 ? (
                <div className="py-8 text-center text-xs text-gray-400 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                  아직 기록된 판매·폐기 내역이 없습니다. 위에서 첫 판매 수량을 기록해보세요!
                </div>
              ) : (
                <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                  {filteredSalesLogs.map((log) => {
                    const logRevenue = log.items.reduce(
                      (acc, it) => acc + (Number(it.soldQty) || 0) * (Number(it.unitPrice) || 0),
                      0
                    );
                    const logWaste = log.items.reduce(
                      (acc, it) => acc + (Number(it.wasteQty) || 0),
                      0
                    );
                    return (
                      <div
                        key={log.id}
                        className="p-3 bg-white hover:bg-gray-50/70 transition-colors space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-extrabold text-gray-800 tabular-nums">
                              📅 {log.date}
                            </span>
                            <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
                              매출 {formatNumber(logRevenue)}원
                            </span>
                            {logWaste > 0 && (
                              <span className="text-[11px] font-bold text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
                                폐기 {logWaste}팩
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleEditSaleLog(log)}
                              className="text-[11px] font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded"
                            >
                              수정
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSaleLog(log.id)}
                              className="text-[11px] font-bold text-red-600 bg-red-50 hover:bg-red-100 px-2 py-0.5 rounded"
                            >
                              삭제
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {log.items.map((it) => {
                            const isSale =
                              it.isSalePrice ||
                              (it.regularPrice && it.unitPrice !== it.regularPrice);
                            return (
                              <span
                                key={it.menuId}
                                className={`text-[11px] px-2 py-0.5 rounded-md font-medium tabular-nums ${
                                  isSale
                                    ? 'bg-rose-50 text-rose-900 border border-rose-200'
                                    : 'bg-gray-100 text-gray-700'
                                }`}
                              >
                                {it.menuName}
                                {isSale && (
                                  <span className="text-rose-600 font-extrabold ml-1">
                                    (세일 {formatNumber(it.unitPrice)}원)
                                  </span>
                                )}
                                : 판매{' '}
                                <strong className="text-emerald-700">{it.soldQty}팩</strong>
                                {it.wasteQty > 0 && (
                                  <span className="text-rose-600"> / 폐기 {it.wasteQty}팩</span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                        {log.memo && (
                          <div className="text-[11px] text-gray-500">📝 {log.memo}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ==================== [오른쪽 50%] 사골 끓임 수율 · 이익 계산기 + 이력 ==================== */}
        <div className="space-y-5 min-w-0">
          {/* 1. 사골 1회 끓임 이익 계산기 카드 */}
          <div className="bg-white rounded-2xl shadow-sm border-2 border-amber-200/90 p-4 sm:p-6">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-gray-900 flex items-center gap-2 tracking-tight">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
                  <span>
                    {editingBatchId
                      ? '사골 끓임 기록 수정'
                      : '사골 끓임 수율 · 이익 계산기'}
                  </span>
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  사골 중량·원가와 나온 팩 수만 넣으면 1팩당 원가와 순이익이 즉시 계산됩니다
                </p>
              </div>
              {editingBatchId && (
                <button
                  type="button"
                  onClick={resetBrewForm}
                  className="text-xs font-bold text-gray-500 hover:text-gray-800 bg-gray-100 px-3 py-1.5 rounded-lg shrink-0"
                >
                  수정 취소
                </button>
              )}
            </div>

            <form onSubmit={handleSaveBrewBatch} className="space-y-4">
              {/* 1열: 끓인 날짜 / 사골 중량(kg) / 사골 원가(원) / 추가 원가(원) */}
              <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5">
                <div className="col-span-2 sm:col-span-3">
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    끓인 날짜
                  </label>
                  <input
                    type="date"
                    value={brewDate}
                    onChange={(e) => setBrewDate(e.target.value)}
                    className="w-full p-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm font-bold text-gray-800 outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="col-span-1 sm:col-span-3">
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    사골 중량 (kg)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={boneWeightKg}
                    onChange={(e) =>
                      setBoneWeightKg(e.target.value.replace(/[^0-9.]/g, ''))
                    }
                    placeholder="예: 3"
                    className="w-full p-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm font-extrabold text-right tabular-nums text-gray-900 outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="col-span-1 sm:col-span-3">
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    사골 원가 (원)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={boneCost}
                    onChange={(e) => setBoneCost(formatAmountInput(e.target.value))}
                    placeholder="예: 25,000"
                    className="w-full p-2.5 bg-amber-50/50 border border-amber-300 rounded-xl text-sm font-extrabold text-right tabular-nums text-gray-900 outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="col-span-2 sm:col-span-3">
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    추가 원가 <span className="text-[10px] text-gray-400">(고기·포장)</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={extraCost}
                    onChange={(e) => setExtraCost(formatAmountInput(e.target.value))}
                    placeholder="선택 (0원)"
                    className="w-full p-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm font-bold text-right tabular-nums text-gray-900 outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              {/* 2열: 나온 곰탕 수량(팩) 입력 */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-gray-700">
                  🍲 이번 끓임에서 나온 수량 (팩)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {menus.map((m) => {
                    const qtyStr = brewQtyMap[m.id] || '';
                    const qtyNum = parseInt(qtyStr || '0', 10) || 0;
                    return (
                      <div
                        key={m.id}
                        className="p-3 rounded-xl border border-amber-200/80 bg-amber-50/30 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-gray-900 truncate">
                            {m.name}
                          </div>
                          <div className="text-[11px] font-semibold text-gray-500 tabular-nums">
                            {formatNumber(m.price)}원
                            {qtyNum > 0 && (
                              <span className="text-amber-700 font-bold ml-1">
                                → {formatNumber(qtyNum * m.price)}원
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => adjustQty(setBrewQtyMap, m.id, -1)}
                            className="w-7 h-7 rounded-lg bg-white border border-gray-300 hover:bg-gray-100 font-bold text-gray-700"
                          >
                            −
                          </button>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={qtyStr}
                            onChange={(e) =>
                              setBrewQtyMap((prev) => ({
                                ...prev,
                                [m.id]: e.target.value.replace(/[^0-9]/g, ''),
                              }))
                            }
                            placeholder="0"
                            className="w-14 h-7 text-center bg-white border border-amber-300 rounded-lg text-sm font-extrabold text-amber-900 tabular-nums outline-none focus:ring-2 focus:ring-amber-500"
                          />
                          <button
                            type="button"
                            onClick={() => adjustQty(setBrewQtyMap, m.id, 1)}
                            className="w-7 h-7 rounded-lg bg-amber-500 hover:bg-amber-600 font-bold text-white"
                          >
                            +
                          </button>
                          <span className="text-xs font-bold text-gray-500 ml-0.5">팩</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 3열: 실시간 계산 결과 대시보드 */}
              <div
                className={`rounded-2xl p-4 border-2 space-y-3 transition-all ${
                  brewCalc.netProfit >= 0
                    ? 'bg-gradient-to-r from-amber-50 via-yellow-50/70 to-emerald-50/80 border-emerald-300'
                    : 'bg-gradient-to-r from-rose-50 to-red-50 border-red-300'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs sm:text-sm font-extrabold text-gray-900">
                        ✨ 1회 끓임 예상 순이익
                      </span>
                      <span
                        className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full border tabular-nums ${
                          brewCalc.netProfit >= 0
                            ? 'bg-white text-emerald-700 border-emerald-200'
                            : 'bg-white text-red-600 border-red-200'
                        }`}
                      >
                        마진율 {brewCalc.marginRate}%
                      </span>
                    </div>
                    <div className="text-xs text-gray-600 mt-1 flex items-center gap-1.5 flex-wrap tabular-nums">
                      <span>
                        예상 매출{' '}
                        <strong className="text-gray-900">
                          {formatNumber(brewCalc.totalRevenue)}원
                        </strong>
                      </span>
                      <span className="text-gray-400">−</span>
                      <span>
                        총 원가{' '}
                        <strong className="text-rose-600">
                          {formatNumber(brewCalc.totalCost)}원
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="text-right">
                    <div
                      className={`text-2xl sm:text-3xl font-black tabular-nums tracking-tight whitespace-nowrap ${
                        brewCalc.netProfit >= 0 ? 'text-emerald-600' : 'text-red-600'
                      }`}
                    >
                      {brewCalc.netProfit > 0 ? '+' : ''}
                      {formatNumber(brewCalc.netProfit)}
                      <span className="text-sm font-bold ml-1">원</span>
                    </div>
                  </div>
                </div>

                {/* 세부 수율/단가 3칸 지표 */}
                <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-black/10 text-center">
                  <div className="bg-white/85 rounded-xl p-2 border border-black/5">
                    <div className="text-[10.5px] font-semibold text-gray-500">총 생산 수량</div>
                    <div className="text-sm sm:text-base font-extrabold text-gray-900 tabular-nums mt-0.5">
                      {formatNumber(brewCalc.totalPacks)}팩
                    </div>
                  </div>
                  <div className="bg-white/85 rounded-xl p-2 border border-black/5">
                    <div className="text-[10.5px] font-semibold text-gray-500">1팩당 평균 원가</div>
                    <div className="text-sm sm:text-base font-extrabold text-amber-800 tabular-nums mt-0.5">
                      {formatNumber(brewCalc.costPerPack)}원
                    </div>
                  </div>
                  <div className="bg-white/85 rounded-xl p-2 border border-black/5">
                    <div className="text-[10.5px] font-semibold text-gray-500">사골 1kg당 수율</div>
                    <div className="text-sm sm:text-base font-extrabold text-indigo-700 tabular-nums mt-0.5">
                      {brewCalc.packsPerKg}팩/kg
                    </div>
                  </div>
                </div>
              </div>

              {/* 메모 & 저장 버튼 */}
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={brewMemo}
                  onChange={(e) => setBrewMemo(e.target.value)}
                  placeholder="메모 (선택 — 예: 한우사골 3kg 1차 끓임)"
                  className="flex-1 p-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs sm:text-sm outline-none focus:ring-2 focus:ring-amber-500"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:bg-gray-300 text-white font-bold rounded-xl text-sm shadow-sm transition-colors whitespace-nowrap"
                >
                  {saving
                    ? '저장 중...'
                    : editingBatchId
                    ? '수정 저장하기'
                    : '이 끓임 기록 저장'}
                </button>
              </div>
            </form>
          </div>

          {/* 2. 사골 끓임 수율 · 이익 히스토리 카드 */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-gray-900 tracking-tight">
                  사골 끓임 이력 ({filteredBrewBatches.length}회)
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  회차별 사골 투입량, 생산 팩 수, 마진율을 누적 비교할 수 있습니다
                </p>
              </div>
              <select
                value={selectedBrewMonth}
                onChange={(e) => setSelectedBrewMonth(e.target.value)}
                className="bg-amber-50 text-amber-900 border border-amber-200 text-xs font-bold px-3 py-1.5 rounded-full outline-none cursor-pointer"
              >
                <option value="all">전체 누적</option>
                {availableBrewMonths.map((m) => (
                  <option key={m} value={m}>
                    {m.split('-')[0]}년 {Number(m.split('-')[1])}월
                  </option>
                ))}
              </select>
            </div>

            {/* 끓임 누적 요약 4칸 */}
            {brewHistorySummary.totalBatches > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="bg-gray-50 rounded-xl p-2.5 border border-gray-200">
                  <div className="text-[11px] font-semibold text-gray-500">누적 사골 / 생산</div>
                  <div className="text-xs sm:text-sm font-extrabold text-gray-900 tabular-nums mt-0.5">
                    {brewHistorySummary.totalKg}kg → {formatNumber(brewHistorySummary.totalPacks)}팩
                  </div>
                </div>
                <div className="bg-gray-50 rounded-xl p-2.5 border border-gray-200">
                  <div className="text-[11px] font-semibold text-gray-500">평균 팩당 원가</div>
                  <div className="text-xs sm:text-sm font-extrabold text-amber-800 tabular-nums mt-0.5">
                    {formatNumber(brewHistorySummary.avgCostPerPack)}원
                  </div>
                </div>
                <div className="bg-emerald-50/70 rounded-xl p-2.5 border border-emerald-200">
                  <div className="text-[11px] font-semibold text-emerald-800">누적 예상 순이익</div>
                  <div className="text-xs sm:text-sm font-extrabold text-emerald-700 tabular-nums mt-0.5">
                    +{formatNumber(brewHistorySummary.totalProfit)}원
                  </div>
                </div>
                <div className="bg-indigo-50/70 rounded-xl p-2.5 border border-indigo-200">
                  <div className="text-[11px] font-semibold text-indigo-800">평균 마진율</div>
                  <div className="text-xs sm:text-sm font-extrabold text-indigo-700 tabular-nums mt-0.5">
                    {brewHistorySummary.avgMargin}%
                  </div>
                </div>
              </div>
            )}

            {initialLoading ? (
              <div className="py-8 text-center text-xs text-gray-400">
                끓임 이력을 불러오는 중...
              </div>
            ) : filteredBrewBatches.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-400 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                아직 저장된 사골 끓임 기록이 없습니다. 위 계산기에서 계산 후 [이 끓임 기록 저장]을 눌러보세요!
              </div>
            ) : (
              <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden">
                {filteredBrewBatches.map((batch) => (
                  <div
                    key={batch.id}
                    className="p-3.5 bg-white hover:bg-gray-50/70 transition-colors space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-extrabold text-gray-900 tabular-nums">
                          🍲 {batch.date}
                        </span>
                        <span className="text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full tabular-nums">
                          사골 {batch.boneWeightKg}kg · 원가 {formatNumber(batch.totalCost)}원
                        </span>
                        <span className="text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full tabular-nums">
                          이익 {batch.netProfit >= 0 ? '+' : ''}
                          {formatNumber(batch.netProfit)}원 ({batch.marginRate}%)
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEditBrewBatch(batch)}
                          className="text-[11px] font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded"
                        >
                          수정
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteBrewBatch(batch.id)}
                          className="text-[11px] font-bold text-red-600 bg-red-50 hover:bg-red-100 px-2 py-0.5 rounded"
                        >
                          삭제
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                      <div className="flex flex-wrap gap-1.5">
                        {(batch.items || []).map((it) => (
                          <span
                            key={it.menuId}
                            className="text-[11px] bg-gray-100 text-gray-700 px-2 py-0.5 rounded-md font-semibold tabular-nums"
                          >
                            {it.menuName} {it.qty}팩
                          </span>
                        ))}
                      </div>
                      <div className="text-[11px] text-gray-500 tabular-nums whitespace-nowrap">
                        총 <strong>{batch.totalPacks}팩</strong> · 팩당원가{' '}
                        <strong className="text-amber-800">
                          {formatNumber(batch.costPerPack)}원
                        </strong>{' '}
                        · 매출 <strong>{formatNumber(batch.totalRevenue)}원</strong>
                      </div>
                    </div>

                    {batch.memo && (
                      <div className="text-[11px] text-gray-500">📝 {batch.memo}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
