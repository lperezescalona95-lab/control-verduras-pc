import React, { useMemo, useState } from 'react';
import { Check, FolderSync, History, Percent, Plus, Search, Trash2, X } from 'lucide-react';
import type { CostRecord, Product, ProductCategory, UnitType } from '../types';
import { PRODUCT_CATEGORIES, UNIT_OPTIONS } from '../data/venezuelaProducts';
import { formatCost, generateId, getLatestCost, normalizeText } from '../utils/storage';

interface CatalogViewProps {
  products: Product[];
  costHistory: CostRecord[];
  onAddProduct: (product: Product) => void;
  onUpdateProduct: (
    id: string,
    patch: { utilityPercent?: number | null }
  ) => void;
  onDeleteProduct: (id: string) => void;
  onOpenCostHistory: (product: Product) => void;
  onOpenA2Sync?: () => void;
  canUpdateData?: boolean;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

export const CatalogView: React.FC<CatalogViewProps> = ({
  products,
  costHistory,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onOpenCostHistory,
  onOpenA2Sync,
  canUpdateData = false,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<ProductCategory>('Hortalizas');
  const [newUnit, setNewUnit] = useState<UnitType>('Kg');
  const [newUtilityStr, setNewUtilityStr] = useState('');

  const [editingUtilityId, setEditingUtilityId] = useState<string | null>(null);
  const [editingUtilityStr, setEditingUtilityStr] = useState('');

  const filtered = useMemo(() => {
    const q = normalizeText(search);
    return products
      .filter((p) => !q || normalizeText(p.name).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [products, search]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    const exists = products.some((p) => normalizeText(p.name) === normalizeText(clean));
    if (exists) {
      onNotify(`"${clean}" ya existe en tu lista.`, 'error');
      return;
    }

    let utilityPercent: number | undefined;
    if (newUtilityStr.trim() !== '') {
      const parsed = parseFloat(newUtilityStr.replace(',', '.'));
      if (Number.isNaN(parsed) || parsed < 0) {
        onNotify('La utilidad % debe ser un número mayor o igual a 0.', 'error');
        return;
      }
      utilityPercent = Number(parsed.toFixed(2));
    }

    onAddProduct({
      id: generateId(),
      name: clean,
      category: newCategory,
      defaultUnit: newUnit,
      ...(utilityPercent !== undefined ? { utilityPercent } : {}),
    });
    setNewName('');
    setNewUtilityStr('');
    setShowAddForm(false);
    onNotify(`"${clean}" agregado al catálogo.`, 'success');
  };

  const openUtilityEditor = (product: Product) => {
    setEditingUtilityId(product.id);
    setEditingUtilityStr(
      product.utilityPercent !== undefined ? String(product.utilityPercent) : ''
    );
  };

  const saveUtilityEditor = (product: Product) => {
    const trimmed = editingUtilityStr.trim();
    if (trimmed === '') {
      onUpdateProduct(product.id, { utilityPercent: null });
      setEditingUtilityId(null);
      onNotify(`Utilidad de "${product.name}" limpiada.`);
      return;
    }
    const parsed = parseFloat(trimmed.replace(',', '.'));
    if (Number.isNaN(parsed) || parsed < 0) {
      onNotify('Ingresa un porcentaje de utilidad válido (ej. 30).', 'error');
      return;
    }
    const cleanVal = Number(parsed.toFixed(2));
    onUpdateProduct(product.id, { utilityPercent: cleanVal });
    setEditingUtilityId(null);
    onNotify(`Utilidad de "${product.name}": ${cleanVal}%`);
  };

  return (
    <div className="space-y-4 pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Lista de Verduras y Costos</h2>
          <p className="text-xs text-slate-500">{products.length} productos disponibles</p>
        </div>
        <div className="flex items-center gap-2">
          {onOpenA2Sync && canUpdateData && (
            <button
              type="button"
              onClick={onOpenA2Sync}
              className="flex items-center gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 shadow-xs transition hover:bg-emerald-100"
            >
              <FolderSync className="h-4 w-4" />
              Actualizar data
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="flex items-center gap-1.5 rounded-2xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Nueva
          </button>
        </div>
      </div>

      {/* Add new product form */}
      {showAddForm && (
        <form
          onSubmit={handleCreate}
          className="glass-card space-y-3 rounded-2xl border-emerald-200 p-4"
        >
          <h3 className="text-sm font-bold text-slate-800">Agregar nueva verdura o fruta</h3>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Nombre</label>
            <input
              type="text"
              placeholder="Ej. Tomate margariteño, Fresa extra..."
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-emerald-600 focus:bg-white"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Categoría</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as ProductCategory)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-800 outline-none"
              >
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Unidad por defecto
              </label>
              <select
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value as UnitType)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-800 outline-none"
              >
                {UNIT_OPTIONS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Utilidad % (opcional)
              </label>
              <div className="relative">
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder="Ej. 30"
                  value={newUtilityStr}
                  onChange={(e) => setNewUtilityStr(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-3 pr-8 text-xs font-semibold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white"
                />
                <Percent className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
            >
              Guardar producto
            </button>
          </div>
        </form>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filtrar catálogo..."
          className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-10 pr-4 text-sm outline-none focus:border-emerald-600"
        />
      </div>

      {/* Product list */}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map((p) => {
          const latestCost = getLatestCost(costHistory, p.id);
          const isEditingUtil = editingUtilityId === p.id;
          const computedSalePrice =
            p.salePrice !== undefined
              ? p.salePrice
              : latestCost && p.utilityPercent !== undefined
                ? Number((latestCost.cost * (1 + p.utilityPercent / 100)).toFixed(2))
                : undefined;
          return (
            <div
              key={p.id}
              className="glass-card flex flex-col gap-2 rounded-2xl px-3.5 py-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-bold text-slate-800">{p.name}</p>
                    {p.a2Code && (
                      <span
                        title={`Vinculado al catálogo general (${p.a2Code})`}
                        className="shrink-0 rounded bg-sky-100 px-1 py-0.5 text-[9px] font-extrabold text-sky-800"
                      >
                        Sync
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">
                      {p.category} · {p.defaultUnit}
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        latestCost
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-slate-100 text-slate-400'
                      }`}
                    >
                      {latestCost ? `Costo: ${formatCost(latestCost.cost)}` : 'Sin costo'}
                    </span>
                    <button
                      type="button"
                      onClick={() => openUtilityEditor(p)}
                      title="Editar porcentaje de utilidad"
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold transition ${
                        p.utilityPercent !== undefined
                          ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          : 'bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-600'
                      }`}
                    >
                      {p.utilityPercent !== undefined ? `Util: ${p.utilityPercent}%` : 'Sin util.'}
                    </button>
                    {computedSalePrice !== undefined && computedSalePrice > 0 && (
                      <span className="rounded-md bg-purple-50 px-1.5 py-0.5 text-[10px] font-bold text-purple-700">
                        Venta: {formatCost(computedSalePrice)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      isEditingUtil ? setEditingUtilityId(null) : openUtilityEditor(p)
                    }
                    title="Configurar utilidad %"
                    className={`flex items-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] font-bold transition ${
                      isEditingUtil
                        ? 'border-emerald-500 bg-emerald-100 text-emerald-900'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    <Percent className="h-3 w-3" />
                    Util.
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenCostHistory(p)}
                    className="flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 transition hover:bg-amber-100"
                  >
                    <History className="h-3.5 w-3.5" />
                    Costos
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`¿Eliminar "${p.name}" de la lista?`)) {
                        onDeleteProduct(p.id);
                      }
                    }}
                    className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    aria-label={`Eliminar ${p.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {isEditingUtil && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-2">
                  <span className="text-[11px] font-bold text-emerald-900">Utilidad %:</span>
                  <div className="relative flex-1">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      autoFocus
                      placeholder="Ej. 30 (vacío limpia)"
                      value={editingUtilityStr}
                      onChange={(e) => setEditingUtilityStr(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          saveUtilityEditor(p);
                        } else if (e.key === 'Escape') {
                          setEditingUtilityId(null);
                        }
                      }}
                      className="w-full rounded-lg border border-emerald-300 bg-white py-1 pl-2.5 pr-6 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600"
                    />
                    <Percent className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                  </div>
                  <button
                    type="button"
                    onClick={() => saveUtilityEditor(p)}
                    className="flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Guardar
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingUtilityId(null)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
                    aria-label="Cancelar"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
