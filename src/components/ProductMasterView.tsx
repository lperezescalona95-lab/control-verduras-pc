import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileSpreadsheet,
  History,
  Loader2,
  PackageSearch,
  Search,
  Tag,
  TrendingDown,
  TrendingUp,
  Truck,
} from 'lucide-react';
import type {
  ProductMasterItem,
  ProductMasterResponse,
  PurchaseAlertLevel,
} from '../types';
import {
  apiGetProductMaster,
  apiGetProductMasterExport,
} from '../utils/lanClient';
import {
  exportProductMasterToExcel,
  exportProductMasterToPdf,
} from '../utils/purchasesExport';
import { formatBs, formatCost, formatDateDisplay, formatQuantity } from '../utils/storage';
import { SearchablePicker } from './SearchablePicker';

interface ProductMasterViewProps {
  lanBaseUrl: string | null;
  a2CatalogVersion: number;
  salesVersion: number;
  purchasesVersion: number;
  onOpenProductProfile: (code: string) => void;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

const THRESHOLD_STORAGE_KEY = 'mini_sistema_margin_threshold_v1';
const PAGE_SIZE = 50;

function loadThreshold(): number {
  try {
    const raw = localStorage.getItem(THRESHOLD_STORAGE_KEY);
    const n = Number(raw);
    if (raw !== null && Number.isFinite(n) && n >= 0 && n <= 500) return n;
  } catch {
    // ignore
  }
  return 10;
}

function alertChip(level: PurchaseAlertLevel, threshold: number) {
  if (level === 'critical')
    return <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">Crítico</span>;
  if (level === 'low_margin')
    return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">&lt;{threshold}%</span>;
  if (level === 'cost_up')
    return <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800 dark:bg-orange-500/20 dark:text-orange-300"><TrendingUp className="h-3 w-3" />Subió</span>;
  if (level === 'cost_down')
    return <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"><TrendingDown className="h-3 w-3" />Bajó</span>;
  return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">OK</span>;
}

export const ProductMasterView: React.FC<ProductMasterViewProps> = ({
  lanBaseUrl,
  a2CatalogVersion,
  salesVersion,
  purchasesVersion,
  onOpenProductProfile,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [category, setCategory] = useState('all');
  const [supplier, setSupplier] = useState('all');
  const [activity, setActivity] = useState<'all' | 'purchased' | 'sold' | 'with_history' | 'alerts'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'cost_desc' | 'margin_asc' | 'purchased_desc' | 'sold_desc' | 'history_desc'>('name');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [threshold, setThreshold] = useState<number>(() => loadThreshold());
  const [page, setPage] = useState(1);

  const [data, setData] = useState<ProductMasterResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    try {
      localStorage.setItem(THRESHOLD_STORAGE_KEY, String(threshold));
    } catch {
      // ignore
    }
  }, [threshold]);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, category, supplier, activity, sortBy, startDate, endDate, threshold]);

  useEffect(() => {
    if (!lanBaseUrl) return;
    let cancelled = false;
    setLoading(true);
    apiGetProductMaster(lanBaseUrl, {
      startDate,
      endDate,
      category,
      supplier,
      activity,
      q: debouncedQ,
      sortBy,
      threshold,
      page,
      limit: PAGE_SIZE,
    })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          onNotify(err instanceof Error ? err.message : 'Error cargando maestro de productos.', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    lanBaseUrl,
    a2CatalogVersion,
    salesVersion,
    purchasesVersion,
    startDate,
    endDate,
    category,
    supplier,
    activity,
    debouncedQ,
    sortBy,
    threshold,
    page,
    onNotify,
  ]);

  const categoryOptions = useMemo(
    () => [
      { value: 'all', label: 'Todas las categorías' },
      ...(data?.categories || []).map((c) => ({
        value: c.code,
        label: c.name,
        sublabel: `${c.count} prod.`,
      })),
    ],
    [data?.categories]
  );

  const supplierOptions = useMemo(
    () => [
      { value: 'all', label: 'Todos los proveedores' },
      ...(data?.suppliers || []).map((s) => ({
        value: s.code || s.name,
        label: s.name,
      })),
    ],
    [data?.suppliers]
  );

  const handleExport = async (fmt: 'excel' | 'pdf') => {
    if (!lanBaseUrl) return;
    setExporting(true);
    try {
      const exp = await apiGetProductMasterExport(lanBaseUrl, {
        startDate,
        endDate,
        category,
        supplier,
        activity,
        q: debouncedQ,
        sortBy,
        threshold,
      });
      if (fmt === 'excel') {
        await exportProductMasterToExcel({
          items: exp.items,
          startDate,
          endDate,
          latestRate: exp.latestRate,
        });
      } else {
        await exportProductMasterToPdf({ items: exp.items, startDate, endDate });
      }
      onNotify(`Maestro de productos exportado en ${fmt === 'excel' ? 'Excel' : 'PDF'}.`);
    } catch {
      onNotify('No se pudo exportar el maestro de productos.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const items: ProductMasterItem[] = data?.items || [];
  const summary = data?.summary;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-extrabold text-slate-900 dark:text-white">
            <PackageSearch className="h-6 w-6 text-violet-600" />
            Maestro de Productos (360°)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Consulta costos históricos por proveedor, márgenes reales, compras, ventas y módulos vinculados en un solo lugar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs dark:border-amber-500/30 dark:bg-amber-500/10">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
            <span className="font-semibold text-amber-800 dark:text-amber-300">Alerta &lt;</span>
            <input
              type="number"
              min={0}
              max={200}
              value={threshold}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0 && v <= 200) setThreshold(v);
              }}
              className="w-11 rounded border border-amber-300 bg-white px-1 py-0.5 text-center text-xs font-extrabold dark:bg-slate-900"
            />
            <span className="font-bold text-amber-800 dark:text-amber-300">%</span>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('excel')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
          >
            <FileDown className="h-3.5 w-3.5" />
            PDF
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            { label: 'Total Catálogo', value: summary.totalCatalog, filter: 'all' as const, color: 'text-slate-900 dark:text-white' },
            { label: 'Con Compras', value: summary.withPurchasesCount, filter: 'purchased' as const, color: 'text-teal-700 dark:text-teal-300' },
            { label: 'Con Ventas', value: summary.withSalesCount, filter: 'sold' as const, color: 'text-sky-700 dark:text-sky-300' },
            { label: 'Con Hist. Costos', value: summary.withHistoryCount, filter: 'with_history' as const, color: 'text-violet-700 dark:text-violet-300' },
            { label: 'Alertas Margen', value: summary.alertsCount, filter: 'alerts' as const, color: 'text-amber-700 dark:text-amber-300' },
          ].map((k) => (
            <button
              key={k.label}
              type="button"
              onClick={() => setActivity(k.filter)}
              className={`glass-card rounded-2xl p-3 text-left transition ${
                activity === k.filter ? 'ring-2 ring-violet-500' : 'hover:opacity-90'
              }`}
            >
              <p className="text-[10px] font-bold uppercase text-slate-500">{k.label}</p>
              <p className={`mt-0.5 text-xl font-extrabold ${k.color}`}>
                {k.value.toLocaleString('es-VE')}
              </p>
            </button>
          ))}
        </div>
      )}

      {/* Filters */}
      <div className="glass-card space-y-3 rounded-2xl p-4">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar nombre, código, referencia, marca o proveedor..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <SearchablePicker
            placeholder="Categoría"
            value={category}
            onChange={setCategory}
            options={categoryOptions}
            icon={<Tag className="h-3.5 w-3.5" />}
            allLabel="Todas las categorías"
          />
          <SearchablePicker
            placeholder="Proveedor"
            value={supplier}
            onChange={setSupplier}
            options={supplierOptions}
            icon={<Truck className="h-3.5 w-3.5" />}
            allLabel="Todos los proveedores"
          />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="name">Orden: A–Z</option>
            <option value="purchased_desc">Mayor compra ($)</option>
            <option value="sold_desc">Mayor venta ($)</option>
            <option value="history_desc">Más registros de costo</option>
            <option value="margin_asc">Menor margen real</option>
            <option value="cost_desc">Mayor costo ($)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-500">Período compras/ventas (opcional):</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          <span className="text-slate-400">—</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setStartDate('');
                setEndDate('');
              }}
              className="rounded-lg px-2 py-1 font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Limpiar fechas
            </button>
          )}
          {data?.latestRate ? (
            <span className="ml-auto text-[11px] font-semibold text-slate-500">
              Tasa ref.: <b>{data.latestRate.toFixed(2)} Bs/$</b>
            </span>
          ) : null}
        </div>
      </div>

      {/* Table */}
      <div className="glass-card overflow-hidden rounded-2xl">
        {loading ? (
          <div className="flex items-center justify-center py-14 text-slate-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-violet-600" />
            Cargando catálogo integrado...
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Producto</th>
                    <th className="px-3 py-2.5 text-right">Últ. Costo</th>
                    <th className="px-3 py-2.5">Últ. Proveedor</th>
                    <th className="px-3 py-2.5 text-right">Margen Real</th>
                    <th className="px-3 py-2.5 text-right">PVP Final</th>
                    <th className="px-3 py-2.5 text-right">Compras</th>
                    <th className="px-3 py-2.5 text-right">Ventas</th>
                    <th className="px-3 py-2.5 text-center">Estado</th>
                    <th className="px-3 py-2.5 text-center">360°</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                        Sin productos para los filtros seleccionados.
                      </td>
                    </tr>
                  ) : (
                    items.map((it) => (
                      <tr key={it.code} className="hover:bg-violet-50/40 dark:hover:bg-slate-800/60">
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => onOpenProductProfile(it.code)}
                            className="text-left hover:text-violet-700"
                          >
                            <p className="font-bold text-slate-900 hover:underline dark:text-white">{it.name}</p>
                            <p className="text-[10px] text-slate-500">
                              <span className="font-mono">{it.code}</span> · {it.categoryName}
                              {it.costHistoryCount > 0 ? ` · ${it.costHistoryCount} reg. costo` : ''}
                            </p>
                          </button>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <p className="font-extrabold">{it.costUsd > 0 ? formatCost(it.costUsd) : '—'}</p>
                          {it.prevCostUsd > 0 && it.costChangePct !== 0 && (
                            <p className={`text-[10px] font-bold ${it.costChangePct > 0 ? 'text-orange-600' : 'text-emerald-600'}`}>
                              {it.costChangePct > 0 ? '+' : ''}{it.costChangePct.toFixed(1)}%
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {it.lastSupplierName ? (
                            <div>
                              <p className="max-w-[200px] truncate font-semibold text-slate-800 dark:text-slate-200">
                                {it.lastSupplierName}
                              </p>
                              <p className="text-[10px] text-slate-500">
                                {it.lastCostDate ? formatDateDisplay(it.lastCostDate) : ''}
                                {it.suppliersCount > 1 && (
                                  <span className="ml-1 rounded bg-violet-100 px-1 font-bold text-violet-700 dark:bg-violet-500/20 dark:text-violet-300">
                                    +{it.suppliersCount - 1} prov.
                                  </span>
                                )}
                              </p>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <p className={`font-extrabold ${it.costUsd <= 0 ? 'text-slate-400' : it.realMarginPct <= 0 ? 'text-rose-600' : it.realMarginPct < threshold ? 'text-amber-600' : 'text-emerald-600'}`}>
                            {it.costUsd > 0 ? `${it.realMarginPct.toFixed(1)}%` : '—'}
                          </p>
                          <p className="text-[10px] text-slate-400">Ficha: {it.catalogUtilityPct.toFixed(1)}%</p>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <p className="font-bold text-teal-700 dark:text-teal-300">{formatCost(it.salePrice)}</p>
                          {it.salePriceBs > 0 && (
                            <p className="text-[10px] text-slate-500">{formatBs(it.salePriceBs)}</p>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {it.purchasedQty > 0 ? (
                            <>
                              <p className="font-bold">{formatQuantity(it.purchasedQty)}</p>
                              <p className="text-[10px] text-slate-500">{formatCost(it.purchasedBaseUsd)}</p>
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {it.soldTotalQty > 0 ? (
                            <>
                              <p className="font-bold">{formatQuantity(it.soldTotalQty)}</p>
                              <p className="text-[10px] text-slate-500">{formatCost(it.soldUsd)}</p>
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center">{alertChip(it.alertLevel, threshold)}</td>
                        <td className="px-3 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => onOpenProductProfile(it.code)}
                            className="inline-flex items-center gap-1 rounded-lg bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-700 hover:bg-violet-100 dark:bg-violet-500/15 dark:text-violet-300"
                          >
                            <History className="h-3.5 w-3.5" />
                            Ver
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {data && data.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-xs dark:border-slate-700">
                <span className="text-slate-500">
                  Mostrando {items.length} de {data.total.toLocaleString('es-VE')} · Página {data.page} / {data.totalPages}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-slate-700"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={page >= data.totalPages}
                    onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                    className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-slate-700"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
