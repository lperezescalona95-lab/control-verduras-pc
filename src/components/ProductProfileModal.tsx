import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  FileDown,
  FileSpreadsheet,
  History,
  Layers,
  Loader2,
  Package,
  ReceiptText,
  Scale,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Truck,
  X,
} from 'lucide-react';
import type { ProductProfileResponse, PurchaseAlertLevel } from '../types';
import { apiGetProductProfile } from '../utils/lanClient';
import {
  exportProductProfileToExcel,
  exportProductProfileToPdf,
} from '../utils/purchasesExport';
import { formatBs, formatCost, formatDateDisplay, formatQuantity } from '../utils/storage';
import { useScrollLock } from '../utils/useScrollLock';

interface ProductProfileModalProps {
  lanBaseUrl: string | null;
  productCode: string | null;
  threshold?: number;
  startDate?: string;
  endDate?: string;
  onClose: () => void;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

function renderAlertBadge(level: PurchaseAlertLevel, threshold: number) {
  if (level === 'critical') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
        <AlertTriangle className="h-3 w-3" />
        Crítico (≤0%)
      </span>
    );
  }
  if (level === 'low_margin') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
        <AlertTriangle className="h-3 w-3" />
        Margen &lt; {threshold}%
      </span>
    );
  }
  if (level === 'cost_up') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-bold text-orange-800 dark:bg-orange-500/20 dark:text-orange-300">
        <TrendingUp className="h-3 w-3" />
        Subió costo
      </span>
    );
  }
  if (level === 'cost_down') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
        <TrendingDown className="h-3 w-3" />
        Bajó costo
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-bold text-teal-700 dark:bg-teal-500/20 dark:text-teal-300">
      Margen OK
    </span>
  );
}

