import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FolderOpen,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  A2CatalogMeta,
  A2Product,
  CostRecord,
  Product,
  PurchasesHistoryMeta,
  SalesHistoryMeta,
  StoreInfo,
  VerduraA2SyncUpdate,
} from '../types';
import { STORE_COLOR_STYLES } from './StoreSwitcher';
import { formatCost, formatDateDisplay, getLatestCost, getTodayISO, normalizeText } from '../utils/storage';
import { apiGetA2Verduras } from '../utils/lanClient';
import { useScrollLock } from '../utils/useScrollLock';

interface A2SyncModalProps {
  isOpen: boolean;
  canUpdateData: boolean;
  lanBaseUrl: string | null;
  activeStore?: StoreInfo | null;
  lastA2Folder?: string;
  a2Meta: A2CatalogMeta | null;
  salesMeta: SalesHistoryMeta | null;
  purchasesMeta?: PurchasesHistoryMeta | null;
  products: Product[];
  costHistory: CostRecord[];
  userName: string;
  onClose: () => void;
  onA2Imported: (result: {
    storeId?: string;
    stores?: StoreInfo[];
    meta: A2CatalogMeta;
    salesMeta?: SalesHistoryMeta | null;
    purchasesMeta?: PurchasesHistoryMeta | null;
    lastA2Folder: string;
    comparisonsUpdated: boolean;
  }) => void;
  onApplyVerduras: (updates: VerduraA2SyncUpdate[]) => Promise<void>;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

const NOISE_TOKENS = new Set([
  'kg',
  'kilo',
  'kilos',
  'und',
  'unid',
  'unidad',
  'gr',
  'g',
  'lb',
  'de',
  'la',
  'el',
  'los',
  'las',
  'para',
  'con',
  'en',
]);

function normalizeMatchName(raw: string): string {
  let s = normalizeText(raw)
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\blechosa\b/g, 'lechoza')
    .replace(/\bauyama\b/g, 'auyama')
    .replace(/\baji\s+dulce\b/g, 'aji dulce');

  const tokens = s
    .split(/\s+/)
    .filter((t) => t && !NOISE_TOKENS.has(t));
  return tokens.join(' ').trim();
}

function findBestA2Match(product: Product, a2Verduras: A2Product[]): A2Product | undefined {
  if (a2Verduras.length === 0) return undefined;

  // 1. Vinculo exacto guardado previamente por codigo de a2
  if (product.a2Code) {
    const byCode = a2Verduras.find((a) => a.code === product.a2Code);
    if (byCode) return byCode;
  }

  const pNorm = normalizeMatchName(product.name);
  if (!pNorm) return undefined;

  // 2. Coincidencia exacta normalizada
  const exact = a2Verduras.find((a) => normalizeMatchName(a.name) === pNorm);
  if (exact) return exact;

  // 3. Coincidencia por tokens
  const pTokens = pNorm.split(' ').filter(Boolean);
  let bestItem: A2Product | undefined;
  let bestScore = 0;

  for (const cand of a2Verduras) {
    const cNorm = normalizeMatchName(cand.name);
    if (!cNorm) continue;
    const cTokens = cNorm.split(' ').filter(Boolean);
    const pSet = new Set(pTokens);
    const cSet = new Set(cTokens);
    let common = 0;
    for (const t of pSet) {
      if (cSet.has(t)) common += 1;
    }
    if (common === 0) continue;

    // Requiere coincidencia fuerte para evitar falsos positivos
    const overlapP = common / pSet.size;
    const overlapC = common / cSet.size;
    const score = overlapP * 0.65 + overlapC * 0.35;
    if (overlapP === 1 && cSet.size === pSet.size + 1) {
      if (score + 0.1 > bestScore) {
        bestScore = score + 0.1;
        bestItem = cand;
      }
    } else if (score >= 0.78 && score > bestScore) {
      bestScore = score;
      bestItem = cand;
    }
  }

  return bestItem;
}

