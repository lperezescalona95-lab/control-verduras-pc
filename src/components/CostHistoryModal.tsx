import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, DollarSign, History, Plus, Trash2, X } from 'lucide-react';
import type { CostRecord, Product, Supplier } from '../types';
import { formatCost, formatDateDisplay, getTodayISO } from '../utils/storage';

interface CostHistoryModalProps {
  isOpen: boolean;
  product: Product | null;
  history: CostRecord[];
  onClose: () => void;
  onAddCost: (payload: {
    productId: string;
    cost: number;
    date: string;
    supplier?: Supplier;
  }) => void;
  onDeleteCost: (costId: string) => void;
}

export const CostHistoryModal: React.FC<CostHistoryModalProps> = ({
  isOpen,
  product,
  history,
  onClose,
  onAddCost,
  onDeleteCost,
}) => {
  const [costStr, setCostStr] = useState('');
  const [date, setDate] = useState(() => getTodayISO());
  const [supplier, setSupplier] = useState<'' | Supplier>('');
  const [error, setError] = useState('');

  const latest = history[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    const parsed = parseFloat(costStr.replace(',', '.'));
    if (Number.isNaN(parsed) || parsed <= 0) {
      setError('Ingresa un costo válido mayor a 0.');
      return;
    }
    onAddCost({
      productId: product.id,
      cost: Number(parsed.toFixed(2)),
      date,
      supplier: supplier || undefined,
    });
    setCostStr('');
    setError('');
  };

  return (
    <AnimatePresence>
      {isOpen && product && (
        <motion.div
          key="cost-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={onClose}
        >
          <motion.div
            key="cost-modal-panel"
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="glass-card flex max-h-[85dvh] w-full max-w-md flex-col rounded-t-3xl p-5 shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
        {/* Header */}
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
              <History className="h-3.5 w-3.5" />
              Historial de costos
            </span>
            <h2 className="mt-1.5 text-xl font-bold text-slate-900">{product.name}</h2>
            <p className="text-xs text-slate-500">
              {latest
                ? `Último costo: ${formatCost(latest.cost)} (${formatDateDisplay(latest.date)})`
                : 'Sin costo registrado todavía'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Add manual cost form */}
        <form
          onSubmit={handleSubmit}
          className="mb-4 rounded-2xl border border-slate-200 bg-slate-50 p-3.5"
        >
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
            Registrar nuevo costo ($)
          </p>
          <div className="grid grid-cols-2 gap-2">
            <div className="relative">
              <DollarSign className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                placeholder="0.00"
                value={costStr}
                onChange={(e) => {
                  setCostStr(e.target.value);
                  setError('');
                }}
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-sm font-bold text-slate-900 outline-none focus:border-amber-500"
              />
            </div>

            <div className="relative">
              <Calendar className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-2 text-xs font-semibold text-slate-800 outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="mt-2 flex items-center gap-2">
            <select
              value={supplier}
              onChange={(e) => setSupplier(e.target.value as '' | Supplier)}
              className="flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none"
            >
              <option value="">Proveedor (opcional)</option>
              <option value="timote">Timote</option>
              <option value="valencia">Valencia</option>
            </select>
            <button
              type="submit"
              className="flex items-center gap-1 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-amber-700"
            >
              <Plus className="h-4 w-4" />
              Guardar
            </button>
          </div>
          {error && <p className="mt-1.5 text-xs font-medium text-rose-600">{error}</p>}
        </form>

        {/* Cost history list */}
        <div className="flex-1 overflow-y-auto pr-0.5">
          {history.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 py-8 text-center">
              <p className="text-sm font-semibold text-slate-500">Sin costos registrados</p>
              <p className="mt-1 text-xs text-slate-400">
                Aquí aparecerán todos los costos que registres al recibir este producto.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {history.map((item, idx) => (
                <div
                  key={item.id}
                  className={`flex items-center justify-between rounded-2xl border px-3.5 py-2.5 ${
                    idx === 0
                      ? 'border-amber-200 bg-amber-50/70'
                      : 'border-slate-200/80 bg-white'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-base font-extrabold text-slate-900">
                        {formatCost(item.cost)}
                      </span>
                      {idx === 0 && (
                        <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          Actual
                        </span>
                      )}
                      {item.supplier && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            item.supplier === 'timote'
                              ? 'bg-indigo-100 text-indigo-700'
                              : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {item.supplier}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Fecha: {formatDateDisplay(item.date)}
                      {item.createdBy ? ` · Por: ${item.createdBy}` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteCost(item.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    aria-label="Eliminar costo"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