export const ProductProfileModal: React.FC<ProductProfileModalProps> = ({
  lanBaseUrl,
  productCode,
  threshold = 10,
  startDate,
  endDate,
  onClose,
  onNotify,
}) => {
  const [tab, setTab] = useState<'costos' | 'compras' | 'ventas' | 'otros'>('costos');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState<ProductProfileResponse | null>(null);
  const [exporting, setExporting] = useState(false);

  useScrollLock(Boolean(productCode));

  useEffect(() => {
    if (!productCode || !lanBaseUrl) {
      setProfile(null);
      setError('');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    setTab('costos');
    apiGetProductProfile(lanBaseUrl, productCode, { startDate, endDate, threshold })
      .then((res) => {
        if (!cancelled) setProfile(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'No se pudo cargar la ficha del producto.');
          setProfile(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [productCode, lanBaseUrl, startDate, endDate, threshold]);

  if (!productCode) return null;

  const handleExportExcel = async () => {
    if (!profile) return;
    setExporting(true);
    try {
      await exportProductProfileToExcel(profile);
      onNotify('Ficha 360° exportada a Excel.');
    } catch {
      onNotify('No se pudo exportar la ficha a Excel.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportPdf = async () => {
    if (!profile) return;
    setExporting(true);
    try {
      await exportProductProfileToPdf(profile);
      onNotify('Ficha 360° exportada a PDF.');
    } catch {
      onNotify('No se pudo exportar la ficha a PDF.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const p = profile?.product;
  const stats = profile?.costStats;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="glass-card flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl dark:bg-slate-900 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700/80">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                <Package className="h-3.5 w-3.5" />
                Ficha 360° · {productCode}
              </span>
              {p && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {p.categoryName}
                </span>
              )}
              {p && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {p.isExempt ? 'Exento' : `IVA ${p.taxRate}%`}
                </span>
              )}
              {p && renderAlertBadge(p.alertLevel, threshold)}
            </div>
            <h2 className="mt-1.5 truncate text-lg font-extrabold text-slate-900 dark:text-white sm:text-xl">
              {p ? p.name : 'Cargando producto...'}
            </h2>
            {p && (p.reference || p.brand) && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {p.reference ? `Ref: ${p.reference}` : ''}
                {p.reference && p.brand ? ' · ' : ''}
                {p.brand ? `Marca: ${p.brand}` : ''}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {profile && (
              <>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleExportExcel}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Excel
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  PDF
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label="Cerrar"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-500">
              <Loader2 className="mb-2 h-7 w-7 animate-spin text-teal-600" />
              <p className="text-sm font-medium">Cargando historial completo del producto...</p>
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              {error}
            </div>
          ) : profile && p && stats ? (
            <div className="space-y-4">
              {/* Top KPI Strip */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                  <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Último Costo (s/IVA)
                  </p>
                  <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
                    {formatCost(p.costUsd)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {p.costBs > 0 ? formatBs(p.costBs) : '—'}
                    {stats.changePct !== 0 && (
                      <span
                        className={`ml-1.5 font-bold ${
                          stats.changePct > 0 ? 'text-orange-600' : 'text-emerald-600'
                        }`}
                      >
                        {stats.changePct > 0 ? '+' : ''}
                        {stats.changePct.toFixed(1)}%
                      </span>
                    )}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                  <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Margen Real vs Ficha
                  </p>
                  <p
                    className={`mt-1 text-xl font-extrabold ${
                      p.realMarginPct <= 0
                        ? 'text-rose-600'
                        : p.realMarginPct < threshold
                          ? 'text-amber-600'
                          : 'text-emerald-600'
                    }`}
                  >
                    {p.realMarginPct.toFixed(1)}%
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Utilidad ficha A2: <b>{p.catalogUtilityPct.toFixed(1)}%</b>
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                  <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    PVP Base / Final
                  </p>
                  <p className="mt-1 text-xl font-extrabold text-teal-700 dark:text-teal-300">
                    {formatCost(p.salePrice)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Base s/IVA: {formatCost(p.salePriceBase)} · {p.salePriceBs > 0 ? formatBs(p.salePriceBs) : '—'}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                  <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Actividad Registrada
                  </p>
                  <p className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
                    {stats.entriesCount} reg. costo · {stats.suppliersCount} prov.
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Ventas: <b>{formatQuantity(profile.sales.totalQty)}</b> ({formatCost(profile.sales.totalUsd)})
                  </p>
                </div>
              </div>

              {/* Tabs */}
              <div className="flex flex-wrap gap-1.5 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800/80">
                {[
                  { id: 'costos' as const, label: `Historial de Costos (${profile.costHistory.length})`, icon: <History className="h-3.5 w-3.5" /> },
                  { id: 'compras' as const, label: `Compras (${profile.purchases.length})`, icon: <ShoppingBag className="h-3.5 w-3.5" /> },
                  { id: 'ventas' as const, label: `Ventas (${profile.sales.activeDays} días)`, icon: <ReceiptText className="h-3.5 w-3.5" /> },
                  { id: 'otros' as const, label: 'Otros Módulos', icon: <Layers className="h-3.5 w-3.5" /> },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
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

              {/* Tab 1: Cost History + Supplier Comparison */}
              {tab === 'costos' && (
                <div className="space-y-4">
                  {/* Min/Avg/Max strip */}
                  <div className="grid grid-cols-3 gap-2 rounded-2xl border border-teal-200/70 bg-teal-50/60 p-3 text-center dark:border-teal-500/20 dark:bg-teal-500/10">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-teal-700 dark:text-teal-300">Costo Mínimo</p>
                      <p className="text-sm font-extrabold text-emerald-700 dark:text-emerald-300">
                        {formatCost(stats.minCostUsd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-teal-700 dark:text-teal-300">Costo Promedio</p>
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {formatCost(stats.avgCostUsd)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-teal-700 dark:text-teal-300">Costo Máximo</p>
                      <p className="text-sm font-extrabold text-rose-700 dark:text-rose-300">
                        {formatCost(stats.maxCostUsd)}
                      </p>
                    </div>
                  </div>

                  {/* Comparativa por Proveedor */}
                  {profile.supplierComparison.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-700">
                      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 dark:border-slate-700">
                        <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                          <Truck className="h-4 w-4 text-teal-600" />
                          Comparativa de Costos por Proveedor ({profile.supplierComparison.length})
                        </h3>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                            <tr>
                              <th className="px-3 py-2">Proveedor</th>
                              <th className="px-3 py-2 text-center">Compras</th>
                              <th className="px-3 py-2 text-right">Cant. Total</th>
                              <th className="px-3 py-2 text-center">Últ. Fecha</th>
                              <th className="px-3 py-2 text-right">Últ. Costo</th>
                              <th className="px-3 py-2 text-right">Mín.</th>
                              <th className="px-3 py-2 text-right">Máx.</th>
                              <th className="px-3 py-2 text-right">Promedio</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {profile.supplierComparison.map((s) => (
                              <tr key={`${s.supplierCode}-${s.supplierName}`} className={s.isCheapest && profile.supplierComparison.length > 1 ? 'bg-emerald-50/50 dark:bg-emerald-500/5' : ''}>
                                <td className="px-3 py-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-bold text-slate-900 dark:text-white">{s.supplierName}</span>
                                    {s.isCheapest && profile.supplierComparison.length > 1 && (
                                      <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                                        <Award className="h-3 w-3" />
                                        Mejor costo
                                      </span>
                                    )}
                                  </div>
                                  {s.supplierRif && (
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400">RIF: {s.supplierRif}</p>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-center font-semibold">{s.purchasesCount}</td>
                                <td className="px-3 py-2 text-right font-semibold">{formatQuantity(s.totalQty)}</td>
                                <td className="px-3 py-2 text-center text-slate-600 dark:text-slate-300">{formatDateDisplay(s.lastDate)}</td>
                                <td className="px-3 py-2 text-right font-extrabold text-slate-900 dark:text-white">{formatCost(s.lastCostUsd)}</td>
                                <td className="px-3 py-2 text-right text-emerald-700 dark:text-emerald-300">{formatCost(s.minCostUsd)}</td>
                                <td className="px-3 py-2 text-right text-rose-700 dark:text-rose-300">{formatCost(s.maxCostUsd)}</td>
                                <td className="px-3 py-2 text-right">{formatCost(s.avgCostUsd)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Tabla cronologica completa */}
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-700">
                    <div className="border-b border-slate-200 px-4 py-2.5 dark:border-slate-700">
                      <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                        Línea de Tiempo de Costos (Compras y Cambios en Ficha A2)
                      </h3>
                    </div>
                    {profile.costHistory.length === 0 ? (
                      <p className="p-6 text-center text-xs text-slate-500">
                        Sin historial de costos guardado todavía para este producto.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                            <tr>
                              <th className="px-3 py-2">Fecha</th>
                              <th className="px-3 py-2">Proveedor / Origen</th>
                              <th className="px-3 py-2 text-center">Doc.</th>
                              <th className="px-3 py-2 text-right">Cant.</th>
                              <th className="px-3 py-2 text-right">C. Ant.</th>
                              <th className="px-3 py-2 text-right">Costo ($)</th>
                              <th className="px-3 py-2 text-right">Var. %</th>
                              <th className="px-3 py-2 text-right">Tasa</th>
                              <th className="px-3 py-2 text-right">Costo Bs.</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {profile.costHistory.map((e) => (
                              <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                <td className="whitespace-nowrap px-3 py-2 font-medium">{formatDateDisplay(e.date)}</td>
                                <td className="px-3 py-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${e.source === 'compra' ? 'bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300' : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'}`}>
                                      {e.source === 'compra' ? 'Compra' : 'Ficha A2'}
                                    </span>
                                    <span className="font-semibold text-slate-900 dark:text-white">{e.supplierName}</span>
                                  </div>
                                  {e.supplierRif && (
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400">RIF: {e.supplierRif}</p>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2 text-center font-mono text-[11px]">{e.docNumber || '—'}</td>
                                <td className="px-3 py-2 text-right">{e.qty > 0 ? formatQuantity(e.qty) : '—'}</td>
                                <td className="px-3 py-2 text-right text-slate-500">{e.prevCostUsd > 0 ? formatCost(e.prevCostUsd) : '—'}</td>
                                <td className="px-3 py-2 text-right font-extrabold text-slate-900 dark:text-white">{formatCost(e.costUsd)}</td>
                                <td className={`px-3 py-2 text-right font-bold ${e.costChangePct > 0.5 ? 'text-orange-600' : e.costChangePct < -0.5 ? 'text-emerald-600' : 'text-slate-400'}`}>
                                  {e.prevCostUsd > 0 ? `${e.costChangePct > 0 ? '+' : ''}${e.costChangePct.toFixed(1)}%` : '—'}
                                </td>
                                <td className="px-3 py-2 text-right text-slate-500">{e.exchangeRate > 1 ? e.exchangeRate.toFixed(2) : '—'}</td>
                                <td className="px-3 py-2 text-right">{e.costBs > 0 ? formatBs(e.costBs) : '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Tab 2: Purchases */}
              {tab === 'compras' && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700">
                  {profile.purchases.length === 0 ? (
                    <p className="p-8 text-center text-xs text-slate-500">
                      Este producto no tiene facturas de compra en el período seleccionado.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                          <tr>
                            <th className="px-3 py-2">Fecha</th>
                            <th className="px-3 py-2">Factura</th>
                            <th className="px-3 py-2">Proveedor</th>
                            <th className="px-3 py-2 text-right">Cant.</th>
                            <th className="px-3 py-2 text-right">Costo Unit.</th>
                            <th className="px-3 py-2 text-center">IVA</th>
                            <th className="px-3 py-2 text-right">Base ($)</th>
                            <th className="px-3 py-2 text-right">Total c/IVA</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {profile.purchases.map((row) => (
                            <tr key={row.rowId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                              <td className="whitespace-nowrap px-3 py-2">{formatDateDisplay(row.date)}</td>
                              <td className="px-3 py-2 font-mono font-bold text-teal-700 dark:text-teal-300">{row.docNumber}</td>
                              <td className="px-3 py-2">
                                <p className="font-semibold text-slate-900 dark:text-white">{row.supplierName}</p>
                                {row.supplierRif && <p className="text-[10px] text-slate-500">RIF: {row.supplierRif}</p>}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold">{formatQuantity(row.qty)}</td>
                              <td className="px-3 py-2 text-right font-bold">{formatCost(row.unitCostUsd)}</td>
                              <td className="px-3 py-2 text-center">{row.ivaPct > 0 ? `${row.ivaPct}%` : 'Ex.'}</td>
                              <td className="px-3 py-2 text-right">{formatCost(row.lineBaseUsd)}</td>
                              <td className="px-3 py-2 text-right font-extrabold">{formatCost(row.lineTotalUsd)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Sales */}
              {tab === 'ventas' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Cant. Caja</p>
                      <p className="text-base font-extrabold">{formatQuantity(profile.sales.totalCajaQty)}</p>
                      <p className="text-[11px] text-slate-500">{formatBs(profile.sales.totalCajaBs)}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Cant. Notas</p>
                      <p className="text-base font-extrabold">{formatQuantity(profile.sales.totalNotaQty)}</p>
                      <p className="text-[11px] text-slate-500">{formatCost(profile.sales.totalNotaUsd)}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Total Vendido</p>
                      <p className="text-base font-extrabold text-teal-700 dark:text-teal-300">{formatCost(profile.sales.totalUsd)}</p>
                      <p className="text-[11px] text-slate-500">{formatBs(profile.sales.totalBs)}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Ritmo Promedio</p>
                      <p className="text-base font-extrabold">{formatQuantity(profile.sales.avgDailyQty)} / día</p>
                      <p className="text-[11px] text-slate-500">
                        Últ.: {profile.sales.lastSaleDate ? formatDateDisplay(profile.sales.lastSaleDate) : '—'}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-700">
                    {profile.sales.byDay.length === 0 ? (
                      <p className="p-8 text-center text-xs text-slate-500">
                        Sin ventas registradas para este producto en el período seleccionado.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                            <tr>
                              <th className="px-3 py-2">Fecha</th>
                              <th className="px-3 py-2 text-right">Caja</th>
                              <th className="px-3 py-2 text-right">Notas</th>
                              <th className="px-3 py-2 text-right">Total Cant.</th>
                              <th className="px-3 py-2 text-right">Total ($)</th>
                              <th className="px-3 py-2 text-right">Total (Bs.)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {profile.sales.byDay.map((d) => (
                              <tr key={d.date}>
                                <td className="px-3 py-2 font-medium">{formatDateDisplay(d.date)}</td>
                                <td className="px-3 py-2 text-right">{formatQuantity(d.cajaQty)}</td>
                                <td className="px-3 py-2 text-right">{formatQuantity(d.notaQty)}</td>
                                <td className="px-3 py-2 text-right font-bold">{formatQuantity(d.totalQty)}</td>
                                <td className="px-3 py-2 text-right font-semibold">{formatCost(d.totalUsd)}</td>
                                <td className="px-3 py-2 text-right">{formatBs(d.totalBs)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Tab 4: Other Modules */}
              {tab === 'otros' && (
                <div className="space-y-4">
                  {/* Comparacion de precios */}
                  <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
                    <h3 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold uppercase text-slate-700 dark:text-slate-200">
                      <Scale className="h-4 w-4 text-sky-600" />
                      Comparación de Precios
                    </h3>
                    {profile.otherModules.priceComparisons.length === 0 ? (
                      <p className="text-xs text-slate-500">Este producto no está incluido en ninguna lista de comparación.</p>
                    ) : (
                      <div className="space-y-2">
                        {profile.otherModules.priceComparisons.map((c, idx) => (
                          <div key={`${c.listId}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60">
                            <div>
                              <span className="font-bold">{c.listTitle}</span>
                              <span className="ml-2 text-slate-500">vs {c.competitorName}</span>
                            </div>
                            <div className="flex items-center gap-3">
                              <span>Nosotros: <b>{formatCost(c.ourPrice)}</b></span>
                              <span>Comp.: <b>{formatCost(c.competitorPrice)}</b></span>
                              <span className={`font-bold ${c.diff > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                                {c.diff > 0 ? '+' : ''}{formatCost(c.diff)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Modulo Verduras */}
                  <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
                    <h3 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold uppercase text-slate-700 dark:text-slate-200">
                      <BarChart3 className="h-4 w-4 text-emerald-600" />
                      Control de Verduras (Recepción, Merma y Costos Manuales)
                    </h3>
                    {!profile.otherModules.verduraProduct ? (
                      <p className="text-xs text-slate-500">No está vinculado al módulo de Control de Verduras.</p>
                    ) : (
                      <div className="space-y-3">
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Vinculado como: <b>{profile.otherModules.verduraProduct.name}</b> ({profile.otherModules.verduraProduct.category}) · {profile.otherModules.verduraMovements.length} movimientos recientes · {profile.otherModules.verduraManualCosts.length} costos manuales.
                        </p>
                        {profile.otherModules.verduraMovements.length > 0 && (
                          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800/80">
                                <tr>
                                  <th className="px-3 py-1.5">Fecha</th>
                                  <th className="px-3 py-1.5">Tipo</th>
                                  <th className="px-3 py-1.5 text-right">Cantidad</th>
                                  <th className="px-3 py-1.5 text-right">Costo</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {profile.otherModules.verduraMovements.slice(0, 15).map((mv) => (
                                  <tr key={mv.id}>
                                    <td className="px-3 py-1.5">{formatDateDisplay(mv.date)}</td>
                                    <td className="px-3 py-1.5 font-semibold capitalize">{mv.type}</td>
                                    <td className="px-3 py-1.5 text-right">{formatQuantity(mv.quantity)} {mv.unit}</td>
                                    <td className="px-3 py-1.5 text-right">{mv.cost ? formatCost(mv.cost) : '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
