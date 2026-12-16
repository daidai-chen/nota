import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  BudgetCycle,
  BudgetPeriod,
  BudgetRule,
  Category,
  DebtDirection,
  DebtItem,
  DebtMode,
  DebtRecord,
  LedgerBackupData,
  SavingsGoal,
  SavingsRecord,
  Transaction,
  TransactionType,
} from './types/ledger';
import { findDefaultDebtSyncCategory } from './core/debts';
import {
  formatCycleRangeName,
  getTodayDateString,
  roundMoney,
} from './core/budget';
import {
  hasValidCustomCycleDates,
  sortCyclesChronologically,
} from './core/budgetRules';
import {
  createDefaultStatsViewState,
  loadStatsViewState,
  normalizeDimension,
  saveStatsViewState,
  type StatsViewState,
} from './core/statsPeriod';
import {
  hideNoteSuggestion,
  unhideMatchingNotes,
  type HiddenNotesMap,
} from './core/noteSuggestions';
import {
  generateId,
  ledgerStorage,
  reorderCategoriesByType,
} from './services/storage';
import {
  applyResolvedTheme,
  getSystemPrefersDark,
  loadThemeMode,
  resolveTheme,
  saveThemeMode,
  subscribeSystemThemeChange,
  type ThemeMode,
} from './core/theme';
import { FloatingNav, type NavTab } from './components/FloatingNav';
import { QuickAddModal } from './components/QuickAddModal';
import { CategoryManageDrawer } from './components/CategoryManageDrawer';
import { HomePage } from './pages/HomePage';
import { StatsPage } from './pages/StatsPage';
import { BudgetPage } from './pages/BudgetPage';
import { SettingsPage } from './pages/SettingsPage';

function readTabFromHash(): NavTab {
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if (hash === 'stats') return 'stats';
  if (hash === 'budget') return 'budget';
  if (hash === 'settings') return 'settings';
  return 'home';
}

function hasAnyCycleHistory(
  cycles: BudgetCycle[],
  budgets: BudgetRule[],
): boolean {
  return (
    cycles.length > 0 || budgets.some((rule) => hasValidCustomCycleDates(rule))
  );
}

