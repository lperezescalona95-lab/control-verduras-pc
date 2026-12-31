import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  Beef,
  ChevronDown,
  Clock,
  CreditCard,
  DownloadCloud,
  FileSpreadsheet,
  Home,
  Leaf,
  ListChecks,
  LogOut,
  Moon,
  Network,
  PackageSearch,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  Scale,
  Shield,
  ShoppingBag,
  Sun,
  User,
} from 'lucide-react';
import type {
  A2CatalogMeta,
  AppUser,
  CashMarket,
  CashMovement,
  ConnectedLanUser,
  CostRecord,
  LanAppState,
  LanConfig,
  MeatCutTemplate,
  MeatReconciliation,
  Movement,
  MovementType,
  NetworkInfo,
  PriceComparisonList,
  Product,
  PurchasesHistoryMeta,
  SalesHistoryMeta,
  SecuritySettings,
  StoreColor,
  StoreInfo,
  Supplier,
  TabId,
  UnitType,
  UpdateStatus,
  UserPermissions,
  VerduraA2SyncUpdate,
} from './types';
import { INITIAL_VENEZUELA_PRODUCTS } from './data/venezuelaProducts';
import {
  formatCost,
  generateId,
  getLatestCost,
  getProductCostHistory,
  getTodayISO,
  loadCashMarkets,
  loadCashMovements,
  loadCostHistory,
  loadMeatCutsCatalog,
  loadMeatReconciliations,
  loadMovements,
  loadPriceComparisons,
  loadProducts,
  saveCashMarkets,
  saveCashMovements,
  saveCostHistory,
  saveMeatCutsCatalog,
  saveMeatReconciliations,
  saveMovements,
  savePriceComparisons,
  saveProducts,
} from './utils/storage';
import {
  apiAddCashMarket,
  apiAddCashMovement,
  apiAddCost,
  apiAddMovement,
  apiAddProduct,
  apiApplyA2Verduras,
  apiCreateStore,
  apiCreateUser,
  apiDeleteCashMarket,
  apiDeleteCashMovement,
  apiDeleteComparison,
  apiDeleteCost,
  apiDeleteMeatReconciliation,
  apiDeleteMovement,
  apiDeleteProduct,
  apiDeleteStore,
  apiDeleteUser,
  apiGetA2Meta,
  apiGetPurchasesMeta,
  apiGetSalesMeta,
  apiGetStores,
  apiSaveComparison,
  apiSaveMeatCuts,
  apiSaveMeatReconciliation,
  apiSeedProducts,
  apiToggleSecurity,
  apiUpdateComparison,
  apiUpdateMovement,
  apiUpdateProduct,
  apiUpdateStore,
  apiUpdateUser,
  buildLanBaseUrl,
  connectLanWebSocket,
  detectWebLanOrigin,
  fetchLanState,
  LanApiError,
  setActiveStoreId,
  type LanClientIdentity,
  type LanConnectionStatus,
  type LanWebSocketHandle,
} from './utils/lanClient';
import {
  enqueueOfflineAction,
  flushOfflineQueue,
  loadOfflineQueue,
} from './utils/offlineQueue';
import { DashboardView } from './components/DashboardView';
import { MovementEntryView } from './components/MovementEntryView';
import { ExportView } from './components/ExportView';
import { CatalogView } from './components/CatalogView';
import { HistoryView } from './components/HistoryView';
import { LanSettingsView } from './components/LanSettingsView';
import { LanSetupModal } from './components/LanSetupModal';
import { EntryModal } from './components/EntryModal';
import { CostHistoryModal } from './components/CostHistoryModal';
import { A2SyncModal } from './components/A2SyncModal';
import { PriceComparisonView } from './components/PriceComparisonView';
import { SalesRegistryView } from './components/SalesRegistryView';
import { RegisterClosureView } from './components/RegisterClosureView';
import { PurchasesView } from './components/PurchasesView';
import { ProductMasterView } from './components/ProductMasterView';
import { ProductProfileModal } from './components/ProductProfileModal';
import { StoreSwitcher } from './components/StoreSwitcher';
import { MeatReconciliationView } from './components/MeatReconciliationView';
import { UsersPermissionsView } from './components/UsersPermissionsView';
import { CashControlView } from './components/CashControlView';
import { LoginScreen } from './components/LoginScreen';
import { HomeOverviewView } from './components/HomeOverviewView';

const LOCAL_USER_KEY = 'control_verduras_user_v1';
const SESSION_USER_KEY = 'control_verduras_session_v1';
const ACTIVE_STORE_STORAGE_KEY = 'mini_sistema_active_store_v1';

const FALLBACK_STORES: StoreInfo[] = [
  { id: 'europa', name: 'AUTOMERCADOS EUROPA C.A', shortName: 'Europa', color: 'emerald', isDefault: true },
  { id: 'los-llanos', name: 'SUPERMERCADOS LOS LLANOS C.A', shortName: 'Los Llanos', color: 'sky' },
];

const ALL_PERMS_OPEN: UserPermissions = {
  inicio: true,
  verdurasResumen: true,
  merma: true,
  recepcion: true,
  excel: true,
  historial: true,
  catalogo: true,
  comparacion: true,
  carne: true,
  ventas: true,
  auditoriaVentas: true,
  cuadreCaja: true,
  compras: true,
  productos: true,
  efectivo: true,
  usuarios: true,
  red: true,
  actualizarData: true,
};

const TAB_TO_PERM: Record<TabId, keyof UserPermissions> = {
  inicio: 'inicio',
  verduras_resumen: 'verdurasResumen',
  merma: 'merma',
  recepcion: 'recepcion',
  excel: 'excel',
  historial: 'historial',
  catalogo: 'catalogo',
  comparacion: 'comparacion',
  carne: 'carne',
  ventas: 'ventas',
  cuadre_caja: 'cuadreCaja',
  compras: 'compras',
  productos: 'productos',
  efectivo: 'efectivo',
  usuarios: 'usuarios',
  red: 'red',
};

