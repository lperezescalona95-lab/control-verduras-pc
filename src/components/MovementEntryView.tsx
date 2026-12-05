import React, { useMemo, useState } from 'react';
import { Calendar, History, Plus, Search, Trash2, Truck, X } from 'lucide-react';
import type {
  CostRecord,
  Movement,
  MovementType,
  Product,
  ProductCategory,
  Supplier,
} from '../types';
import { PRODUCT_CATEGORIES } from '../data/venezuelaProducts';
import {
  formatCost,
  formatDateDisplay,
  formatQuantity,
  getLatestCost,
  normalizeText,
} from '../utils/storage';

interface MovementEntryViewProps {
  type: MovementType;
  supplier?: Supplier;
  onSupplierChange?: (supplier: Supplier) => void;
  products: Product[];
  movements: Movement[];
  costHistory: CostRecord[];
  selectedDate: string;
  onDateChange: (date: string) => void;
  onSelectProduct: (product: Product) => void;
  onOpenCostHistory: (product: Product) => void;
  onDeleteMovement: (id: string) => void;
  onEditMovement: (m: Movement) => void;
}

export const MovementEntryView: React.FC<MovementEntryViewProps> = ({
  type,
  supplier = 'valencia',
  onSupplierChange,
  products,
  movements,
  costHistory,
  selectedDate,
  onDateChange,
  onSelectProduct,
  onOpenCostHistory,
  onDeleteMovement,
  onEditMovement,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'Todas' | ProductCategory>('Todas');
  const [showLoadedForDate, setShowLoadedForDate] = useState(false);

  const isMerma = type === 'merma';
  const isTimote = !isMerma && supplier === 'timote';

  const dateMovements = useMemo(
    () =>
      movements
        .filter((m) => {
          if (m.type !== type || m.date !== selectedDate) return false;
          if (!isMerma && m.supplier !== supplier) return false;
          return true;
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [movements, type, selectedDate, isMerma, supplier]
  );

  // Totals by product for the selected date (+ supplier if reception)
  const totalsByProduct = useMemo(() => {
    const map = new Map<string, { totalR: number; totalP: number; unit: string }>();
    for (const m of dateMovements) {
      const prev = map.get(m.productId);
      if (prev && prev.unit === m.unit) {
        map.set(m.productId, {
          totalR: prev.totalR + m.quantity,
          totalP: prev.totalP + (m.billedQuantity ?? 0),
          unit: m.unit,
        });
      } else {
        map.set(m.productId, {
          totalR: m.quantity,
          totalP: m.billedQuantity ?? 0,
          unit: m.unit,
        });
      }
    }
    return map;
  }, [dateMovements]);

  const filteredProducts = useMemo(() => {
    const q = normalizeText(search);
    return products
      .filter((p) => {
        const matchesCat = selectedCategory === 'Todas' || p.category === selectedCategory;
        const matchesQuery = !q || normalizeText(p.name).includes(q);
        return matchesCat && matchesQuery;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [products, search, selectedCategory]);

  const headerGradient = isMerma
    ? 'from-rose-600 to-red-600'
    : isTimote
      ? 'from-indigo-700 to-blue-700'
      : 'from-emerald-700 to-teal-700';

  return (
    <div className="space-y-3.5 pb-4">
      {/* Supplier selector BEFORE loading (Reception only) */}
      {!isMerma && onSupplierChange && (
        <div className="rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs">
          <div className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <Truck className="h-3.5 w-3.5" />
            Elige el proveedor antes de cargar
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onSupplierChange('valencia')}
              className={`rounded-xl border-2 px-3 py-2.5 text-left transition active:scale-[0.98] ${
                supplier === 'valencia'
                  ? 'border-emerald-700 bg-emerald-50 text-emerald-900 shadow-xs'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <p className="text-sm font-extrabold">VALENCIA</p>
              <p className="text-[10px] opacity-80">Solo físico recibido</p>
            </button>

            <button
              type="button"
              onClick={() => onSupplierChange('timote')}
              className={`rounded-xl border-2 px-3 py-2.5 text-left transition active:scale-[0.98] ${
                supplier === 'timote'
                  ? 'border-indigo-700 bg-indigo-50 text-indigo-900 shadow-xs'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <p className="text-sm font-extrabold">TIMOTE</p>
              <p className="text-[10px] opacity-80">Recibido + factura</p>
            </button>
          </div>
        </div>
      )}

      {/* Header banner with Date selector */}
      <div className={`rounded-3xl bg-gradient-to-r p-4 text-white shadow-md ${headerGradient}`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">
              {isMerma
                ? 'Cargar Merma (General)'
                : `Recepción · ${isTimote ? 'Timote' : 'Valencia'}`}
            </h2>
            <p className="text-xs text-white/85">
              {isMerma
                ? 'Busca la verdura y coloca el monto perdido'
                : isTimote
                  ? 'Carga físico recibido (Kilos R) y factura (Kilos P)'
                  : 'Busca la verdura y coloca lo recibido (Kilos R)'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowLoadedForDate((v) => !v)}
            className="shrink-0 rounded-2xl bg-white/20 px-3 py-1.5 text-xs font-bold backdrop-blur-sm transition hover:bg-white/30"
          >
            {dateMovements.length} {dateMovements.length === 1 ? 'cargado' : 'cargados'}
          </button>
        </div>

        <div className="mt-3 flex items-center gap-2 rounded-2xl bg-white/15 px-3 py-2">
          <Calendar className="h-4 w-4 shrink-0 text-white/90" />
          <span className="text-xs font-semibold text-white/90">Fecha:</span>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => onDateChange(e.target.value)}
            className="ml-auto rounded-lg bg-white/90 px-2.5 py-1 text-xs font-bold text-slate-800 outline-none"
          />
        </div>
      </div>

      {/* Collapsible loaded items for selected date */}
      {showLoadedForDate && (
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Cargado el {formatDateDisplay(selectedDate)}
              {!isMerma ? ` (${isTimote ? 'Timote' : 'Valencia'})` : ''}
            </h3>
            <button
              type="button"
              onClick={() => setShowLoadedForDate(false)}
              className="text-xs font-semibold text-slate-400 hover:text-slate-600"
            >
              Ocultar
            </button>
          </div>
          {dateMovements.length === 0 ? (
            <p className="py-2 text-center text-xs text-slate-400">
              No hay registros para esta fecha todavía.
            </p>
          ) : (
            <div className="space-y-1.5">
              {dateMovements.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2"
                >
                  <button
                    type="button"
                    onClick={() => onEditMovement(m)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-sm font-semibold text-slate-800">
                      {m.productName}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {m.cost !== undefined ? `Costo: ${formatCost(m.cost)}` : ''}
                      {m.cost !== undefined && m.note ? ' · ' : ''}
                      {m.note ?? ''}
                    </p>
                  </button>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-right text-xs font-bold ${
                        isMerma
                          ? 'text-rose-700'
                          : isTimote
                            ? 'text-indigo-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {isTimote && m.billedQuantity !== undefined
                        ? `R: ${formatQuantity(m.quantity)} · P: ${formatQuantity(m.billedQuantity)}`
                        : `${formatQuantity(m.quantity)} ${m.unit}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteMovement(m.id)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600"
                      aria-label="Eliminar"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Search bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar verdura o fruta (ej. papa, tomate, manzana...)"
          className="w-full rounded-2xl border border-slate-200 bg-white py-3.5 pl-11 pr-10 text-sm font-medium text-slate-800 shadow-xs outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Limpiar búsqueda"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Category pills */}
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        {(['Todas', ...PRODUCT_CATEGORIES] as const).map((cat) => {
          const active = selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? isMerma
                    ? 'bg-rose-600 text-white shadow-xs'
                    : isTimote
                      ? 'bg-indigo-700 text-white shadow-xs'
                      : 'bg-emerald-700 text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Product list */}
      {filteredProducts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-slate-600">
            No se encontró &ldquo;{search}&rdquo;
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Puedes agregar nuevos productos en la pestaña Lista.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {filteredProducts.map((product) => {
            const loaded = totalsByProduct.get(product.id);
            const latestCost = !isMerma ? getLatestCost(costHistory, product.id) : undefined;
            return (
              <div
                key={product.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-3 shadow-2xs transition hover:border-slate-300 hover:shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => onSelectProduct(product)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-base font-bold text-slate-900">{product.name}</p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">
                      {product.category} · {product.defaultUnit}
                    </span>
                    {!isMerma && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                          latestCost
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        {latestCost ? `Costo: ${formatCost(latestCost.cost)}` : 'Sin costo'}
                      </span>
                    )}
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-1.5">
                  {loaded && (
                    <span
                      className={`rounded-xl px-2 py-1 text-[11px] font-bold ${
                        isMerma
                          ? 'bg-rose-50 text-rose-700'
                          : isTimote
                            ? 'bg-indigo-50 text-indigo-700'
                            : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {isTimote
                        ? `R:${formatQuantity(loaded.totalR)} P:${formatQuantity(loaded.totalP)}`
                        : `${formatQuantity(loaded.totalR)} ${loaded.unit}`}
                    </span>
                  )}

                  {!isMerma && (
                    <button
                      type="button"
                      onClick={() => onOpenCostHistory(product)}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700 transition hover:bg-amber-100"
                      title="Ver historial de costos"
                      aria-label={`Historial de costos de ${product.name}`}
                    >
                      <History className="h-4 w-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onSelectProduct(product)}
                    className={`flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-xs transition active:scale-95 ${
                      isMerma ? 'bg-rose-600' : isTimote ? 'bg-indigo-700' : 'bg-emerald-700'
                    }`}
                    aria-label={`Cargar ${product.name}`}
                  >
                    <Plus className="h-5 w-5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
