import React, { useMemo, useState } from 'react';
import { CalendarRange, Download, FileSpreadsheet, Info, Truck } from 'lucide-react';
import type { Movement, Supplier } from '../types';
import {
  buildSupplierInventoryRows,
  exportSupplierInventoryToExcel,
} from '../utils/excelExport';
import {
  formatDateDisplay,
  formatQuantity,
  getDaysAgoISO,
  getFirstDayOfMonthISO,
  getTodayISO,
} from '../utils/storage';

interface ExportViewProps {
  movements: Movement[];
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

export const ExportView: React.FC<ExportViewProps> = ({ movements, onNotify }) => {
  const today = getTodayISO();
  const [supplier, setSupplier] = useState<Supplier>('valencia');
  const [startDate, setStartDate] = useState(getDaysAgoISO(6));
  const [endDate, setEndDate] = useState(today);
  const [exporting, setExporting] = useState(false);

  const isTimote = supplier === 'timote';

  const rows = useMemo(
    () => buildSupplierInventoryRows(movements, supplier, startDate, endDate),
    [movements, supplier, startDate, endDate]
  );

  const totalKilosR = useMemo(() => rows.reduce((s, r) => s + r.kilosR, 0), [rows]);
  const totalKilosP = useMemo(() => rows.reduce((s, r) => s + r.kilosP, 0), [rows]);
  const totalMerma = useMemo(() => rows.reduce((s, r) => s + r.merma, 0), [rows]);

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
  };

  const handleExport = async () => {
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

    try {
      setExporting(true);
      const res = await exportSupplierInventoryToExcel(movements, supplier, startDate, endDate);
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
  };

  return (
    <div className="space-y-4 pb-4">
      {/* Header */}
      <div
        className={`rounded-3xl bg-gradient-to-r p-4 text-white shadow-md ${
          isTimote ? 'from-indigo-700 to-blue-700' : 'from-teal-700 to-emerald-700'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15">
            <FileSpreadsheet className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold">Generar Inventario Excel</h2>
            <p className="text-xs text-white/85">
              Elige el libro (Timote o Valencia) y el rango de fechas
            </p>
          </div>
        </div>
      </div>

      {/* Step 1: Supplier */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
          <Truck className="h-4 w-4 text-slate-600" />
          1. ¿De quién es este inventario?
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setSupplier('valencia')}
            className={`rounded-2xl border-2 px-3 py-3 text-left transition active:scale-[0.98] ${
              supplier === 'valencia'
                ? 'border-emerald-700 bg-emerald-50 text-emerald-900 shadow-xs'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <p className="text-sm font-extrabold">VALENCIA</p>
            <p className="text-[11px] opacity-80">Llena MERMA y KILOS R</p>
          </button>

          <button
            type="button"
            onClick={() => setSupplier('timote')}
            className={`rounded-2xl border-2 px-3 py-3 text-left transition active:scale-[0.98] ${
              supplier === 'timote'
                ? 'border-indigo-700 bg-indigo-50 text-indigo-900 shadow-xs'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <p className="text-sm font-extrabold">TIMOTE</p>
            <p className="text-[11px] opacity-80">Llena MERMA, KILOS P y R</p>
          </button>
        </div>
      </div>

      {/* Step 2: Date range */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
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
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Hasta</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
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
          onClick={handleExport}
          className={`mt-4 flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-bold text-white shadow-md transition active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-300 ${
            isTimote ? 'bg-indigo-700 hover:bg-indigo-800' : 'bg-emerald-700 hover:bg-emerald-800'
          }`}
        >
          <Download className="h-5 w-5" />
          {exporting
            ? 'Generando Excel...'
            : `Generar Excel ${supplier.toUpperCase()} (${rows.length} productos)`}
        </button>
      </div>

      {/* Summary stats */}
      <div className={`grid gap-2 ${isTimote ? 'grid-cols-3' : 'grid-cols-3'}`}>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center">
          <p className="text-[11px] font-medium text-slate-500">Recibidos</p>
          <p className="mt-0.5 text-lg font-extrabold text-slate-900">{rows.length}</p>
          <p className="text-[10px] text-slate-400">productos</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3 text-center">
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
        <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-3 text-center">
          <p className="text-[11px] font-medium text-rose-700">Total Merma</p>
          <p className="mt-0.5 text-lg font-extrabold text-rose-800">
            {formatQuantity(totalMerma)}
          </p>
          <p className="text-[10px] text-rose-500">general</p>
        </div>
      </div>

      {/* Live Preview Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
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
                  <th className="px-1.5 py-2 text-right text-rose-600">Merma</th>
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
                    <td className="px-1.5 py-2.5 text-right font-semibold text-rose-600">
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
      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
        <p>
          El Excel se genera con la misma estructura y <strong>fórmulas reales</strong> de tu
          plantilla (<strong>VENTA $</strong>, <strong>TOTAL KG</strong> usando KILOS R,{' '}
          <strong>T. VENTA $</strong> y fila de <strong>TOTAL COSTO / TOTAL $ CAVA / TOTAL VENTA $</strong>
          ). Solo se llenan <strong>MERMA</strong>, <strong>KILOS R</strong>
          {isTimote && (
            <>
              {' '}
              y <strong>KILOS P</strong>
            </>
          )}{' '}
          para los productos que llegaron. Al llenar manualmente Utilidad %, Costo, Rest. Cava y
          Venta KG, Excel calcula todo automático.
        </p>
      </div>
    </div>
  );
};
