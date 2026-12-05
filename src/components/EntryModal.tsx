import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, Check, DollarSign, FileText, History, X } from 'lucide-react';
import type { CostRecord, Movement, MovementType, Product, Supplier, UnitType } from '../types';
import { UNIT_OPTIONS } from '../data/venezuelaProducts';
import { formatCost, formatDateDisplay } from '../utils/storage';

interface EntryModalProps {
  isOpen: boolean;
  type: MovementType;
  supplier?: Supplier;
  product: Product | null;
  defaultDate: string;
  latestCost?: CostRecord;
  costCount: number;
  editingMovement?: Movement | null;
  onClose: () => void;
  onOpenCostHistory: (product: Product) => void;
  onSave: (payload: {
    id?: string;
    type: MovementType;
    supplier?: Supplier;
    product: Product;
    quantity: number;
    billedQuantity?: number;
    cost?: number;
    unit: UnitType;
    date: string;
    note: string;
  }) => void;
}

const QUICK_AMOUNTS = [0.5, 1, 2, 5, 10];

export const EntryModal: React.FC<EntryModalProps> = ({
  isOpen,
  type,
  supplier,
  product,
  defaultDate,
  latestCost,
  costCount,
  editingMovement,
  onClose,
  onOpenCostHistory,
  onSave,
}) => {
  const [quantityStr, setQuantityStr] = useState('');
  const [billedStr, setBilledStr] = useState('');
  const [costStr, setCostStr] = useState('');
  const [unit, setUnit] = useState<UnitType>('Kg');
  const [date, setDate] = useState(defaultDate);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const effectiveSupplier: Supplier | undefined =
    type === 'recepcion' ? editingMovement?.supplier ?? supplier ?? 'valencia' : undefined;
  const isMerma = type === 'merma';
  const isTimote = !isMerma && effectiveSupplier === 'timote';

  useEffect(() => {
    if (!isOpen || !product) return;
    if (editingMovement) {
      setQuantityStr(String(editingMovement.quantity));
      setBilledStr(
        editingMovement.billedQuantity !== undefined ? String(editingMovement.billedQuantity) : ''
      );
      setCostStr(editingMovement.cost !== undefined ? String(editingMovement.cost) : '');
      setUnit(editingMovement.unit);
      setDate(editingMovement.date);
      setNote(editingMovement.note ?? '');
    } else {
      setQuantityStr('');
      setBilledStr('');
      setCostStr('');
      setUnit(product.defaultUnit);
      setDate(defaultDate);
      setNote('');
    }
    setError('');
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 80);
    return () => clearTimeout(timer);
  }, [isOpen, product, defaultDate, editingMovement]);

  const effectiveProduct = product;
  const accentBg = isMerma
    ? 'bg-purple-600 hover:bg-purple-700'
    : isTimote
      ? 'bg-indigo-700 hover:bg-indigo-800'
      : 'bg-emerald-700 hover:bg-emerald-800';

  const accentLight = isMerma
    ? 'bg-purple-50 text-purple-700 border-purple-200'
    : isTimote
      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
      : 'bg-emerald-50 text-emerald-700 border-emerald-200';

  const accentRing = isMerma
    ? 'focus:border-purple-500 focus:ring-purple-200'
    : isTimote
      ? 'focus:border-indigo-600 focus:ring-indigo-200'
      : 'focus:border-emerald-600 focus:ring-emerald-200';

  const handleQuickAdd = (val: number) => {
    const current = parseFloat(quantityStr.replace(',', '.')) || 0;
    const next = Number((current + val).toFixed(2));
    setQuantityStr(String(next));
    setError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    const parsedQty = parseFloat(quantityStr.replace(',', '.'));
    if (Number.isNaN(parsedQty) || parsedQty <= 0) {
      setError(
        isMerma
          ? 'Ingresa una cantidad de merma válida mayor a 0.'
          : 'Ingresa una cantidad en "Físico recibido" mayor a 0.'
      );
      return;
    }

    let parsedBilled: number | undefined = undefined;
    if (isTimote) {
      const b = parseFloat(billedStr.replace(',', '.'));
      if (Number.isNaN(b) || b <= 0) {
        setError('Para Timote debes ingresar también los "Kilos en factura".');
        return;
      }
      parsedBilled = Number(b.toFixed(2));
    }

    let parsedCost: number | undefined = undefined;
    if (!isMerma && costStr.trim() !== '') {
      const c = parseFloat(costStr.replace(',', '.'));
      if (Number.isNaN(c) || c <= 0) {
        setError('El costo debe ser un número mayor a 0 (o déjalo vacío).');
        return;
      }
      parsedCost = Number(c.toFixed(2));
    }

    if (!date) {
      setError('Selecciona una fecha válida.');
      return;
    }

    onSave({
      id: editingMovement?.id,
      type,
      supplier: effectiveSupplier,
      product,
      quantity: Number(parsedQty.toFixed(2)),
      billedQuantity: parsedBilled,
      cost: parsedCost,
      unit,
      date,
      note: note.trim(),
    });
  };

  return (
    <AnimatePresence>
      {isOpen && effectiveProduct && (
        <motion.div
          key="entry-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={onClose}
        >
          <motion.div
            key="entry-modal-panel"
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="glass-card max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl p-5 shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
        {/* Header */}
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${accentLight}`}
            >
              {editingMovement
                ? isMerma
                  ? 'Editar Merma'
                  : `Editar Recepción · ${isTimote ? 'Timote' : 'Valencia'}`
                : isMerma
                  ? 'Cargar Merma'
                  : `Recepción · ${isTimote ? 'Timote' : 'Valencia'}`}
            </span>
            <h2 className="mt-1.5 text-xl font-bold text-slate-900">{effectiveProduct.name}</h2>
            <p className="text-xs text-slate-500">{effectiveProduct.category}</p>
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

        {/* Previous cost strip (Reception only) */}
        {!isMerma && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/75 px-3.5 py-2.5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                Costo anterior
              </p>
              {latestCost ? (
                <p className="text-sm font-extrabold text-slate-900">
                  {formatCost(latestCost.cost)}{' '}
                  <span className="text-[11px] font-medium text-slate-500">
                    ({formatDateDisplay(latestCost.date)}
                    {latestCost.supplier ? ` · ${latestCost.supplier.toUpperCase()}` : ''})
                  </span>
                </p>
              ) : (
                <p className="text-xs font-semibold text-amber-900/70">Sin costo registrado</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onOpenCostHistory(effectiveProduct)}
              className="flex shrink-0 items-center gap-1 rounded-xl border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100"
            >
              <History className="h-3.5 w-3.5" />
              Historial ({costCount})
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Quantities */}
          {isTimote ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-slate-600">
                  Físico recibido ({unit})
                </label>
                <input
                  ref={inputRef}
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder="0.00"
                  value={quantityStr}
                  onChange={(e) => {
                    setQuantityStr(e.target.value);
                    setError('');
                  }}
                  className={`w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-3.5 py-3 text-2xl font-bold text-slate-900 outline-none transition focus:bg-white focus:ring-4 ${accentRing}`}
                />
                <p className="mt-1 text-[10px] text-slate-400">Columna KILOS R</p>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-slate-600">
                  Kilos en factura ({unit})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder="0.00"
                  value={billedStr}
                  onChange={(e) => {
                    setBilledStr(e.target.value);
                    setError('');
                  }}
                  className={`w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-3.5 py-3 text-2xl font-bold text-slate-900 outline-none transition focus:bg-white focus:ring-4 ${accentRing}`}
                />
                <p className="mt-1 text-[10px] text-slate-400">Columna KILOS P</p>
              </div>
            </div>
          ) : (
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                {isMerma ? 'Cantidad de Merma' : 'Físico recibido (KILOS R)'}
              </label>
              <div className="relative">
                <input
                  ref={inputRef}
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder="0.00"
                  value={quantityStr}
                  onChange={(e) => {
                    setQuantityStr(e.target.value);
                    setError('');
                  }}
                  className={`w-full rounded-2xl border-2 border-slate-200 bg-slate-50 px-4 py-3.5 pr-20 text-3xl font-bold text-slate-900 outline-none transition focus:bg-white focus:ring-4 ${accentRing}`}
                />
                <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 rounded-lg bg-slate-200/80 px-2.5 py-1 text-sm font-bold text-slate-700">
                  {unit}
                </span>
              </div>

              {/* Quick increment buttons */}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUICK_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => handleQuickAdd(amt)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 active:scale-95"
                  >
                    +{amt}
                  </button>
                ))}
                {quantityStr && (
                  <button
                    type="button"
                    onClick={() => setQuantityStr('')}
                    className="ml-auto rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:text-slate-600"
                  >
                    Limpiar
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Optional Cost input during Reception */}
          {!isMerma && (
            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <DollarSign className="h-3.5 w-3.5 text-amber-600" />
                Nuevo costo ($) <span className="font-normal lowercase text-slate-400">(opcional)</span>
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
                  $
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={latestCost ? `Anterior: ${latestCost.cost.toFixed(2)}` : 'Ej. 1.50'}
                  value={costStr}
                  onChange={(e) => {
                    setCostStr(e.target.value);
                    setError('');
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-8 pr-3 text-sm font-bold text-slate-900 outline-none focus:border-amber-500 focus:bg-white"
                />
              </div>
            </div>
          )}

          {/* Unit selector */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Unidad
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {UNIT_OPTIONS.map((u) => {
                const selected = u === unit;
                return (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setUnit(u)}
                    className={`rounded-xl border py-2 text-xs font-semibold transition active:scale-95 ${
                      selected
                        ? isMerma
                          ? 'border-purple-600 bg-purple-600 text-white shadow-sm'
                          : isTimote
                            ? 'border-indigo-700 bg-indigo-700 text-white shadow-sm'
                            : 'border-emerald-700 bg-emerald-700 text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {u}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date and Note */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <Calendar className="h-3.5 w-3.5" /> Fecha
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-slate-400 focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <FileText className="h-3.5 w-3.5" /> Nota (opcional)
              </label>
              <input
                type="text"
                placeholder={isMerma ? 'Ej. Golpeado, maduro...' : 'Ej. Lote, observación...'}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-slate-400 focus:bg-white"
              />
            </div>
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-bold text-white shadow-md transition active:scale-[0.99] ${accentBg}`}
          >
            <Check className="h-5 w-5" />
            {editingMovement
              ? 'Actualizar Registro'
              : isMerma
                ? 'Guardar Merma'
                : `Guardar Recepción (${isTimote ? 'Timote' : 'Valencia'})`}
          </button>
        </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
