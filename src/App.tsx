import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  BudgetCycle,
  BudgetPeriod,
  BudgetRule,
  Category,
  LedgerBackupData,
  Transaction,
  TransactionType,
} from './types/ledger';
import { formatCycleRangeName, getTodayDateString } from './core/budget';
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
            createdAt: Date.now(),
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
          onEditTransaction={(tx) => {
            setEditingTx(tx);
            setQuickAddOpen(true);
          }}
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
          onEditTransaction={(tx) => {
            setEditingTx(tx);
            setQuickAddOpen(true);
          }}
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
          onSelectCycle={handleSelectCycle}
          onCreateCycle={handleCreateCycle}
          onDeleteCycle={handleDeleteCycle}
          onSaveBudgetRule={handleSaveBudgetRule}
          onDeleteBudgetRule={handleDeleteBudgetRule}
          onEditTransaction={(tx) => {
            setEditingTx(tx);
            setQuickAddOpen(true);
          }}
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
