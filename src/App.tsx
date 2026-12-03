import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AppMode,
  BudgetCycle,
  Category,
  LedgerBackupData,
  Transaction,
  TransactionType,
} from './types/ledger';
import { getTodayDateString } from './core/budget';
import {
  createDefaultStatsViewState,
  loadStatsViewState,
  normalizeDimensionForMode,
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
import { FloatingNav, type NavTab } from './components/FloatingNav';
import { QuickAddModal } from './components/QuickAddModal';
import { CycleModal } from './components/CycleModal';
import { CategoryManageDrawer } from './components/CategoryManageDrawer';
import { SkyBackdrop } from './components/SkyBackdrop';
import { HomePage } from './pages/HomePage';
import { StatsPage } from './pages/StatsPage';
import { SettingsPage } from './pages/SettingsPage';

function readTabFromHash(): NavTab {
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if (hash === 'stats') return 'stats';
  if (hash === 'settings') return 'settings';
  return 'home';
}

export function App() {
  const [loaded, setLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>(() => readTabFromHash());
  const [today, setToday] = useState<string>(() => getTodayDateString());

  const [mode, setMode] = useState<AppMode | null>(null);
  const [cycles, setCycles] = useState<BudgetCycle[]>([]);
  const [activeCycleId, setActiveCycleId] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [hiddenNotes, setHiddenNotes] = useState<HiddenNotesMap>({});
  const [lastBackupAt, setLastBackupAt] = useState<string | undefined>(
    undefined,
  );
  const [statsViewState, setStatsViewState] = useState<StatsViewState>(() =>
    createDefaultStatsViewState(null, getTodayDateString(), null),
  );

  // Modals
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [cycleModalOpen, setCycleModalOpen] = useState(false);
  const [cycleModalMode, setCycleModalMode] = useState<'create' | 'edit'>(
    'create',
  );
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
      setMode(state.mode);
      setCycles(state.cycles);
      setActiveCycleId(state.activeCycleId);
      setCategories(state.categories);
      setTransactions(state.transactions);
      setHiddenNotes(loadedHiddenNotes);
      setLastBackupAt(state.lastBackupAt);
      setStatsViewState(
        loadStatsViewState(state.mode, getTodayDateString(), state.activeCycleId),
      );
      setLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Sync Hash routing (#/home, #/stats, #/settings)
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

  // Cycle CRUD
  const handleSaveCycle = useCallback(
    (payload: {
      id?: string;
      name: string;
      startDate: string;
      endDate: string;
      initialBudget: number;
    }) => {
      if (payload.id) {
        setCycles((prev) => {
          const next = prev.map((c) =>
            c.id === payload.id
              ? {
                  ...c,
                  name: payload.name,
                  startDate: payload.startDate,
                  endDate: payload.endDate,
                  initialBudget: payload.initialBudget,
                }
              : c,
          );
          void ledgerStorage.saveCycles(next);
          return next;
        });
      } else {
        const newCycle: BudgetCycle = {
          id: generateId('cycle'),
          name: payload.name,
          startDate: payload.startDate,
          endDate: payload.endDate,
          initialBudget: payload.initialBudget,
          createdAt: Date.now(),
        };
        setCycles((prev) => {
          const next = [newCycle, ...prev];
          void ledgerStorage.saveCycles(next);
          return next;
        });
        setActiveCycleId(newCycle.id);
        void ledgerStorage.saveActiveCycleId(newCycle.id);
      }
    },
    [],
  );

  const handleSwitchActiveCycle = useCallback((cycleId: string) => {
    setActiveCycleId(cycleId);
    void ledgerStorage.saveActiveCycleId(cycleId);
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

  const handleChangeMode = useCallback((nextMode: AppMode) => {
    setMode(nextMode);
    void ledgerStorage.saveMode(nextMode);
    setStatsViewState((prev) => {
      const normalizedDimension = normalizeDimensionForMode(
        prev.dimension,
        nextMode,
      );
      if (normalizedDimension === prev.dimension) return prev;
      const next = { ...prev, dimension: normalizedDimension };
      saveStatsViewState(next);
      return next;
    });
  }, []);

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
      setMode(restored.mode);
      setCycles(restored.cycles);
      setActiveCycleId(restored.activeCycleId);
      setCategories(restored.categories);
      setTransactions(restored.transactions);
      setLastBackupAt(restored.lastBackupAt);
      setStatsViewState((prev) => {
        const next: StatsViewState = {
          ...prev,
          dimension: normalizeDimensionForMode(prev.dimension, restored.mode),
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
      <div className="relative min-h-screen flex items-center justify-center text-white/65 text-[14px]">
        <SkyBackdrop />
        <span>加载中...</span>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen">
      <SkyBackdrop />
      {activeTab === 'home' && (
        <HomePage
          mode={mode}
          today={today}
          activeCycle={activeCycle}
          categories={categories}
          transactions={transactions}
          onSelectMode={handleChangeMode}
          onOpenQuickAdd={() => {
            setEditingTx(null);
            setQuickAddOpen(true);
          }}
          onEditTransaction={(tx) => {
            setEditingTx(tx);
            setQuickAddOpen(true);
          }}
          onDuplicateTransaction={handleDuplicateTransaction}
          onDeleteTransaction={handleDeleteTransaction}
          onOpenCreateCycle={() => {
            setCycleModalMode('create');
            setCycleModalOpen(true);
          }}
        />
      )}

      {activeTab === 'stats' && (
        <StatsPage
          mode={mode}
          today={today}
          cycles={cycles}
          activeCycleId={activeCycleId}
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

      {activeTab === 'settings' && (
        <SettingsPage
          mode={mode}
          cycles={cycles}
          activeCycle={activeCycle}
          categories={categories}
          lastBackupAt={lastBackupAt}
          onChangeMode={handleChangeMode}
          onEditCurrentCycle={() => {
            setCycleModalMode('edit');
            setCycleModalOpen(true);
          }}
          onStartNewCycle={() => {
            setCycleModalMode('create');
            setCycleModalOpen(true);
          }}
          onSwitchActiveCycle={handleSwitchActiveCycle}
          onOpenCategoryManager={handleOpenCategoryManager}
          onExportBackup={handleExportBackup}
          onExportCsv={handleExportCsv}
          onConfirmImportBackup={handleConfirmImportBackup}
        />
      )}

      <FloatingNav activeTab={activeTab} onChange={handleTabChange} />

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

      <CycleModal
        open={cycleModalOpen}
        mode={cycleModalMode}
        initialCycle={activeCycle}
        onClose={() => setCycleModalOpen(false)}
        onSave={handleSaveCycle}
      />
    </div>
  );
}

export default App;
