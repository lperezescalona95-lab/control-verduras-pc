import React, { useEffect, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileDown,
  FileSpreadsheet,
  FolderSync,
  Loader2,
  ReceiptText,
  Search,
  X,
} from 'lucide-react';
import type {
  A2CatalogMeta,
  SalesHistoryMeta,
  SalesSummaryItem,
  SalesSummaryTotals,
} from '../types';
import { apiGetSalesExport, apiGetSalesSummary } from '../utils/lanClient';
import { exportSalesToExcel, exportSalesToPdf } from '../utils/salesExport';
import { formatCost, formatDateDisplay, formatQuantity } from '../utils/storage';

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
  const base = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(base.getTime())) return isoDate;
  base.setDate(base.getDate() - days);
  return base.toISOString().slice(0, 10);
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
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [channel, setChannel] = useState<'all' | 'caja' | 'nota'>('all');
  const [category, setCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<SalesSummaryItem[]>([]);
  const [totals, setTotals] = useState<SalesSummaryTotals>({
    productsCount: 0,
    cajaQty: 0,
    notaQty: 0,
    totalQty: 0,
    estimatedUsd: 0,
  });
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Inicializar fechas con los ultimos 7 dias disponibles
  useEffect(() => {
    if (!salesMeta?.maxDate) return;
    if (!endDate) {
      const end = salesMeta.maxDate;
      const startCand = subtractDaysISO(end, 6);
      setEndDate(end);
      setStartDate(salesMeta.minDate && startCand < salesMeta.minDate ? salesMeta.minDate : startCand);
    }
  }, [salesMeta?.maxDate, salesMeta?.minDate, endDate]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(searchQuery);
      setPage(1);
    }, 180);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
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
  }, [lanBaseUrl, salesMeta, salesVersion, startDate, endDate, channel, category, debouncedQuery, page, onNotify]);

  const setQuickRange = (days: number | 'all') => {
    if (!salesMeta?.maxDate) return;
    if (days === 'all') {
      setStartDate(salesMeta.minDate || '');
      setEndDate(salesMeta.maxDate || '');
    } else {
      const end = salesMeta.maxDate;
      const startCand = subtractDaysISO(end, days - 1);
      setEndDate(end);
      setStartDate(salesMeta.minDate && startCand < salesMeta.minDate ? salesMeta.minDate : startCand);
    }
    setPage(1);
  };

  const handleExport = async (kind: 'pdf' | 'excel') => {
    if (!lanBaseUrl || !salesMeta) return;
    setExporting(true);
    try {
      const data = await apiGetSalesExport(lanBaseUrl, {
        startDate,
        endDate,
        channel,
        category,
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
            Historial diario sin duplicados (Caja + Notas de Entrega) · 50 productos por página
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {salesMeta && salesMeta.totalDays > 0 && (
            <span className="flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] font-bold text-sky-800 dark:border-sky-500/30 dark:bg-sky-950/40 dark:text-sky-300">
              <Calendar className="h-3.5 w-3.5" />
              {salesMeta.totalDays} días ({formatDateDisplay(salesMeta.minDate)} – {formatDateDisplay(salesMeta.maxDate)})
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
              onClick={() => setQuickRange(7)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
            >
              Últimos 7 días
            </button>
            <button
              type="button"
              onClick={() => setQuickRange(30)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
            >
              Últimos 30 días
            </button>
            <button
              type="button"
              onClick={() => setQuickRange('all')}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
            >
              Todo el historial
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[210px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar producto o código..."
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
                ['caja', 'Solo Caja'],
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

          {a2Meta?.categories && (
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="max-w-[200px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 outline-none dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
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

      {/* Table + Pagination */}
      <div className="glass-card space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <span>
              Mostrando <strong>{startIdx}</strong>–<strong>{endIdx}</strong> de{' '}
              <strong>{totalRows.toLocaleString('es-VE')}</strong> productos
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting || totalRows === 0}
              onClick={() => handleExport('pdf')}
              className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              <FileDown className="h-3.5 w-3.5" />
              PDF
            </button>
            <button
              type="button"
              disabled={exporting || totalRows === 0}
              onClick={() => handleExport('excel')}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </button>
          </div>
        </div>

        {!salesMeta || salesMeta.totalDays === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 py-12 text-center dark:border-white/10">
            <ReceiptText className="h-9 w-9 text-slate-300" />
            <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">
              Aún no hay ventas registradas
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {canUpdateData
                ? 'Copia el archivo SDetalleVenta junto a los de catálogo y precios, y pulsa "Actualizar data". Las ventas se guardan por día sin duplicarse.'
                : 'Solicita al Servidor que actualice la data incluyendo el archivo de ventas.'}
            </p>
          </div>
        ) : (
          <>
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
                          <p className="font-bold text-slate-800 dark:text-slate-100">
                            {item.name}
                          </p>
                          <p className="text-[10px] text-slate-400">Cód: {item.code}</p>
                        </td>
                        <td className="px-3 py-2 text-[11px] text-slate-500">
                          {item.categoryName}
                        </td>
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
          </>
        )}
      </div>
    </div>
  );
};
