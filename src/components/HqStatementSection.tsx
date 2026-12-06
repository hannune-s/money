"use client";

import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';

export const HQ_STATEMENT_STORAGE_DATE = '1970-01-15';

export interface BusinessParty {
  companyName: string; // 법인명 / 상호
  bizNumber: string; // 사업자등록번호
  ceoName: string; // 대표자
  address: string; // 사업장 소재지
  bizType: string; // 업태
  bizItem: string; // 종목
  phone?: string; // 연락처 (선택)
  email?: string; // 이메일 주소 (계산서/명세서용)
  licenseNo?: string; // 식육판매업 영업신고번호 등 (선택)
  bankAccount?: string; // 입금계좌 (공급자용)
}

export type StorageTemp = '냉장' | '냉동';

export interface StatementLineItem {
  id: string;
  itemName: string; // 품명(부위): 예) 한우 사골, 한우 양지, 한우 사태
  origin: string; // 원산지·축종: 기본 '국내산(한우)'
  grade: string; // 등급: 1++, 1+, 1, 2, 3, 등외, -
  storage: StorageTemp; // 냉장 / 냉동
  traceNo: string; // 이력번호 (12자리 또는 묶음번호)
  weightKg: number; // 중량 (kg)
  unitPrice: number; // kg당 단가 (원)
  amount: number; // 공급가액 (원, 면세)
}

export interface HqTradeStatement {
  id: string;
  statementNo: string; // 발행번호 예: 20261206-01
  date: string; // 거래일자 YYYY-MM-DD
  supplier: BusinessParty;
  buyer: BusinessParty;
  items: StatementLineItem[];
  totalWeightKg: number;
  totalAmount: number;
  prevBalance?: number; // 전잔액 (이월 잔액)
  paidAmount?: number; // 금회 입금액
  currentBalance?: number; // 현잔액 (전잔액 + 당일합계 - 입금액)
  customPrevBalance?: boolean; // 초기 이월잔액 수동 입력 여부
  memo?: string;
  createdAt: string;
}

// 날짜순(오래된 순)으로 전잔액 → 현잔액을 오차 없이 자동 재계산하고 최신순으로 반환
const recalculateStatementBalances = (list: HqTradeStatement[]): HqTradeStatement[] => {
  const asc = [...list].sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });

  let runningBalance = 0;
  const computed = asc.map((stmt, idx) => {
    const prev =
      idx === 0 && stmt.customPrevBalance
        ? Number(stmt.prevBalance) || 0
        : idx === 0
        ? Number(stmt.prevBalance) || 0
        : runningBalance;
    const total = Number(stmt.totalAmount) || 0;
    const paid = Number(stmt.paidAmount) || 0;
    const current = prev + total - paid;
    runningBalance = current;
    return {
      ...stmt,
      prevBalance: prev,
      paidAmount: paid,
      currentBalance: current,
    };
  });

  return computed.reverse();
};

interface HqStatementPayload {
  supplier: BusinessParty;
  buyer: BusinessParty;
  statements: HqTradeStatement[];
  recentTraceNumbers: string[];
}

const DEFAULT_SUPPLIER: BusinessParty = {
  companyName: '옛날정육점',
  bizNumber: '105-85-49533',
  ceoName: '송하나',
  address: '인천광역시 서구 청마로167번길 16, 1층 103호(당하동, 당하프라자)',
  bizType: '도매 및 소매업',
  bizItem: '육류 도매업, 전자상거래 소매업',
  phone: '',
  email: '',
  licenseNo: '',
  bankAccount: '',
};

const DEFAULT_BUYER: BusinessParty = {
  companyName: '주식회사 꽃육점',
  bizNumber: '858-87-02669',
  ceoName: '송하나',
  address: '경기도 김포시 양촌읍 양곡3로1번길 92, 1층 101호',
  bizType: '제조업',
  bizItem: '기타식품제조업(선물세트)',
  phone: '',
  email: 'jj00338@naver.com',
  licenseNo: '',
};

const GRADE_OPTIONS = ['-', '1++', '1+', '1', '2', '3', '등외'];

const QUICK_ITEM_PRESETS: {
  label: string;
  itemName: string;
  grade: string;
  storage: StorageTemp;
  tone: string;
}[] = [
  {
    label: '+ 한우 사골',
    itemName: '한우 사골',
    grade: '-',
    storage: '냉동',
    tone: 'bg-amber-50/80 text-amber-800 border-amber-200 hover:bg-amber-100/80',
  },
  {
    label: '+ 한우 고기',
    itemName: '한우 고기',
    grade: '1+',
    storage: '냉장',
    tone: 'bg-rose-50/80 text-rose-800 border-rose-200 hover:bg-rose-100/80',
  },
];

// 금액을 한글로 변환 (예: 46000 -> 사만육천)
const numberToKorean = (num: number): string => {
  const n = Math.floor(Math.abs(num || 0));
  if (n === 0) return '영';
  const digits = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
  const smallUnits = ['', '십', '백', '천'];
  const bigUnits = ['', '만', '억', '조'];
  let result = '';
  let str = String(n);
  let bigIdx = 0;
  while (str.length > 0) {
    const chunk = str.slice(-4);
    str = str.slice(0, -4);
    let chunkStr = '';
    for (let i = 0; i < chunk.length; i++) {
      const d = Number(chunk[chunk.length - 1 - i]);
      if (d > 0) {
        chunkStr = `${digits[d]}${smallUnits[i]}${chunkStr}`;
      }
    }
    if (chunkStr) {
      result = `${chunkStr}${bigUnits[bigIdx]}${result}`;
    }
    bigIdx += 1;
  }
  return result;
};

interface DraftLineItem {
  id: string;
  itemName: string;
  origin: string;
  grade: string;
  storage: StorageTemp;
  traceNo: string;
  weightKg: string;
  unitPrice: string;
  amount: string;
}

const createDraftRow = (
  itemName = '한우 사골',
  grade = '-',
  storage: StorageTemp = '냉동'
): DraftLineItem => ({
  id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  itemName,
  origin: '국내산(한우)',
  grade,
  storage,
  traceNo: '',
  weightKg: '',
  unitPrice: '',
  amount: '',
});

interface HqStatementSectionProps {
  onCountChange?: (count: number) => void;
}

