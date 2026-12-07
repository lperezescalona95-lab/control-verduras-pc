import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  PackageCheck,
  Search,
  Truck,
  X,
} from 'lucide-react';
import type { CostRecord, Movement, Product, Supplier } from '../types';
import {
  buildSupplierInventoryRows,
  exportSupplierInventoryToExcel,
} from '../utils/excelExport';
import {
  formatCost,
  formatDateDisplay,
  formatQuantity,
  getDaysAgoISO,
  getFirstDayOfMonthISO,
  getTodayISO,
  normalizeText,
} from '../utils/storage';

interface ExportViewProps {
  movements: Movement[];
  products: Product[];
  costHistory: CostRecord[];
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

export const ExportView: React.FC<ExportViewProps> = ({
  movements,
  products,
  costHistory,
  onNotify,
}) => {
  const today = getTodayISO();
  const [supplier, setSupplier] = useState<Supplier>('valencia');
  const [startDate, setStartDate] = useState(getDaysAgoISO(6));
  const [endDate, setEndDate] = useState(today);
  const [exporting, setExporting] = useState(false);

  // Modal de Restante en Cava + Confirmación
  const [cavaModalOpen, setCavaModalOpen] = useState(false);
  const [confirmStep, setConfirmStep] = useState(false);
  const [cavaSearch, setCavaSearch] = useState('');
  const [cavaInputs, setCavaInputs] = useState<Record<string, string>>({});

  const isTimote = supplier === 'timote';

  const resetCavaDraft = () => {
    setCavaModalOpen(false);
    setConfirmStep(false);
    setCavaSearch('');
    setCavaInputs({});
  };

  const handleSupplierChange = (next: Supplier) => {
    setSupplier(next);
    resetCavaDraft();
  };

  const handleStartDateChange = (next: string) => {
    setStartDate(next);
    resetCavaDraft();
  };

  const handleEndDateChange = (next: string) => {
    setEndDate(next);
    resetCavaDraft();
  };

  const cavaMap = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, raw] of Object.entries(cavaInputs)) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const parsed = parseFloat(trimmed.replace(',', '.'));
      if (!Number.isNaN(parsed) && parsed >= 0) {
        out[k] = Number(parsed.toFixed(2));
      }
    }
    return out;
  }, [cavaInputs]);

  const rows = useMemo(
    () =>
      buildSupplierInventoryRows(
        movements,
        supplier,
        startDate,
        endDate,
        products,
        costHistory,
        cavaMap
      ),
    [movements, supplier, startDate, endDate, products, costHistory, cavaMap]
  );

  const filteredCavaRows = useMemo(() => {
    const q = normalizeText(cavaSearch);
    if (!q) return rows;
    return rows.filter((r) => normalizeText(r.productName).includes(q));
  }, [rows, cavaSearch]);

  const totalKilosR = useMemo(() => rows.reduce((s, r) => s + r.kilosR, 0), [rows]);
  const totalKilosP = useMemo(() => rows.reduce((s, r) => s + r.kilosP, 0), [rows]);
  const totalMerma = useMemo(() => rows.reduce((s, r) => s + r.merma, 0), [rows]);

  const summaryTotals = useMemo(() => {
    let totalCosto = 0;
    let totalCavaUsd = 0;
    let withCost = 0;
    let withUtil = 0;
    let withCava = 0;

    for (const r of rows) {
      if (r.cost !== undefined) withCost += 1;
      if (r.utilityPercent !== undefined) withUtil += 1;
      if (r.restCava > 0) withCava += 1;
      const costQty = isTimote ? r.kilosP : r.kilosR;
      totalCosto += (r.cost ?? 0) * costQty;
      totalCavaUsd += r.salePrice * r.restCava;
    }

    return {
      totalCosto: Number(totalCosto.toFixed(2)),
      totalCavaUsd: Number(totalCavaUsd.toFixed(2)),
      withCost,
      withUtil,
      withCava,
      zeroCava: rows.length - withCava,
    };
  }, [rows, isTimote]);

  const applyPreset = (preset: 'hoy' | '7dias' | 'mes' | 'todo') => {
    const now = getTodayISO();
    if (preset === 'hoy') {
      setStartDate(now);
      setEndDate(now);
    } else if (preset === '7dias') {
      setStartDate(getDaysAgoISO(6));
      setEndDate(now);
    } else if (preset === 'mes') {
      setStartDate(getFirstDayOfMonthISO());
      setEndDate(now);
    } else {
      if (movements.length > 0) {
        const dates = movements.map((m) => m.date).sort();
        setStartDate(dates[0]);
        setEndDate(dates[dates.length - 1]);
      } else {
        setStartDate(getFirstDayOfMonthISO());
        setEndDate(now);
      }
    }
    resetCavaDraft();
  };

  const handleOpenCavaModal = () => {
    if (startDate > endDate) {
      onNotify('La fecha "Desde" no puede ser mayor que "Hasta".', 'error');
      return;
    }
    if (rows.length === 0) {
      onNotify(
        `No hubo mercancía recibida de ${supplier.toUpperCase()} en ese rango de fechas.`,
        'error'
      );
      return;
    }
    setConfirmStep(false);
    setCavaSearch('');
    setCavaModalOpen(true);
  };

  const handleCavaInputChange = (productId: string, value: string) => {
    setCavaInputs((prev) => ({ ...prev, [productId]: value }));
  };

  const handleConfirmExport = async () => {
    try {
      setExporting(true);
      const res = await exportSupplierInventoryToExcel(
        movements,
        supplier,
        startDate,
        endDate,
        { products, costHistory, cavaMap }
      );
      setCavaModalOpen(false);
      setConfirmStep(false);
      onNotify(
        res.mode === 'native'
          ? `Excel de ${supplier.toUpperCase()} listo (${res.rowCount} productos).`
          : `Archivo descargado: ${res.fileName}`,
        'success'
      );
    } catch (err) {
      console.error(err);
      onNotify('No se pudo generar el archivo Excel.', 'error');
    } finally {
      setExporting(false);
    }
    resetCavaDraft();
  };

  return (
    <div className="space-y-4 pb-4">
      {/* Header */}
      <div
        className={`rounded-3xl bg-gradient-to-r p-4 text-white shadow-md ${
          isTimote ? 'from-indigo-700/90 to-blue-700/90' : 'from-teal-700/90 to-emerald-700/90'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15">
            <FileSpreadsheet className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold">Generar Inventario Excel</h2>
            <p className="text-xs text-white/85">
              Elige el libro (Timote o Valencia), carga el restante en cava y genera el informe
            </p>
          </div>
        </div>
      </div>

      {/* Step 1: Supplier */}
      <div className="glass-card rounded-2xl p-3.5">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
          <Truck className="h-4 w-4 text-slate-600" />
          1. ¿De quién es este inventario?
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleSupplierChange('valencia')}
            className={`rounded-2xl border-2 px-3 py-3 text-left transition active:scale-[0.98] ${
              supplier === 'valencia'
                ? 'border-emerald-700 bg-emerald-50 text-emerald-900 shadow-xs'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <p className="text-sm font-extrabold">VALENCIA</p>
            <p className="text-[11px] opacity-80">Llena MERMA, KILOS R, Costo, Util. y Cava</p>
          </button>

          <button
            type="button"
            onClick={() => handleSupplierChange('timote')}
            className={`rounded-2xl border-2 px-3 py-3 text-left transition active:scale-[0.98] ${
              supplier === 'timote'
                ? 'border-indigo-700 bg-indigo-50 text-indigo-900 shadow-xs'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <p className="text-sm font-extrabold">TIMOTE</p>
            <p className="text-[11px] opacity-80">Llena MERMA, KILOS P/R, Costo, Util. y Cava</p>
          </button>
        </div>
      </div>

      {/* Step 2: Date range */}
      <div className="glass-card rounded-2xl p-4">
        <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
          <CalendarRange className="h-4 w-4 text-emerald-700" />
          2. Rango de fechas (semanal / personalizado)
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Desde</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Hasta</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => handleEndDateChange(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {[
            { id: 'hoy', label: 'Hoy' },
            { id: '7dias', label: 'Últimos 7 días' },
            { id: 'mes', label: 'Este mes' },
            { id: 'todo', label: 'Todo' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id as 'hoy' | '7dias' | 'mes' | 'todo')}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-800"
            >
              {p.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={exporting || rows.length === 0}
          onClick={handleOpenCavaModal}
          className={`mt-4 flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-bold text-white shadow-md transition active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-300 ${
            isTimote ? 'bg-indigo-700 hover:bg-indigo-800' : 'bg-emerald-700 hover:bg-emerald-800'
          }`}
        >
          <Download className="h-5 w-5" />
          {exporting
            ? 'Generando Excel...'
            : `Cargar Restante en Cava y Generar Excel ${supplier.toUpperCase()} (${rows.length})`}
        </button>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="glass-card rounded-2xl p-3 text-center">
          <p className="text-[11px] font-medium text-slate-500">Recibidos</p>
          <p className="mt-0.5 text-lg font-extrabold text-slate-900">{rows.length}</p>
          <p className="text-[10px] text-slate-400">productos</p>
        </div>
        <div className="glass-card glass-tint-emerald rounded-2xl border-emerald-200 bg-emerald-50/60 p-3 text-center">
          <p className="text-[11px] font-medium text-emerald-700">Total Kilos R</p>
          <p className="mt-0.5 text-lg font-extrabold text-emerald-800">
            {formatQuantity(totalKilosR)}
          </p>
          {isTimote && (
            <p className="text-[10px] font-semibold text-indigo-700">
              P: {formatQuantity(totalKilosP)}
            </p>
          )}
        </div>
        <div className="glass-card glass-tint-purple rounded-2xl border-purple-200 bg-purple-50/60 p-3 text-center">
          <p className="text-[11px] font-medium text-purple-700">Total Merma</p>
          <p className="mt-0.5 text-lg font-extrabold text-purple-800">
            {formatQuantity(totalMerma)}
          </p>
          <p className="text-[10px] text-purple-600">general</p>
        </div>
        <div className="glass-card rounded-2xl border-amber-200 bg-amber-50/60 p-3 text-center">
          <p className="text-[11px] font-medium text-amber-700">Costo Estimado</p>
          <p className="mt-0.5 text-lg font-extrabold text-amber-800">
            {formatCost(summaryTotals.totalCosto)}
          </p>
          <p className="text-[10px] text-amber-600">
            {summaryTotals.withCost}/{rows.length} con costo
          </p>
        </div>
      </div>

      {/* Live Preview Table */}
      <div className="glass-card rounded-2xl p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
              Vista previa · Hoja {supplier.toUpperCase()}
            </h3>
            <p className="text-[11px] text-slate-400">
              {formatDateDisplay(startDate)} AL {formatDateDisplay(endDate)}
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
            Solo lo que llegó
          </span>
        </div>

        {rows.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            No se registraron recepciones de <strong>{supplier.toUpperCase()}</strong> en este
            rango de fechas.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2 pr-2">Producto</th>
                  <th className="px-1.5 py-2 text-right text-emerald-700">Util %</th>
                  <th className="px-1.5 py-2 text-right text-amber-700">Costo</th>
                  <th className="px-1.5 py-2 text-right text-purple-600">Merma</th>
                  {isTimote && (
                    <th className="px-1.5 py-2 text-right text-indigo-700">Kilos P</th>
                  )}
                  <th className="py-2 pl-1.5 text-right text-emerald-700">Kilos R</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.productId}>
                    <td className="py-2.5 pr-2">
                      <p className="font-bold text-slate-800">{row.productName}</p>
                      <p className="text-[10px] text-slate-400">
                        {row.unit === 'Unid' ? 'UND' : row.unit.toUpperCase()} ·{' '}
                        {row.receptionCount}{' '}
                        {row.receptionCount === 1 ? 'carga' : 'cargas'}
                      </p>
                    </td>
                    <td className="px-1.5 py-2.5 text-right font-semibold text-emerald-700">
                      {row.utilityPercent !== undefined ? `${row.utilityPercent}%` : '—'}
                    </td>
                    <td className="px-1.5 py-2.5 text-right font-semibold text-amber-700">
                      {row.cost !== undefined ? formatCost(row.cost) : '—'}
                    </td>
                    <td className="px-1.5 py-2.5 text-right font-semibold text-purple-600">
                      {formatQuantity(row.merma)}
                    </td>
                    {isTimote && (
                      <td className="px-1.5 py-2.5 text-right font-semibold text-indigo-700">
                        {formatQuantity(row.kilosP)}
                      </td>
                    )}
                    <td className="py-2.5 pl-1.5 text-right font-bold text-emerald-700">
                      {formatQuantity(row.kilosR)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Info banner */}
      <div className="glass-card flex items-start gap-2.5 rounded-2xl p-3.5 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
        <p>
          El Excel se genera con la estructura y <strong>fórmulas reales</strong> de tu plantilla (
          <strong>VENTA $</strong>, <strong>TOTAL KG</strong> usando <strong>KILOS R</strong> en
          ambos proveedores, <strong>T. VENTA $</strong> y totales). La app rellena{' '}
          <strong>UTIL. %</strong>, <strong>COSTO</strong>, <strong>REST. CAVA</strong> (0 si no se
          carga), <strong>MERMA</strong>, <strong>KILOS R</strong>
          {isTimote && (
            <>
              {' '}
              y <strong>KILOS P</strong>
            </>
          )}
          , dejando <strong>VENTA KG</strong> en blanco sin errores <code>#¡VALOR!</code>.
        </p>
      </div>

      {/* Restante en Cava + Confirmación Modal */}
      <AnimatePresence>
        {cavaModalOpen && (
          <motion.div
            key="cava-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs sm:items-center sm:p-4"
            onClick={() => {
              if (!exporting) setCavaModalOpen(false);
            }}
          >
            <motion.div
              key="cava-modal-panel"
              initial={{ opacity: 0, scale: 0.96, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 14 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="glass-card flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-t-3xl p-5 shadow-2xl sm:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                      isTimote
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    <PackageCheck className="h-3.5 w-3.5" />
                    {confirmStep
                      ? 'Confirmar generación de Excel'
                      : `Cargar Restante en Cava · ${supplier.toUpperCase()}`}
                  </span>
                  <h3 className="mt-1.5 text-lg font-extrabold text-slate-900">
                    {confirmStep
                      ? '¿Deseas continuar y procesar el archivo?'
                      : 'Restante en Cava antes de exportar'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {formatDateDisplay(startDate)} AL {formatDateDisplay(endDate)} · {rows.length}{' '}
                    productos
                  </p>
                </div>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => setCavaModalOpen(false)}
                  className="rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                  aria-label="Cerrar"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {!confirmStep ? (
                <>
                  {/* Search inside modal */}
                  <div className="relative mb-3">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={cavaSearch}
                      onChange={(e) => setCavaSearch(e.target.value)}
                      placeholder="Buscar producto para cargar su restante en cava..."
                      className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-xs font-medium outline-none focus:border-emerald-600"
                    />
                  </div>

                  {/* Product list for Restante en Cava */}
                  <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                    {filteredCavaRows.length === 0 ? (
                      <p className="py-8 text-center text-xs text-slate-400">
                        No hay productos que coincidan con "{cavaSearch}".
                      </p>
                    ) : (
                      filteredCavaRows.map((row) => {
                        const unitLabel = row.unit === 'Unid' ? 'UND' : row.unit.toUpperCase();
                        return (
                          <div
                            key={row.productId}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/80 px-3.5 py-2.5 dark:border-white/10 dark:bg-slate-800/70"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-bold text-slate-900">
                                {row.productName}{' '}
                                <span className="text-[11px] font-semibold text-slate-400">
                                  ({unitLabel})
                                </span>
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                <span>
                                  Recibido R:{' '}
                                  <strong className="text-emerald-700">
                                    {formatQuantity(row.kilosR)}
                                  </strong>
                                </span>
                                {isTimote && (
                                  <span>
                                    P:{' '}
                                    <strong className="text-indigo-700">
                                      {formatQuantity(row.kilosP)}
                                    </strong>
                                  </span>
                                )}
                                <span>
                                  Merma:{' '}
                                  <strong className="text-purple-600">
                                    {formatQuantity(row.merma)}
                                  </strong>
                                </span>
                                <span>
                                  Costo:{' '}
                                  <strong className="text-amber-700">
                                    {row.cost !== undefined ? formatCost(row.cost) : 'Sin costo'}
                                  </strong>
                                </span>
                                <span>
                                  Util:{' '}
                                  <strong className="text-emerald-700">
                                    {row.utilityPercent !== undefined
                                      ? `${row.utilityPercent}%`
                                      : 'Sin util.'}
                                  </strong>
                                </span>
                              </div>
                            </div>

                            <div className="w-28 shrink-0">
                              <label className="mb-0.5 block text-[10px] font-bold uppercase text-slate-500">
                                Rest. Cava
                              </label>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0"
                                placeholder="0"
                                value={cavaInputs[row.productId] ?? ''}
                                onChange={(e) =>
                                  handleCavaInputChange(row.productId, e.target.value)
                                }
                                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-right text-sm font-extrabold text-slate-900 outline-none focus:border-emerald-600 focus:bg-white"
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Modal Footer */}
                  <div className="mt-4 border-t border-slate-200/80 pt-3">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span>
                        Si dejas un producto vacío, se exportará con <strong>0</strong> en Restante
                        en Cava.
                      </span>
                      <div className="flex items-center gap-3 font-bold">
                        <span className="text-amber-700">
                          Total Costo: {formatCost(summaryTotals.totalCosto)}
                        </span>
                        <span className="text-emerald-700">
                          Total $ Cava: {formatCost(summaryTotals.totalCavaUsd)}
                        </span>
                      </div>
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setCavaModalOpen(false)}
                        className="rounded-xl px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmStep(true)}
                        className={`flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold text-white shadow-sm transition ${
                          isTimote
                            ? 'bg-indigo-700 hover:bg-indigo-800'
                            : 'bg-emerald-700 hover:bg-emerald-800'
                        }`}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Procesar y Generar Excel
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                /* Confirmation Step */
                <div className="space-y-4">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 text-xs text-slate-700 dark:border-white/10 dark:bg-slate-800/70">
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">Proveedor</p>
                        <p className="text-sm font-extrabold text-slate-900">
                          {supplier.toUpperCase()}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">Productos</p>
                        <p className="text-sm font-extrabold text-slate-900">{rows.length}</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">
                          Con Rest. Cava
                        </p>
                        <p className="text-sm font-extrabold text-emerald-700">
                          {summaryTotals.withCava} ({summaryTotals.zeroCava} en 0)
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">Con Costo</p>
                        <p className="text-sm font-extrabold text-amber-700">
                          {summaryTotals.withCost} / {rows.length}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">
                          Con Utilidad %
                        </p>
                        <p className="text-sm font-extrabold text-emerald-700">
                          {summaryTotals.withUtil} / {rows.length}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">
                          Total $ Cava
                        </p>
                        <p className="text-sm font-extrabold text-slate-900">
                          {formatCost(summaryTotals.totalCavaUsd)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {(summaryTotals.withCost < rows.length ||
                    summaryTotals.withUtil < rows.length) && (
                    <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <p>
                        Algunos productos no tienen costo o utilidad % registrados en su ficha. En
                        el Excel quedarán en blanco para que puedas llenarlos si lo necesitas.
                      </p>
                    </div>
                  )}

                  <p className="text-sm font-semibold text-slate-800">
                    ¿Estás seguro de que quieres procesar estos datos y generar el archivo Excel?
                  </p>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => setConfirmStep(false)}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      Volver a revisar
                    </button>
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={handleConfirmExport}
                      className={`flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold text-white shadow-sm transition disabled:opacity-60 ${
                        isTimote
                          ? 'bg-indigo-700 hover:bg-indigo-800'
                          : 'bg-emerald-700 hover:bg-emerald-800'
                      }`}
                    >
                      <Download className="h-4 w-4" />
                      {exporting ? 'Generando Excel...' : 'Sí, procesar y generar'}
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
