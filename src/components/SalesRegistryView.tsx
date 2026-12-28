import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileSpreadsheet,
  FileText,
  FolderSync,
  Loader2,
  ReceiptText,
  Search,
  X,
} from 'lucide-react';
import type {
  A2CatalogMeta,
  SalesClientSummary,
  SalesDocDetail,
  SalesDocSummary,
  SalesDocsTotals,
  SalesHistoryMeta,
  SalesSummaryItem,
  SalesSummaryTotals,
} from '../types';
import {
  apiGetSalesClients,
  apiGetSalesDocDetail,
  apiGetSalesDocs,
  apiGetSalesExport,
  apiGetSalesSummary,
} from '../utils/lanClient';
import {
  exportSalesDocToExcel,
  exportSalesDocToPdf,
  exportSalesToExcel,
  exportSalesToPdf,
} from '../utils/salesExport';
import { formatCost, formatDateDisplay, formatQuantity, getTodayISO } from '../utils/storage';

interface SalesRegistryViewProps {
  lanBaseUrl: string | null;
  canUpdateData: boolean;
  a2Meta: A2CatalogMeta | null;
  salesMeta: SalesHistoryMeta | null;
  salesVersion: number;
  onOpenDataSync: () => void;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

const PAGE_SIZE = 50;

function subtractDaysISO(isoDate: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const ms = Date.parse(`${isoDate}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms - days * 86_400_000).toISOString().slice(0, 10);
}

export const SalesRegistryView: React.FC<SalesRegistryViewProps> = ({
  lanBaseUrl,
  canUpdateData,
  a2Meta,
  salesMeta,
  salesVersion,
  onOpenDataSync,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<'productos' | 'documentos'>('productos');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const lastMaxDateRef = useRef<string>('');
  const [channel, setChannel] = useState<'all' | 'caja' | 'nota'>('all');
  const [category, setCategory] = useState('all');
  const [selectedClient, setSelectedClient] = useState('all');
  const [clients, setClients] = useState<SalesClientSummary[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);

  // Estado vista Por Producto
  const [items, setItems] = useState<SalesSummaryItem[]>([]);
  const [totals, setTotals] = useState<SalesSummaryTotals>({
    productsCount: 0,
    cajaQty: 0,
    notaQty: 0,
    totalQty: 0,
    estimatedUsd: 0,
  });

  // Estado vista Por Facturas / Notas
  const [docs, setDocs] = useState<SalesDocSummary[]>([]);
  const [docsTotals, setDocsTotals] = useState<SalesDocsTotals>({
    docsCount: 0,
    facturasCount: 0,
    notasCount: 0,
    totalQty: 0,
    totalUsd: 0,
  });
  const [docDetail, setDocDetail] = useState<SalesDocDetail | null>(null);
  const [loadingDocDetail, setLoadingDocDetail] = useState(false);

  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!salesMeta?.maxDate) return;
    const prevMax = lastMaxDateRef.current;
    lastMaxDateRef.current = salesMeta.maxDate;

    if (!endDate) {
      setStartDate(salesMeta.maxDate);
      setEndDate(salesMeta.maxDate);
      return;
    }

    if (prevMax && salesMeta.maxDate > prevMax && endDate === prevMax) {
      setEndDate(salesMeta.maxDate);
      if (startDate === prevMax) {
        setStartDate(salesMeta.maxDate);
      }
    }
  }, [salesMeta?.maxDate, startDate, endDate]);

  useEffect(() => {
    if (!lanBaseUrl || !salesMeta?.totalDays) return;
    apiGetSalesClients(lanBaseUrl)
      .then((res) => setClients(Array.isArray(res) ? res : []))
      .catch(() => {
        // opcional
      });
  }, [lanBaseUrl, salesMeta?.totalDays, salesVersion]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(searchQuery);
      setPage(1);
    }, 180);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Fetch Por Producto
  useEffect(() => {
    if (viewMode !== 'productos') return;
    if (!lanBaseUrl || !salesMeta || !salesMeta.totalDays) {
      setItems([]);
      setTotalRows(0);
      setTotalPages(1);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    apiGetSalesSummary(
      lanBaseUrl,
      {
        startDate,
        endDate,
        channel,
        category,
        client: selectedClient,
        q: debouncedQuery,
        page,
        limit: PAGE_SIZE,
      },
      controller.signal
    )
      .then((res) => {
        setItems(res.items || []);
        setTotals(
          res.totals || {
            productsCount: 0,
            cajaQty: 0,
            notaQty: 0,
            totalQty: 0,
            estimatedUsd: 0,
          }
        );
        setTotalRows(res.total || 0);
        setTotalPages(res.totalPages || 1);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        onNotify('No se pudo cargar el registro de ventas.', 'error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [
    viewMode,
    lanBaseUrl,
    salesMeta,
    salesVersion,
    startDate,
    endDate,
    channel,
    category,
    selectedClient,
    debouncedQuery,
    page,
    onNotify,
  ]);

  // Fetch Por Facturas y Notas
  useEffect(() => {
    if (viewMode !== 'documentos') return;
    if (!lanBaseUrl || !salesMeta || !salesMeta.totalDays) {
      setDocs([]);
      setTotalRows(0);
      setTotalPages(1);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    apiGetSalesDocs(
      lanBaseUrl,
      {
        startDate,
        endDate,
        channel,
        client: selectedClient,
        q: debouncedQuery,
        page,
        limit: PAGE_SIZE,
      },
      controller.signal
    )
      .then((res) => {
        setDocs(res.items || []);
        setDocsTotals(
          res.totals || {
            docsCount: 0,
            facturasCount: 0,
            notasCount: 0,
            totalQty: 0,
            totalUsd: 0,
          }
        );
        setTotalRows(res.total || 0);
        setTotalPages(res.totalPages || 1);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        onNotify('No se pudieron cargar las facturas y notas.', 'error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [
    viewMode,
    lanBaseUrl,
    salesMeta,
    salesVersion,
    startDate,
    endDate,
    channel,
    selectedClient,
    debouncedQuery,
    page,
    onNotify,
  ]);

  const todayIso = getTodayISO();
  const yesterdayIso = subtractDaysISO(todayIso, 1);

  const setQuickRange = (range: 'today' | 'yesterday' | 7 | 30 | 'all') => {
    if (range === 'today') {
      const t = getTodayISO();
      setStartDate(t);
      setEndDate(t);
      setPage(1);
      return;
    }
    if (range === 'yesterday') {
      const y = subtractDaysISO(getTodayISO(), 1);
      setStartDate(y);
      setEndDate(y);
      setPage(1);
      return;
    }
    if (!salesMeta?.maxDate) return;
    if (range === 'all') {
      setStartDate(salesMeta.minDate || '');
      setEndDate(salesMeta.maxDate || '');
    } else {
      const end = salesMeta.maxDate;
      const startCand = subtractDaysISO(end, range - 1);
      setEndDate(end);
      setStartDate(
        salesMeta.minDate && startCand < salesMeta.minDate ? salesMeta.minDate : startCand
      );
    }
    setPage(1);
  };

  const range7Start = salesMeta?.maxDate
    ? (() => {
        const cand = subtractDaysISO(salesMeta.maxDate, 6);
        return salesMeta.minDate && cand < salesMeta.minDate ? salesMeta.minDate : cand;
      })()
    : '';
  const range30Start = salesMeta?.maxDate
    ? (() => {
        const cand = subtractDaysISO(salesMeta.maxDate, 29);
        return salesMeta.minDate && cand < salesMeta.minDate ? salesMeta.minDate : cand;
      })()
    : '';

  const activeRangeBtn = (key: 'today' | 'yesterday' | 7 | 30 | 'all') => {
    if (key === 'today') return startDate === todayIso && endDate === todayIso;
    if (key === 'yesterday') return startDate === yesterdayIso && endDate === yesterdayIso;
    if (!salesMeta?.maxDate) return false;
    if (key === 'all') return startDate === (salesMeta.minDate || '') && endDate === salesMeta.maxDate;
    if (key === 7) return startDate === range7Start && endDate === salesMeta.maxDate && range7Start !== salesMeta.maxDate;
    if (key === 30) return startDate === range30Start && endDate === salesMeta.maxDate && range30Start !== range7Start;
    return false;
  };

  const quickBtnClass = (active: boolean) =>
    active
      ? 'rounded-xl border border-sky-700 bg-sky-700 px-2.5 py-2 text-[11px] font-bold text-white shadow-2xs transition'
      : 'rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200';

  const periodLabel =
    startDate && endDate
      ? startDate === endDate
        ? formatDateDisplay(startDate)
        : `${formatDateDisplay(startDate)} al ${formatDateDisplay(endDate)}`
      : startDate
        ? `Desde ${formatDateDisplay(startDate)}`
        : endDate
          ? `Hasta ${formatDateDisplay(endDate)}`
          : 'Todo';

  const handleOpenDoc = async (docSummary: SalesDocSummary) => {
    if (!lanBaseUrl) return;
    setLoadingDocDetail(true);
    try {
      const detail = await apiGetSalesDocDetail(lanBaseUrl, docSummary.key);
      setDocDetail(detail);
    } catch {
      onNotify('No se pudo abrir el detalle del documento.', 'error');
    } finally {
      setLoadingDocDetail(false);
    }
  };

  const handleExportSummary = async (kind: 'pdf' | 'excel') => {
    if (!lanBaseUrl || !salesMeta) return;
    setExporting(true);
    try {
      const data = await apiGetSalesExport(lanBaseUrl, {
        startDate,
        endDate,
        channel,
        category,
        client: selectedClient,
        q: debouncedQuery,
      });
      if (!data.items || data.items.length === 0) {
        onNotify('No hay ventas para exportar con este filtro.', 'error');
        return;
      }
      if (kind === 'pdf') {
        const res = await exportSalesToPdf({
          items: data.items,
          totals: data.totals,
          startDate,
          endDate,
          channel,
        });
        onNotify(`PDF generado: ${res.fileName}`);
      } else {
        const res = await exportSalesToExcel({
          items: data.items,
          totals: data.totals,
          startDate,
          endDate,
          channel,
        });
        onNotify(`Excel generado: ${res.fileName}`);
      }
    } catch {
      onNotify('Error exportando el registro de ventas.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const startIdx = totalRows === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(totalRows, page * PAGE_SIZE);

  return (
    <div className="space-y-4 pb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
            Registro de Ventas
          </h2>
          <p className="text-xs text-slate-500">
            Historial permanente sin duplicados · nombres conservados · 50 por página
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {salesMeta && salesMeta.totalDays > 0 && (
            <span className="flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] font-bold text-sky-800 dark:border-sky-500/30 dark:bg-sky-950/40 dark:text-sky-300">
              <Calendar className="h-3.5 w-3.5" />
              {salesMeta.totalDays} días
              {salesMeta.totalDocs
                ? ` · ${salesMeta.totalDocs.toLocaleString('es-VE')} docs`
                : ''}
            </span>
          )}
          {canUpdateData && (
            <button
              type="button"
              onClick={onOpenDataSync}
              className="flex items-center gap-1.5 rounded-2xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800"
            >
              <FolderSync className="h-4 w-4" />
              Actualizar data
            </button>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setViewMode('productos');
            setPage(1);
          }}
          className={`flex items-center gap-2 rounded-2xl border px-4 py-2 text-xs font-bold transition ${
            viewMode === 'productos'
              ? 'border-sky-700 bg-sky-700 text-white shadow-xs'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
          }`}
        >
          <ReceiptText className="h-4 w-4" />
          Por Producto
        </button>
        <button
          type="button"
          onClick={() => {
            setViewMode('documentos');
            setPage(1);
          }}
          className={`flex items-center gap-2 rounded-2xl border px-4 py-2 text-xs font-bold transition ${
            viewMode === 'documentos'
              ? 'border-sky-700 bg-sky-700 text-white shadow-xs'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
          }`}
        >
          <FileText className="h-4 w-4" />
          Por Facturas y Notas de Entrega
        </button>
      </div>

      {/* Filters Card */}
      <div className="glass-card space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
              Desde
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
              Hasta
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setQuickRange('today')}
              className={quickBtnClass(activeRangeBtn('today'))}
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={() => setQuickRange('yesterday')}
              className={quickBtnClass(activeRangeBtn('yesterday'))}
            >
              Ayer
            </button>
            <button
              type="button"
              onClick={() => setQuickRange(7)}
              className={quickBtnClass(activeRangeBtn(7))}
            >
              Últimos 7 días
            </button>
            <button
              type="button"
              onClick={() => setQuickRange(30)}
              className={quickBtnClass(activeRangeBtn(30))}
            >
              Últimos 30 días
            </button>
            <button
              type="button"
              onClick={() => setQuickRange('all')}
              className={quickBtnClass(activeRangeBtn('all'))}
            >
              Todo el historial
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                viewMode === 'documentos'
                  ? 'Buscar N° factura/nota, cliente, RIF o producto...'
                  : 'Buscar producto o código...'
              }
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-8 text-xs font-medium outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-bold dark:border-white/10 dark:bg-slate-800">
            {(
              [
                ['all', 'Todos'],
                ['caja', 'Facturas / Caja'],
                ['nota', 'Notas Entrega'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setChannel(key);
                  setPage(1);
                }}
                className={`rounded-lg px-2.5 py-1.5 transition ${
                  channel === key
                    ? 'bg-white text-sky-800 shadow-2xs dark:bg-sky-700 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {clients.length > 0 && (
            <select
              value={selectedClient}
              onChange={(e) => {
                setSelectedClient(e.target.value);
                setPage(1);
              }}
              className="max-w-[230px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 outline-none dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Todos los clientes / mercados</option>
              {clients.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.count})
                </option>
              ))}
            </select>
          )}

          {viewMode === 'productos' && a2Meta?.categories && (
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="max-w-[190px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 outline-none dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Todas las categorías</option>
              {a2Meta.categories.map((cat) => (
                <option key={cat.code} value={cat.code}>
                  {cat.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* KPIs */}
      {viewMode === 'productos' ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Productos</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-slate-100">
              {totals.productsCount.toLocaleString('es-VE')}
            </p>
          </div>
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Vendido en Caja</p>
            <p className="mt-1 text-xl font-extrabold text-emerald-700 dark:text-emerald-300">
              {formatQuantity(totals.cajaQty)}
            </p>
          </div>
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Notas de Entrega</p>
            <p className="mt-1 text-xl font-extrabold text-purple-700 dark:text-purple-300">
              {formatQuantity(totals.notaQty)}
            </p>
          </div>
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Total General</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-slate-100">
              {formatQuantity(totals.totalQty)}
            </p>
          </div>
          <div className="glass-card col-span-2 rounded-2xl p-3.5 lg:col-span-1">
            <p className="text-[11px] font-semibold text-slate-500">Venta Est. ($)</p>
            <p className="mt-1 text-xl font-extrabold text-sky-700 dark:text-sky-300">
              {formatCost(totals.estimatedUsd)}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Total Docs</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-slate-100">
              {docsTotals.docsCount.toLocaleString('es-VE')}
            </p>
          </div>
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Facturas</p>
            <p className="mt-1 text-xl font-extrabold text-emerald-700 dark:text-emerald-300">
              {docsTotals.facturasCount.toLocaleString('es-VE')}
            </p>
          </div>
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Notas Entrega</p>
            <p className="mt-1 text-xl font-extrabold text-purple-700 dark:text-purple-300">
              {docsTotals.notasCount.toLocaleString('es-VE')}
            </p>
          </div>
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Total Cant.</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-slate-100">
              {formatQuantity(docsTotals.totalQty)}
            </p>
          </div>
          <div className="glass-card col-span-2 rounded-2xl p-3.5 lg:col-span-1">
            <p className="text-[11px] font-semibold text-slate-500">Total ($)</p>
            <p className="mt-1 text-xl font-extrabold text-sky-700 dark:text-sky-300">
              {formatCost(docsTotals.totalUsd)}
            </p>
          </div>
        </div>
      )}

      {/* Main Table Card */}
      <div className="glass-card space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <span>
              Mostrando <strong>{startIdx}</strong>–<strong>{endIdx}</strong> de{' '}
              <strong>{totalRows.toLocaleString('es-VE')}</strong>{' '}
              {viewMode === 'documentos' ? 'documentos' : 'productos'}
            </span>
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold text-sky-800 dark:border-sky-500/30 dark:bg-sky-950/40 dark:text-sky-300">
              Período: {periodLabel}
            </span>
          </div>

          {viewMode === 'productos' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={exporting || totalRows === 0}
                onClick={() => handleExportSummary('pdf')}
                className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <FileDown className="h-3.5 w-3.5" />
                PDF
              </button>
              <button
                type="button"
                disabled={exporting || totalRows === 0}
                onClick={() => handleExportSummary('excel')}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Excel
              </button>
            </div>
          )}
        </div>

        {!salesMeta || salesMeta.totalDays === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 py-12 text-center dark:border-white/10">
            <ReceiptText className="h-9 w-9 text-slate-300" />
            <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">
              Aún no hay ventas registradas
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {canUpdateData
                ? 'Copia los archivos de ventas y operaciones junto a los de catálogo, y pulsa "Actualizar data".'
                : 'Solicita al Servidor que actualice la data.'}
            </p>
          </div>
        ) : viewMode === 'productos' ? (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead className="bg-[#1e3a5f] text-[11px] font-bold text-white">
                <tr>
                  <th className="px-3 py-2.5">Producto</th>
                  <th className="px-3 py-2.5">Categoría</th>
                  <th className="px-3 py-2.5 text-right">Caja</th>
                  <th className="px-3 py-2.5 text-right">Notas Entrega</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5 text-right">Precio $</th>
                  <th className="px-3 py-2.5 text-right">Venta Est. $</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                      <Loader2 className="mx-auto mb-1 h-4 w-4 animate-spin text-emerald-700" />
                      Consultando ventas...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-400">
                      No se encontraron ventas en este rango o filtro.
                    </td>
                  </tr>
                ) : (
                  items.map((item) => (
                    <tr key={item.code} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2">
                        <p className="font-bold text-slate-800 dark:text-slate-100">{item.name}</p>
                        <p className="text-[10px] text-slate-400">Cód: {item.code}</p>
                      </td>
                      <td className="px-3 py-2 text-[11px] text-slate-500">{item.categoryName}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                        {formatQuantity(item.cajaQty)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-purple-700 dark:text-purple-300">
                        {formatQuantity(item.notaQty)}
                      </td>
                      <td className="px-3 py-2 text-right font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatQuantity(item.totalQty)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                        {item.salePrice > 0 ? formatCost(item.salePrice) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums text-sky-700 dark:text-sky-300">
                        {item.estimatedUsd > 0 ? formatCost(item.estimatedUsd) : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead className="bg-[#1e3a5f] text-[11px] font-bold text-white">
                <tr>
                  <th className="px-3 py-2.5">Fecha</th>
                  <th className="px-3 py-2.5">Tipo</th>
                  <th className="px-3 py-2.5">Documento</th>
                  <th className="px-3 py-2.5">Cliente / Mercado destino</th>
                  <th className="px-3 py-2.5 text-right">Ítems</th>
                  <th className="px-3 py-2.5 text-right">Cant.</th>
                  <th className="px-3 py-2.5 text-right">Total $</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                      <Loader2 className="mx-auto mb-1 h-4 w-4 animate-spin text-emerald-700" />
                      Consultando documentos...
                    </td>
                  </tr>
                ) : docs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-400">
                      {salesMeta?.totalDocs
                        ? 'No se encontraron facturas o notas con este filtro.'
                        : 'No hay documentos cargados aún. Copia también el archivo SOperacionInv junto al resto y pulsa "Actualizar data".'}
                    </td>
                  </tr>
                ) : (
                  docs.map((d) => (
                    <tr
                      key={d.key}
                      onClick={() => handleOpenDoc(d)}
                      className="cursor-pointer transition hover:bg-sky-50/70 dark:hover:bg-sky-950/30"
                    >
                      <td className="px-3 py-2 font-semibold tabular-nums">
                        {formatDateDisplay(d.date)}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            d.channel === 'nota'
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {d.channel === 'nota' ? 'Nota Entrega' : 'Factura'}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-extrabold text-slate-800 dark:text-slate-100">
                        #{d.docNumber}
                      </td>
                      <td className="px-3 py-2">
                        <p className="font-bold text-slate-800 dark:text-slate-100">
                          {d.clientName}
                        </p>
                        {d.clientRif && (
                          <p className="text-[10px] text-slate-400">{d.clientRif}</p>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                        {d.itemsCount}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">
                        {formatQuantity(d.totalQty)}
                      </td>
                      <td className="px-3 py-2 text-right font-extrabold tabular-nums text-sky-700 dark:text-sky-300">
                        {formatCost(d.totalUsd)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {salesMeta && salesMeta.totalDays > 0 && (
          <div className="flex items-center justify-end gap-1.5 text-[11px]">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Anterior
            </button>
            <span className="px-2 font-bold text-slate-600 dark:text-slate-300">
              Pág {page} de {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
            >
              Siguiente
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Modal detalle de Factura / Nota de Entrega */}
      {(loadingDocDetail || docDetail) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-xs md:p-6">
          <div className="glass-card flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-white/10">
              {docDetail ? (
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        docDetail.channel === 'nota'
                          ? 'bg-purple-100 text-purple-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {docDetail.channel === 'nota' ? 'Nota de Entrega' : 'Factura'}
                    </span>
                    <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                      #{docDetail.docNumber}
                    </h3>
                  </div>
                  <p className="mt-1 text-xs font-bold text-slate-700 dark:text-slate-200">
                    {docDetail.clientName}
                    {docDetail.clientRif ? ` · ${docDetail.clientRif}` : ''}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Fecha: {formatDateDisplay(docDetail.date)} · {docDetail.itemsCount} productos · Total:{' '}
                    <strong>{formatCost(docDetail.totalUsd)}</strong>
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-sm font-bold text-slate-600">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-700" />
                  Cargando detalle...
                </div>
              )}
              <button
                type="button"
                onClick={() => setDocDetail(null)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {docDetail && (
              <>
                <div className="flex-1 overflow-auto p-4">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead className="sticky top-0 bg-[#1e3a5f] text-[11px] font-bold text-white">
                      <tr>
                        <th className="px-3 py-2">Código</th>
                        <th className="px-3 py-2">Producto</th>
                        <th className="px-3 py-2 text-right">Cant.</th>
                        <th className="px-3 py-2 text-right">Precio $</th>
                        <th className="px-3 py-2 text-right">Subtotal $</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {docDetail.lines.map((l, idx) => (
                        <tr key={`${l.code}-${idx}`}>
                          <td className="px-3 py-2 text-[11px] text-slate-400">{l.code}</td>
                          <td className="px-3 py-2">
                            <p className="font-bold text-slate-800 dark:text-slate-100">{l.name}</p>
                            <p className="text-[10px] text-slate-400">{l.categoryName}</p>
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {formatQuantity(l.qty)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                            {l.unitPrice > 0 ? formatCost(l.unitPrice) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums">
                            {l.subtotal > 0 ? formatCost(l.subtotal) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 px-5 py-3.5 dark:border-white/10">
                  <p className="text-xs font-bold text-slate-600">
                    Total unidades/kg: <strong>{formatQuantity(docDetail.totalQty)}</strong> · Total:{' '}
                    <strong className="text-sky-700">{formatCost(docDetail.totalUsd)}</strong>
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        exportSalesDocToPdf(docDetail)
                          .then((r) => onNotify(`PDF generado: ${r.fileName}`))
                          .catch(() => onNotify('Error exportando PDF.', 'error'))
                      }
                      className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        exportSalesDocToExcel(docDetail)
                          .then((r) => onNotify(`Excel generado: ${r.fileName}`))
                          .catch(() => onNotify('Error exportando Excel.', 'error'))
                      }
                      className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Excel
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