export const A2SyncModal: React.FC<A2SyncModalProps> = ({
  isOpen,
  canUpdateData,
  lanBaseUrl,
  activeStore,
  lastA2Folder,
  a2Meta,
  salesMeta,
  purchasesMeta,
  products,
  costHistory,
  userName,
  onClose,
  onA2Imported,
  onApplyVerduras,
  onNotify,
}) => {
  const [loadingFolder, setLoadingFolder] = useState(false);
  const [applying, setApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [importedMeta, setImportedMeta] = useState<A2CatalogMeta | null>(null);
  const [importedSalesMeta, setImportedSalesMeta] = useState<SalesHistoryMeta | null>(null);
  const [importedPurchasesMeta, setImportedPurchasesMeta] = useState<PurchasesHistoryMeta | null>(null);
  const [a2Verduras, setA2Verduras] = useState<A2Product[]>([]);
  const [selectedFolderLabel, setSelectedFolderLabel] = useState('');

  const [matchMap, setMatchMap] = useState<Record<string, string>>({});
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});
  const [searchFilter, setSearchFilter] = useState('');
  const [onlyMatched, setOnlyMatched] = useState(true);

  const activeMeta = importedMeta || a2Meta;
  const activeSalesMeta = importedSalesMeta || salesMeta;
  const activePurchasesMeta = importedPurchasesMeta || purchasesMeta || null;

  // Map rapido de productos de a2 (verduras) por codigo
  const a2VerdurasByCode = useMemo(() => {
    const map = new Map<string, A2Product>();
    for (const item of a2Verduras) {
      map.set(item.code, item);
    }
    return map;
  }, [a2Verduras]);

  const sortedProducts = useMemo(
    () => [...products].sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [products]
  );

  const sortedA2Verduras = useMemo(
    () => [...a2Verduras].sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [a2Verduras]
  );

  const initMatches = (items: A2Product[]) => {
    const nextMatch: Record<string, string> = {};
    const nextChecked: Record<string, boolean> = {};
    for (const p of sortedProducts) {
      const m = findBestA2Match(p, items);
      if (m) {
        nextMatch[p.id] = m.code;
        nextChecked[p.id] = true;
      } else {
        nextMatch[p.id] = '';
        nextChecked[p.id] = false;
      }
    }
    setMatchMap(nextMatch);
    setCheckedMap(nextChecked);
  };

  // Limpiar estado local al cambiar de tienda
  useEffect(() => {
    setImportedMeta(null);
    setImportedSalesMeta(null);
    setImportedPurchasesMeta(null);
    setA2Verduras([]);
    setSelectedFolderLabel('');
    setErrorMsg('');
  }, [activeStore?.id]);

  // Cargar verduras de a2 ya cacheadas en el servidor LAN al abrir el modal
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (lanBaseUrl && a2Meta && a2Verduras.length === 0) {
      apiGetA2Verduras(lanBaseUrl)
        .then((res) => {
          if (Array.isArray(res.items) && res.items.length > 0) {
            setA2Verduras(res.items);
            initMatches(res.items);
          }
        })
        .catch(() => {
          // ignore if server unreachable
        });
    }
  }, [isOpen, lanBaseUrl, a2Meta, activeStore?.id]);

  useScrollLock(isOpen);

  if (!isOpen) return null;

  const handleSelectAndRead = async () => {
    if (!canUpdateData || !window.electronAPI?.selectA2Folder || !window.electronAPI?.importA2Folder) {
      setErrorMsg('Solo la PC Principal (Servidor) puede actualizar la data.');
      return;
    }

    setErrorMsg('');
    const storeFolder = activeStore?.lastA2Folder || lastA2Folder;
    try {
      const pick = await window.electronAPI.selectA2Folder(storeFolder);
      if (pick.canceled || !pick.folderPath) return;

      setLoadingFolder(true);
      setSelectedFolderLabel(pick.folderPath);

      const res = await window.electronAPI.importA2Folder({
        folderPath: pick.folderPath,
        storeId: activeStore?.id || 'europa',
        lanBaseUrl,
      });

      setImportedMeta(res.meta);
      if (res.salesMeta) setImportedSalesMeta(res.salesMeta);
      if (res.purchasesMeta) setImportedPurchasesMeta(res.purchasesMeta);
      setA2Verduras(res.verdurasItems || []);
      initMatches(res.verdurasItems || []);
      onA2Imported({
        storeId: res.storeId,
        stores: res.stores,
        meta: res.meta,
        salesMeta: res.salesMeta || null,
        purchasesMeta: res.purchasesMeta || null,
        lastA2Folder: res.lastA2Folder,
        comparisonsUpdated: res.comparisonsUpdated,
      });
      onNotify(
        `Data actualizada: ${res.meta.totalCount.toLocaleString('es-VE')} productos indexados${
          res.salesMeta ? ` · ${res.salesMeta.totalDays} días de ventas` : ''
        }${
          res.purchasesMeta ? ` · ${res.purchasesMeta.totalInvoices} facturas de compra` : ''
        }${res.comparisonsUpdated ? ' · comparaciones refrescadas' : ''}.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error leyendo la carpeta de datos.';
      setErrorMsg(msg);
      onNotify(msg, 'error');
    } finally {
      setLoadingFolder(false);
    }
  };

  const matchedCount = sortedProducts.filter((p) => Boolean(matchMap[p.id])).length;
  const selectedUpdates = sortedProducts
    .filter((p) => checkedMap[p.id] && matchMap[p.id] && a2VerdurasByCode.has(matchMap[p.id]))
    .map<VerduraA2SyncUpdate>((p) => {
      const a2 = a2VerdurasByCode.get(matchMap[p.id])!;
      return {
        productId: p.id,
        a2Code: a2.code,
        cost: a2.cost,
        utilityPercent: a2.utilityPercent,
        salePrice: a2.salePrice,
        date: getTodayISO(),
        createdBy: userName.trim() ? `${userName.trim()} (Sync)` : 'Sync data',
      };
    });

  const visibleProducts = sortedProducts.filter((p) => {
    if (onlyMatched && !matchMap[p.id]) return false;
    const q = normalizeText(searchFilter);
    if (!q) return true;
    const matchedCode = matchMap[p.id];
    const matchedName = matchedCode ? a2VerdurasByCode.get(matchedCode)?.name || '' : '';
    return (
      normalizeText(p.name).includes(q) || normalizeText(matchedName).includes(q)
    );
  });

  const handleToggleAllVisible = (checked: boolean) => {
    setCheckedMap((prev) => {
      const next = { ...prev };
      for (const p of visibleProducts) {
        if (matchMap[p.id]) {
          next[p.id] = checked;
        }
      }
      return next;
    });
  };

  const handleApply = async () => {
    if (selectedUpdates.length === 0) return;
    setApplying(true);
    try {
      await onApplyVerduras(selectedUpdates);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudieron actualizar las verduras.';
      setErrorMsg(msg);
      onNotify(msg, 'error');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-xs md:p-6">
      <div className="glass-card flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-white/10">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Actualizar data del sistema
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Lectura 100% segura en modo solo lectura. Solo la PC Principal (Servidor) puede actualizar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Banner de tienda destino */}
          {activeStore && (
            <div
              className={`flex items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-xs font-extrabold ${
                (STORE_COLOR_STYLES[activeStore.color || 'emerald'] || STORE_COLOR_STYLES.emerald).pill
              }`}
            >
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  (STORE_COLOR_STYLES[activeStore.color || 'emerald'] || STORE_COLOR_STYLES.emerald).dot
                }`}
              />
              <span>
                Actualizando data exclusivamente de: <u>{activeStore.name}</u>
              </span>
            </div>
          )}

          {/* Selector de carpeta */}
          <div className="flex flex-col gap-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-emerald-500/20 dark:bg-emerald-950/30">
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                Elige la carpeta donde copiaste los archivos de datos (.dat o .dbk)
              </p>
              <p className="truncate text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                {selectedFolderLabel || activeStore?.lastA2Folder || lastA2Folder || activeMeta?.sourcePath
                  ? `Última ruta: ${selectedFolderLabel || activeStore?.lastA2Folder || activeMeta?.sourcePath || lastA2Folder}`
                  : 'Incluye Sinventario, a2InvCostosPrecios (o SFixed.dat + SFixed.blb en versiones clásicas), Scategoria, SDetalleVenta, SOperacionInv (y opcionales SDetalleCompra, Sproveedor, Sdepositos para Compras; SOperacionInv.blb, SCierresCaja, SFormasPago, SInstitucion, Susuarios para Cuadre de Cajas).'}
              </p>
              {activeMeta?.importedAt && (
                <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                  Última actualización:{' '}
                  {new Date(activeMeta.importedAt).toLocaleString('es-VE')}
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={loadingFolder || !canUpdateData}
              onClick={handleSelectAndRead}
              className="flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loadingFolder ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Actualizando data...
                </>
              ) : (
                <>
                  <FolderOpen className="h-4 w-4" />
                  Seleccionar carpeta de datos
                </>
              )}
            </button>
          </div>

          {!canUpdateData && (
            <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <p>
                Solo la <strong>PC Principal (Servidor)</strong> puede actualizar la data para
                evitar errores o sobrescrituras accidentales desde los equipos conectados.
              </p>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <p>{errorMsg}</p>
            </div>
          )}

          {/* Resumen KPI */}
          {(activeMeta || activeSalesMeta) && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {activeMeta && (
                <>
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-slate-800/50">
                    <p className="text-[11px] font-semibold text-slate-500">
                      Catálogo General
                    </p>
                    <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-slate-100">
                      {activeMeta.generalCount.toLocaleString('es-VE')}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Indexado en servidor (máx. 50/pág)
                    </p>
                  </div>
                  <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-3 dark:border-emerald-500/20 dark:bg-emerald-950/30">
                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      Verduras y Hortalizas
                    </p>
                    <p className="mt-1 text-xl font-extrabold text-emerald-800 dark:text-emerald-200">
                      {activeMeta.verdurasCount.toLocaleString('es-VE')}
                    </p>
                    <p className="text-[10px] text-emerald-700/80 dark:text-emerald-400">
                      Costos sin IVA, utilidad % y precio con IVA
                    </p>
                  </div>
                  <div className="rounded-2xl border border-purple-200/80 bg-purple-50/70 p-3 dark:border-purple-500/20 dark:bg-purple-950/30">
                    <p className="text-[11px] font-semibold text-purple-700 dark:text-purple-300">
                      Coincidencias Verduras
                    </p>
                    <p className="mt-1 text-xl font-extrabold text-purple-800 dark:text-purple-200">
                      {matchedCount} / {sortedProducts.length}
                    </p>
                    <p className="text-[10px] text-purple-700/80 dark:text-purple-400">
                      {selectedUpdates.length} marcadas para aplicar
                    </p>
                  </div>
                </>
              )}
              {activeSalesMeta && (
                <div className="rounded-2xl border border-sky-200/80 bg-sky-50/70 p-3 dark:border-sky-500/20 dark:bg-sky-950/30">
                  <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                    Registro de Ventas
                  </p>
                  <p className="mt-1 text-xl font-extrabold text-sky-900 dark:text-sky-100">
                    {activeSalesMeta.totalDays} días
                  </p>
                  <p className="text-[10px] text-sky-700/90 dark:text-sky-300">
                    {activeSalesMeta.minDate
                      ? `${formatDateDisplay(activeSalesMeta.minDate)} al ${formatDateDisplay(activeSalesMeta.maxDate)} · sin duplicados`
                      : 'Sin registros'}
                  </p>
                </div>
              )}
              {activePurchasesMeta && (
                <div className="rounded-2xl border border-teal-200/80 bg-teal-50/70 p-3 dark:border-teal-500/20 dark:bg-teal-950/30">
                  <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                    Compras e Ingresos
                  </p>
                  <p className="mt-1 text-xl font-extrabold text-teal-900 dark:text-teal-100">
                    {activePurchasesMeta.totalInvoices} fact.
                  </p>
                  <p className="text-[10px] text-teal-700/90 dark:text-teal-300">
                    {activePurchasesMeta.activeSuppliersCount} prov. activos · {activePurchasesMeta.pendingOrdersCount} OC pend.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Vista previa de emparejamiento de Verduras */}
          {a2Verduras.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-emerald-700" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Vista previa: actualizar costos, utilidad y precio de Verduras
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchFilter}
                      onChange={(e) => setSearchFilter(e.target.value)}
                      placeholder="Buscar verdura..."
                      className="w-44 rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setOnlyMatched((v) => !v)}
                    className={`rounded-xl border px-3 py-1.5 text-[11px] font-bold transition ${
                      onlyMatched
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {onlyMatched ? 'Solo coincidentes' : 'Mostrar todas'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleAllVisible(true)}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Marcar todas
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleAllVisible(false)}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Desmarcar
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10">
                <div className="max-h-80 overflow-auto">
                  <table className="w-full min-w-[760px] text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <tr>
                        <th className="w-10 px-3 py-2 text-center">✓</th>
                        <th className="px-3 py-2">Verdura en Control</th>
                        <th className="px-3 py-2">Vínculo en catálogo (recordado)</th>
                        <th className="px-3 py-2 text-right">Costo</th>
                        <th className="px-3 py-2 text-right">Utilidad %</th>
                        <th className="px-3 py-2 text-right">Precio Venta</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
                      {visibleProducts.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">
                            No hay verduras para mostrar con este filtro. Prueba pulsar &quot;Mostrar todas&quot; para vincular manualmente.
                          </td>
                        </tr>
                      ) : (
                        visibleProducts.map((p) => {
                          const linkedCode = matchMap[p.id] || '';
                          const a2 = linkedCode ? a2VerdurasByCode.get(linkedCode) : undefined;
                          const latestCost = getLatestCost(costHistory, p.id);
                          const isChecked = Boolean(checkedMap[p.id] && a2);

                          return (
                            <tr
                              key={p.id}
                              className={
                                isChecked
                                  ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                                  : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                              }
                            >
                              <td className="px-3 py-2 text-center">
                                <input
                                  type="checkbox"
                                  disabled={!a2}
                                  checked={isChecked}
                                  onChange={(e) =>
                                    setCheckedMap((prev) => ({
                                      ...prev,
                                      [p.id]: e.target.checked,
                                    }))
                                  }
                                  className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <p className="font-bold text-slate-800 dark:text-slate-100">
                                  {p.name}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                  {p.category} · {p.defaultUnit}
                                </p>
                              </td>
                              <td className="px-3 py-2">
                                <select
                                  value={linkedCode}
                                  onChange={(e) => {
                                    const code = e.target.value;
                                    setMatchMap((prev) => ({ ...prev, [p.id]: code }));
                                    setCheckedMap((prev) => ({ ...prev, [p.id]: Boolean(code) }));
                                  }}
                                  className="w-full max-w-[260px] rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800 outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
                                >
                                  <option value="">— Sin vincular —</option>
                                  {sortedA2Verduras.map((item) => (
                                    <option key={item.code} value={item.code}>
                                      {item.name} ({formatCost(item.salePrice)})
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                <span className="text-slate-400">
                                  {latestCost ? formatCost(latestCost.cost) : '—'}
                                </span>
                                {a2 && (
                                  <>
                                    <span className="mx-1 text-slate-300">→</span>
                                    <span className="text-emerald-700 dark:text-emerald-300">
                                      {formatCost(a2.cost)}
                                    </span>
                                  </>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                <span className="text-slate-400">
                                  {p.utilityPercent !== undefined ? `${p.utilityPercent}%` : '—'}
                                </span>
                                {a2 && (
                                  <>
                                    <span className="mx-1 text-slate-300">→</span>
                                    <span className="text-emerald-700 dark:text-emerald-300">
                                      {a2.utilityPercent}%
                                    </span>
                                  </>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-900 dark:text-slate-100">
                                {a2 ? formatCost(a2.salePrice) : '—'}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {a2Verduras.length === 0 && !activeMeta && (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 py-10 text-center dark:border-white/10">
              <RefreshCw className="h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                Aún no has cargado una carpeta de datos
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Pulsa &quot;Seleccionar carpeta de datos&quot; y elige la carpeta con los archivos copiados. Al instante se actualizará el catálogo, las ventas y tus verduras.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 px-5 py-3.5 dark:border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
          >
            Cerrar (mantener solo Catálogo General actualizado)
          </button>

          {a2Verduras.length > 0 && (
            <button
              type="button"
              disabled={applying || selectedUpdates.length === 0}
              onClick={handleApply}
              className="flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {applying ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Actualizando verduras...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Aplicar a Verduras seleccionadas ({selectedUpdates.length})
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