export function App() {
  const [loaded, setLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>(() => readTabFromHash());
  const [today, setToday] = useState<string>(() => getTodayDateString());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    getSystemPrefersDark(),
  );

  const resolvedTheme = resolveTheme(themeMode, systemPrefersDark);

  useEffect(() => {
    applyResolvedTheme(resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => {
    return subscribeSystemThemeChange((prefersDark) => {
      setSystemPrefersDark(prefersDark);
    });
  }, []);

  const handleChangeThemeMode = useCallback((nextMode: ThemeMode) => {
    setThemeMode(nextMode);
    saveThemeMode(nextMode);
  }, []);

  const [cycles, setCycles] = useState<BudgetCycle[]>([]);
  const [activeCycleId, setActiveCycleId] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<BudgetRule[]>([]);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);
  const [debtItems, setDebtItems] = useState<DebtItem[]>([]);
  const [hiddenNotes, setHiddenNotes] = useState<HiddenNotesMap>({});
  const [lastBackupAt, setLastBackupAt] = useState<string | undefined>(
    undefined,
  );
  const [statsViewState, setStatsViewState] = useState<StatsViewState>(() =>
    createDefaultStatsViewState(getTodayDateString(), null),
  );

  // Modals
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [categoryManageOpen, setCategoryManageOpen] = useState(false);
  const [categoryManageType, setCategoryManageType] =
    useState<TransactionType>('expense');

  // Bootstrap from storage adapter
  useEffect(() => {
    let mounted = true;
    Promise.all([
      ledgerStorage.loadState(),
      ledgerStorage.loadHiddenNotes(),
    ]).then(([state, loadedHiddenNotes]) => {
      if (!mounted) return;
      setCycles(state.cycles);
      setActiveCycleId(state.activeCycleId);
      setCategories(state.categories);
      setTransactions(state.transactions);
      setBudgets(state.budgets);
      setSavingsGoals(state.savingsGoals);
      setDebtItems(state.debtItems);
      setHiddenNotes(loadedHiddenNotes);
      setLastBackupAt(state.lastBackupAt);
      const hasCycles = hasAnyCycleHistory(state.cycles, state.budgets);
      setStatsViewState(
        loadStatsViewState(getTodayDateString(), state.activeCycleId, hasCycles),
      );
      setLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Sync Hash routing (#/home, #/stats, #/budget, #/settings)
  useEffect(() => {
    if (!window.location.hash) {
      window.history.replaceState(null, '', '#/home');
    }
    const onHashChange = () => {
      setActiveTab(readTabFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Keep `today` fresh when app returns to foreground across midnight
  useEffect(() => {
    const refreshToday = () => {
      const nowStr = getTodayDateString();
      setToday((prev) => (prev === nowStr ? prev : nowStr));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshToday();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(refreshToday, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, []);

  const handleTabChange = useCallback((tab: NavTab) => {
    setActiveTab(tab);
    const nextHash = `#/${tab}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const handleOpenQuickAdd = useCallback(() => {
    setEditingTx(null);
    setQuickAddOpen(true);
  }, []);

  const activeCycle = useMemo(
    () => cycles.find((c) => c.id === activeCycleId) ?? null,
    [cycles, activeCycleId],
  );

  // Transaction CRUD
  const handleSaveTransaction = useCallback(
    (payload: {
      id?: string;
      type: TransactionType;
      amount: number;
      categoryId: string;
      note: string;
      date: string;
    }) => {
      setTransactions((prev) => {
        let next: Transaction[];
        if (payload.id) {
          next = prev.map((tx) =>
            tx.id === payload.id
              ? {
                  ...tx,
                  type: payload.type,
                  amount: payload.amount,
                  categoryId: payload.categoryId,
                  note: payload.note,
                  date: payload.date,
                }
              : tx,
          );
        } else {
          const created: Transaction = {
            id: generateId('tx'),
            type: payload.type,
            amount: payload.amount,
            categoryId: payload.categoryId,
            note: payload.note,
            date: payload.date,
            createdAt: Date.now(),
          };
          next = [created, ...prev];
        }
        void ledgerStorage.saveTransactions(next);
        return next;
      });

      if (payload.note.trim()) {
        setHiddenNotes((prev) => {
          const next = unhideMatchingNotes(
            prev,
            payload.type,
            payload.categoryId,
            payload.note,
          );
          if (next !== prev) {
            void ledgerStorage.saveHiddenNotes(next);
          }
          return next;
        });
      }
    },
    [],
  );

  const handleHideNoteSuggestion = useCallback(
    (type: TransactionType, categoryId: string, note: string) => {
      setHiddenNotes((prev) => {
        const next = hideNoteSuggestion(prev, type, categoryId, note);
        if (next !== prev) {
          void ledgerStorage.saveHiddenNotes(next);
        }
        return next;
      });
    },
    [],
  );

  const handleEditTransaction = useCallback((tx: Transaction) => {
    setEditingTx(tx);
    setQuickAddOpen(true);
  }, []);

  const handleDeleteTransaction = useCallback((id: string) => {
    setTransactions((prev) => {
      const next = prev.filter((tx) => tx.id !== id);
      void ledgerStorage.saveTransactions(next);
      return next;
    });
  }, []);

  const handleDuplicateTransaction = useCallback(
    (tx: Transaction) => {
      handleSaveTransaction({
        type: tx.type,
        amount: tx.amount,
        categoryId: tx.categoryId,
        note: tx.note,
        date: getTodayDateString(),
      });
    },
    [handleSaveTransaction],
  );

  // BudgetRule CRUD
  const handleSaveBudgetRule = useCallback(
    (payload: {
      id?: string;
      categoryId: string | null;
      period: BudgetPeriod;
      amount: number;
      startDay: number;
      rollover: boolean;
      customStartDate?: string;
      customEndDate?: string;
    }) => {
      const customDates =
        payload.period === 'cycle' &&
        payload.customStartDate &&
        payload.customEndDate
          ? {
              customStartDate: payload.customStartDate,
              customEndDate: payload.customEndDate,
            }
          : {};

      const now = Date.now();
      const nextIncomeBaseline =
        payload.categoryId === null ? { incomeBaselineAt: now } : {};

      setBudgets((prev) => {
        let next: BudgetRule[];
        if (payload.id) {
          next = prev.map((r) => {
            if (r.id !== payload.id) return r;
            const updated: BudgetRule = {
              id: r.id,
              categoryId: payload.categoryId,
              period: payload.period,
              amount: payload.amount,
              startDay: payload.startDay,
              rollover: payload.rollover,
              ...customDates,
              ...nextIncomeBaseline,
              createdAt: r.createdAt,
            };
            return updated;
          });
        } else {
          const created: BudgetRule = {
            id: generateId('budget'),
            categoryId: payload.categoryId,
            period: payload.period,
            amount: payload.amount,
            startDay: payload.startDay,
            rollover: payload.rollover,
            ...customDates,
            ...nextIncomeBaseline,
            createdAt: now,
          };
          next = [...prev, created];
        }
        void ledgerStorage.saveBudgets(next);
        return next;
      });
    },
    [],
  );

  const handleDeleteBudgetRule = useCallback((id: string) => {
    setBudgets((prev) => {
      const next = prev.filter((r) => r.id !== id);
      void ledgerStorage.saveBudgets(next);
      return next;
    });
  }, []);

  const handleAllocateIncome = useCallback(
    (payload: {
      totalRuleId: string;
      budgetAdd: number;
      savingsAdds: Record<string, number>;
      nextBaselineAt: number;
      date: string;
    }) => {
      const safeBudgetAdd = roundMoney(Math.max(0, payload.budgetAdd));
      const now = Date.now();

      setBudgets((prev) => {
        const next = prev.map((r) => {
          if (r.id !== payload.totalRuleId) return r;
          return {
            ...r,
            ...(safeBudgetAdd > 0
              ? { amount: roundMoney(r.amount + safeBudgetAdd) }
              : {}),
            incomeBaselineAt: payload.nextBaselineAt,
          };
        });
        void ledgerStorage.saveBudgets(next);
        return next;
      });

      const savingsEntries = Object.entries(payload.savingsAdds)
        .map(([goalId, amt]) => [goalId, roundMoney(amt)] as const)
        .filter(([, amt]) => amt > 0);

      if (savingsEntries.length > 0) {
        const addByGoalId = new Map(savingsEntries);
        setSavingsGoals((prev) => {
          const next = prev.map((g) => {
            const addAmt = addByGoalId.get(g.id);
            if (!addAmt) return g;
            const record: SavingsRecord = {
              id: generateId('sr'),
              type: 'deposit',
              amount: addAmt,
              date: payload.date,
              note: '收入分配',
              createdAt: now,
            };
            return { ...g, records: [record, ...g.records] };
          });
          void ledgerStorage.saveSavingsGoals(next);
          return next;
        });
      }
    },
    [],
  );

  const handleDismissPendingIncome = useCallback(
    (totalRuleId: string, nextBaselineAt: number) => {
      setBudgets((prev) => {
        const next = prev.map((r) =>
          r.id === totalRuleId
            ? { ...r, incomeBaselineAt: nextBaselineAt }
            : r,
        );
        void ledgerStorage.saveBudgets(next);
        return next;
      });
    },
    [],
  );

  // SavingsGoal CRUD
  const handleSaveSavingsGoal = useCallback(
    (payload: {
      id?: string;
      name: string;
      emoji: string;
      targetAmount: number;
      deadline?: string;
    }) => {
      setSavingsGoals((prev) => {
        let next: SavingsGoal[];
        if (payload.id) {
          next = prev.map((g) =>
            g.id === payload.id
              ? {
                  ...g,
                  name: payload.name,
                  emoji: payload.emoji,
                  targetAmount: payload.targetAmount,
                  deadline: payload.deadline,
                }
              : g,
          );
        } else {
          const created: SavingsGoal = {
            id: generateId('sg'),
            name: payload.name,
            emoji: payload.emoji,
            targetAmount: payload.targetAmount,
            ...(payload.deadline ? { deadline: payload.deadline } : {}),
            records: [],
            createdAt: Date.now(),
          };
          next = [created, ...prev];
        }
        void ledgerStorage.saveSavingsGoals(next);
        return next;
      });
    },
    [],
  );

  const handleDeleteSavingsGoal = useCallback((goalId: string) => {
    setSavingsGoals((prev) => {
      const next = prev.filter((g) => g.id !== goalId);
      void ledgerStorage.saveSavingsGoals(next);
      return next;
    });
  }, []);

  const handleAddSavingsRecord = useCallback(
    (
      goalId: string,
      payload: {
        type: 'deposit' | 'withdraw';
        amount: number;
        date: string;
        note?: string;
      },
    ) => {
      const record: SavingsRecord = {
        id: generateId('sr'),
        type: payload.type,
        amount: payload.amount,
        date: payload.date,
        ...(payload.note ? { note: payload.note } : {}),
        createdAt: Date.now(),
      };
      setSavingsGoals((prev) => {
        const next = prev.map((g) =>
          g.id === goalId ? { ...g, records: [record, ...g.records] } : g,
        );
        void ledgerStorage.saveSavingsGoals(next);
        return next;
      });
    },
    [],
  );

  const handleDeleteSavingsRecord = useCallback(
    (goalId: string, recordId: string) => {
      setSavingsGoals((prev) => {
        const next = prev.map((g) =>
          g.id === goalId
            ? { ...g, records: g.records.filter((r) => r.id !== recordId) }
            : g,
        );
        void ledgerStorage.saveSavingsGoals(next);
        return next;
      });
    },
    [],
  );

  // DebtItem CRUD
  const handleSaveDebtItem = useCallback(
    (payload: {
      id?: string;
      direction: DebtDirection;
      mode: DebtMode;
      name: string;
      emoji: string;
      totalAmount: number;
      totalInstallments?: number;
      initialPaidInstallments?: number;
      dueDay?: number;
      dueDate?: string;
    }) => {
      setDebtItems((prev) => {
        let next: DebtItem[];
        if (payload.id) {
          next = prev.map((d) =>
            d.id === payload.id
              ? {
                  id: d.id,
                  direction: payload.direction,
                  mode: payload.mode,
                  name: payload.name,
                  emoji: payload.emoji,
                  totalAmount: payload.totalAmount,
                  ...(payload.mode === 'installment'
                    ? {
                        totalInstallments: payload.totalInstallments,
                        initialPaidInstallments:
                          payload.initialPaidInstallments ?? 0,
                        ...(payload.dueDay !== undefined
                          ? { dueDay: payload.dueDay }
                          : {}),
                      }
                    : {
                        ...(payload.dueDate
                          ? { dueDate: payload.dueDate }
                          : {}),
                      }),
                  records: d.records,
                  createdAt: d.createdAt,
                }
              : d,
          );
        } else {
          const created: DebtItem = {
            id: generateId('debt'),
            direction: payload.direction,
            mode: payload.mode,
            name: payload.name,
            emoji: payload.emoji,
            totalAmount: payload.totalAmount,
            ...(payload.mode === 'installment'
              ? {
                  totalInstallments: payload.totalInstallments,
                  initialPaidInstallments: payload.initialPaidInstallments ?? 0,
                  ...(payload.dueDay !== undefined
                    ? { dueDay: payload.dueDay }
                    : {}),
                }
              : {
                  ...(payload.dueDate ? { dueDate: payload.dueDate } : {}),
                }),
            records: [],
            createdAt: Date.now(),
          };
          next = [created, ...prev];
        }
        void ledgerStorage.saveDebtItems(next);
        return next;
      });
    },
    [],
  );

  const handleDeleteDebtItem = useCallback((debtId: string) => {
    setDebtItems((prev) => {
      const next = prev.filter((d) => d.id !== debtId);
      void ledgerStorage.saveDebtItems(next);
      return next;
    });
  }, []);

  const handleSettleDebt = useCallback(
    (
      debtId: string,
      payload: {
        amount: number;
        date: string;
        installmentNumber?: number;
        note?: string;
        syncTransaction: boolean;
        syncCategoryId?: string;
      },
    ) => {
      const targetDebt = debtItems.find((d) => d.id === debtId);
      let linkedTransactionId: string | undefined;

      if (targetDebt && payload.syncTransaction) {
        const txType: TransactionType =
          targetDebt.direction === 'payable' ? 'expense' : 'income';
        const fallbackCat = findDefaultDebtSyncCategory(
          targetDebt.direction,
          categories,
        );
        const categoryId = payload.syncCategoryId || fallbackCat?.id;
        if (categoryId) {
          const txId = generateId('tx');
          linkedTransactionId = txId;
          const autoNoteParts = [
            targetDebt.name,
            payload.installmentNumber
              ? `第${payload.installmentNumber}期`
              : undefined,
            payload.note,
          ].filter(Boolean);
          const createdTx: Transaction = {
            id: txId,
            type: txType,
            amount: payload.amount,
            categoryId,
            note: autoNoteParts.join(' · '),
            date: payload.date,
            createdAt: Date.now(),
          };
          setTransactions((prev) => {
            const next = [createdTx, ...prev];
            void ledgerStorage.saveTransactions(next);
            return next;
          });
        }
      }

      const record: DebtRecord = {
        id: generateId('dr'),
        amount: payload.amount,
        date: payload.date,
        ...(payload.installmentNumber !== undefined
          ? { installmentNumber: payload.installmentNumber }
          : {}),
        ...(payload.note ? { note: payload.note } : {}),
        ...(linkedTransactionId ? { linkedTransactionId } : {}),
        createdAt: Date.now(),
      };

      setDebtItems((prev) => {
        const next = prev.map((d) =>
          d.id === debtId ? { ...d, records: [record, ...d.records] } : d,
        );
        void ledgerStorage.saveDebtItems(next);
        return next;
      });
    },
    [debtItems, categories],
  );

  const handleDeleteDebtRecord = useCallback(
    (debtId: string, recordId: string) => {
      setDebtItems((prev) => {
        const next = prev.map((d) =>
          d.id === debtId
            ? { ...d, records: d.records.filter((r) => r.id !== recordId) }
            : d,
        );
        void ledgerStorage.saveDebtItems(next);
        return next;
      });
    },
    [],
  );

  // Category CRUD
  const handleAddCategory = useCallback(
    (name: string, type: TransactionType, icon: string) => {
      const created: Category = {
        id: generateId('cat'),
        name,
        type,
        icon,
      };
      setCategories((prev) => {
        const next = [...prev, created];
        void ledgerStorage.saveCategories(next);
        return next;
      });
    },
    [],
  );

  const handleUpdateCategory = useCallback(
    (id: string, newName: string, newIcon: string) => {
      setCategories((prev) => {
        const next = prev.map((c) =>
          c.id === id ? { ...c, name: newName, icon: newIcon } : c,
        );
        void ledgerStorage.saveCategories(next);
        return next;
      });
    },
    [],
  );

  const handleReorderCategories = useCallback(
    (type: TransactionType, orderedIds: string[]) => {
      setCategories((prev) => {
        const next = reorderCategoriesByType(prev, type, orderedIds);
        void ledgerStorage.saveCategories(next);
        return next;
      });
    },
    [],
  );

  const handleOpenCategoryManager = useCallback((type: TransactionType) => {
    setCategoryManageType(type);
    setCategoryManageOpen(true);
  }, []);

  const handleDeleteCategory = useCallback((id: string) => {
    setCategories((prev) => {
      const target = prev.find((c) => c.id === id);
      if (!target) return prev;
      const sameTypeCount = prev.filter((c) => c.type === target.type).length;
      if (sameTypeCount <= 1) return prev;
      const next = prev.filter((c) => c.id !== id);
      void ledgerStorage.saveCategories(next);
      return next;
    });
  }, []);

  const handleUpdateStatsViewState = useCallback(
    (updater: StatsViewState | ((prev: StatsViewState) => StatsViewState)) => {
      setStatsViewState((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        saveStatsViewState(next);
        return next;
      });
    },
    [],
  );

  // Living-expense Cycle CRUD (synced with BudgetPage & StatsPage)
  const handleSelectCycle = useCallback(
    (cycleId: string) => {
      setActiveCycleId(cycleId);
      void ledgerStorage.saveActiveCycleId(cycleId);
      handleUpdateStatsViewState((prev) => ({
        ...prev,
        selectedCycleId: cycleId,
      }));
    },
    [handleUpdateStatsViewState],
  );

  const handleCreateCycle = useCallback(
    (payload: { startDate: string; endDate: string }) => {
      const created: BudgetCycle = {
        id: generateId('cycle'),
        name: formatCycleRangeName(payload.startDate, payload.endDate),
        startDate: payload.startDate,
        endDate: payload.endDate,
        initialBudget: 0,
        createdAt: Date.now(),
      };
      setCycles((prev) => {
        const next = [...prev, created];
        void ledgerStorage.saveCycles(next);
        return next;
      });
      setActiveCycleId(created.id);
      void ledgerStorage.saveActiveCycleId(created.id);
      handleUpdateStatsViewState((prev) => ({
        ...prev,
        selectedCycleId: created.id,
      }));
    },
    [handleUpdateStatsViewState],
  );

  const handleDeleteCycle = useCallback(
    (cycleId: string) => {
      const nextCycles = cycles.filter((c) => c.id !== cycleId);
      const orderedRemaining = sortCyclesChronologically(nextCycles);
      const nextActiveId =
        activeCycleId === cycleId
          ? orderedRemaining[orderedRemaining.length - 1]?.id ?? null
          : activeCycleId;

      setCycles(nextCycles);
      setActiveCycleId(nextActiveId);
      void ledgerStorage.saveCycles(nextCycles);
      void ledgerStorage.saveActiveCycleId(nextActiveId);

      const hasCycles = hasAnyCycleHistory(nextCycles, budgets);
      handleUpdateStatsViewState((prev) => ({
        ...prev,
        dimension: normalizeDimension(prev.dimension, hasCycles),
        selectedCycleId:
          prev.selectedCycleId === cycleId
            ? nextActiveId
            : prev.selectedCycleId,
      }));
    },
    [cycles, activeCycleId, budgets, handleUpdateStatsViewState],
  );

  // Backup & Restore
  const handleExportBackup = useCallback(async () => {
    const data = await ledgerStorage.exportBackup();
    setLastBackupAt(data.lastBackupAt);
    return data;
  }, []);

  const handleExportCsv = useCallback(async () => {
    return ledgerStorage.exportTransactionsCsv();
  }, []);

  const handleConfirmImportBackup = useCallback(
    async (data: LedgerBackupData) => {
      const restored = await ledgerStorage.importBackup(data);
      setCycles(restored.cycles);
      setActiveCycleId(restored.activeCycleId);
      setCategories(restored.categories);
      setTransactions(restored.transactions);
      setBudgets(restored.budgets);
      setSavingsGoals(restored.savingsGoals);
      setDebtItems(restored.debtItems);
      setLastBackupAt(restored.lastBackupAt);
      const hasCycles = hasAnyCycleHistory(restored.cycles, restored.budgets);
      setStatsViewState((prev) => {
        const next: StatsViewState = {
          ...prev,
          dimension: normalizeDimension(prev.dimension, hasCycles),
          selectedCycleId: restored.activeCycleId,
        };
        saveStatsViewState(next);
        return next;
      });
    },
    [],
  );

  if (!loaded) {
    return (
      <div className="relative min-h-screen flex items-center justify-center text-[var(--text-secondary)] text-[14px]">
        <span>加载中...</span>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen">
      {activeTab === 'home' && (
        <HomePage
          today={today}
          categories={categories}
          transactions={transactions}
          onEditTransaction={handleEditTransaction}
          onDuplicateTransaction={handleDuplicateTransaction}
          onDeleteTransaction={handleDeleteTransaction}
          onQuickAdd={handleOpenQuickAdd}
        />
      )}

      {activeTab === 'stats' && (
        <StatsPage
          today={today}
          resolvedTheme={resolvedTheme}
          cycles={cycles}
          activeCycleId={activeCycleId}
          budgetRules={budgets}
          categories={categories}
          transactions={transactions}
          statsViewState={statsViewState}
          onChangeStatsViewState={handleUpdateStatsViewState}
          onEditTransaction={handleEditTransaction}
        />
      )}

      {activeTab === 'budget' && (
        <BudgetPage
          today={today}
          cycles={cycles}
          activeCycle={activeCycle}
          categories={categories}
          transactions={transactions}
          budgetRules={budgets}
          savingsGoals={savingsGoals}
          debtItems={debtItems}
          onSelectCycle={handleSelectCycle}
          onCreateCycle={handleCreateCycle}
          onDeleteCycle={handleDeleteCycle}
          onSaveBudgetRule={handleSaveBudgetRule}
          onDeleteBudgetRule={handleDeleteBudgetRule}
          onAllocateIncome={handleAllocateIncome}
          onDismissPendingIncome={handleDismissPendingIncome}
          onSaveSavingsGoal={handleSaveSavingsGoal}
          onDeleteSavingsGoal={handleDeleteSavingsGoal}
          onAddSavingsRecord={handleAddSavingsRecord}
          onDeleteSavingsRecord={handleDeleteSavingsRecord}
          onSaveDebtItem={handleSaveDebtItem}
          onDeleteDebtItem={handleDeleteDebtItem}
          onSettleDebt={handleSettleDebt}
          onDeleteDebtRecord={handleDeleteDebtRecord}
          onEditTransaction={handleEditTransaction}
          onDuplicateTransaction={handleDuplicateTransaction}
          onDeleteTransaction={handleDeleteTransaction}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsPage
          themeMode={themeMode}
          onChangeThemeMode={handleChangeThemeMode}
          categories={categories}
          lastBackupAt={lastBackupAt}
          onOpenCategoryManager={handleOpenCategoryManager}
          onExportBackup={handleExportBackup}
          onExportCsv={handleExportCsv}
          onConfirmImportBackup={handleConfirmImportBackup}
        />
      )}

      <FloatingNav
        activeTab={activeTab}
        onChange={handleTabChange}
        onQuickAdd={handleOpenQuickAdd}
      />

      <QuickAddModal
        open={quickAddOpen}
        categories={categories}
        transactions={transactions}
        hiddenNotes={hiddenNotes}
        today={today}
        editingTransaction={editingTx}
        onClose={() => {
          setQuickAddOpen(false);
          setEditingTx(null);
        }}
        onSave={handleSaveTransaction}
        onDelete={handleDeleteTransaction}
        onHideNoteSuggestion={handleHideNoteSuggestion}
        onOpenCategoryManager={handleOpenCategoryManager}
      />

      <CategoryManageDrawer
        open={categoryManageOpen}
        initialType={categoryManageType}
        categories={categories}
        transactions={transactions}
        onClose={() => setCategoryManageOpen(false)}
        onAddCategory={handleAddCategory}
        onUpdateCategory={handleUpdateCategory}
        onDeleteCategory={handleDeleteCategory}
        onReorderCategories={handleReorderCategories}
      />
    </div>
  );
}

export default App;