export function App() {
  const isElectron = Boolean(typeof window !== 'undefined' && window.electronAPI?.isElectron);

  const [activeTab, setActiveTab] = useState<TabId>('inicio');
  const [products, setProducts] = useState<Product[]>(() => loadProducts());
  const [movements, setMovements] = useState<Movement[]>(() => loadMovements());
  const [costHistory, setCostHistory] = useState<CostRecord[]>(() => loadCostHistory());
  const [priceComparisons, setPriceComparisons] = useState<PriceComparisonList[]>(() =>
    loadPriceComparisons()
  );
  const [meatReconciliations, setMeatReconciliations] = useState<MeatReconciliation[]>(() =>
    loadMeatReconciliations()
  );
  const [meatCutsCatalog, setMeatCutsCatalog] = useState<MeatCutTemplate[]>(() =>
    loadMeatCutsCatalog()
  );
  const [cashMarkets, setCashMarkets] = useState<CashMarket[]>(() => loadCashMarkets());
  const [cashMovements, setCashMovements] = useState<CashMovement[]>(() => loadCashMovements());
  const [security, setSecurity] = useState<SecuritySettings>({
    enabled: false,
    users: [],
    updatedAt: '',
  });
  const [currentUser, setCurrentUser] = useState<AppUser | null>(() => {
    try {
      const raw = sessionStorage.getItem(SESSION_USER_KEY);
      return raw ? (JSON.parse(raw) as AppUser) : null;
    } catch {
      return null;
    }
  });
  const [verdurasMenuOpen, setVerdurasMenuOpen] = useState<boolean>(true);
  const [a2Meta, setA2Meta] = useState<A2CatalogMeta | null>(null);
  const [salesMeta, setSalesMeta] = useState<SalesHistoryMeta | null>(null);
  const [purchasesMeta, setPurchasesMeta] = useState<PurchasesHistoryMeta | null>(null);
  const [stores, setStores] = useState<StoreInfo[]>(FALLBACK_STORES);
  const [activeStoreId, setActiveStoreIdState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(ACTIVE_STORE_STORAGE_KEY) || 'europa';
      setActiveStoreId(saved);
      return saved;
    } catch {
      return 'europa';
    }
  });
  const [a2CatalogVersion, setA2CatalogVersion] = useState(0);
  const [salesVersion, setSalesVersion] = useState(0);
  const [purchasesVersion, setPurchasesVersion] = useState(0);
  const [profileProductCode, setProfileProductCode] = useState<string | null>(null);
  const [a2SyncModalOpen, setA2SyncModalOpen] = useState(false);

  const [mermaDate, setMermaDate] = useState<string>(() => getTodayISO());
  const [recepcionDate, setRecepcionDate] = useState<string>(() => getTodayISO());
  const [recepcionSupplier, setRecepcionSupplier] = useState<Supplier>('valencia');

  // Theme & Collapsible Sidebar
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('control_verduras_theme_v1') === 'dark';
    } catch {
      return false;
    }
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('control_verduras_sidebar_v1') === 'collapsed';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        'control_verduras_sidebar_v1',
        sidebarCollapsed ? 'collapsed' : 'expanded'
      );
    } catch {
      // ignore
    }
  }, [sidebarCollapsed]);

  // LAN / Desktop state
  const [lanConfig, setLanConfig] = useState<LanConfig | null>(null);
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [lanBaseUrl, setLanBaseUrl] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<LanConnectionStatus>('local');
  const [clientsCount, setClientsCount] = useState<number>(1);
  const [connectedUsers, setConnectedUsers] = useState<ConnectedLanUser[]>([]);
  const lanWsRef = useRef<LanWebSocketHandle | null>(null);
  const [pendingQueueCount, setPendingQueueCount] = useState<number>(
    () => loadOfflineQueue().length
  );
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const syncingRef = useRef(false);
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ status: 'idle' });
  const [userName, setUserName] = useState<string>(() => {
    try {
      return localStorage.getItem(LOCAL_USER_KEY) || '';
    } catch {
      return '';
    }
  });

  const currentLanIdentity = useMemo<LanClientIdentity>(
    () => ({
      name: userName.trim() || 'Sin nombre',
      role: isElectron ? (lanConfig?.role ?? 'host') : 'web',
      hostName: networkInfo?.hostName,
    }),
    [userName, isElectron, lanConfig?.role, networkInfo?.hostName]
  );
  const identityRef = useRef<LanClientIdentity>(currentLanIdentity);

  // Entry Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalType, setModalType] = useState<MovementType>('merma');
  const [modalProduct, setModalProduct] = useState<Product | null>(null);
  const [editingMovement, setEditingMovement] = useState<Movement | null>(null);

  // Cost History Modal state
  const [costModalProduct, setCostModalProduct] = useState<Product | null>(null);

  // Toast notification
  const [toast, setToast] = useState<{ message: string; variant: 'success' | 'error' } | null>(
    null
  );

  const showToast = useCallback((message: string, variant: 'success' | 'error' = 'success') => {
    setToast({ message, variant });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('control_verduras_theme_v1', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('control_verduras_theme_v1', 'light');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', darkMode ? '#0f172a' : '#15803d');
    }
  }, [darkMode]);

  // Always persist local cache so offline Client PCs keep catalog & movements ready
  useEffect(() => {
    saveProducts(products);
  }, [products]);

  useEffect(() => {
    saveMovements(movements);
  }, [movements]);

  useEffect(() => {
    saveCostHistory(costHistory);
  }, [costHistory]);

  useEffect(() => {
    savePriceComparisons(priceComparisons);
  }, [priceComparisons]);

  useEffect(() => {
    saveMeatReconciliations(meatReconciliations);
  }, [meatReconciliations]);

  useEffect(() => {
    saveMeatCutsCatalog(meatCutsCatalog);
  }, [meatCutsCatalog]);

  useEffect(() => {
    saveCashMarkets(cashMarkets);
  }, [cashMarkets]);

  useEffect(() => {
    saveCashMovements(cashMovements);
  }, [cashMovements]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  const applyLanState = useCallback((state: LanAppState) => {
    if (Array.isArray(state.stores) && state.stores.length > 0) {
      setStores(state.stores);
    }
    if (Array.isArray(state.products)) setProducts(state.products);
    if (Array.isArray(state.movements)) setMovements(state.movements);
    if (Array.isArray(state.costHistory)) setCostHistory(state.costHistory);
    if (Array.isArray(state.priceComparisons)) setPriceComparisons(state.priceComparisons);
    if (Array.isArray(state.meatReconciliations)) {
      setMeatReconciliations(state.meatReconciliations);
    }
    if (Array.isArray(state.meatCutsCatalog) && state.meatCutsCatalog.length > 0) {
      setMeatCutsCatalog(state.meatCutsCatalog);
    }
    if (Array.isArray(state.cashMarkets)) setCashMarkets(state.cashMarkets);
    if (Array.isArray(state.cashMovements)) setCashMovements(state.cashMovements);
    if (state.security && typeof state.security === 'object') {
      setSecurity(state.security);
      // Sincronizar permisos del usuario logueado en vivo
      setCurrentUser((prev) => {
        if (!prev) return null;
        const fresh = state.security?.users?.find((u) => u.id === prev.id);
        if (!fresh || !fresh.active) {
          try {
            sessionStorage.removeItem(SESSION_USER_KEY);
          } catch {
            // ignore
          }
          return null;
        }
        try {
          sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(fresh));
        } catch {
          // ignore
        }
        return fresh;
      });
    }
  }, []);

  const syncPendingQueue = useCallback(
    async (baseUrl: string, showSuccessToast = true) => {
      if (syncingRef.current) return;
      if (loadOfflineQueue().length === 0) {
        setPendingQueueCount(0);
        return;
      }

      syncingRef.current = true;
      setIsSyncingQueue(true);
      try {
        const res = await flushOfflineQueue(baseUrl);
        setPendingQueueCount(res.remainingCount);
        if (res.latestState) {
          applyLanState(res.latestState);
        }
        if (res.syncedCount > 0 && showSuccessToast) {
          showToast(
            `Sincronizado: ${res.syncedCount} ${
              res.syncedCount === 1 ? 'cambio enviado' : 'cambios enviados'
            } a la PC Principal.`
          );
        }
      } finally {
        syncingRef.current = false;
        setIsSyncingQueue(false);
      }
    },
    [applyLanState, showToast]
  );

  // Initialize Electron config / Web LAN origin detection
  useEffect(() => {
    let cleanupUpdate: (() => void) | undefined;

    async function init() {
      if (window.electronAPI?.isElectron) {
        try {
          const [cfg, net] = await Promise.all([
            window.electronAPI.getConfig(),
            window.electronAPI.getNetworkInfo(),
          ]);
          setLanConfig(cfg);
          setNetworkInfo(net);
          if (cfg.userName) {
            setUserName(cfg.userName);
            localStorage.setItem(LOCAL_USER_KEY, cfg.userName);
          }
          if (!cfg.configured) {
            setShowSetupModal(true);
          } else {
            setLanBaseUrl(buildLanBaseUrl(cfg));
          }
        } catch (err) {
          console.error('Error initializing Electron LAN config:', err);
        }

        cleanupUpdate = window.electronAPI.onUpdateStatus((status) => {
          setUpdateStatus(status);
        });
      } else {
        const webLan = await detectWebLanOrigin();
        if (webLan) {
          setLanBaseUrl(webLan.baseUrl);
          if (!localStorage.getItem(LOCAL_USER_KEY)) {
            const promptName = window.prompt(
              'Conectado en red LAN. Escribe tu nombre para el historial:',
              'Web LAN'
            );
            const clean = (promptName || 'Web LAN').trim();
            setUserName(clean);
            localStorage.setItem(LOCAL_USER_KEY, clean);
          }
        }
      }
    }

    init();
    return () => {
      cleanupUpdate?.();
    };
  }, []);

  // Connect to LAN HTTP + WebSocket when lanBaseUrl is active
  useEffect(() => {
    if (!lanBaseUrl) {
      setConnectionStatus('local');
      setConnectedUsers([]);
      lanWsRef.current = null;
      return;
    }

    let cancelled = false;

    fetchLanState(lanBaseUrl)
      .then(async (state) => {
        if (cancelled) return;
        if (loadOfflineQueue().length > 0) {
          await syncPendingQueue(lanBaseUrl, true);
          return;
        }
        if (!state.products || state.products.length === 0) {
          const seeded = await apiSeedProducts(lanBaseUrl, INITIAL_VENEZUELA_PRODUCTS);
          if (!cancelled) applyLanState(seeded);
        } else {
          applyLanState(state);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setConnectionStatus('reconnecting');
        }
      });

    apiGetA2Meta(lanBaseUrl)
      .then((meta) => {
        if (!cancelled && meta) setA2Meta(meta);
      })
      .catch(() => {
        // ignore
      });

    apiGetSalesMeta(lanBaseUrl)
      .then((meta) => {
        if (!cancelled && meta) setSalesMeta(meta);
      })
      .catch(() => {
        // ignore
      });

    apiGetPurchasesMeta(lanBaseUrl)
      .then((meta) => {
        if (!cancelled && meta) setPurchasesMeta(meta);
      })
      .catch(() => {
        // ignore
      });

    apiGetStores(lanBaseUrl)
      .then((res) => {
        if (!cancelled && Array.isArray(res.stores) && res.stores.length > 0) {
          setStores(res.stores);
        }
      })
      .catch(() => {
        // ignore
      });

    const wsHandle = connectLanWebSocket(lanBaseUrl, {
      identity: identityRef.current,
      onState: (state) => {
        if (cancelled) return;
        if (loadOfflineQueue().length === 0) {
          applyLanState(state);
        }
      },
      onStatusChange: (status) => {
        if (!cancelled) setConnectionStatus(status);
      },
      onClientsCount: (count) => {
        if (!cancelled) setClientsCount(count);
      },
      onClientsChange: (users) => {
        if (!cancelled) setConnectedUsers(users);
      },
      onA2CatalogUpdated: (meta) => {
        if (!cancelled) {
          setA2Meta(meta);
          setA2CatalogVersion((v) => v + 1);
        }
      },
      onSalesUpdated: (meta) => {
        if (!cancelled) {
          setSalesMeta(meta);
          setSalesVersion((v) => v + 1);
        }
      },
      onPurchasesUpdated: (meta) => {
        if (!cancelled) {
          setPurchasesMeta(meta);
          setPurchasesVersion((v) => v + 1);
        }
      },
      onStoresUpdated: (nextStores) => {
        if (!cancelled && Array.isArray(nextStores) && nextStores.length > 0) {
          setStores(nextStores);
        }
      },
    });
    lanWsRef.current = wsHandle;

    return () => {
      cancelled = true;
      lanWsRef.current = null;
      wsHandle.disconnect();
    };
  }, [lanBaseUrl, applyLanState, syncPendingQueue]);

  // Send live identity update over WebSocket when userName / role changes
  useEffect(() => {
    identityRef.current = currentLanIdentity;
    lanWsRef.current?.sendIdentity(currentLanIdentity);
  }, [currentLanIdentity]);

  // Auto-flush offline queue whenever LAN reconnects
  useEffect(() => {
    if (lanBaseUrl && connectionStatus === 'connected' && pendingQueueCount > 0) {
      syncPendingQueue(lanBaseUrl, true);
    }
  }, [lanBaseUrl, connectionStatus, pendingQueueCount, syncPendingQueue]);

  const handleSaveLanConfig = async (nextConfig: LanConfig) => {
    setUserName(nextConfig.userName);
    localStorage.setItem(LOCAL_USER_KEY, nextConfig.userName);

    if (window.electronAPI?.isElectron) {
      const res = await window.electronAPI.saveConfig(nextConfig);
      setLanConfig(res.config);
      setNetworkInfo(res.networkInfo);
      setLanBaseUrl(buildLanBaseUrl(res.config));
      setShowSetupModal(false);
    } else {
      setLanConfig(nextConfig);
      setShowSetupModal(false);
    }
  };

  const handleQuickChangeUserName = () => {
    const next = window.prompt('Nombre del usuario o estación actual:', userName || 'Luis');
    if (next === null) return;
    const clean = next.trim();
    if (!clean) return;
    setUserName(clean);
    localStorage.setItem(LOCAL_USER_KEY, clean);
    if (window.electronAPI?.isElectron && lanConfig) {
      window.electronAPI.saveConfig({ ...lanConfig, userName: clean }).then((res) => {
        setLanConfig(res.config);
      });
    }
    showToast(`Usuario actual: ${clean}`);
  };

  const handleUserNameFromSettings = (clean: string) => {
    setUserName(clean);
    localStorage.setItem(LOCAL_USER_KEY, clean);
    if (window.electronAPI?.isElectron && lanConfig) {
      window.electronAPI.saveConfig({ ...lanConfig, userName: clean }).then((res) => {
        setLanConfig(res.config);
      });
    }
  };

  const handleOpenNewEntry = (type: MovementType, product: Product) => {
    setEditingMovement(null);
    setModalType(type);
    setModalProduct(product);
    setModalOpen(true);
  };

  const handleEditMovement = (m: Movement) => {
    const matchedProduct: Product = products.find((p) => p.id === m.productId) ?? {
      id: m.productId,
      name: m.productName,
      category: m.category,
      defaultUnit: m.unit,
    };
    setEditingMovement(m);
    setModalType(m.type);
    setModalProduct(matchedProduct);
    setModalOpen(true);
  };

  const handleAddCostRecord = async (payload: {
    productId: string;
    cost: number;
    date: string;
    supplier?: Supplier;
  }) => {
    const record: CostRecord = {
      id: generateId(),
      productId: payload.productId,
      cost: payload.cost,
      date: payload.date,
      supplier: payload.supplier,
      createdBy: userName.trim() || undefined,
      createdAt: new Date().toISOString(),
    };

    if (lanBaseUrl) {
      try {
        const nextState = await apiAddCost(lanBaseUrl, record);
        applyLanState(nextState);
        showToast(`Costo guardado: ${formatCost(payload.cost)}`);
      } catch (err) {
        if (err instanceof LanApiError) {
          showToast(err.message, 'error');
          return;
        }
        setCostHistory((prev) => [record, ...prev]);
        const nextQueue = enqueueOfflineAction({
          id: generateId(),
          op: 'add-cost',
          costRecord: record,
          createdAt: new Date().toISOString(),
        });
        setPendingQueueCount(nextQueue.length);
        showToast(`Costo guardado offline (${nextQueue.length} pendiente${nextQueue.length === 1 ? '' : 's'}).`);
      }
      return;
    }

    setCostHistory((prev) => [record, ...prev]);
    showToast(`Costo guardado: ${formatCost(payload.cost)}`);
  };

  const handleDeleteCostRecord = async (costId: string) => {
    if (!window.confirm('¿Eliminar este registro de costo?')) return;

    if (lanBaseUrl) {
      try {
        const nextState = await apiDeleteCost(lanBaseUrl, costId);
        applyLanState(nextState);
        showToast('Costo eliminado.');
      } catch (err) {
        if (err instanceof LanApiError) {
          showToast(err.message, 'error');
          return;
        }
        setCostHistory((prev) => prev.filter((c) => c.id !== costId));
        const nextQueue = enqueueOfflineAction({
          id: generateId(),
          op: 'delete-cost',
          costId,
          createdAt: new Date().toISOString(),
        });
        setPendingQueueCount(nextQueue.length);
        showToast(`Eliminación guardada offline (${nextQueue.length} pendiente${nextQueue.length === 1 ? '' : 's'}).`);
      }
      return;
    }

    setCostHistory((prev) => prev.filter((c) => c.id !== costId));
    showToast('Costo eliminado.');
  };

  const handleSaveEntry = async (payload: {
    id?: string;
    type: MovementType;
    supplier?: Supplier;
    product: Product;
    quantity: number;
    billedQuantity?: number;
    cost?: number;
    unit: UnitType;
    date: string;
    note: string;
  }) => {
    const activeUser = userName.trim() || undefined;

    if (payload.id) {
      const patch = {
        quantity: payload.quantity,
        billedQuantity: payload.billedQuantity,
        cost: payload.cost,
        unit: payload.unit,
        date: payload.date,
        note: payload.note || undefined,
      };
      if (lanBaseUrl) {
        try {
          const nextState = await apiUpdateMovement(lanBaseUrl, payload.id, patch);
          applyLanState(nextState);
          showToast('Registro actualizado en red LAN.');
        } catch (err) {
          if (err instanceof LanApiError) {
            showToast(err.message, 'error');
            return;
          }
          setMovements((prev) =>
            prev.map((m) => (m.id === payload.id ? { ...m, ...patch } : m))
          );
          const nextQueue = enqueueOfflineAction({
            id: generateId(),
            op: 'update-movement',
            movementId: payload.id,
            patch,
            createdAt: new Date().toISOString(),
          });
          setPendingQueueCount(nextQueue.length);
          showToast(`Actualización guardada offline (${nextQueue.length} pendiente${nextQueue.length === 1 ? '' : 's'}).`);
        }
      } else {
        setMovements((prev) =>
          prev.map((m) => (m.id === payload.id ? { ...m, ...patch } : m))
        );
        showToast('Registro actualizado correctamente.');
      }
    } else {
      const nowIso = new Date().toISOString();
      const newMovement: Movement = {
        id: generateId(),
        type: payload.type,
        supplier: payload.supplier,
        productId: payload.product.id,
        productName: payload.product.name,
        category: payload.product.category,
        quantity: payload.quantity,
        billedQuantity: payload.billedQuantity,
        cost: payload.cost,
        unit: payload.unit,
        date: payload.date,
        note: payload.note || undefined,
        createdBy: activeUser,
        createdAt: nowIso,
      };

      const newCostRecord: CostRecord | undefined =
        payload.type === 'recepcion' && payload.cost !== undefined
          ? {
              id: generateId(),
              productId: payload.product.id,
              cost: payload.cost,
              date: payload.date,
              supplier: payload.supplier,
              createdBy: activeUser,
              createdAt: nowIso,
            }
          : undefined;

      let savedOffline = false;
      let offlinePendingTotal = 0;

      if (lanBaseUrl) {
        try {
          const nextState = await apiAddMovement(lanBaseUrl, newMovement, newCostRecord);
          applyLanState(nextState);
        } catch (err) {
          if (err instanceof LanApiError) {
            showToast(err.message, 'error');
            return;
          }
          setMovements((prev) => [newMovement, ...prev]);
          if (newCostRecord) {
            setCostHistory((prev) => [newCostRecord, ...prev]);
          }
          const nextQueue = enqueueOfflineAction({
            id: generateId(),
            op: 'add-movement',
            movement: newMovement,
            costRecord: newCostRecord,
            createdAt: nowIso,
          });
          setPendingQueueCount(nextQueue.length);
          savedOffline = true;
          offlinePendingTotal = nextQueue.length;
        }
      } else {
        setMovements((prev) => [newMovement, ...prev]);
        if (newCostRecord) {
          setCostHistory((prev) => [newCostRecord, ...prev]);
        }
      }

      if (savedOffline) {
        showToast(
          `Guardado offline (${offlinePendingTotal} pendiente${offlinePendingTotal === 1 ? '' : 's'} por sincronizar)`
        );
      } else if (payload.type === 'merma') {
        showToast(`Merma guardada: ${payload.product.name} (${payload.quantity} ${payload.unit})`);
      } else if (payload.supplier === 'timote') {
        showToast(
          `Timote guardado: ${payload.product.name} (R:${payload.quantity} / P:${payload.billedQuantity})`
        );
      } else {
        showToast(
          `Valencia guardado: ${payload.product.name} (${payload.quantity} ${payload.unit})`
        );
      }
    }

    setModalOpen(false);
    setEditingMovement(null);
  };

  const handleDeleteMovement = async (id: string) => {
    if (!window.confirm('¿Eliminar este registro?')) return;

    if (lanBaseUrl) {
      try {
        const nextState = await apiDeleteMovement(lanBaseUrl, id);
        applyLanState(nextState);
        showToast('Registro eliminado.');
      } catch (err) {
        if (err instanceof LanApiError) {
          showToast(err.message, 'error');
          return;
        }
        setMovements((prev) => prev.filter((m) => m.id !== id));
        const nextQueue = enqueueOfflineAction({
          id: generateId(),
          op: 'delete-movement',
          movementId: id,
          createdAt: new Date().toISOString(),
        });
        setPendingQueueCount(nextQueue.length);
        showToast(`Eliminación guardada offline (${nextQueue.length} pendiente${nextQueue.length === 1 ? '' : 's'}).`);
      }
      return;
    }

    setMovements((prev) => prev.filter((m) => m.id !== id));
    showToast('Registro eliminado.');
  };

  const handleAddProduct = async (product: Product) => {
    if (lanBaseUrl) {
      try {
        const nextState = await apiAddProduct(lanBaseUrl, product);
        applyLanState(nextState);
      } catch (err) {
        if (err instanceof LanApiError) {
          showToast(err.message, 'error');
          return;
        }
        setProducts((prev) => [...prev, product]);
        const nextQueue = enqueueOfflineAction({
          id: generateId(),
          op: 'add-product',
          product,
          createdAt: new Date().toISOString(),
        });
        setPendingQueueCount(nextQueue.length);
        showToast(`Producto guardado offline (${nextQueue.length} pendiente${nextQueue.length === 1 ? '' : 's'}).`);
      }
      return;
    }
    setProducts((prev) => [...prev, product]);
  };

  const handleUpdateProduct = async (
    id: string,
    patch: { utilityPercent?: number | null }
  ) => {
    const applyLocalPatch = (list: Product[]) =>
      list.map((p) => {
        if (p.id !== id) return p;
        if (patch.utilityPercent === null) {
          const { utilityPercent: _removed, ...rest } = p;
          return rest;
        }
        if (patch.utilityPercent !== undefined) {
          return { ...p, utilityPercent: patch.utilityPercent };
        }
        return p;
      });

    if (lanBaseUrl) {
      try {
        const nextState = await apiUpdateProduct(lanBaseUrl, id, patch);
        applyLanState(nextState);
      } catch (err) {
        if (err instanceof LanApiError) {
          showToast(err.message, 'error');
          return;
        }
        setProducts(applyLocalPatch);
        const nextQueue = enqueueOfflineAction({
          id: generateId(),
          op: 'update-product',
          productId: id,
          patch,
          createdAt: new Date().toISOString(),
        });
        setPendingQueueCount(nextQueue.length);
        showToast(
          `Utilidad guardada offline (${nextQueue.length} pendiente${nextQueue.length === 1 ? '' : 's'}).`
        );
      }
      return;
    }

    setProducts(applyLocalPatch);
  };

  const handleDeleteProduct = async (id: string) => {
    if (lanBaseUrl) {
      try {
        const nextState = await apiDeleteProduct(lanBaseUrl, id);
        applyLanState(nextState);
      } catch (err) {
        if (err instanceof LanApiError) {
          showToast(err.message, 'error');
          return;
        }
        setProducts((prev) => prev.filter((p) => p.id !== id));
        const nextQueue = enqueueOfflineAction({
          id: generateId(),
          op: 'delete-product',
          productId: id,
          createdAt: new Date().toISOString(),
        });
        setPendingQueueCount(nextQueue.length);
        showToast(`Eliminación guardada offline (${nextQueue.length} pendiente${nextQueue.length === 1 ? '' : 's'}).`);
      }
      return;
    }
    setProducts((prev) => prev.filter((p) => p.id !== id));
  };

  const handleA2Imported = useCallback(
    (result: {
      storeId?: string;
      stores?: StoreInfo[];
      meta: A2CatalogMeta;
      salesMeta?: SalesHistoryMeta | null;
      purchasesMeta?: PurchasesHistoryMeta | null;
      lastA2Folder: string;
      comparisonsUpdated: boolean;
    }) => {
      if (Array.isArray(result.stores) && result.stores.length > 0) {
        setStores(result.stores);
      }
      setA2Meta(result.meta);
      setA2CatalogVersion((v) => v + 1);
      if (result.salesMeta) {
        setSalesMeta(result.salesMeta);
        setSalesVersion((v) => v + 1);
      }
      if (result.purchasesMeta) {
        setPurchasesMeta(result.purchasesMeta);
        setPurchasesVersion((v) => v + 1);
      }
      if (!result.storeId || result.storeId === 'europa') {
        setLanConfig((prev) =>
          prev ? { ...prev, lastA2Folder: result.lastA2Folder } : prev
        );
      }
      if (result.comparisonsUpdated && lanBaseUrl) {
        fetchLanState(lanBaseUrl)
          .then((st) => applyLanState(st))
          .catch(() => {
            // ignore
          });
      }
    },
    [lanBaseUrl, applyLanState]
  );

  const handleApplyA2Verduras = async (updates: VerduraA2SyncUpdate[]) => {
    if (lanBaseUrl) {
      const res = await apiApplyA2Verduras(lanBaseUrl, updates);
      applyLanState(res.state);
      showToast(`${res.updatedCount} verduras actualizadas desde a2.`);
      return;
    }

    const nowIso = new Date().toISOString();
    const today = getTodayISO();
    const updMap = new Map(updates.map((u) => [u.productId, u]));
    setProducts((prev) =>
      prev.map((p) => {
        const u = updMap.get(p.id);
        if (!u) return p;
        return {
          ...p,
          a2Code: u.a2Code,
          utilityPercent: u.utilityPercent,
          salePrice: u.salePrice,
        };
      })
    );
    const addedCosts: CostRecord[] = updates
      .filter((u) => u.cost > 0)
      .map((u) => ({
        id: generateId(),
        productId: u.productId,
        cost: u.cost,
        date: u.date || today,
        createdBy: u.createdBy || 'Sync a2',
        createdAt: nowIso,
      }));
    if (addedCosts.length > 0) {
      setCostHistory((prev) => [...addedCosts, ...prev]);
    }
    showToast(`${updates.length} verduras actualizadas desde a2.`);
  };

  const handleSaveComparison = async (list: PriceComparisonList) => {
    setPriceComparisons((prev) => {
      const exists = prev.some((c) => c.id === list.id);
      return exists ? prev.map((c) => (c.id === list.id ? list : c)) : [list, ...prev];
    });
    if (lanBaseUrl) {
      try {
        const nextState = await apiSaveComparison(lanBaseUrl, list);
        applyLanState(nextState);
      } catch {
        showToast('Lista guardada localmente (LAN no disponible).', 'error');
      }
    }
  };

  const handleUpdateComparison = async (
    id: string,
    patch: Partial<
      Pick<PriceComparisonList, 'title' | 'ourMarketName' | 'competitorName' | 'items' | 'updatedAt'>
    >
  ) => {
    const updatedAt = patch.updatedAt || new Date().toISOString();
    setPriceComparisons((prev) =>
      prev.map((c) => (c.id === id ? { ...c, ...patch, updatedAt } : c))
    );
    if (lanBaseUrl) {
      try {
        const nextState = await apiUpdateComparison(lanBaseUrl, id, { ...patch, updatedAt });
        applyLanState(nextState);
      } catch {
        showToast('Cambio guardado localmente (sin conexión LAN).', 'error');
      }
    }
  };

  const handleDeleteComparison = async (id: string) => {
    setPriceComparisons((prev) => prev.filter((c) => c.id !== id));
    if (lanBaseUrl) {
      try {
        const nextState = await apiDeleteComparison(lanBaseUrl, id);
        applyLanState(nextState);
      } catch {
        showToast('Eliminado localmente (sin conexión LAN).', 'error');
      }
    }
  };

  // Handlers de Cuadre de Carne
  const handleSaveMeatReconciliation = async (rec: MeatReconciliation) => {
    setMeatReconciliations((prev) => {
      const exists = prev.some((x) => x.id === rec.id);
      return exists ? prev.map((x) => (x.id === rec.id ? rec : x)) : [rec, ...prev];
    });
    if (lanBaseUrl) {
      const nextState = await apiSaveMeatReconciliation(lanBaseUrl, rec);
      applyLanState(nextState);
    }
  };

  const handleDeleteMeatReconciliation = async (id: string) => {
    setMeatReconciliations((prev) => prev.filter((x) => x.id !== id));
    if (lanBaseUrl) {
      const nextState = await apiDeleteMeatReconciliation(lanBaseUrl, id);
      applyLanState(nextState);
    }
  };

  const handleSaveMeatCutsCatalog = async (cuts: MeatCutTemplate[]) => {
    setMeatCutsCatalog(cuts);
    if (lanBaseUrl) {
      const nextState = await apiSaveMeatCuts(lanBaseUrl, cuts);
      applyLanState(nextState);
    }
  };

  // Handlers de Usuarios y Permisos
  const handleToggleSecurity = async (enabled: boolean) => {
    if (!lanBaseUrl) return;
    const nextState = await apiToggleSecurity(lanBaseUrl, enabled);
    applyLanState(nextState);
  };

  const handleCreateUser = async (payload: {
    username: string;
    displayName: string;
    password: string;
    role: 'admin' | 'operator';
    allowedStoreIds?: string[];
    permissions: UserPermissions;
  }) => {
    if (!lanBaseUrl) throw new Error('Disponible solo en la PC Principal (Servidor).');
    const nextState = await apiCreateUser(lanBaseUrl, payload);
    applyLanState(nextState);
  };

  const handleUpdateUser = async (
    id: string,
    patch: {
      displayName?: string;
      password?: string;
      role?: 'admin' | 'operator';
      active?: boolean;
      allowedStoreIds?: string[];
      permissions?: UserPermissions;
    }
  ) => {
    if (!lanBaseUrl) throw new Error('Disponible solo en la PC Principal (Servidor).');
    const nextState = await apiUpdateUser(lanBaseUrl, id, patch);
    applyLanState(nextState);
  };

  const handleDeleteUser = async (id: string) => {
    if (!lanBaseUrl) throw new Error('Disponible solo en la PC Principal (Servidor).');
    const nextState = await apiDeleteUser(lanBaseUrl, id);
    applyLanState(nextState);
  };

  // Handlers de Control de Efectivo
  const handleAddCashMarket = async (market: CashMarket) => {
    if (lanBaseUrl) {
      const nextState = await apiAddCashMarket(lanBaseUrl, market);
      applyLanState(nextState);
      return;
    }
    setCashMarkets((prev) => [...prev, market]);
  };

  const handleDeleteCashMarket = async (id: string) => {
    if (lanBaseUrl) {
      const nextState = await apiDeleteCashMarket(lanBaseUrl, id);
      applyLanState(nextState);
      return;
    }
    setCashMarkets((prev) => prev.filter((m) => m.id !== id));
    setCashMovements((prev) => prev.filter((mv) => mv.marketId !== id));
  };

  const handleAddCashMovement = async (movement: CashMovement) => {
    if (lanBaseUrl) {
      const nextState = await apiAddCashMovement(lanBaseUrl, movement);
      applyLanState(nextState);
      return;
    }
    setCashMovements((prev) => [movement, ...prev]);
  };

  const handleDeleteCashMovement = async (id: string) => {
    if (lanBaseUrl) {
      const nextState = await apiDeleteCashMovement(lanBaseUrl, id);
      applyLanState(nextState);
      return;
    }
    setCashMovements((prev) => prev.filter((mv) => mv.id !== id));
  };

  const handleLoginSuccess = (user: AppUser) => {
    setCurrentUser(user);
    setUserName(user.displayName);
    localStorage.setItem(LOCAL_USER_KEY, user.displayName);
    try {
      sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(user));
    } catch {
      // ignore
    }
    showToast(`Bienvenido, ${user.displayName}`);
  };

  const handleLogout = () => {
    setCurrentUser(null);
    try {
      sessionStorage.removeItem(SESSION_USER_KEY);
    } catch {
      // ignore
    }
  };

  const effectivePerms: UserPermissions = security.enabled
    ? currentUser?.permissions || ALL_PERMS_OPEN
    : ALL_PERMS_OPEN;

  const hasPerm = useCallback(
    (key: keyof UserPermissions): boolean => {
      if (!security.enabled) return true;
      if (!currentUser) return false;
      if (currentUser.role === 'admin' && key === 'usuarios') return true;
      return Boolean(currentUser.permissions?.[key]);
    },
    [security.enabled, currentUser]
  );

  const isHostServer = isElectron && (lanConfig?.role ?? 'host') === 'host';
  const canUpdateData = isHostServer && hasPerm('actualizarData');
  const canManageSecurity = isHostServer && hasPerm('usuarios');

  const verdurasSubItems = useMemo(
    () =>
      [
        {
          id: 'verduras_resumen' as TabId,
          perm: 'verdurasResumen' as keyof UserPermissions,
          label: 'Resumen Verduras',
          icon: <Leaf className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'merma' as TabId,
          perm: 'merma' as keyof UserPermissions,
          label: 'Cargar Merma',
          icon: <ArrowDownCircle className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'recepcion' as TabId,
          perm: 'recepcion' as keyof UserPermissions,
          label: 'Recepción',
          icon: <ArrowUpCircle className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'excel' as TabId,
          perm: 'excel' as keyof UserPermissions,
          label: 'Exportar Excel',
          icon: <FileSpreadsheet className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'historial' as TabId,
          perm: 'historial' as keyof UserPermissions,
          label: 'Historial y PDF',
          icon: <Clock className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'catalogo' as TabId,
          perm: 'catalogo' as keyof UserPermissions,
          label: 'Lista y Costos',
          icon: <ListChecks className="h-4 w-4 shrink-0" />,
        },
      ].filter((item) => hasPerm(item.perm)),
    [hasPerm]
  );

  const mainNavItems = useMemo(
    () =>
      [
        {
          id: 'comparacion' as TabId,
          perm: 'comparacion' as keyof UserPermissions,
          label: 'Comparar Precios',
          icon: <Scale className="h-5 w-5 shrink-0" />,
          activeClass: 'bg-sky-500/12 text-sky-700 border-sky-500/30 dark:text-sky-300',
        },
        {
          id: 'carne' as TabId,
          perm: 'carne' as keyof UserPermissions,
          label: 'Cuadre de Carne',
          icon: <Beef className="h-5 w-5 shrink-0" />,
          activeClass: 'bg-rose-500/12 text-rose-700 border-rose-500/30 dark:text-rose-300',
        },
        {
          id: 'ventas' as TabId,
          perm: 'ventas' as keyof UserPermissions,
          label: 'Registro Ventas',
          icon: <ReceiptText className="h-5 w-5 shrink-0" />,
          activeClass: 'bg-indigo-500/12 text-indigo-700 border-indigo-500/30 dark:text-indigo-300',
        },
        {
          id: 'cuadre_caja' as TabId,
          perm: 'cuadreCaja' as keyof UserPermissions,
          label: 'Cuadre de Cajas',
          icon: <CreditCard className="h-5 w-5 shrink-0" />,
          activeClass: 'bg-cyan-500/12 text-cyan-700 border-cyan-500/30 dark:text-cyan-300',
        },
        {
          id: 'compras' as TabId,
          perm: 'compras' as keyof UserPermissions,
          label: 'Compras',
          icon: <ShoppingBag className="h-5 w-5 shrink-0" />,
          activeClass: 'bg-teal-500/12 text-teal-700 border-teal-500/30 dark:text-teal-300',
        },
        {
          id: 'productos' as TabId,
          perm: 'productos' as keyof UserPermissions,
          label: 'Productos 360°',
          icon: <PackageSearch className="h-5 w-5 shrink-0" />,
          activeClass: 'bg-violet-500/12 text-violet-700 border-violet-500/30 dark:text-violet-300',
        },
        {
          id: 'efectivo' as TabId,
          perm: 'efectivo' as keyof UserPermissions,
          label: 'Control Efectivo',
          icon: <Banknote className="h-5 w-5 shrink-0" />,
          activeClass: 'bg-teal-500/12 text-teal-700 border-teal-500/30 dark:text-teal-300',
        },
        {
          id: 'usuarios' as TabId,
          perm: 'usuarios' as keyof UserPermissions,
          label: security.enabled ? 'Usuarios y Permisos' : 'Usuarios (Off)',
          icon: <Shield className="h-5 w-5 shrink-0" />,
          activeClass: 'bg-amber-500/12 text-amber-800 border-amber-500/30 dark:text-amber-300',
        },
        {
          id: 'red' as TabId,
          perm: 'red' as keyof UserPermissions,
          label: 'Red LAN',
          icon: <Network className="h-5 w-5 shrink-0" />,
          activeClass: 'bg-slate-500/12 text-slate-900 border-slate-400/30 dark:text-slate-100',
        },
      ].filter((item) => hasPerm(item.perm)),
    [hasPerm, security.enabled]
  );

  // Redirigir si el usuario pierde acceso a la pestaña activa
  useEffect(() => {
    if (security.enabled && !currentUser) return;
    if (hasPerm(TAB_TO_PERM[activeTab])) return;
    if (hasPerm('inicio')) setActiveTab('inicio');
    else if (verdurasSubItems.length > 0) setActiveTab(verdurasSubItems[0].id);
    else if (mainNavItems.length > 0) setActiveTab(mainNavItems[0].id);
  }, [security.enabled, currentUser, activeTab, hasPerm, verdurasSubItems, mainNavItems]);

  const accessibleStores = useMemo(() => {
    if (
      security.enabled &&
      currentUser &&
      currentUser.role !== 'admin' &&
      Array.isArray(currentUser.allowedStoreIds) &&
      currentUser.allowedStoreIds.length > 0
    ) {
      const allowed = new Set(currentUser.allowedStoreIds);
      const filtered = stores.filter((s) => allowed.has(s.id));
      if (filtered.length > 0) return filtered;
    }
    return stores;
  }, [stores, security.enabled, currentUser]);

  const activeStore = useMemo(
    () => accessibleStores.find((s) => s.id === activeStoreId) || accessibleStores[0] || stores[0] || null,
    [accessibleStores, activeStoreId, stores]
  );

  const handleSwitchStore = useCallback(
    async (nextStoreId: string) => {
      if (!nextStoreId || nextStoreId === activeStoreId) return;
      setActiveStoreId(nextStoreId);
      setActiveStoreIdState(nextStoreId);
      setProfileProductCode(null);
      setCostModalProduct(null);
      setA2Meta(null);
      setSalesMeta(null);
      setPurchasesMeta(null);
      try {
        localStorage.setItem(ACTIVE_STORE_STORAGE_KEY, nextStoreId);
      } catch {
        // ignore
      }
      lanWsRef.current?.switchStore(nextStoreId);

      const targetStore = stores.find((s) => s.id === nextStoreId);
      if (lanBaseUrl) {
        try {
          const [st, a2m, sm, pm] = await Promise.all([
            fetchLanState(lanBaseUrl),
            apiGetA2Meta(lanBaseUrl).catch(() => null),
            apiGetSalesMeta(lanBaseUrl).catch(() => null),
            apiGetPurchasesMeta(lanBaseUrl).catch(() => null),
          ]);
          applyLanState(st);
          setA2Meta(a2m);
          setSalesMeta(sm);
          setPurchasesMeta(pm);
          setA2CatalogVersion((v) => v + 1);
          setSalesVersion((v) => v + 1);
          setPurchasesVersion((v) => v + 1);
        } catch {
          showToast('No se pudo cargar la data de la tienda seleccionada.', 'error');
        }
      }
      showToast(`Tienda activa: ${targetStore?.name || nextStoreId}`);
    },
    [activeStoreId, lanBaseUrl, stores, applyLanState, showToast]
  );

  // Asegurar que la tienda activa sea accesible para el usuario conectado
  useEffect(() => {
    if (accessibleStores.length === 0) return;
    if (!accessibleStores.some((s) => s.id === activeStoreId)) {
      handleSwitchStore(accessibleStores[0].id);
    }
  }, [accessibleStores, activeStoreId, handleSwitchStore]);

  const handleCreateStore = async (payload: {
    name: string;
    shortName?: string;
    color?: StoreColor;
  }) => {
    if (!lanBaseUrl) throw new Error('Disponible solo en la PC Principal (Servidor).');
    const res = await apiCreateStore(lanBaseUrl, payload);
    if (Array.isArray(res.stores)) setStores(res.stores);
  };

  const handleUpdateStore = async (
    id: string,
    patch: { name?: string; shortName?: string; color?: StoreColor }
  ) => {
    if (!lanBaseUrl) throw new Error('Disponible solo en la PC Principal (Servidor).');
    const res = await apiUpdateStore(lanBaseUrl, id, patch);
    if (Array.isArray(res.stores)) setStores(res.stores);
  };

  const handleDeleteStore = async (id: string) => {
    if (!lanBaseUrl) throw new Error('Disponible solo en la PC Principal (Servidor).');
    const res = await apiDeleteStore(lanBaseUrl, id);
    if (Array.isArray(res.stores)) setStores(res.stores);
    if (id === activeStoreId && res.stores[0]) {
      handleSwitchStore(res.stores[0].id);
    }
  };

  const currentSectionLabel = useMemo(() => {
    if (activeTab === 'inicio') return 'Inicio';
    const sub = verdurasSubItems.find((x) => x.id === activeTab);
    if (sub) return `Control Verduras · ${sub.label}`;
    const main = mainNavItems.find((x) => x.id === activeTab);
    return main?.label ?? 'Control Verduras';
  }, [activeTab, verdurasSubItems, mainNavItems]);

  const mobileNavItems = useMemo(
    () =>
      [
        hasPerm('inicio')
          ? { id: 'inicio' as TabId, label: 'Inicio', icon: <Home className="h-5 w-5" />, activeClass: 'text-emerald-700' }
          : null,
        hasPerm('verdurasResumen')
          ? { id: 'verduras_resumen' as TabId, label: 'Verduras', icon: <Leaf className="h-5 w-5" />, activeClass: 'text-emerald-700' }
          : null,
        hasPerm('carne')
          ? { id: 'carne' as TabId, label: 'Carne', icon: <Beef className="h-5 w-5" />, activeClass: 'text-rose-700' }
          : null,
        hasPerm('ventas')
          ? { id: 'ventas' as TabId, label: 'Ventas', icon: <ReceiptText className="h-5 w-5" />, activeClass: 'text-indigo-700' }
          : null,
        hasPerm('efectivo')
          ? { id: 'efectivo' as TabId, label: 'Efectivo', icon: <Banknote className="h-5 w-5" />, activeClass: 'text-teal-700' }
          : null,
        hasPerm('comparacion')
          ? { id: 'comparacion' as TabId, label: 'Precios', icon: <Scale className="h-5 w-5" />, activeClass: 'text-sky-700' }
          : null,
      ].filter((x): x is NonNullable<typeof x> => x !== null),
    [hasPerm]
  );

  const modalProductCosts = modalProduct
    ? getProductCostHistory(costHistory, modalProduct.id)
    : [];

  const lanBadgeText =
    connectionStatus === 'connected'
      ? lanConfig?.role === 'host'
        ? `Servidor LAN${networkInfo?.ips?.[0] ? ` · ${networkInfo.ips[0]}` : ''}`
        : `LAN Conectado (${clientsCount})`
      : connectionStatus === 'reconnecting'
        ? 'Reconectando LAN...'
        : connectionStatus === 'connecting'
          ? 'Conectando LAN...'
          : 'Modo Local';

  const lanBadgeColor =
    connectionStatus === 'connected'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-slate-100 text-slate-600 border-slate-200';

  // Mostrar Login real si el control de acceso esta activado y no hay sesion
  if (security.enabled && !currentUser) {
    return (
      <LoginScreen
        lanBaseUrl={lanBaseUrl}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  return (
    <div className="glass-app-bg flex min-h-dvh transition-colors duration-300">
      {/* Desktop Collapsible Glass Sidebar (md and larger) */}
      <aside
        className={`glass-sidebar sticky top-0 hidden h-dvh shrink-0 flex-col transition-all duration-300 md:flex ${
          sidebarCollapsed ? 'w-[76px]' : 'w-64'
        }`}
      >
        <div
          className={`flex items-center border-b border-slate-200/70 py-4 dark:border-white/10 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600/90 text-white shadow-xs">
                <Leaf className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-extrabold leading-tight text-slate-900">
                  MINI SISTEMA
                </h1>
                <p className="truncate text-[10px] font-medium text-slate-500">
                  Gestión Integral · LAN
                </p>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            title={sidebarCollapsed ? 'Expandir barra lateral' : 'Ocultar barra lateral'}
            aria-label={sidebarCollapsed ? 'Expandir barra lateral' : 'Ocultar barra lateral'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white/60 text-slate-600 transition hover:bg-emerald-50 hover:text-emerald-700 dark:border-white/10 dark:bg-slate-800/60 dark:text-slate-300"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1.5 overflow-y-auto p-3">
          {/* Inicio */}
          {hasPerm('inicio') && (
            <button
              type="button"
              title={sidebarCollapsed ? 'Inicio' : undefined}
              onClick={() => setActiveTab('inicio')}
              className={`relative flex w-full items-center rounded-2xl py-2.5 text-sm transition-colors ${
                sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-3.5 text-left'
              } ${
                activeTab === 'inicio'
                  ? 'font-bold text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-900 dark:hover:bg-white/5 dark:hover:text-slate-100'
              }`}
            >
              {activeTab === 'inicio' && (
                <motion.div
                  layoutId="activeSidebarPill"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="absolute inset-0 rounded-2xl border border-emerald-500/30 bg-emerald-500/12 text-emerald-700 shadow-2xs dark:text-emerald-300"
                />
              )}
              <span className="relative z-10 flex items-center gap-3">
                <Home className="h-5 w-5 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">Inicio</span>}
              </span>
            </button>
          )}

          {/* Control Verduras (menu desplegable con submenus) */}
          {verdurasSubItems.length > 0 && (
            <div className="space-y-1">
              <button
                type="button"
                title={sidebarCollapsed ? 'Control Verduras' : undefined}
                onClick={() => {
                  if (sidebarCollapsed) {
                    setActiveTab(verdurasSubItems[0].id);
                  } else {
                    setVerdurasMenuOpen((o) => !o);
                  }
                }}
                className={`flex w-full items-center rounded-2xl py-2.5 text-sm transition-colors ${
                  sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3.5 text-left'
                } ${
                  verdurasSubItems.some((s) => s.id === activeTab)
                    ? 'bg-emerald-500/10 font-bold text-emerald-800 dark:text-emerald-300'
                    : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-900 dark:hover:bg-white/5 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Leaf className="h-5 w-5 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">Control Verduras</span>}
                </span>
                {!sidebarCollapsed && (
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform ${
                      verdurasMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                )}
              </button>

              {!sidebarCollapsed && verdurasMenuOpen && (
                <div className="ml-4 space-y-0.5 border-l-2 border-emerald-200/80 pl-2.5 dark:border-emerald-500/25">
                  {verdurasSubItems.map((sub) => {
                    const active = activeTab === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => setActiveTab(sub.id)}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition ${
                          active
                            ? 'bg-emerald-600 font-bold text-white shadow-2xs'
                            : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/5'
                        }`}
                      >
                        {sub.icon}
                        <span className="truncate">{sub.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Resto de ventanas principales */}
          {mainNavItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={sidebarCollapsed ? item.label : undefined}
                onClick={() => setActiveTab(item.id)}
                className={`relative flex w-full items-center rounded-2xl py-2.5 text-sm transition-colors ${
                  sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-3.5 text-left'
                } ${
                  active
                    ? 'font-bold text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:bg-slate-900/5 hover:text-slate-900 dark:hover:bg-white/5 dark:hover:text-slate-100'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="activeSidebarPill"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    className={`absolute inset-0 rounded-2xl border shadow-2xs ${item.activeClass}`}
                  />
                )}
                <span className="relative z-10 flex items-center gap-3">
                  {item.icon}
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
              </button>
            );
          })}
        </nav>

        <div
          className={`border-t border-slate-200/70 p-3.5 text-xs text-slate-500 dark:border-white/10 ${
            sidebarCollapsed ? 'text-center' : ''
          }`}
        >
          {sidebarCollapsed ? (
            <span
              className="inline-block rounded-lg bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300"
              title={
                isElectron
                  ? `Escritorio PC v${networkInfo?.version || '1.0.0'}`
                  : 'Modo Web / Móvil'
              }
            >
              PC
            </span>
          ) : (
            <>
              <p className="font-semibold text-slate-700">
                {isElectron
                  ? `Escritorio PC v${networkInfo?.version || '1.0.0'}`
                  : 'Modo Web / Móvil'}
              </p>
              <p className="mt-0.5 text-[11px]">
                {connectionStatus === 'connected'
                  ? `Sincronizado (${clientsCount} activos)`
                  : 'Datos guardados en local'}
              </p>
            </>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Glass Header */}
        <header className="glass-header safe-top sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 px-4 py-3 md:px-6">
          {/* Mobile Brand (hidden on desktop since sidebar shows it) */}
          <button
            type="button"
            onClick={() => setActiveTab('inicio')}
            className="flex items-center gap-2.5 text-left md:hidden"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-xs">
              <Leaf className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold leading-tight text-slate-900">
                Control Verduras
              </h1>
              <p className="text-[11px] font-medium text-slate-500">Timote · Valencia</p>
            </div>
          </button>

          {/* Desktop current section title */}
          <div className="hidden items-center gap-2 md:flex">
            <span className="text-sm font-bold text-slate-800">
              {currentSectionLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Selector de Tienda (Multi-Tienda) */}
            <StoreSwitcher
              stores={accessibleStores}
              activeStore={activeStore}
              canManageStores={canManageSecurity}
              onSelectStore={handleSwitchStore}
              onCreateStore={handleCreateStore}
              onUpdateStore={handleUpdateStore}
              onDeleteStore={handleDeleteStore}
              onNotify={showToast}
            />

            {/* Pending offline sync pill */}
            {pendingQueueCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('red')}
                className="flex items-center gap-1.5 rounded-full border border-purple-200 bg-purple-50 px-2.5 py-1 text-[11px] font-bold text-purple-700 transition hover:bg-purple-100"
                title="Cambios pendientes por sincronizar con la PC Principal"
              >
                <Clock className="h-3 w-3" />
                <span>
                  {pendingQueueCount} pendiente{pendingQueueCount === 1 ? '' : 's'}
                </span>
              </button>
            )}

            {/* Update ready button */}
            {updateStatus.status === 'downloaded' && (
              <button
                type="button"
                onClick={() => window.electronAPI?.installUpdate()}
                className="flex items-center gap-1.5 rounded-full bg-indigo-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-800"
              >
                <DownloadCloud className="h-3.5 w-3.5" />
                Actualizar v{updateStatus.version}
              </button>
            )}

            {/* LAN status pill */}
            <button
              type="button"
              onClick={() => setActiveTab('red')}
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition hover:opacity-90 sm:flex ${lanBadgeColor}`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  connectionStatus === 'connected'
                    ? 'bg-emerald-500'
                    : connectionStatus === 'reconnecting'
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
                }`}
              />
              {lanBadgeText}
            </button>

            {/* User switcher pill */}
            <button
              type="button"
              onClick={security.enabled ? undefined : handleQuickChangeUserName}
              className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
              title={security.enabled ? `Sesión: ${currentUser?.displayName}` : 'Cambiar nombre de usuario / estación'}
            >
              <User className="h-3.5 w-3.5 text-emerald-700" />
              <span className="max-w-24 truncate">
                {security.enabled && currentUser ? currentUser.displayName : userName || 'Usuario'}
              </span>
            </button>

            {security.enabled && currentUser && (
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                title="Cerrar sesión"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Salir</span>
              </button>
            )}

            {/* Dark/Light switch */}
            <button
              type="button"
              role="switch"
              aria-checked={darkMode}
              aria-label={darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              onClick={() => setDarkMode((prev) => !prev)}
              className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-300"
            >
              {darkMode ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span>Claro</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-slate-600" />
                  <span>Oscuro</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Main Content Workspace with fluid page transitions */}
        <main className="flex-1 overflow-y-auto px-4 pt-5 pb-24 md:px-6 md:pb-8">
          <div className="mx-auto max-w-6xl">
            <AnimatePresence mode="wait">
              <motion.div
                key={`${activeTab}:${activeTab === 'efectivo' || activeTab === 'usuarios' || activeTab === 'red' ? 'global' : activeStoreId}`}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                {activeTab === 'inicio' && hasPerm('inicio') && (
                  <HomeOverviewView
                    userName={currentUser?.displayName || userName || 'Usuario'}
                    userRoleLabel={
                      currentUser?.role === 'admin'
                        ? 'Administrador'
                        : security.enabled
                          ? 'Operador'
                          : isHostServer
                            ? 'Servidor Principal'
                            : 'Estación'
                    }
                    permissions={effectivePerms}
                    securityEnabled={security.enabled}
                    canUpdateData={canUpdateData}
                    connectionLabel={lanBadgeText}
                    a2Meta={a2Meta}
                    salesMeta={salesMeta}
                    purchasesMeta={purchasesMeta}
                    activeStore={activeStore}
                    movements={movements}
                    comparisons={priceComparisons}
                    meatReconciliations={meatReconciliations}
                    cashMarkets={cashMarkets}
                    cashMovements={cashMovements}
                    onNavigate={setActiveTab}
                    onOpenDataSync={() => setA2SyncModalOpen(true)}
                  />
                )}

                {activeTab === 'verduras_resumen' && hasPerm('verdurasResumen') && (
                  <DashboardView
                    movements={movements}
                    productCount={products.length}
                    onNavigate={setActiveTab}
                    onEditMovement={handleEditMovement}
                    onDeleteMovement={handleDeleteMovement}
                  />
                )}

                {activeTab === 'merma' && hasPerm('merma') && (
                  <MovementEntryView
                    type="merma"
                    products={products}
                    movements={movements}
                    costHistory={costHistory}
                    selectedDate={mermaDate}
                    onDateChange={setMermaDate}
                    onSelectProduct={(p) => handleOpenNewEntry('merma', p)}
                    onOpenCostHistory={setCostModalProduct}
                    onDeleteMovement={handleDeleteMovement}
                    onEditMovement={handleEditMovement}
                  />
                )}

                {activeTab === 'recepcion' && hasPerm('recepcion') && (
                  <MovementEntryView
                    type="recepcion"
                    supplier={recepcionSupplier}
                    onSupplierChange={setRecepcionSupplier}
                    products={products}
                    movements={movements}
                    costHistory={costHistory}
                    selectedDate={recepcionDate}
                    onDateChange={setRecepcionDate}
                    onSelectProduct={(p) => handleOpenNewEntry('recepcion', p)}
                    onOpenCostHistory={setCostModalProduct}
                    onDeleteMovement={handleDeleteMovement}
                    onEditMovement={handleEditMovement}
                  />
                )}

                {activeTab === 'excel' && hasPerm('excel') && (
                  <ExportView
                    movements={movements}
                    products={products}
                    costHistory={costHistory}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'comparacion' && hasPerm('comparacion') && (
                  <PriceComparisonView
                    lanBaseUrl={lanBaseUrl}
                    canUpdateData={canUpdateData}
                    a2Meta={a2Meta}
                    a2CatalogVersion={a2CatalogVersion}
                    products={products}
                    costHistory={costHistory}
                    comparisons={priceComparisons}
                    onOpenA2Sync={() => setA2SyncModalOpen(true)}
                    onSaveComparison={handleSaveComparison}
                    onUpdateComparison={handleUpdateComparison}
                    onDeleteComparison={handleDeleteComparison}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'carne' && hasPerm('carne') && (
                  <MeatReconciliationView
                    lanBaseUrl={lanBaseUrl}
                    salesMeta={salesMeta}
                    reconciliations={meatReconciliations}
                    cutsCatalog={meatCutsCatalog}
                    onSaveReconciliation={handleSaveMeatReconciliation}
                    onDeleteReconciliation={handleDeleteMeatReconciliation}
                    onSaveCutsCatalog={handleSaveMeatCutsCatalog}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'ventas' && hasPerm('ventas') && (
                  <SalesRegistryView
                    lanBaseUrl={lanBaseUrl}
                    canUpdateData={canUpdateData}
                    canAuditSales={hasPerm('auditoriaVentas')}
                    userName={currentUser?.displayName || userName || 'Usuario'}
                    a2Meta={a2Meta}
                    salesMeta={salesMeta}
                    salesVersion={salesVersion}
                    onOpenDataSync={() => setA2SyncModalOpen(true)}
                    onOpenProductProfile={(code) => setProfileProductCode(code)}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'cuadre_caja' && hasPerm('cuadreCaja') && (
                  <RegisterClosureView
                    lanBaseUrl={lanBaseUrl}
                    canUpdateData={canUpdateData}
                    userName={currentUser?.displayName || userName || 'Usuario'}
                    salesVersion={salesVersion}
                    onOpenDataSync={() => setA2SyncModalOpen(true)}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'compras' && hasPerm('compras') && (
                  <PurchasesView
                    lanBaseUrl={lanBaseUrl}
                    canUpdateData={canUpdateData}
                    purchasesMeta={purchasesMeta}
                    purchasesVersion={purchasesVersion}
                    onOpenDataSync={() => setA2SyncModalOpen(true)}
                    onOpenProductProfile={(code) => setProfileProductCode(code)}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'productos' && hasPerm('productos') && (
                  <ProductMasterView
                    lanBaseUrl={lanBaseUrl}
                    a2CatalogVersion={a2CatalogVersion}
                    salesVersion={salesVersion}
                    purchasesVersion={purchasesVersion}
                    onOpenProductProfile={(code) => setProfileProductCode(code)}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'efectivo' && hasPerm('efectivo') && (
                  <CashControlView
                    markets={cashMarkets}
                    movements={cashMovements}
                    userName={currentUser?.displayName || userName}
                    onAddMarket={handleAddCashMarket}
                    onDeleteMarket={handleDeleteCashMarket}
                    onAddMovement={handleAddCashMovement}
                    onDeleteMovement={handleDeleteCashMovement}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'catalogo' && hasPerm('catalogo') && (
                  <CatalogView
                    products={products}
                    costHistory={costHistory}
                    onAddProduct={handleAddProduct}
                    onUpdateProduct={handleUpdateProduct}
                    onDeleteProduct={handleDeleteProduct}
                    onOpenCostHistory={setCostModalProduct}
                    onOpenA2Sync={() => setA2SyncModalOpen(true)}
                    canUpdateData={canUpdateData}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'usuarios' && hasPerm('usuarios') && (
                  <UsersPermissionsView
                    canManageSecurity={canManageSecurity}
                    security={security}
                    stores={stores}
                    onToggleEnabled={handleToggleSecurity}
                    onCreateUser={handleCreateUser}
                    onUpdateUser={handleUpdateUser}
                    onDeleteUser={handleDeleteUser}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'historial' && hasPerm('historial') && (
                  <HistoryView
                    movements={movements}
                    onEditMovement={handleEditMovement}
                    onDeleteMovement={handleDeleteMovement}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'red' && hasPerm('red') && (
                  <LanSettingsView
                    isElectron={isElectron}
                    config={lanConfig}
                    networkInfo={networkInfo}
                    connectionStatus={connectionStatus}
                    clientsCount={clientsCount}
                    connectedUsers={connectedUsers}
                    pendingQueueCount={pendingQueueCount}
                    isSyncingQueue={isSyncingQueue}
                    userName={userName}
                    updateStatus={updateStatus}
                    onUserNameChange={handleUserNameFromSettings}
                    onSaveLanConfig={handleSaveLanConfig}
                    onManualSync={() => {
                      if (lanBaseUrl) syncPendingQueue(lanBaseUrl, true);
                    }}
                    onCheckUpdates={() => window.electronAPI?.checkForUpdates()}
                    onInstallUpdate={() => window.electronAPI?.installUpdate()}
                    onNotify={showToast}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        {/* Mobile Bottom Navigation Bar (hidden on desktop md+) */}
        <nav className="glass-header safe-bottom fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200/70 px-2 pt-1.5 md:hidden">
          <div className="mx-auto grid max-w-md grid-cols-6 gap-1">
            {mobileNavItems.map((item) => {
              const isActive =
                activeTab === item.id || (activeTab === 'historial' && item.id === 'inicio');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex flex-col items-center justify-center rounded-xl py-1.5 transition ${
                    isActive
                      ? `${item.activeClass} font-bold`
                      : 'text-slate-400 hover:text-slate-600'
                  }`}
                >
                  {item.icon}
                  <span className="mt-0.5 text-[10px]">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Initial LAN Setup Modal (Electron first run) */}
        {lanConfig && (
          <LanSetupModal
            isOpen={showSetupModal}
            initialConfig={lanConfig}
            networkInfo={networkInfo}
            onComplete={handleSaveLanConfig}
          />
        )}

        {/* Entry Modal */}
        <EntryModal
          isOpen={modalOpen}
          type={modalType}
          supplier={recepcionSupplier}
          product={modalProduct}
          defaultDate={modalType === 'merma' ? mermaDate : recepcionDate}
          latestCost={modalProduct ? getLatestCost(costHistory, modalProduct.id) : undefined}
          costCount={modalProductCosts.length}
          editingMovement={editingMovement}
          onClose={() => {
            setModalOpen(false);
            setEditingMovement(null);
          }}
          onOpenCostHistory={(p) => setCostModalProduct(p)}
          onSave={handleSaveEntry}
        />

        {/* Cost History Modal */}
        <CostHistoryModal
          isOpen={Boolean(costModalProduct)}
          product={costModalProduct}
          history={
            costModalProduct ? getProductCostHistory(costHistory, costModalProduct.id) : []
          }
          onClose={() => setCostModalProduct(null)}
          onAddCost={handleAddCostRecord}
          onDeleteCost={handleDeleteCostRecord}
        />

        {/* Data Sync Modal */}
        <A2SyncModal
          isOpen={a2SyncModalOpen}
          canUpdateData={canUpdateData}
          lanBaseUrl={lanBaseUrl}
          activeStore={activeStore}
          lastA2Folder={lanConfig?.lastA2Folder}
          a2Meta={a2Meta}
          salesMeta={salesMeta}
          purchasesMeta={purchasesMeta}
          products={products}
          costHistory={costHistory}
          userName={userName}
          onClose={() => setA2SyncModalOpen(false)}
          onA2Imported={handleA2Imported}
          onApplyVerduras={handleApplyA2Verduras}
          onNotify={showToast}
        />

        {/* Ficha 360° de Producto (global, accesible desde Compras, Productos y Ventas) */}
        <ProductProfileModal
          lanBaseUrl={lanBaseUrl}
          productCode={profileProductCode}
          onClose={() => setProfileProductCode(null)}
          onNotify={showToast}
        />

        {/* Toast Notification */}
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.message}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className="pointer-events-none fixed bottom-20 left-1/2 z-50 w-[90%] max-w-sm -translate-x-1/2 md:bottom-6"
            >
              <div
                className={`rounded-2xl px-4 py-3 text-center text-xs font-bold text-white shadow-lg ${
                  toast.variant === 'error' ? 'bg-rose-600' : 'bg-slate-900'
                }`}
              >
                {toast.message}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

export default App;
