import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  DollarSign,
  Eye,
  FileDown,
  FileSpreadsheet,
  FolderSync,
  Layers,
  Loader2,
  Package,
  ReceiptText,
  Search,
  ShoppingBag,
  Tag,
  TrendingDown,
  TrendingUp,
  Truck,
  X,
} from 'lucide-react';
import type {
  PurchaseAlertLevel,
  PurchaseBreakdownResponse,
  PurchaseDocDetail,
  PurchaseDocSummary,
  PurchaseFiltersResponse,
  PurchasesHistoryMeta,
  PurchaseSummaryItem,
  PurchaseTotals,
} from '../types';
import {
  apiGetPurchaseDocDetail,
  apiGetPurchasesAlerts,
  apiGetPurchasesBreakdown,
  apiGetPurchasesDocs,
  apiGetPurchasesExport,
  apiGetPurchasesFilters,
  apiGetPurchasesSummary,
} from '../utils/lanClient';
import {
  exportPurchaseDocDetailToExcel,
  exportPurchaseDocDetailToPdf,
  exportPurchasesAlertsToExcel,
  exportPurchasesAlertsToPdf,
  exportPurchasesBreakdownToExcel,
  exportPurchasesBreakdownToPdf,
  exportPurchasesDocsToExcel,
  exportPurchasesDocsToPdf,
  exportPurchasesProductsToExcel,
  exportPurchasesProductsToPdf,
} from '../utils/purchasesExport';
import { formatBs, formatCost, formatDateDisplay, formatQuantity } from '../utils/storage';
import { useScrollLock } from '../utils/useScrollLock';
import { SearchablePicker } from './SearchablePicker';