export default function HqStatementSection({ onCountChange }: HqStatementSectionProps) {
  const getKstDate = () => {
    const now = new Date();
    const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    return kst.toISOString().split('T')[0];
  };

  const formatNumber = (num: number) => Math.round(num || 0).toLocaleString('ko-KR');
  const parseNum = (str: string) => parseInt(String(str || '0').replace(/[^0-9]/g, '') || '0', 10);
  const formatAmountInput = (val: string) => {
    const clean = val.replace(/[^0-9]/g, '');
    if (!clean) return '';
    return parseInt(clean, 10).toLocaleString('ko-KR');
  };

  // 저장된 전체 상태
  const [supplier, setSupplier] = useState<BusinessParty>(DEFAULT_SUPPLIER);
  const [buyer, setBuyer] = useState<BusinessParty>(DEFAULT_BUYER);
  const [statements, setStatements] = useState<HqTradeStatement[]>([]);
  const [recentTraceNumbers, setRecentTraceNumbers] = useState<string[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // 사업자 정보 설정 펼치기
  const [isPartyConfigOpen, setIsPartyConfigOpen] = useState(false);
  const [editSupplier, setEditSupplier] = useState<BusinessParty>(DEFAULT_SUPPLIER);
  const [editBuyer, setEditBuyer] = useState<BusinessParty>(DEFAULT_BUYER);

  // 거래명세서 작성 폼
  const [issueDate, setIssueDate] = useState(getKstDate());
  const [rows, setRows] = useState<DraftLineItem[]>([
    createDraftRow('한우 사골', '-', '냉동'),
    createDraftRow('한우 고기', '1+', '냉장'),
  ]);
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [manualPrevBalanceInput, setManualPrevBalanceInput] = useState('');
  const [memo, setMemo] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeTraceRowId, setActiveTraceRowId] = useState<string | null>(null);

  // 발행 이력 필터 + 페이지네이션 (5건)
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 5;

  // 인쇄 미리보기 모달 대상 명세서
  const [previewStatement, setPreviewStatement] = useState<HqTradeStatement | null>(null);

  useEffect(() => {
    onCountChange?.(statements.length);
  }, [statements.length, onCountChange]);

  const saveAllToDb = async (next: HqStatementPayload) => {
    setSupplier(next.supplier);
    setBuyer(next.buyer);
    setStatements(next.statements);
    setRecentTraceNumbers(next.recentTraceNumbers);
    try {
      localStorage.setItem('money_hq_statements_data', JSON.stringify(next));
    } catch {
      // ignore
    }
    setSaving(true);
    try {
      const { error } = await supabase.from('money_finances').upsert(
        {
          target_date: HQ_STATEMENT_STORAGE_DATE,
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
        console.error('Failed to sync HQ statements to DB:', error);
      }
    } catch (e) {
      console.error('Failed to sync HQ statements:', e);
    } finally {
      setSaving(false);
    }
  };

  const loadData = async () => {
    let localParsed: HqStatementPayload | null = null;
    try {
      const raw = localStorage.getItem('money_hq_statements_data');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          localParsed = {
            supplier: parsed.supplier?.companyName
              ? { ...DEFAULT_SUPPLIER, ...parsed.supplier }
              : DEFAULT_SUPPLIER,
            buyer: parsed.buyer?.companyName
              ? { ...DEFAULT_BUYER, ...parsed.buyer }
              : DEFAULT_BUYER,
            statements: Array.isArray(parsed.statements)
              ? recalculateStatementBalances(parsed.statements)
              : [],
            recentTraceNumbers: Array.isArray(parsed.recentTraceNumbers)
              ? parsed.recentTraceNumbers
              : [],
          };
          setSupplier(localParsed.supplier);
          setBuyer(localParsed.buyer);
          setEditSupplier(localParsed.supplier);
          setEditBuyer(localParsed.buyer);
          setStatements(localParsed.statements);
          setRecentTraceNumbers(localParsed.recentTraceNumbers);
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
        .eq('target_date', HQ_STATEMENT_STORAGE_DATE)
        .maybeSingle();

      if (data?.memo) {
        const parsed = JSON.parse(data.memo);
        if (parsed && typeof parsed === 'object') {
          const dbData: HqStatementPayload = {
            supplier: parsed.supplier?.companyName
              ? { ...DEFAULT_SUPPLIER, ...parsed.supplier }
              : DEFAULT_SUPPLIER,
            buyer: parsed.buyer?.companyName
              ? { ...DEFAULT_BUYER, ...parsed.buyer }
              : DEFAULT_BUYER,
            statements: Array.isArray(parsed.statements)
              ? recalculateStatementBalances(parsed.statements)
              : [],
            recentTraceNumbers: Array.isArray(parsed.recentTraceNumbers)
              ? parsed.recentTraceNumbers
              : [],
          };
          setSupplier(dbData.supplier);
          setBuyer(dbData.buyer);
          setEditSupplier(dbData.supplier);
          setEditBuyer(dbData.buyer);
          setStatements(dbData.statements);
          setRecentTraceNumbers(dbData.recentTraceNumbers);
          localStorage.setItem('money_hq_statements_data', JSON.stringify(dbData));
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
    loadData();
  }, []);

  // 사업자 정보 저장
  const handleSaveParties = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveAllToDb({
      supplier: editSupplier,
      buyer: editBuyer,
      statements,
      recentTraceNumbers,
    });
    setIsPartyConfigOpen(false);
  };

  // 품목 행 수정 헬퍼 (중량·금액 입력 시 단가 자동 역산, 단가 수정 시 금액 자동 계산)
  const updateRow = (
    rowId: string,
    field: keyof DraftLineItem,
    value: string
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        if (field === 'weightKg') {
          const cleanKg = value.replace(/[^0-9.]/g, '');
          const kgNum = parseFloat(cleanKg) || 0;
          const upNum = parseNum(row.unitPrice);
          const amtNum = parseNum(row.amount);
          let nextAmt = row.amount;
          let nextUp = row.unitPrice;
          if (kgNum > 0 && upNum > 0) {
            nextAmt = formatNumber(Math.round(kgNum * upNum));
          } else if (kgNum > 0 && amtNum > 0) {
            nextUp = formatNumber(Math.round(amtNum / kgNum));
          }
          return { ...row, weightKg: cleanKg, unitPrice: nextUp, amount: nextAmt };
        }
        if (field === 'unitPrice') {
          const formatted = formatAmountInput(value);
          const upNum = parseNum(formatted);
          const kgNum = parseFloat(row.weightKg) || 0;
          const nextAmt =
            kgNum > 0 && upNum > 0
              ? formatNumber(Math.round(kgNum * upNum))
              : row.amount;
          return { ...row, unitPrice: formatted, amount: nextAmt };
        }
        if (field === 'amount') {
          const formatted = formatAmountInput(value);
          const amtNum = parseNum(formatted);
          const kgNum = parseFloat(row.weightKg) || 0;
          const nextUp =
            kgNum > 0 && amtNum > 0 ? formatNumber(Math.round(amtNum / kgNum)) : '';
          return { ...row, amount: formatted, unitPrice: nextUp };
        }
        return { ...row, [field]: value };
      })
    );
  };

  const addPresetRow = (preset: (typeof QUICK_ITEM_PRESETS)[number]) => {
    setRows((prev) => [...prev, createDraftRow(preset.itemName, preset.grade, preset.storage)]);
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.id !== rowId)));
  };

  const resetForm = () => {
    setEditingId(null);
    setIssueDate(getKstDate());
    setRows([
      createDraftRow('한우 사골', '-', '냉동'),
      createDraftRow('한우 고기', '1+', '냉장'),
    ]);
    setPaidAmountInput('');
    setManualPrevBalanceInput('');
    setMemo('');
    setActiveTraceRowId(null);
  };

  // 현재 작성 중인 날짜 직전의 자동 이월 전잔액 계산
  const priorBalanceInfo = useMemo(() => {
    const others = statements.filter((s) => s.id !== editingId);
    const asc = [...others].sort((a, b) => {
      const d = a.date.localeCompare(b.date);
      if (d !== 0) return d;
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });
    const editingTarget = editingId ? statements.find((s) => s.id === editingId) : null;
    const before = asc.filter((s) => {
      if (s.date < issueDate) return true;
      if (s.date > issueDate) return false;
      if (editingTarget) {
        return (s.createdAt || '') < (editingTarget.createdAt || '');
      }
      return true;
    });
    const hasPrior = before.length > 0;
    const autoPrev = hasPrior ? Number(before[before.length - 1].currentBalance) || 0 : 0;
    return { hasPrior, autoPrev };
  }, [statements, editingId, issueDate]);

  const draftTotals = useMemo(() => {
    let totalWeightKg = 0;
    let totalAmount = 0;
    rows.forEach((r) => {
      totalWeightKg += parseFloat(r.weightKg) || 0;
      totalAmount += parseNum(r.amount);
    });
    const prevBalance = priorBalanceInfo.hasPrior
      ? priorBalanceInfo.autoPrev
      : parseNum(manualPrevBalanceInput);
    const paidAmount = parseNum(paidAmountInput);
    const currentBalance = prevBalance + totalAmount - paidAmount;
    return {
      totalWeightKg: Number(totalWeightKg.toFixed(2)),
      totalAmount,
      prevBalance,
      paidAmount,
      currentBalance,
    };
  }, [rows, priorBalanceInfo, manualPrevBalanceInput, paidAmountInput]);

  const generateStatementNo = (dateStr: string) => {
    const compact = dateStr.replace(/-/g, '');
    const sameDayCount = statements.filter((s) => s.date === dateStr).length;
    return `${compact}-${String(sameDayCount + 1).padStart(2, '0')}`;
  };

  const handleSaveStatement = async (e: React.FormEvent, openPrintAfter = false) => {
    e.preventDefault();
    const validItems: StatementLineItem[] = rows
      .map((r) => {
        const w = parseFloat(r.weightKg) || 0;
        const amt = parseNum(r.amount);
        const up = parseNum(r.unitPrice) || (w > 0 && amt > 0 ? Math.round(amt / w) : 0);
        return {
          id: r.id,
          itemName: r.itemName.trim(),
          origin: r.origin.trim() || '국내산(한우)',
          grade: r.grade || '-',
          storage: r.storage,
          traceNo: r.traceNo.trim(),
          weightKg: w,
          unitPrice: up,
          amount: amt,
        };
      })
      .filter((it) => it.itemName && (it.weightKg > 0 || it.amount > 0));

    const paidAmount = parseNum(paidAmountInput);
    if (validItems.length === 0 && paidAmount <= 0) {
      alert('품목(중량·금액) 또는 입금액을 입력해주세요.');
      return;
    }

    const totalWeightKg = Number(
      validItems.reduce((acc, it) => acc + it.weightKg, 0).toFixed(2)
    );
    const totalAmount = validItems.reduce((acc, it) => acc + it.amount, 0);
    const prevBal = priorBalanceInfo.hasPrior
      ? priorBalanceInfo.autoPrev
      : parseNum(manualPrevBalanceInput);

    const existing = editingId ? statements.find((s) => s.id === editingId) : null;
    const record: HqTradeStatement = {
      id: editingId || `stmt-${Date.now()}`,
      statementNo: existing?.statementNo || generateStatementNo(issueDate),
      date: issueDate,
      supplier: { ...supplier },
      buyer: { ...buyer },
      items: validItems,
      totalWeightKg,
      totalAmount,
      prevBalance: prevBal,
      paidAmount,
      currentBalance: prevBal + totalAmount - paidAmount,
      customPrevBalance: !priorBalanceInfo.hasPrior && prevBal > 0,
      memo: memo.trim(),
      createdAt: existing?.createdAt || new Date().toISOString(),
    };

    const rawNext = editingId
      ? statements.map((s) => (s.id === editingId ? record : s))
      : [record, ...statements];
    const nextStatements = recalculateStatementBalances(rawNext);
    const savedRecord = nextStatements.find((s) => s.id === record.id) || record;

    // 최근 이력번호 최대 12개까지 자동 누적
    const newTraces = validItems
      .map((it) => it.traceNo.trim())
      .filter((t) => t.length >= 6);
    const nextRecentTraces = Array.from(
      new Set([...newTraces, ...recentTraceNumbers])
    ).slice(0, 12);

    await saveAllToDb({
      supplier,
      buyer,
      statements: nextStatements,
      recentTraceNumbers: nextRecentTraces,
    });

    resetForm();
    if (openPrintAfter) {
      setPreviewStatement(savedRecord);
    }
  };

  const handleEditStatement = (stmt: HqTradeStatement) => {
    setEditingId(stmt.id);
    setIssueDate(stmt.date);
    setRows(
      stmt.items.length > 0
        ? stmt.items.map((it) => ({
            id: it.id || `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            itemName: it.itemName,
            origin: it.origin || '국내산(한우)',
            grade: it.grade || '-',
            storage: it.storage || '냉장',
            traceNo: it.traceNo || '',
            weightKg: it.weightKg > 0 ? String(it.weightKg) : '',
            unitPrice: it.unitPrice > 0 ? formatNumber(it.unitPrice) : '',
            amount: it.amount > 0 ? formatNumber(it.amount) : '',
          }))
        : [createDraftRow('한우 사골', '-', '냉동')]
    );
    setPaidAmountInput(stmt.paidAmount && stmt.paidAmount > 0 ? formatNumber(stmt.paidAmount) : '');
    setManualPrevBalanceInput(
      stmt.prevBalance && stmt.prevBalance > 0 ? formatNumber(stmt.prevBalance) : ''
    );
    setMemo(stmt.memo || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteStatement = async (id: string) => {
    if (!confirm('이 거래명세서를 삭제하시겠습니까?')) return;
    const nextStatements = recalculateStatementBalances(
      statements.filter((s) => s.id !== id)
    );
    await saveAllToDb({
      supplier,
      buyer,
      statements: nextStatements,
      recentTraceNumbers,
    });
    if (editingId === id) resetForm();
  };

  // 월별 필터 및 집계
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    statements.forEach((s) => {
      if (s.date && s.date.length >= 7) set.add(s.date.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [statements]);

  const filteredStatements = useMemo(() => {
    return statements.filter((s) => {
      if (selectedMonth !== 'all' && !s.date.startsWith(selectedMonth)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const inDate = s.date.includes(q) || s.statementNo.toLowerCase().includes(q);
        const inMemo = (s.memo || '').toLowerCase().includes(q);
        const inItems = s.items.some(
          (it) =>
            it.itemName.toLowerCase().includes(q) ||
            (it.traceNo || '').toLowerCase().includes(q)
        );
        return inDate || inMemo || inItems;
      }
      return true;
    });
  }, [statements, selectedMonth, searchQuery]);

  const summary = useMemo(() => {
    let totalAmount = 0;
    let totalPaid = 0;
    let totalWeightKg = 0;
    filteredStatements.forEach((s) => {
      totalAmount += Number(s.totalAmount) || 0;
      totalPaid += Number(s.paidAmount) || 0;
      totalWeightKg += Number(s.totalWeightKg) || 0;
    });
    // 전체 최신 기준 현잔액 (필터된 최신 건 또는 전체 최신 건)
    const latestStmt =
      selectedMonth === 'all' ? statements[0] : filteredStatements[0];
    const currentBalance = latestStmt ? Number(latestStmt.currentBalance) || 0 : 0;
    return {
      count: filteredStatements.length,
      totalWeightKg: Number(totalWeightKg.toFixed(1)),
      totalAmount,
      totalPaid,
      currentBalance,
    };
  }, [filteredStatements, statements, selectedMonth]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedMonth, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredStatements.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedStatements = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredStatements.slice(start, start + PAGE_SIZE);
  }, [filteredStatements, safePage]);

  // A4 반쪽(공급자 보관용 / 공급받는자 보관용) 단일 양식 렌더러
  const renderHalfStatement = (
    stmt: HqTradeStatement,
    copyType: 'supplier' | 'buyer'
  ) => {
    const isSupplierCopy = copyType === 'supplier';
    const borderColor = isSupplierCopy ? '#b91c1c' : '#1d4ed8';
    const softBg = isSupplierCopy ? '#fef2f2' : '#eff6ff';
    const titleText = isSupplierCopy ? '공급자 보관용' : '공급받는자 보관용';

    // 깔끔한 인쇄 행 수 유지 (A4 반쪽에 정산바 포함해 1장 딱 맞춤)
    const minRows = Math.max(4, stmt.items.length);
    const emptyRowsCount = Math.max(0, minRows - stmt.items.length);
    const prevBal = Number(stmt.prevBalance) || 0;
    const paidAmt = Number(stmt.paidAmount) || 0;
    const currBal =
      stmt.currentBalance !== undefined
        ? Number(stmt.currentBalance)
        : prevBal + (Number(stmt.totalAmount) || 0) - paidAmt;

    return (
      <div
        className="w-full bg-white text-gray-900 flex flex-col justify-between"
        style={{
          border: `1.5px solid ${borderColor}`,
          padding: '9px 11px',
          fontSize: '10.5px',
          lineHeight: 1.32,
        }}
      >
        <div>
          {/* 상단 타이틀 바 */}
          <div
            className="flex items-end justify-between pb-1.5 mb-2"
            style={{ borderBottom: `1.5px solid ${borderColor}` }}
          >
            <div className="flex items-baseline gap-2">
              <span
                className="text-base font-extrabold tracking-[0.22em]"
                style={{ color: borderColor }}
              >
                거래명세서
              </span>
              <span
                className="text-[10.5px] font-bold px-1.5 py-0.5 rounded"
                style={{ backgroundColor: softBg, color: borderColor }}
              >
                {titleText}
              </span>
            </div>
            <div className="text-[10px] text-gray-600 tabular-nums text-right">
              <span className="font-bold text-gray-900 mr-2">거래일자: {stmt.date}</span>
              <span>No. {stmt.statementNo}</span>
            </div>
          </div>

          {/* 공급자 / 공급받는자 사업자 정보 2단 표 (공급자: 항상 레드 / 공급받는자: 항상 블루) */}
          <div className="grid grid-cols-2 gap-2 mb-2">
            {/* 공급자 (레드 고정) */}
            <table
              className="w-full border-collapse text-[9.5px]"
              style={{ border: '1px solid #b91c1c' }}
            >
              <tbody>
                <tr>
                  <th
                    rowSpan={4}
                    className="w-5 text-center font-bold px-0.5"
                    style={{
                      backgroundColor: '#fef2f2',
                      color: '#b91c1c',
                      borderRight: '1px solid #b91c1c',
                    }}
                  >
                    공<br />급<br />자
                  </th>
                  <th
                    className="w-14 text-left px-1.5 py-0.5 font-semibold bg-gray-50"
                    style={{ borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb' }}
                  >
                    등록번호
                  </th>
                  <td
                    colSpan={3}
                    className="px-1.5 py-0.5 font-bold tabular-nums"
                    style={{ borderBottom: '1px solid #e5e7eb' }}
                  >
                    {stmt.supplier.bizNumber}
                    {stmt.supplier.licenseNo && (
                      <span className="font-normal text-gray-500 ml-1.5">
                        (신고 {stmt.supplier.licenseNo})
                      </span>
                    )}
                  </td>
                </tr>
                <tr>
                  <th
                    className="text-left px-1.5 py-0.5 font-semibold bg-gray-50"
                    style={{ borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb' }}
                  >
                    상호
                  </th>
                  <td
                    className="px-1.5 py-0.5 font-bold"
                    style={{ borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb' }}
                  >
                    {stmt.supplier.companyName}
                  </td>
                  <th
                    className="w-10 text-left px-1 py-0.5 font-semibold bg-gray-50"
                    style={{ borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb' }}
                  >
                    대표
                  </th>
                  <td
                    className="px-1.5 py-0.5 font-semibold whitespace-nowrap"
                    style={{ borderBottom: '1px solid #e5e7eb' }}
                  >
                    {stmt.supplier.ceoName} <span className="text-gray-400">(인)</span>
                  </td>
                </tr>
                <tr>
                  <th
                    className="text-left px-1.5 py-0.5 font-semibold bg-gray-50"
                    style={{ borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb' }}
                  >
                    주소
                  </th>
                  <td
                    colSpan={3}
                    className="px-1.5 py-0.5 text-[9px]"
                    style={{ borderBottom: '1px solid #e5e7eb' }}
                  >
                    {stmt.supplier.address}
                  </td>
                </tr>
                <tr>
                  <th
                    className="text-left px-1.5 py-0.5 font-semibold bg-gray-50"
                    style={{ borderRight: '1px solid #e5e7eb' }}
                  >
                    업태/종목
                  </th>
                  <td colSpan={3} className="px-1.5 py-0.5 text-[9px]">
                    {stmt.supplier.bizType} / {stmt.supplier.bizItem}
                    {stmt.supplier.phone && ` · ${stmt.supplier.phone}`}
                    {stmt.supplier.email && ` · ${stmt.supplier.email}`}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* 공급받는자 (블루 고정) */}
            <table
              className="w-full border-collapse text-[9.5px]"
              style={{ border: '1px solid #1d4ed8' }}
            >
              <tbody>
                <tr>
                  <th
                    rowSpan={4}
                    className="w-5 text-center font-bold px-0.5"
                    style={{
                      backgroundColor: '#eff6ff',
                      color: '#1d4ed8',
                      borderRight: '1px solid #1d4ed8',
                    }}
                  >
                    공<br />급<br />받<br />는<br />자
                  </th>
                  <th
                    className="w-14 text-left px-1.5 py-0.5 font-semibold bg-gray-50"
                    style={{ borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb' }}
                  >
                    등록번호
                  </th>
                  <td
                    colSpan={3}
                    className="px-1.5 py-0.5 font-bold tabular-nums"
                    style={{ borderBottom: '1px solid #e5e7eb' }}
                  >
                    {stmt.buyer.bizNumber}
                  </td>
                </tr>
                <tr>
                  <th
                    className="text-left px-1.5 py-0.5 font-semibold bg-gray-50"
                    style={{ borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb' }}
                  >
                    상호
                  </th>
                  <td
                    className="px-1.5 py-0.5 font-bold"
                    style={{ borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb' }}
                  >
                    {stmt.buyer.companyName}
                  </td>
                  <th
                    className="w-10 text-left px-1 py-0.5 font-semibold bg-gray-50"
                    style={{ borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb' }}
                  >
                    대표
                  </th>
                  <td
                    className="px-1.5 py-0.5 font-semibold whitespace-nowrap"
                    style={{ borderBottom: '1px solid #e5e7eb' }}
                  >
                    {stmt.buyer.ceoName}
                  </td>
                </tr>
                <tr>
                  <th
                    className="text-left px-1.5 py-0.5 font-semibold bg-gray-50"
                    style={{ borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb' }}
                  >
                    주소
                  </th>
                  <td
                    colSpan={3}
                    className="px-1.5 py-0.5 text-[9px]"
                    style={{ borderBottom: '1px solid #e5e7eb' }}
                  >
                    {stmt.buyer.address}
                  </td>
                </tr>
                <tr>
                  <th
                    className="text-left px-1.5 py-0.5 font-semibold bg-gray-50"
                    style={{ borderRight: '1px solid #e5e7eb' }}
                  >
                    업태/종목
                  </th>
                  <td colSpan={3} className="px-1.5 py-0.5 text-[9px]">
                    {stmt.buyer.bizType} / {stmt.buyer.bizItem}
                    {stmt.buyer.phone && ` · ${stmt.buyer.phone}`}
                    {stmt.buyer.email && ` · ${stmt.buyer.email}`}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 합계 금액 요약 바 */}
          <div
            className="flex items-center justify-between px-2.5 py-1 mb-2 rounded text-[10.5px] tabular-nums"
            style={{ backgroundColor: softBg, border: `1px solid ${borderColor}` }}
          >
            <span className="font-bold" style={{ color: borderColor }}>
              합계금액 (부가세 면세)
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-[10px] text-gray-700 font-semibold">
                일금 {numberToKorean(stmt.totalAmount)}원정
              </span>
              <span className="text-xs font-extrabold text-gray-900">
                (₩ {formatNumber(stmt.totalAmount)})
              </span>
            </div>
          </div>

          {/* 거래 품목 상세 표 (한우 축산물 단속 필수 표기 완비) */}
          <table
            className="w-full border-collapse text-[9.5px] tabular-nums"
            style={{ border: `1px solid ${borderColor}` }}
          >
            <thead>
              <tr style={{ backgroundColor: softBg, color: borderColor }}>
                <th
                  className="py-1 px-1.5 text-left font-bold"
                  style={{ borderBottom: `1px solid ${borderColor}`, borderRight: '1px solid #e5e7eb' }}
                >
                  품명 (부위)
                </th>
                <th
                  className="py-1 px-1 text-center font-bold w-20"
                  style={{ borderBottom: `1px solid ${borderColor}`, borderRight: '1px solid #e5e7eb' }}
                >
                  원산지·축종
                </th>
                <th
                  className="py-1 px-1 text-center font-bold w-9"
                  style={{ borderBottom: `1px solid ${borderColor}`, borderRight: '1px solid #e5e7eb' }}
                >
                  등급
                </th>
                <th
                  className="py-1 px-1 text-center font-bold w-9"
                  style={{ borderBottom: `1px solid ${borderColor}`, borderRight: '1px solid #e5e7eb' }}
                >
                  보관
                </th>
                <th
                  className="py-1 px-1.5 text-center font-bold w-28"
                  style={{ borderBottom: `1px solid ${borderColor}`, borderRight: '1px solid #e5e7eb' }}
                >
                  축산물 이력번호
                </th>
                <th
                  className="py-1 px-1.5 text-right font-bold w-14"
                  style={{ borderBottom: `1px solid ${borderColor}`, borderRight: '1px solid #e5e7eb' }}
                >
                  중량(kg)
                </th>
                <th
                  className="py-1 px-1.5 text-right font-bold w-16"
                  style={{ borderBottom: `1px solid ${borderColor}`, borderRight: '1px solid #e5e7eb' }}
                >
                  단가
                </th>
                <th
                  className="py-1 px-1.5 text-right font-bold w-20"
                  style={{ borderBottom: `1px solid ${borderColor}` }}
                >
                  공급가액
                </th>
              </tr>
            </thead>
            <tbody>
              {stmt.items.map((it) => (
                <tr key={it.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                  <td className="py-1 px-1.5 font-semibold" style={{ borderRight: '1px solid #e5e7eb' }}>
                    {it.itemName}
                  </td>
                  <td className="py-1 px-1 text-center" style={{ borderRight: '1px solid #e5e7eb' }}>
                    {it.origin || '국내산(한우)'}
                  </td>
                  <td className="py-1 px-1 text-center" style={{ borderRight: '1px solid #e5e7eb' }}>
                    {it.grade || '-'}
                  </td>
                  <td className="py-1 px-1 text-center" style={{ borderRight: '1px solid #e5e7eb' }}>
                    {it.storage}
                  </td>
                  <td
                    className="py-1 px-1.5 text-center font-mono text-[9px]"
                    style={{ borderRight: '1px solid #e5e7eb' }}
                  >
                    {it.traceNo || '-'}
                  </td>
                  <td className="py-1 px-1.5 text-right" style={{ borderRight: '1px solid #e5e7eb' }}>
                    {it.weightKg}
                  </td>
                  <td className="py-1 px-1.5 text-right" style={{ borderRight: '1px solid #e5e7eb' }}>
                    {it.unitPrice > 0 ? formatNumber(it.unitPrice) : '-'}
                  </td>
                  <td className="py-1 px-1.5 text-right font-bold">
                    {formatNumber(it.amount)}
                  </td>
                </tr>
              ))}
              {Array.from({ length: emptyRowsCount }).map((_, idx) => (
                <tr key={`empty-${idx}`} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td className="py-1 px-1.5" style={{ borderRight: '1px solid #e5e7eb' }}>
                    &nbsp;
                  </td>
                  <td style={{ borderRight: '1px solid #e5e7eb' }} />
                  <td style={{ borderRight: '1px solid #e5e7eb' }} />
                  <td style={{ borderRight: '1px solid #e5e7eb' }} />
                  <td style={{ borderRight: '1px solid #e5e7eb' }} />
                  <td style={{ borderRight: '1px solid #e5e7eb' }} />
                  <td style={{ borderRight: '1px solid #e5e7eb' }} />
                  <td />
                </tr>
              ))}
              <tr style={{ backgroundColor: '#f9fafb', borderTop: `1px solid ${borderColor}` }}>
                <td
                  colSpan={5}
                  className="py-1 px-1.5 font-bold text-center"
                  style={{ borderRight: '1px solid #e5e7eb' }}
                >
                  합 계 (면세)
                </td>
                <td
                  className="py-1 px-1.5 text-right font-bold"
                  style={{ borderRight: '1px solid #e5e7eb' }}
                >
                  {stmt.totalWeightKg}kg
                </td>
                <td className="py-1 px-1.5 text-right text-gray-400" style={{ borderRight: '1px solid #e5e7eb' }}>
                  세액 0
                </td>
                <td className="py-1 px-1.5 text-right font-extrabold" style={{ color: borderColor }}>
                  {formatNumber(stmt.totalAmount)}원
                </td>
              </tr>
            </tbody>
          </table>

          {/* 누계 정산 4칸 (전잔액 · 당일 합계 · 입금액 · 현잔액) */}
          <table
            className="w-full border-collapse text-[9.5px] tabular-nums mt-1.5"
            style={{ border: `1px solid ${borderColor}` }}
          >
            <tbody>
              <tr>
                <th
                  className="py-1 px-1.5 font-bold text-center w-[12%]"
                  style={{ backgroundColor: softBg, color: borderColor, borderRight: '1px solid #e5e7eb' }}
                >
                  전잔액
                </th>
                <td
                  className="py-1 px-2 text-right font-bold text-gray-800 w-[13%]"
                  style={{ borderRight: `1px solid ${borderColor}` }}
                >
                  {formatNumber(prevBal)}원
                </td>
                <th
                  className="py-1 px-1.5 font-bold text-center w-[12%]"
                  style={{ backgroundColor: softBg, color: borderColor, borderRight: '1px solid #e5e7eb' }}
                >
                  당일합계
                </th>
                <td
                  className="py-1 px-2 text-right font-bold text-gray-900 w-[13%]"
                  style={{ borderRight: `1px solid ${borderColor}` }}
                >
                  {formatNumber(stmt.totalAmount)}원
                </td>
                <th
                  className="py-1 px-1.5 font-bold text-center w-[12%]"
                  style={{ backgroundColor: softBg, color: borderColor, borderRight: '1px solid #e5e7eb' }}
                >
                  입금액
                </th>
                <td
                  className="py-1 px-2 text-right font-bold text-blue-700 w-[13%]"
                  style={{ borderRight: `1px solid ${borderColor}` }}
                >
                  {formatNumber(paidAmt)}원
                </td>
                <th
                  className="py-1 px-1.5 font-bold text-center w-[12%]"
                  style={{ backgroundColor: softBg, color: borderColor, borderRight: '1px solid #e5e7eb' }}
                >
                  현잔액
                </th>
                <td
                  className="py-1 px-2 text-right font-extrabold w-[13%]"
                  style={{ color: borderColor }}
                >
                  {formatNumber(currBal)}원
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 하단 입금계좌 + 비고 + 인수 확인란 */}
        <div className="mt-1.5 pt-1 space-y-0.5 text-[9px] text-gray-500">
          {(stmt.supplier.bankAccount || supplier.bankAccount) && (
            <div className="text-[9.5px] font-bold text-gray-800 tabular-nums">
              입금계좌: {stmt.supplier.bankAccount || supplier.bankAccount}
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="truncate">
              {stmt.memo ? (
                <span className="text-gray-700 font-medium">비고: {stmt.memo}</span>
              ) : (
                <span>축산물 위생관리법·이력법·원산지표시법 거래 증빙 (보관의무 6개월~1년 이상)</span>
              )}
            </div>
            <div className="whitespace-nowrap shrink-0 text-gray-700 font-semibold">
              인수자 확인: _______________ (서명)
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* ==================== 1. 상단 요약 + 사업자 정보 바 ==================== */}
      <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-base font-bold text-gray-900 tracking-tight">
              거래명세서 발행
            </h2>
            <span className="text-xs font-medium text-gray-500">
              공급자 <strong className="text-gray-800">{supplier.companyName}</strong> → 공급받는자{' '}
              <strong className="text-gray-800">{buyer.companyName}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="bg-gray-50 hover:bg-gray-100 text-gray-800 border border-gray-200 text-xs font-semibold px-3 py-1.5 rounded-lg outline-none cursor-pointer"
            >
              <option value="all">전체 누적 ({statements.length}건)</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {m.split('-')[0]}년 {Number(m.split('-')[1])}월
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setEditSupplier(supplier);
                setEditBuyer(buyer);
                setIsPartyConfigOpen((prev) => !prev);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                isPartyConfigOpen
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
              }`}
            >
              {isPartyConfigOpen ? '사업자 설정 닫기' : '사업자 정보 설정'}
            </button>
          </div>
        </div>

        {/* 사업자 정보 편집 영역 */}
        {isPartyConfigOpen && (
          <form
            onSubmit={handleSaveParties}
            className="p-5 bg-gray-50/70 border-b border-gray-200 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* 공급자 */}
              <div className="p-4 bg-white rounded-xl border border-rose-200/80 space-y-2.5">
                <div className="text-xs font-bold text-rose-800">공급자 (지점)</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={editSupplier.companyName}
                    onChange={(e) =>
                      setEditSupplier({ ...editSupplier, companyName: e.target.value })
                    }
                    placeholder="상호(법인명)"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs font-semibold"
                  />
                  <input
                    type="text"
                    value={editSupplier.bizNumber}
                    onChange={(e) =>
                      setEditSupplier({ ...editSupplier, bizNumber: e.target.value })
                    }
                    placeholder="사업자등록번호"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs font-semibold tabular-nums"
                  />
                  <input
                    type="text"
                    value={editSupplier.ceoName}
                    onChange={(e) =>
                      setEditSupplier({ ...editSupplier, ceoName: e.target.value })
                    }
                    placeholder="대표자"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                  />
                  <input
                    type="text"
                    value={editSupplier.phone || ''}
                    onChange={(e) =>
                      setEditSupplier({ ...editSupplier, phone: e.target.value })
                    }
                    placeholder="연락처 (선택)"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                  />
                </div>
                <input
                  type="text"
                  value={editSupplier.address}
                  onChange={(e) =>
                    setEditSupplier({ ...editSupplier, address: e.target.value })
                  }
                  placeholder="사업장 주소"
                  className="w-full h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={editSupplier.bizType}
                    onChange={(e) =>
                      setEditSupplier({ ...editSupplier, bizType: e.target.value })
                    }
                    placeholder="업태"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                  />
                  <input
                    type="text"
                    value={editSupplier.bizItem}
                    onChange={(e) =>
                      setEditSupplier({ ...editSupplier, bizItem: e.target.value })
                    }
                    placeholder="종목"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="email"
                    value={editSupplier.email || ''}
                    onChange={(e) =>
                      setEditSupplier({ ...editSupplier, email: e.target.value })
                    }
                    placeholder="이메일 주소 (선택)"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                  />
                  <input
                    type="text"
                    value={editSupplier.licenseNo || ''}
                    onChange={(e) =>
                      setEditSupplier({ ...editSupplier, licenseNo: e.target.value })
                    }
                    placeholder="식육판매업 영업신고번호 (선택)"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                  />
                </div>
                <input
                  type="text"
                  value={editSupplier.bankAccount || ''}
                  onChange={(e) =>
                    setEditSupplier({ ...editSupplier, bankAccount: e.target.value })
                  }
                  placeholder="입금계좌 (예: 기업은행 000-000000-00-000 옛날정육점)"
                  className="w-full h-8 px-2.5 border border-gray-200 rounded-lg text-xs font-semibold tabular-nums"
                />
              </div>

              {/* 공급받는자 */}
              <div className="p-4 bg-white rounded-xl border border-blue-200/80 space-y-2.5">
                <div className="text-xs font-bold text-blue-800">공급받는자 (곰탕가게)</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={editBuyer.companyName}
                    onChange={(e) =>
                      setEditBuyer({ ...editBuyer, companyName: e.target.value })
                    }
                    placeholder="상호(법인명)"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs font-semibold"
                  />
                  <input
                    type="text"
                    value={editBuyer.bizNumber}
                    onChange={(e) =>
                      setEditBuyer({ ...editBuyer, bizNumber: e.target.value })
                    }
                    placeholder="사업자등록번호"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs font-semibold tabular-nums"
                  />
                  <input
                    type="text"
                    value={editBuyer.ceoName}
                    onChange={(e) =>
                      setEditBuyer({ ...editBuyer, ceoName: e.target.value })
                    }
                    placeholder="대표자"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                  />
                  <input
                    type="text"
                    value={editBuyer.phone || ''}
                    onChange={(e) =>
                      setEditBuyer({ ...editBuyer, phone: e.target.value })
                    }
                    placeholder="연락처 (선택)"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                  />
                </div>
                <input
                  type="text"
                  value={editBuyer.address}
                  onChange={(e) =>
                    setEditBuyer({ ...editBuyer, address: e.target.value })
                  }
                  placeholder="사업장 주소"
                  className="w-full h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={editBuyer.bizType}
                    onChange={(e) =>
                      setEditBuyer({ ...editBuyer, bizType: e.target.value })
                    }
                    placeholder="업태"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                  />
                  <input
                    type="text"
                    value={editBuyer.bizItem}
                    onChange={(e) =>
                      setEditBuyer({ ...editBuyer, bizItem: e.target.value })
                    }
                    placeholder="종목"
                    className="h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                  />
                </div>
                <input
                  type="email"
                  value={editBuyer.email || ''}
                  onChange={(e) =>
                    setEditBuyer({ ...editBuyer, email: e.target.value })
                  }
                  placeholder="이메일 주소 (예: jj00338@naver.com)"
                  className="w-full h-8 px-2.5 border border-gray-200 rounded-lg text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsPartyConfigOpen(false)}
                className="h-8 px-3 rounded-lg text-xs font-semibold text-gray-600 border border-gray-200 bg-white"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-8 px-4 rounded-lg text-xs font-semibold bg-gray-900 text-white"
              >
                사업자 정보 저장
              </button>
            </div>
          </form>
        )}

        {/* 상단 핵심 4칸 (파스텔 틴트 · 누계 잔액 한눈에 확인) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-gray-100">
          <div className="px-4 sm:px-5 py-3.5 bg-amber-50/50">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-bold text-amber-800">발행 건수</span>
              <span className="text-[11px] font-semibold text-amber-700/80 tabular-nums">
                {summary.totalWeightKg}kg
              </span>
            </div>
            <div className="mt-1 text-xl sm:text-2xl font-extrabold text-amber-950 tabular-nums">
              {summary.count}
              <span className="text-xs font-semibold text-amber-700/80 ml-0.5">건</span>
            </div>
          </div>

          <div className="px-4 sm:px-5 py-3.5 bg-sky-50/45">
            <div className="text-xs font-bold text-sky-800">총 거래 금액</div>
            <div className="mt-1 text-xl sm:text-2xl font-extrabold text-sky-950 tabular-nums">
              {formatNumber(summary.totalAmount)}
              <span className="text-xs font-semibold text-sky-700/80 ml-0.5">원</span>
            </div>
          </div>

          <div className="px-4 sm:px-5 py-3.5 bg-emerald-50/50">
            <div className="text-xs font-bold text-emerald-800">총 입금액</div>
            <div className="mt-1 text-xl sm:text-2xl font-extrabold text-emerald-700 tabular-nums">
              {formatNumber(summary.totalPaid)}
              <span className="text-xs font-semibold text-emerald-600/80 ml-0.5">원</span>
            </div>
          </div>

          <div className="px-4 sm:px-5 py-3.5 bg-rose-50/50">
            <div className="text-xs font-bold text-rose-800">현재 잔액 (현잔액)</div>
            <div className="mt-1 text-xl sm:text-2xl font-extrabold text-rose-700 tabular-nums">
              {formatNumber(summary.currentBalance)}
              <span className="text-xs font-semibold text-rose-500 ml-0.5">원</span>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== 2. 거래명세서 작성 카드 ==================== */}
      <section className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-gray-100 flex-wrap">
          <div className="flex items-center gap-2.5">
            <h3 className="text-sm sm:text-base font-bold text-gray-900">
              {editingId ? '거래명세서 수정' : '새 거래명세서 작성'}
            </h3>
            <span className="text-xs text-gray-400">
              A4 반반 절취 양식 (공급자용 / 공급받는자용)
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

        <form onSubmit={(e) => handleSaveStatement(e, false)} className="pt-4 space-y-4">
          {/* 거래일자 + 빠른 품목 추가 */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="w-full sm:w-44">
              <label className="block text-xs font-medium text-gray-500 mb-1.5">
                거래일자
              </label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full h-9 px-3 bg-white border border-gray-200 rounded-lg text-sm font-semibold text-gray-900 focus:border-gray-900 outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {QUICK_ITEM_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => addPresetRow(preset)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${preset.tone}`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* 최근 사용한 이력번호 원클릭 선택 */}
          {recentTraceNumbers.length > 0 && (
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-200/80 space-y-1.5">
              <div className="text-[11px] font-semibold text-gray-500">
                최근 이력번호 (입력 칸을 누른 뒤 클릭하면 바로 채워집니다)
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {recentTraceNumbers.map((trace) => (
                  <button
                    key={trace}
                    type="button"
                    onClick={() => {
                      const targetId =
                        activeTraceRowId ||
                        rows.find((r) => !r.itemName.includes('사골') && !r.traceNo)?.id ||
                        rows[0]?.id;
                      if (targetId) updateRow(targetId, 'traceNo', trace);
                    }}
                    className="px-2 py-1 rounded-md text-xs font-mono font-semibold bg-white text-gray-700 border border-gray-200 hover:border-gray-900 transition-colors"
                  >
                    {trace}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 품목 입력 리스트 */}
          <div className="space-y-2.5">
            {rows.map((row, idx) => (
              <div
                key={row.id}
                className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/40 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-500">품목 {idx + 1}</span>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeRow(row.id)}
                      className="text-xs font-semibold text-rose-600 hover:text-rose-700"
                    >
                      행 삭제
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                  <div className="col-span-2 sm:col-span-3">
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">
                      품명 (부위)
                    </label>
                    <input
                      type="text"
                      value={row.itemName}
                      onChange={(e) => updateRow(row.id, 'itemName', e.target.value)}
                      placeholder="예: 한우 사골, 한우 고기"
                      className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-xs sm:text-sm font-semibold text-gray-900 outline-none focus:border-gray-900"
                    />
                  </div>

                  <div className="col-span-1 sm:col-span-2">
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">
                      원산지·축종
                    </label>
                    <input
                      type="text"
                      value={row.origin}
                      onChange={(e) => updateRow(row.id, 'origin', e.target.value)}
                      placeholder="국내산(한우)"
                      className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-xs font-medium text-gray-800 outline-none focus:border-gray-900"
                    />
                  </div>

                  <div className="col-span-1 sm:col-span-2">
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">
                      등급
                    </label>
                    <select
                      value={row.grade}
                      onChange={(e) => updateRow(row.id, 'grade', e.target.value)}
                      className="w-full h-9 px-2 bg-white border border-gray-200 rounded-lg text-xs font-semibold text-gray-800 outline-none focus:border-gray-900"
                    >
                      {GRADE_OPTIONS.map((g) => (
                        <option key={g} value={g}>
                          {g === '-' ? '해당없음 (-)' : `${g}등급`}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-1 sm:col-span-2">
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">
                      보관
                    </label>
                    <div className="grid grid-cols-2 gap-1">
                      {(['냉장', '냉동'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => updateRow(row.id, 'storage', st)}
                          className={`h-9 rounded-lg text-xs font-semibold border transition-colors ${
                            row.storage === st
                              ? 'bg-gray-900 text-white border-gray-900'
                              : 'bg-white text-gray-600 border-gray-200'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="col-span-1 sm:col-span-3">
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">
                      이력번호 (12자리)
                    </label>
                    <input
                      type="text"
                      value={row.traceNo}
                      onFocus={() => setActiveTraceRowId(row.id)}
                      onChange={(e) => updateRow(row.id, 'traceNo', e.target.value)}
                      placeholder="고기는 필수 / 사골 선택"
                      className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-xs font-mono font-semibold text-gray-900 outline-none focus:border-gray-900"
                    />
                  </div>

                  <div className="col-span-1 sm:col-span-3">
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">
                      중량 (kg)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={row.weightKg}
                      onChange={(e) => updateRow(row.id, 'weightKg', e.target.value)}
                      placeholder="0"
                      className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 outline-none focus:border-gray-900"
                    />
                  </div>

                  <div className="col-span-1 sm:col-span-4">
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">
                      kg당 단가 (자동 계산)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={row.unitPrice}
                      onChange={(e) => updateRow(row.id, 'unitPrice', e.target.value)}
                      placeholder="0"
                      className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-semibold text-right tabular-nums text-gray-700 outline-none focus:border-gray-900"
                    />
                  </div>

                  <div className="col-span-2 sm:col-span-5">
                    <label className="block text-[11px] font-semibold text-emerald-800 mb-1">
                      공급가액 (원 · 면세)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={row.amount}
                      onChange={(e) => updateRow(row.id, 'amount', e.target.value)}
                      placeholder="금액 입력"
                      className="w-full h-9 px-2.5 bg-white border border-emerald-200 rounded-lg text-sm font-extrabold text-right tabular-nums text-emerald-800 outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* 잔액 정산 4칸 (전잔액 · 당일 합계 · 입금액 · 현잔액) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3.5 rounded-xl bg-gray-50 border border-gray-200">
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                전잔액 {!priorBalanceInfo.hasPrior && '(초기 이월 입력)'}
              </label>
              {priorBalanceInfo.hasPrior ? (
                <div className="h-9 px-2.5 rounded-lg bg-white border border-gray-200 flex items-center justify-end text-sm font-bold text-gray-800 tabular-nums">
                  {formatNumber(draftTotals.prevBalance)}원
                </div>
              ) : (
                <input
                  type="text"
                  inputMode="numeric"
                  value={manualPrevBalanceInput}
                  onChange={(e) => setManualPrevBalanceInput(formatAmountInput(e.target.value))}
                  placeholder="0"
                  className="w-full h-9 px-2.5 bg-white border border-gray-200 rounded-lg text-sm font-bold text-right tabular-nums text-gray-900 outline-none focus:border-gray-900"
                />
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">
                당일 합계 ({draftTotals.totalWeightKg}kg)
              </label>
              <div className="h-9 px-2.5 rounded-lg bg-white border border-gray-200 flex items-center justify-end text-sm font-bold text-gray-900 tabular-nums">
                {formatNumber(draftTotals.totalAmount)}원
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-emerald-800 mb-1">
                입금액 (원 · 선택)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={paidAmountInput}
                onChange={(e) => setPaidAmountInput(formatAmountInput(e.target.value))}
                placeholder="0"
                className="w-full h-9 px-2.5 bg-white border border-emerald-300 rounded-lg text-sm font-extrabold text-right tabular-nums text-emerald-700 outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-rose-700 mb-1">
                현잔액 (자동 누계)
              </label>
              <div className="h-9 px-2.5 rounded-lg bg-rose-50/70 border border-rose-200 flex items-center justify-end text-sm font-extrabold text-rose-700 tabular-nums">
                {formatNumber(draftTotals.currentBalance)}원
              </div>
            </div>
          </div>

          {/* 비고 + 저장/바로인쇄 */}
          <div className="space-y-3">
            <input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="비고 (선택 — 도축장명, 납품 메모 등)"
              className="w-full h-9 px-3 bg-white border border-gray-200 rounded-lg text-xs sm:text-sm outline-none focus:border-gray-900"
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="text-xs sm:text-sm text-gray-500 tabular-nums">
                전잔액 {formatNumber(draftTotals.prevBalance)}원 + 당일{' '}
                <strong className="text-gray-900">{formatNumber(draftTotals.totalAmount)}원</strong>{' '}
                − 입금{' '}
                <strong className="text-emerald-700">{formatNumber(draftTotals.paidAmount)}원</strong>{' '}
                = 현잔액{' '}
                <strong className="text-rose-700">{formatNumber(draftTotals.currentBalance)}원</strong>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 px-4 bg-white hover:bg-gray-50 border border-gray-300 text-gray-800 font-semibold rounded-xl text-xs sm:text-sm whitespace-nowrap"
                >
                  {saving ? '저장 중...' : editingId ? '수정 저장' : '저장만 하기'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={(e) => handleSaveStatement(e, true)}
                  className="h-10 px-5 bg-gray-900 hover:bg-black disabled:bg-gray-300 text-white font-semibold rounded-xl text-xs sm:text-sm whitespace-nowrap"
                >
                  저장 후 A4 인쇄 보기
                </button>
              </div>
            </div>
          </div>
        </form>
      </section>

      {/* ==================== 3. 발행 이력 (5건 페이지네이션) ==================== */}
      <section className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm sm:text-base font-bold text-gray-900">발행 이력</h3>
            <span className="text-xs text-gray-400 tabular-nums">
              {filteredStatements.length}건
            </span>
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="품명, 이력번호, 날짜 검색"
            className="w-full sm:w-60 h-8 px-3 bg-gray-50 border border-gray-200 rounded-lg text-xs outline-none focus:bg-white focus:border-gray-900"
          />
        </div>

        {initialLoading ? (
          <div className="py-10 text-center text-xs text-gray-400">불러오는 중...</div>
        ) : filteredStatements.length === 0 ? (
          <div className="py-10 text-center text-xs text-gray-400 border border-dashed border-gray-200 rounded-xl">
            발행된 거래명세서가 없습니다.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="divide-y divide-gray-100 border-t border-b border-gray-200">
              {paginatedStatements.map((stmt) => (
                <div key={stmt.id} className="py-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2.5 flex-wrap tabular-nums">
                      <span className="text-xs sm:text-sm font-bold text-gray-900">
                        {stmt.date}
                      </span>
                      <span className="text-[11px] font-mono text-gray-400">
                        {stmt.statementNo}
                      </span>
                      {stmt.totalAmount > 0 && (
                        <span className="text-xs font-bold text-gray-900">
                          당일 {formatNumber(stmt.totalAmount)}원
                        </span>
                      )}
                      {(stmt.paidAmount || 0) > 0 && (
                        <span className="text-xs font-bold text-emerald-700">
                          입금 {formatNumber(stmt.paidAmount || 0)}원
                        </span>
                      )}
                      <span className="text-xs font-extrabold text-rose-700">
                        현잔액 {formatNumber(stmt.currentBalance || 0)}원
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-xs shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewStatement(stmt)}
                        className="px-2.5 py-1 rounded-md font-semibold bg-gray-900 text-white hover:bg-black"
                      >
                        A4 인쇄
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditStatement(stmt)}
                        className="font-semibold text-gray-600 hover:text-gray-900"
                      >
                        수정
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteStatement(stmt.id)}
                        className="font-semibold text-rose-600 hover:text-rose-700"
                      >
                        삭제
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap text-xs text-gray-600 tabular-nums">
                    {stmt.items.map((it) => (
                      <span
                        key={it.id}
                        className={`px-2 py-0.5 rounded border text-[11px] ${
                          it.itemName.includes('사골') || it.itemName.includes('뼈')
                            ? 'bg-amber-50/70 text-amber-900 border-amber-200/80'
                            : 'bg-rose-50/70 text-rose-900 border-rose-200/80'
                        }`}
                      >
                        {it.itemName} {it.weightKg}kg ({formatNumber(it.amount)}원)
                        {it.traceNo && (
                          <span className="font-mono text-[10px] opacity-80 ml-1">
                            · {it.traceNo}
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-gray-400 tabular-nums">
                  {safePage} / {totalPages} 페이지
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 h-8 rounded-lg text-xs font-semibold border border-gray-200 disabled:opacity-35"
                  >
                    이전
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="px-2.5 h-8 rounded-lg text-xs font-semibold border border-gray-200 disabled:opacity-35"
                  >
                    다음
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ==================== 4. A4 반반 절취 인쇄 미리보기 모달 ==================== */}
      {previewStatement && (
        <div className="hq-statement-print-modal fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3 sm:p-6 overflow-y-auto print:static print:bg-white print:p-0 print:block">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[820px] max-h-[92vh] flex flex-col overflow-hidden print:shadow-none print:rounded-none print:max-w-none print:max-h-none print:overflow-visible">
            {/* 모달 상단 버튼 바 (인쇄 시 숨김) */}
            <div className="px-5 py-3.5 border-b border-gray-200 flex items-center justify-between gap-2 bg-gray-50 print:hidden">
              <div className="text-sm font-bold text-gray-900">
                A4 거래명세서 미리보기 ({previewStatement.date} · {previewStatement.statementNo})
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-gray-900 hover:bg-black text-white text-xs font-bold rounded-lg"
                >
                  A4 인쇄 / PDF 저장
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewStatement(null)}
                  className="px-3 py-2 bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 text-xs font-semibold rounded-lg"
                >
                  닫기
                </button>
              </div>
            </div>

            {/* 실제 A4 1장 출력 영역 (위: 공급자용 / 가운데 점선 / 아래: 공급받는자용) */}
            <div className="p-4 sm:p-6 overflow-y-auto bg-gray-100 print:bg-white print:p-0 print:overflow-visible">
              <div className="hq-statement-print-sheet bg-white mx-auto shadow-md p-5 flex flex-col justify-between print:shadow-none print:p-0">
                {/* 상단 절반: 공급자 보관용 */}
                <div className="hq-statement-half">
                  {renderHalfStatement(previewStatement, 'supplier')}
                </div>

                {/* 정가운데 반 절취선 */}
                <div className="my-3.5 print:my-2 flex items-center gap-2 select-none">
                  <div className="flex-1 border-t border-dashed border-gray-400" />
                  <span className="text-[10px] font-semibold text-gray-400 tracking-[0.3em] whitespace-nowrap">
                    절 취 선
                  </span>
                  <div className="flex-1 border-t border-dashed border-gray-400" />
                </div>

                {/* 하단 절반: 공급받는자 보관용 */}
                <div className="hq-statement-half">
                  {renderHalfStatement(previewStatement, 'buyer')}
                </div>
              </div>
            </div>
          </div>

          <style>{`
            @media print {
              @page {
                size: A4 portrait;
                margin: 8mm;
              }
              html,
              body {
                width: 100% !important;
                height: 277mm !important;
                max-height: 277mm !important;
                overflow: hidden !important;
                margin: 0 !important;
                padding: 0 !important;
                background: #ffffff !important;
              }
              body * {
                visibility: hidden !important;
              }
              .hq-statement-print-sheet,
              .hq-statement-print-sheet * {
                visibility: visible !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .hq-statement-print-modal {
                position: static !important;
                inset: auto !important;
                overflow: visible !important;
                padding: 0 !important;
                margin: 0 !important;
                background: #ffffff !important;
              }
              .hq-statement-print-sheet {
                position: absolute !important;
                left: 0 !important;
                top: 0 !important;
                width: 100% !important;
                height: 275mm !important;
                max-height: 275mm !important;
                overflow: hidden !important;
                background: #ffffff !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
                box-sizing: border-box !important;
                padding: 0 !important;
                margin: 0 !important;
                break-inside: avoid !important;
                page-break-after: avoid !important;
              }
              .hq-statement-half {
                flex: 1 1 0% !important;
                display: flex !important;
                min-height: 0 !important;
              }
              .hq-statement-half > div {
                width: 100% !important;
                height: 100% !important;
                box-sizing: border-box !important;
              }
            }
          `}</style>
        </div>
      )}
    </div>
  );
}
