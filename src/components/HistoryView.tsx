import React, { useMemo, useState } from 'react';
import { CalendarRange, FileDown, Pencil, Search, Trash2 } from 'lucide-react';
import type { Movement } from '../types';
import {
  formatCost,
  formatDateDisplay,
  formatQuantity,
  getDaysAgoISO,
  getFirstDayOfMonthISO,
  getTodayISO,
  normalizeText,
} from '../utils/storage';
import { exportHistoryToPdf, type HistoryFilter } from '../utils/pdfExport';

interface HistoryViewProps {
  movements: Movement[];
  onEditMovement: (m: Movement) => void;
  onDeleteMovement: (id: string) => void;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  movements,
  onEditMovement,
  onDeleteMovement,
  onNotify,
}) => {
  const today = getTodayISO();
  const [filterType, setFilterType] = useState<HistoryFilter>('todos');
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState(getDaysAgoISO(6));
  const [endDate, setEndDate] = useState(today);
  const [exportingPdf, setExportingPdf] = useState(false);

  const filteredMovements = useMemo(() => {
    const q = normalizeText(search);
    return movements
      .filter((m) => {
        if (m.date < startDate || m.date > endDate) return false;

        const matchesType =
          filterType === 'todos' ||
          (filterType === 'recepcion' && m.type === 'recepcion') ||
          (filterType === 'timote' && m.type === 'recepcion' && m.supplier === 'timote') ||
          (filterType === 'valencia' && m.type === 'recepcion' && m.supplier === 'valencia') ||
          (filterType === 'merma' && m.type === 'merma');

        const matchesQ =
          !q ||
          normalizeText(m.productName).includes(q) ||
          normalizeText(m.note ?? '').includes(q) ||
          normalizeText(m.supplier ?? '').includes(q) ||
          normalizeText(m.createdBy ?? '').includes(q);

        return matchesType && matchesQ;
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [movements, filterType, search, startDate, endDate]);

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, Movement[]>();
    for (const m of filteredMovements) {
      const list = groups.get(m.date) ?? [];
      list.push(m);
      groups.set(m.date, list);
    }
    return Array.from(groups.entries());
  }, [filteredMovements]);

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

  const handleExportPdf = async () => {
    if (startDate > endDate) {
      onNotify('La fecha "Desde" no puede ser mayor que "Hasta".', 'error');
      return;
    }
    if (filteredMovements.length === 0) {
      onNotify('No hay registros en este rango para generar el PDF.', 'error');
      return;
    }

    try {
      setExportingPdf(true);
      const res = await exportHistoryToPdf(filteredMovements, startDate, endDate, filterType);
      onNotify(
        res.mode === 'native'
          ? `PDF listo para compartir (${res.count} registros).`
          : `PDF descargado: ${res.fileName}`,
        'success'
      );
    } catch (err) {
      console.error(err);
      onNotify('No se pudo generar el archivo PDF.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-4 pb-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Historial de Cargas y Mermas</h2>
        <p className="text-xs text-slate-500">
          Consulta cada carga individual y genera un PDF de respaldo
        </p>
      </div>

      {/* Date range + PDF button card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
          <CalendarRange className="h-4 w-4 text-emerald-700" />
          Rango de fechas
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Desde</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Hasta</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white"
            />
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {[
            { id: 'hoy', label: 'Hoy' },
            { id: '7dias', label: '7 días' },
            { id: 'mes', label: 'Este mes' },
            { id: 'todo', label: 'Todo' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id as 'hoy' | '7dias' | 'mes' | 'todo')}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-800"
            >
              {p.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={exportingPdf || filteredMovements.length === 0}
          onClick={handleExportPdf}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 py-3 text-xs font-bold text-white shadow-sm transition hover:bg-slate-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          <FileDown className="h-4 w-4" />
          {exportingPdf
            ? 'Generando PDF...'
            : `Generar PDF del Historial (${filteredMovements.length} registros)`}
        </button>
      </div>

      {/* Type filter pills */}
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        {(
          [
            { id: 'todos', label: 'Todos' },
            { id: 'recepcion', label: 'Recepción' },
            { id: 'timote', label: 'Timote' },
            { id: 'valencia', label: 'Valencia' },
            { id: 'merma', label: 'Merma' },
          ] as const
        ).map((f) => {
          const active = filterType === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterType(f.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                active
                  ? f.id === 'merma'
                    ? 'bg-rose-600 text-white'
                    : f.id === 'timote'
                      ? 'bg-indigo-700 text-white'
                      : 'bg-emerald-700 text-white'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por verdura, proveedor o nota..."
          className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-10 pr-4 text-sm outline-none focus:border-emerald-600"
        />
      </div>

      {groupedByDate.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-slate-600">Sin movimientos</p>
          <p className="mt-1 text-xs text-slate-400">
            No se encontraron registros con los filtros y fechas actuales.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByDate.map(([date, items]) => (
            <div key={date} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  {formatDateDisplay(date)}
                </h3>
                <span className="text-[11px] text-slate-400">{items.length} registros</span>
              </div>

              <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                {items.map((m) => {
                  const isMerma = m.type === 'merma';
                  const isTimote = m.supplier === 'timote';
                  return (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                              isMerma
                                ? 'bg-rose-500'
                                : isTimote
                                  ? 'bg-indigo-600'
                                  : 'bg-emerald-600'
                            }`}
                          />
                          <p className="truncate text-sm font-bold text-slate-900">
                            {m.productName}
                          </p>
                          {!isMerma && m.supplier && (
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${
                                isTimote
                                  ? 'bg-indigo-100 text-indigo-700'
                                  : 'bg-emerald-100 text-emerald-700'
                              }`}
                            >
                              {m.supplier}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          {isMerma ? 'Merma' : 'Recepción'}
                          {m.createdBy ? ` · Por: ${m.createdBy}` : ''}
                          {m.cost !== undefined ? ` · Costo: ${formatCost(m.cost)}` : ''}
                          {m.note ? ` · ${m.note}` : ''}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <span
                          className={`rounded-xl px-2 py-1 text-[11px] font-bold ${
                            isMerma
                              ? 'bg-rose-50 text-rose-700'
                              : isTimote
                                ? 'bg-indigo-50 text-indigo-700'
                                : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {isTimote && m.billedQuantity !== undefined
                            ? `R:${formatQuantity(m.quantity)} P:${formatQuantity(m.billedQuantity)}`
                            : `${isMerma ? '-' : '+'}${formatQuantity(m.quantity)} ${m.unit}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => onEditMovement(m)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          aria-label="Editar"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteMovement(m.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          aria-label="Eliminar"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