interface PurchasesViewProps {
  lanBaseUrl: string | null;
  canUpdateData: boolean;
  purchasesMeta: PurchasesHistoryMeta | null;
  purchasesVersion: number;
  onOpenDataSync: () => void;
  onOpenProductProfile: (code: string) => void;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

const THRESHOLD_STORAGE_KEY = 'mini_sistema_margin_threshold_v1';
const PAGE_SIZE = 50;

function subtractDaysISO(isoDate: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const ms = Date.parse(`${isoDate}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms - days * 86_400_000).toISOString().slice(0, 10);
}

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

function alertBadge(level: PurchaseAlertLevel, threshold: number) {
  if (level === 'critical') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
        Crítico
      </span>
    );
  }
  if (level === 'low_margin') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
        &lt;{threshold}%
      </span>
    );
  }
  if (level === 'cost_up') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800 dark:bg-orange-500/20 dark:text-orange-300">
        <TrendingUp className="h-3 w-3" />
        Subió
      </span>
    );
  }
  if (level === 'cost_down') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
        <TrendingDown className="h-3 w-3" />
        Bajó
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
      OK
    </span>
  );
}

const EMPTY_TOTALS: PurchaseTotals = {
  productsCount: 0,
  linesCount: 0,
  invoicesCount: 0,
  suppliersCount: 0,
  totalQty: 0,
  totalBaseUsd: 0,
  totalIvaUsd: 0,
  totalWithIvaUsd: 0,
  totalBaseBs: 0,
  totalIvaBs: 0,
  totalWithIvaBs: 0,
  projectedSaleBaseUsd: 0,
  projectedSaleTotalUsd: 0,
  projectedProfitUsd: 0,
  projectedSaleBaseBs: 0,
  projectedProfitBs: 0,
  avgRealMarginPct: 0,
  criticalCount: 0,
  lowMarginCount: 0,
  costUpCount: 0,
  costDownCount: 0,
};

export const PurchasesView: React.FC<PurchasesViewProps> = ({
  lanBaseUrl,
  canUpdateData,
  purchasesMeta,
  purchasesVersion,
  onOpenDataSync,
  onOpenProductProfile,
  onNotify,
}) => {
  const [tab, setTab] = useState<'productos' | 'facturas' | 'desglose' | 'alertas'>('productos');
  const [groupBy, setGroupBy] = useState<'product' | 'line'>('product');
  const [breakdownMode, setBreakdownMode] = useState<'proveedor' | 'categoria'>('proveedor');
  const [alertsSubTab, setAlertsSubTab] = useState<'precios' | 'oc'>('precios');
  const [currencyView, setCurrencyView] = useState<'usd' | 'bs' | 'both'>('both');

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const lastMaxDateRef = useRef('');

  const [supplier, setSupplier] = useState('all');
  const [category, setCategory] = useState('all');
  const [condition, setCondition] = useState<'all' | 'credito' | 'contado'>('all');
  const [alertFilter, setAlertFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [threshold, setThreshold] = useState<number>(() => loadThreshold());
  const [page, setPage] = useState(1);

  const [filters, setFilters] = useState<PurchaseFiltersResponse>({
    suppliers: [],
    categories: [],
    deposits: [],
    availableDates: [],
    minDate: '',
    maxDate: '',
  });

  const [items, setItems] = useState<PurchaseSummaryItem[]>([]);
  const [totals, setTotals] = useState<PurchaseTotals>(EMPTY_TOTALS);
  const [docs, setDocs] = useState<PurchaseDocSummary[]>([]);
  const [breakdown, setBreakdown] = useState<PurchaseBreakdownResponse | null>(null);
  const [alertsData, setAlertsData] = useState<{
    alerts: PurchaseSummaryItem[];
    pendingOrders: PurchaseDocSummary[];
    stats: {
      criticalCount: number;
      lowMarginCount: number;
      costUpCount: number;
      costDownCount: number;
      pendingOrdersCount: number;
    };
  }>({
    alerts: [],
    pendingOrders: [],
    stats: { criticalCount: 0, lowMarginCount: 0, costUpCount: 0, costDownCount: 0, pendingOrdersCount: 0 },
  });

  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [docDetail, setDocDetail] = useState<PurchaseDocDetail | null>(null);
  const [loadingDocDetail, setLoadingDocDetail] = useState(false);

  useScrollLock(Boolean(docDetail));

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
    if (!lanBaseUrl) return;
    apiGetPurchasesFilters(lanBaseUrl)
      .then((res) => {
        setFilters(res);
        if (res.maxDate && res.maxDate !== lastMaxDateRef.current) {
          const isInitial = !lastMaxDateRef.current;
          lastMaxDateRef.current = res.maxDate;
          if (isInitial) {
            setStartDate(res.minDate || subtractDaysISO(res.maxDate, 30));
            setEndDate(res.maxDate);
          }
        }
      })
      .catch(() => {
        // ignore
      });
  }, [lanBaseUrl, purchasesVersion]);

  useEffect(() => {
    setPage(1);
  }, [startDate, endDate, supplier, category, condition, alertFilter, debouncedQ, tab, groupBy, threshold]);

  useEffect(() => {
    if (!lanBaseUrl || !purchasesMeta) return;
    let cancelled = false;
    setLoading(true);

    const load = async () => {
      try {
        if (tab === 'productos') {
          const res = await apiGetPurchasesSummary(lanBaseUrl, {
            startDate,
            endDate,
            supplier,
            category,
            condition,
            alert: alertFilter,
            q: debouncedQ,
            groupBy,
            threshold,
            page,
            limit: PAGE_SIZE,
          });
          if (cancelled) return;
          setItems(res.items);
          setTotals(res.totals);
          setTotalRows(res.total);
          setTotalPages(res.totalPages);
        } else if (tab === 'facturas') {
          const [docsRes, sumRes] = await Promise.all([
            apiGetPurchasesDocs(lanBaseUrl, {
              startDate,
              endDate,
              supplier,
              condition,
              docType: 'factura',
              q: debouncedQ,
              threshold,
              page,
              limit: PAGE_SIZE,
            }),
            apiGetPurchasesSummary(lanBaseUrl, {
              startDate,
              endDate,
              supplier,
              category,
              condition,
              threshold,
              page: 1,
              limit: 1,
            }),
          ]);
          if (cancelled) return;
          setDocs(docsRes.items);
          setTotalRows(docsRes.total);
          setTotalPages(docsRes.totalPages);
          setTotals(sumRes.totals);
        } else if (tab === 'desglose') {
          const res = await apiGetPurchasesBreakdown(lanBaseUrl, {
            startDate,
            endDate,
            supplier,
            category,
            condition,
            threshold,
          });
          if (cancelled) return;
          setBreakdown(res);
          setTotals(res.totals);
        } else if (tab === 'alertas') {
          const res = await apiGetPurchasesAlerts(lanBaseUrl, {
            startDate,
            endDate,
            supplier,
            category,
            q: debouncedQ,
            threshold,
          });
          if (cancelled) return;
          setAlertsData({
            alerts: res.alerts,
            pendingOrders: res.pendingOrders,
            stats: res.stats,
          });
        }
      } catch (err) {
        if (!cancelled) {
          onNotify(err instanceof Error ? err.message : 'Error cargando compras.', 'error');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [
    lanBaseUrl,
    purchasesMeta,
    purchasesVersion,
    tab,
    groupBy,
    startDate,
    endDate,
    supplier,
    category,
    condition,
    alertFilter,
    debouncedQ,
    threshold,
    page,
    onNotify,
  ]);

  const supplierOptions = useMemo(
    () => [
      { value: 'all', label: 'Todos los proveedores' },
      ...filters.suppliers.map((s) => ({
        value: s.code,
        label: s.name,
        sublabel: s.rif || s.code,
      })),
    ],
    [filters.suppliers]
  );

  const categoryOptions = useMemo(
    () => [
      { value: 'all', label: 'Todas las categorías' },
      ...filters.categories.map((c) => ({
        value: c.code,
        label: c.name,
      })),
    ],
    [filters.categories]
  );

  const openInvoice = async (key: string) => {
    if (!lanBaseUrl) return;
    setLoadingDocDetail(true);
    try {
      const detail = await apiGetPurchaseDocDetail(lanBaseUrl, key, threshold);
      setDocDetail(detail);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo cargar la factura.', 'error');
    } finally {
      setLoadingDocDetail(false);
    }
  };

  const applyQuickRange = (mode: 'today' | 'yesterday' | '7d' | 'month' | 'all') => {
    const maxD = filters.maxDate || purchasesMeta?.maxDate || '';
    if (!maxD) return;
    if (mode === 'today') {
      setStartDate(maxD);
      setEndDate(maxD);
    } else if (mode === 'yesterday') {
      const y = subtractDaysISO(maxD, 1);
      setStartDate(y);
      setEndDate(y);
    } else if (mode === '7d') {
      setStartDate(subtractDaysISO(maxD, 6));
      setEndDate(maxD);
    } else if (mode === 'month') {
      setStartDate(`${maxD.slice(0, 7)}-01`);
      setEndDate(maxD);
    } else {
      setStartDate(filters.minDate || '');
      setEndDate(maxD);
    }
  };

  const handleExport = async (fmt: 'excel' | 'pdf') => {
    if (!lanBaseUrl) return;
    setExporting(true);
    try {
      const data = await apiGetPurchasesExport(lanBaseUrl, {
        startDate,
        endDate,
        supplier,
        category,
        condition,
        alert: tab === 'productos' ? alertFilter : 'all',
        q: debouncedQ,
        threshold,
      });
      if (tab === 'facturas') {
        if (fmt === 'excel') await exportPurchasesDocsToExcel({ docs: data.docs, startDate, endDate });
        else await exportPurchasesDocsToPdf({ docs: data.docs, startDate, endDate });
      } else if (tab === 'desglose') {
        if (fmt === 'excel')
          await exportPurchasesBreakdownToExcel({
            bySupplier: data.bySupplier,
            byCategory: data.byCategory,
            totals: data.totals,
            startDate,
            endDate,
          });
        else
          await exportPurchasesBreakdownToPdf({
            bySupplier: data.bySupplier,
            byCategory: data.byCategory,
            totals: data.totals,
            startDate,
            endDate,
          });
      } else if (tab === 'alertas') {
        if (fmt === 'excel')
          await exportPurchasesAlertsToExcel({ alerts: data.alerts, threshold, startDate, endDate });
        else
          await exportPurchasesAlertsToPdf({ alerts: data.alerts, threshold, startDate, endDate });
      } else {
        if (fmt === 'excel')
          await exportPurchasesProductsToExcel({
            items: groupBy === 'line' ? data.lines : data.products,
            totals: data.totals,
            startDate,
            endDate,
          });
        else
          await exportPurchasesProductsToPdf({
            items: groupBy === 'line' ? data.lines : data.products,
            totals: data.totals,
            startDate,
            endDate,
          });
      }
      onNotify(`Reporte exportado en ${fmt === 'excel' ? 'Excel' : 'PDF'}.`);
    } catch {
      onNotify('No se pudo exportar el reporte.', 'error');
    } finally {
      setExporting(false);
    }
  };

  if (!purchasesMeta || purchasesMeta.totalInvoices === 0) {
    return (
      <div className="glass-card rounded-3xl p-8 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-500/15 text-teal-700 dark:text-teal-300">
          <ShoppingBag className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Compras e Ingresos de Mercancía
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
          Aún no se han importado facturas de compra. Al actualizar la data incluye los archivos{' '}
          <code className="font-bold">SDetalleCompra</code> y{' '}
          <code className="font-bold">Sproveedor</code> (más{' '}
          <code className="font-bold">Sdepositos</code> opcional).
        </p>
        {canUpdateData && (
          <button
            type="button"
            onClick={onOpenDataSync}
            className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-teal-700"
          >
            <FolderSync className="h-4 w-4" />
            Actualizar Data
          </button>
        )}
      </div>
    );
  }

  const showUsd = currencyView === 'usd' || currencyView === 'both';
  const showBs = currencyView === 'bs' || currencyView === 'both';
  const totalMarginAlerts = totals.criticalCount + totals.lowMarginCount;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-extrabold text-slate-900 dark:text-white">
            <ShoppingBag className="h-6 w-6 text-teal-600" />
            Compras e Ingresos de Mercancía
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {purchasesMeta.totalInvoices} facturas acumuladas · {purchasesMeta.activeSuppliersCount} proveedores activos · {purchasesMeta.pendingOrdersCount} OC pendientes
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-800">
            {(['usd', 'bs', 'both'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setCurrencyView(m)}
                className={`rounded-lg px-2.5 py-1 transition ${
                  currencyView === m
                    ? 'bg-teal-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                {m === 'usd' ? '$' : m === 'bs' ? 'Bs.' : 'Ambos'}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('excel')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
          >
            <FileDown className="h-3.5 w-3.5" />
            PDF
          </button>
          {canUpdateData && (
            <button
              type="button"
              onClick={onOpenDataSync}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-teal-700"
            >
              <FolderSync className="h-3.5 w-3.5" />
              Actualizar
            </button>
          )}
        </div>
      </div>

      {/* Filters bar */}
      <div className="glass-card space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {[
              { id: 'today' as const, label: 'Últ. día' },
              { id: 'yesterday' as const, label: 'Anterior' },
              { id: '7d' as const, label: '7 días' },
              { id: 'month' as const, label: 'Mes' },
              { id: 'all' as const, label: 'Todo' },
            ].map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => applyQuickRange(b.id)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 transition hover:border-teal-400 hover:text-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {b.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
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
          </div>

          <div className="ml-auto flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs dark:border-amber-500/30 dark:bg-amber-500/10">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
            <span className="font-semibold text-amber-800 dark:text-amber-300">Alerta margen &lt;</span>
            <input
              type="number"
              min={0}
              max={200}
              step={1}
              value={threshold}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0 && v <= 200) setThreshold(v);
              }}
              className="w-12 rounded-md border border-amber-300 bg-white px-1.5 py-0.5 text-center text-xs font-extrabold text-amber-900 dark:border-amber-500/40 dark:bg-slate-900 dark:text-amber-200"
            />
            <span className="font-bold text-amber-800 dark:text-amber-300">%</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar producto, código, factura o proveedor..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <SearchablePicker
            placeholder="Proveedor"
            value={supplier}
            onChange={setSupplier}
            options={supplierOptions}
            icon={<Truck className="h-3.5 w-3.5" />}
            allLabel="Todos los proveedores"
          />
          <SearchablePicker
            placeholder="Categoría"
            value={category}
            onChange={setCategory}
            options={categoryOptions}
            icon={<Tag className="h-3.5 w-3.5" />}
            allLabel="Todas las categorías"
          />
          <div className="flex gap-1.5">
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as 'all' | 'credito' | 'contado')}
              className="w-1/2 rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Cond.: Todas</option>
              <option value="credito">Crédito</option>
              <option value="contado">Contado</option>
            </select>
            <select
              value={alertFilter}
              onChange={(e) => setAlertFilter(e.target.value)}
              className="w-1/2 rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Alertas: Todas</option>
              <option value="margin_issue">Margen bajo/crítico</option>
              <option value="cost_up">Subió costo</option>
              <option value="cost_down">Bajó costo</option>
              <option value="any_alert">Cualquier alerta</option>
            </select>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="glass-card rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-500">
            <span>Inversión Base</span>
            <DollarSign className="h-4 w-4 text-teal-600" />
          </div>
          {showUsd && (
            <p className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
              {formatCost(totals.totalBaseUsd)}
            </p>
          )}
          {showBs && (
            <p className={`${showUsd ? 'text-[11px] text-slate-500' : 'mt-1 text-base font-extrabold text-slate-900 dark:text-white'}`}>
              {formatBs(totals.totalBaseBs)}
            </p>
          )}
          <p className="mt-0.5 text-[10px] text-slate-500">
            IVA: {formatCost(totals.totalIvaUsd)} · Total: {formatCost(totals.totalWithIvaUsd)}
          </p>
        </div>

        <div className="glass-card rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-500">
            <span>Ingresado</span>
            <Package className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
            {formatQuantity(totals.totalQty)}
          </p>
          <p className="text-[11px] text-slate-500">
            {totals.productsCount} prod. · {totals.invoicesCount} fact.
          </p>
        </div>

        <div className="glass-card rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-500">
            <span>Valor a Venta</span>
            <ReceiptText className="h-4 w-4 text-indigo-600" />
          </div>
          {showUsd && (
            <p className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
              {formatCost(totals.projectedSaleBaseUsd)}
            </p>
          )}
          {showBs && (
            <p className={`${showUsd ? 'text-[11px] text-slate-500' : 'mt-1 text-base font-extrabold text-slate-900 dark:text-white'}`}>
              {formatBs(totals.projectedSaleBaseBs)}
            </p>
          )}
          <p className="text-[10px] text-slate-500">Base s/IVA (c/IVA: {formatCost(totals.projectedSaleTotalUsd)})</p>
        </div>

        <div className="glass-card rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-500">
            <span>Ganancia Est.</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1 text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
            {showUsd ? formatCost(totals.projectedProfitUsd) : formatBs(totals.projectedProfitBs)}
          </p>
          <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
            Margen real: {totals.avgRealMarginPct.toFixed(1)}%
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setTab('alertas');
            setAlertsSubTab('precios');
          }}
          className="glass-card rounded-2xl border border-amber-200/80 p-3.5 text-left transition hover:border-amber-400 dark:border-amber-500/30"
        >
          <div className="flex items-center justify-between text-[11px] font-bold uppercase text-amber-700 dark:text-amber-300">
            <span>Alertas</span>
            <AlertTriangle className="h-4 w-4" />
          </div>
          <p className="mt-1 text-lg font-extrabold text-amber-700 dark:text-amber-300">
            {totalMarginAlerts} margen · {totals.costUpCount} subió
          </p>
          <p className="text-[10px] text-slate-500">
            {totals.criticalCount} crítico(s) · {purchasesMeta.pendingOrdersCount} OC pend.
          </p>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800/80">
          {[
            { id: 'productos' as const, label: 'Por Producto', icon: <Package className="h-3.5 w-3.5" /> },
            { id: 'facturas' as const, label: 'Por Facturas', icon: <ReceiptText className="h-3.5 w-3.5" /> },
            { id: 'desglose' as const, label: 'Proveedores y Categorías', icon: <Building2 className="h-3.5 w-3.5" /> },
            {
              id: 'alertas' as const,
              label: `Alertas y OC (${totalMarginAlerts + totals.costUpCount + purchasesMeta.pendingOrdersCount})`,
              icon: <AlertTriangle className="h-3.5 w-3.5" />,
            },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                tab === t.id
                  ? 'bg-white text-teal-700 shadow-xs dark:bg-slate-900 dark:text-teal-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'productos' && (
          <div className="flex rounded-xl border border-slate-200 bg-white p-0.5 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setGroupBy('product')}
              className={`rounded-lg px-2.5 py-1 ${groupBy === 'product' ? 'bg-teal-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
            >
              Agrupado
            </button>
            <button
              type="button"
              onClick={() => setGroupBy('line')}
              className={`rounded-lg px-2.5 py-1 ${groupBy === 'line' ? 'bg-teal-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
            >
              Por factura
            </button>
          </div>
        )}
      </div>

      {/* Content */}
      <div className="glass-card overflow-hidden rounded-2xl">
        {loading ? (
          <div className="flex items-center justify-center py-14 text-slate-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-teal-600" />
            Cargando datos...
          </div>
        ) : tab === 'productos' ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Producto</th>
                    <th className="px-3 py-2.5 text-right">Cant.</th>
                    <th className="px-3 py-2.5 text-right">C. Ant.</th>
                    <th className="px-3 py-2.5 text-right">C. Compra</th>
                    <th className="px-3 py-2.5 text-right">Var.</th>
                    <th className="px-3 py-2.5 text-center">IVA</th>
                    <th className="px-3 py-2.5 text-right">Total Base</th>
                    <th className="px-3 py-2.5 text-right">Margen Real</th>
                    <th className="px-3 py-2.5 text-right">PVP Base</th>
                    <th className="px-3 py-2.5 text-right">PVP Final</th>
                    <th className="px-3 py-2.5 text-right">Ganancia Est.</th>
                    <th className="px-3 py-2.5 text-center">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="px-4 py-10 text-center text-slate-500">
                        No hay productos que coincidan con los filtros seleccionados.
                      </td>
                    </tr>
                  ) : (
                    items.map((it, idx) => (
                      <tr
                        key={it.rowId || `${it.code}-${idx}`}
                        className="hover:bg-teal-50/40 dark:hover:bg-slate-800/60"
                      >
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => onOpenProductProfile(it.code)}
                            className="text-left transition hover:text-teal-700 dark:hover:text-teal-300"
                            title="Ver Ficha 360° e historial de costos por proveedor"
                          >
                            <p className="font-bold text-slate-900 hover:underline dark:text-white">
                              {it.name}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              <span className="font-mono">{it.code}</span> · {it.categoryName}
                              {groupBy === 'line' && it.docNumber ? ` · Fact. #${it.docNumber}` : ''}
                              {it.suppliers && it.suppliers.length > 0
                                ? ` · ${it.suppliers.length === 1 ? it.suppliers[0] : `${it.suppliers.length} proveedores`}`
                                : it.supplierName
                                  ? ` · ${it.supplierName}`
                                  : ''}
                            </p>
                          </button>
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">{formatQuantity(it.qty)}</td>
                        <td className="px-3 py-2 text-right text-slate-500">{it.prevCostUsd > 0 ? formatCost(it.prevCostUsd) : '—'}</td>
                        <td className="px-3 py-2 text-right">
                          <p className="font-extrabold text-slate-900 dark:text-white">{formatCost(it.unitCostUsd)}</p>
                          {showBs && it.unitCostBs > 0 && (
                            <p className="text-[10px] text-slate-500">{formatBs(it.unitCostBs)}</p>
                          )}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-bold ${
                            it.costChangePct > 0.5
                              ? 'text-orange-600'
                              : it.costChangePct < -0.5
                                ? 'text-emerald-600'
                                : 'text-slate-400'
                          }`}
                        >
                          {it.prevCostUsd > 0
                            ? `${it.costChangePct > 0 ? '+' : ''}${it.costChangePct.toFixed(1)}%`
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-center text-[11px]">
                          {it.ivaPct > 0 ? `${it.ivaPct}%` : 'Ex.'}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <p className="font-bold">{formatCost(it.lineBaseUsd)}</p>
                          {showBs && <p className="text-[10px] text-slate-500">{formatBs(it.lineBaseBs)}</p>}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <p
                            className={`font-extrabold ${
                              it.realMarginPct <= 0
                                ? 'text-rose-600'
                                : it.realMarginPct < threshold
                                  ? 'text-amber-600'
                                  : 'text-emerald-600'
                            }`}
                          >
                            {it.realMarginPct.toFixed(1)}%
                          </p>
                          <p className="text-[10px] text-slate-400">Ficha: {it.catalogUtilityPct.toFixed(1)}%</p>
                        </td>
                        <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-300">
                          {formatCost(it.salePriceBase)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <p className="font-bold text-teal-700 dark:text-teal-300">{formatCost(it.salePrice)}</p>
                          {showBs && it.salePriceBs > 0 && (
                            <p className="text-[10px] text-slate-500">{formatBs(it.salePriceBs)}</p>
                          )}
                        </td>
                        <td className={`px-3 py-2 text-right font-bold ${it.projectedProfitUsd < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {formatCost(it.projectedProfitUsd)}
                        </td>
                        <td className="px-3 py-2 text-center">{alertBadge(it.alertLevel, threshold)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-xs dark:border-slate-700">
                <span className="text-slate-500">
                  Mostrando {items.length} de {totalRows} · Página {page} / {totalPages}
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
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-slate-700"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        ) : tab === 'facturas' ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Fecha</th>
                    <th className="px-3 py-2.5">Factura / Control</th>
                    <th className="px-3 py-2.5">Proveedor</th>
                    <th className="px-3 py-2.5 text-center">Cond.</th>
                    <th className="px-3 py-2.5 text-center">Ítems</th>
                    <th className="px-3 py-2.5 text-right">Base s/IVA</th>
                    <th className="px-3 py-2.5 text-right">IVA</th>
                    <th className="px-3 py-2.5 text-right">Total Factura</th>
                    <th className="px-3 py-2.5 text-right">Margen Est.</th>
                    <th className="px-3 py-2.5 text-center">Ver</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {docs.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                        Sin facturas de compra en este período.
                      </td>
                    </tr>
                  ) : (
                    docs.map((d) => (
                      <tr key={d.key} className="hover:bg-teal-50/40 dark:hover:bg-slate-800/60">
                        <td className="whitespace-nowrap px-3 py-2 font-medium">{formatDateDisplay(d.date)}</td>
                        <td className="px-3 py-2">
                          <p className="font-mono font-bold text-teal-700 dark:text-teal-300">{d.docNumber}</p>
                          <p className="text-[10px] text-slate-500">
                            {d.controlNumber ? `Ctrl: ${d.controlNumber}` : ''}
                            {d.originDoc ? ` · ${d.originDoc}` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-bold text-slate-900 dark:text-white">{d.supplierName}</p>
                          <p className="text-[10px] text-slate-500">
                            {d.supplierRif ? `RIF: ${d.supplierRif}` : 'Sin RIF'} · Tasa {d.exchangeRate.toFixed(2)}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-center text-[11px]">{d.condition || '—'}</td>
                        <td className="px-3 py-2 text-center font-semibold">{d.itemsCount}</td>
                        <td className="px-3 py-2 text-right font-semibold">{formatCost(d.baseUsd)}</td>
                        <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-300">{formatCost(d.ivaUsd)}</td>
                        <td className="px-3 py-2 text-right">
                          <p className="font-extrabold text-slate-900 dark:text-white">{formatCost(d.totalUsd)}</p>
                          {showBs && <p className="text-[10px] text-slate-500">{formatBs(d.totalBs)}</p>}
                        </td>
                        <td className={`px-3 py-2 text-right font-bold ${d.avgMarginPct < threshold ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {d.avgMarginPct.toFixed(1)}%
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => openInvoice(d.key)}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-700 hover:bg-teal-100 dark:bg-teal-500/15 dark:text-teal-300"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Detalle
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-xs dark:border-slate-700">
                <span className="text-slate-500">
                  {totalRows} facturas · Página {page} / {totalPages}
                </span>
                <div className="flex gap-1.5">
                  <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-slate-700">
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-slate-700">
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        ) : tab === 'desglose' ? (
          <div>
            <div className="flex items-center gap-2 border-b border-slate-200 p-3 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setBreakdownMode('proveedor')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${breakdownMode === 'proveedor' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}
              >
                <Truck className="h-3.5 w-3.5" />
                Por Proveedor ({breakdown?.bySupplier.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setBreakdownMode('categoria')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${breakdownMode === 'categoria' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}
              >
                <Layers className="h-3.5 w-3.5" />
                Por Categoría ({breakdown?.byCategory.length || 0})
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80">
                  <tr>
                    <th className="px-3 py-2.5">{breakdownMode === 'proveedor' ? 'Proveedor' : 'Categoría'}</th>
                    <th className="px-3 py-2.5 text-center">Fact.</th>
                    <th className="px-3 py-2.5 text-center">Prod.</th>
                    <th className="px-3 py-2.5 text-right">Cant.</th>
                    <th className="px-3 py-2.5 text-right">Base s/IVA</th>
                    <th className="px-3 py-2.5 text-right">IVA</th>
                    <th className="px-3 py-2.5 text-right">Total</th>
                    <th className="px-3 py-2.5 text-right">Part. %</th>
                    <th className="px-3 py-2.5 text-right">Margen Est.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(breakdownMode === 'proveedor' ? breakdown?.bySupplier : breakdown?.byCategory)?.map((r) => (
                    <tr key={r.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-3 py-2">
                        <p className="font-bold text-slate-900 dark:text-white">{r.name}</p>
                        {breakdownMode === 'proveedor' && r.rif && (
                          <p className="text-[10px] text-slate-500">RIF: {r.rif}</p>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center font-semibold">{r.invoicesCount}</td>
                      <td className="px-3 py-2 text-center">{r.productsCount}</td>
                      <td className="px-3 py-2 text-right">{formatQuantity(r.totalQty)}</td>
                      <td className="px-3 py-2 text-right font-bold">{formatCost(r.baseUsd)}</td>
                      <td className="px-3 py-2 text-right text-slate-500">{formatCost(r.ivaUsd)}</td>
                      <td className="px-3 py-2 text-right">
                        <p className="font-extrabold">{formatCost(r.totalUsd)}</p>
                        {showBs && <p className="text-[10px] text-slate-500">{formatBs(r.totalBs)}</p>}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <span className="font-bold text-teal-700 dark:text-teal-300">{r.sharePct.toFixed(1)}%</span>
                        <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                          <div className="h-full rounded-full bg-teal-500" style={{ width: `${Math.min(100, r.sharePct)}%` }} />
                        </div>
                      </td>
                      <td className={`px-3 py-2 text-right font-bold ${r.avgMarginPct < threshold ? 'text-amber-600' : 'text-emerald-600'}`}>
                        {r.avgMarginPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3 dark:border-slate-700">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAlertsSubTab('precios')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${alertsSubTab === 'precios' ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Alertas de Costos / PVP ({alertsData.alerts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAlertsSubTab('oc')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${alertsSubTab === 'oc' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  OC Pendientes ({alertsData.pendingOrders.length})
                </button>
              </div>
              {alertsSubTab === 'oc' && (
                <p className="text-[11px] font-medium text-slate-500">
                  Estas órdenes NO se suman a las compras confirmadas hasta que se facturen en a2.
                </p>
              )}
            </div>

            {alertsSubTab === 'precios' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80">
                    <tr>
                      <th className="px-3 py-2">Estado</th>
                      <th className="px-3 py-2">Producto</th>
                      <th className="px-3 py-2 text-right">C. Ant.</th>
                      <th className="px-3 py-2 text-right">C. Compra</th>
                      <th className="px-3 py-2 text-right">Var.</th>
                      <th className="px-3 py-2 text-right">Marg. Real</th>
                      <th className="px-3 py-2 text-right">PVP Actual</th>
                      <th className="px-3 py-2 text-right">PVP Sugerido</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {alertsData.alerts.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                          No hay alertas de costos ni margen bajo con el umbral actual ({threshold}%).
                        </td>
                      </tr>
                    ) : (
                      alertsData.alerts.map((a) => (
                        <tr key={a.code} className="hover:bg-amber-50/40 dark:hover:bg-slate-800/50">
                          <td className="px-3 py-2">{alertBadge(a.alertLevel, threshold)}</td>
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => onOpenProductProfile(a.code)}
                              className="text-left hover:text-teal-700"
                            >
                              <p className="font-bold text-slate-900 hover:underline dark:text-white">{a.name}</p>
                              <p className="text-[10px] text-slate-500">
                                {a.code} · {(a.suppliers && a.suppliers.join(', ')) || ''}
                              </p>
                            </button>
                          </td>
                          <td className="px-3 py-2 text-right text-slate-500">{a.prevCostUsd > 0 ? formatCost(a.prevCostUsd) : '—'}</td>
                          <td className="px-3 py-2 text-right font-extrabold">{formatCost(a.unitCostUsd)}</td>
                          <td className={`px-3 py-2 text-right font-bold ${a.costChangePct > 0.5 ? 'text-orange-600' : 'text-emerald-600'}`}>
                            {a.prevCostUsd > 0 ? `${a.costChangePct > 0 ? '+' : ''}${a.costChangePct.toFixed(1)}%` : '—'}
                          </td>
                          <td className={`px-3 py-2 text-right font-extrabold ${a.realMarginPct <= 0 ? 'text-rose-600' : a.realMarginPct < threshold ? 'text-amber-600' : 'text-emerald-600'}`}>
                            {a.realMarginPct.toFixed(1)}%
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">{formatCost(a.salePrice)}</td>
                          <td className="px-3 py-2 text-right font-extrabold text-teal-700 dark:text-teal-300">
                            {formatCost(a.suggestedPvpUsd)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80">
                    <tr>
                      <th className="px-3 py-2">Fecha</th>
                      <th className="px-3 py-2">OC</th>
                      <th className="px-3 py-2">Proveedor</th>
                      <th className="px-3 py-2 text-center">Ítems</th>
                      <th className="px-3 py-2 text-right">Total Est. ($)</th>
                      <th className="px-3 py-2 text-center">Ver</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {alertsData.pendingOrders.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                          No hay órdenes de compra pendientes en a2.
                        </td>
                      </tr>
                    ) : (
                      alertsData.pendingOrders.map((o) => (
                        <tr key={o.key}>
                          <td className="px-3 py-2">{formatDateDisplay(o.date)}</td>
                          <td className="px-3 py-2 font-mono font-bold">{o.docNumber}</td>
                          <td className="px-3 py-2 font-semibold">{o.supplierName}</td>
                          <td className="px-3 py-2 text-center">{o.itemsCount}</td>
                          <td className="px-3 py-2 text-right font-bold">{formatCost(o.totalUsd)}</td>
                          <td className="px-3 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => openInvoice(o.key)}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Ver
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Invoice Detail Modal */}
      {(loadingDocDetail || docDetail) && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setDocDetail(null)}
        >
          <div
            className="flex max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl dark:bg-slate-900 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            {loadingDocDetail && !docDetail ? (
              <div className="flex items-center justify-center py-16 text-slate-500">
                <Loader2 className="mr-2 h-6 w-6 animate-spin text-teal-600" />
                Cargando detalle de factura...
              </div>
            ) : docDetail ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
                  <div>
                    <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                      {docDetail.docType === 'orden_pendiente' ? 'OC Pendiente' : 'Factura de Compra'} #{docDetail.docNumber}
                    </span>
                    <h3 className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
                      {docDetail.supplierName}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Fecha: {formatDateDisplay(docDetail.date)} · RIF: {docDetail.supplierRif || 'S/RIF'}
                      {docDetail.controlNumber ? ` · Control: ${docDetail.controlNumber}` : ''}
                      {docDetail.originDoc ? ` · ${docDetail.originDoc}` : ''}
                      {` · Tasa: ${docDetail.exchangeRate.toFixed(2)} Bs/$`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => exportPurchaseDocDetailToExcel(docDetail)}
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => exportPurchaseDocDetailToPdf(docDetail)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setDocDetail(null)}
                      className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-4">
                  <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800/60">
                      <span className="text-slate-500">Base s/IVA</span>
                      <p className="font-extrabold">{formatCost(docDetail.baseUsd)}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800/60">
                      <span className="text-slate-500">IVA</span>
                      <p className="font-extrabold">{formatCost(docDetail.ivaUsd)}</p>
                    </div>
                    <div className="rounded-xl bg-teal-50 p-2.5 text-xs dark:bg-teal-500/15">
                      <span className="text-teal-700 dark:text-teal-300">Total Factura</span>
                      <p className="font-extrabold text-teal-800 dark:text-teal-200">{formatCost(docDetail.totalUsd)}</p>
                      <p className="text-[10px] text-teal-700/80">{formatBs(docDetail.totalBs)}</p>
                    </div>
                    <div className="rounded-xl bg-emerald-50 p-2.5 text-xs dark:bg-emerald-500/15">
                      <span className="text-emerald-700 dark:text-emerald-300">Ganancia Est.</span>
                      <p className="font-extrabold text-emerald-700 dark:text-emerald-300">
                        {formatCost(docDetail.projectedProfitUsd)} ({docDetail.avgMarginPct.toFixed(1)}%)
                      </p>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80">
                        <tr>
                          <th className="px-3 py-2">Producto</th>
                          <th className="px-3 py-2 text-right">Cant.</th>
                          <th className="px-3 py-2 text-right">C. Ant.</th>
                          <th className="px-3 py-2 text-right">C. Compra</th>
                          <th className="px-3 py-2 text-right">Var.</th>
                          <th className="px-3 py-2 text-right">Base ($)</th>
                          <th className="px-3 py-2 text-right">IVA ($)</th>
                          <th className="px-3 py-2 text-right">Marg. Real</th>
                          <th className="px-3 py-2 text-right">PVP Final</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {docDetail.lines.map((l) => (
                          <tr key={l.rowId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                            <td className="px-3 py-2">
                              <button
                                type="button"
                                onClick={() => onOpenProductProfile(l.code)}
                                className="text-left hover:text-teal-700"
                              >
                                <p className="font-bold hover:underline">{l.name}</p>
                                <p className="text-[10px] text-slate-500">{l.code}</p>
                              </button>
                            </td>
                            <td className="px-3 py-2 text-right font-semibold">{formatQuantity(l.qty)}</td>
                            <td className="px-3 py-2 text-right text-slate-500">{l.prevCostUsd > 0 ? formatCost(l.prevCostUsd) : '—'}</td>
                            <td className="px-3 py-2 text-right font-bold">{formatCost(l.unitCostUsd)}</td>
                            <td className={`px-3 py-2 text-right font-bold ${l.costChangePct > 0.5 ? 'text-orange-600' : l.costChangePct < -0.5 ? 'text-emerald-600' : 'text-slate-400'}`}>
                              {l.prevCostUsd > 0 ? `${l.costChangePct > 0 ? '+' : ''}${l.costChangePct.toFixed(1)}%` : '—'}
                            </td>
                            <td className="px-3 py-2 text-right">{formatCost(l.lineBaseUsd)}</td>
                            <td className="px-3 py-2 text-right">{formatCost(l.lineIvaUsd)}</td>
                            <td className={`px-3 py-2 text-right font-bold ${l.realMarginPct <= 0 ? 'text-rose-600' : l.realMarginPct < threshold ? 'text-amber-600' : 'text-emerald-600'}`}>
                              {l.realMarginPct.toFixed(1)}%
                            </td>
                            <td className="px-3 py-2 text-right font-bold text-teal-700 dark:text-teal-300">{formatCost(l.salePrice)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
