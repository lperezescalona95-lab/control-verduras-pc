import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  FileDown,
  FileSpreadsheet,
  FolderSync,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  A2CatalogMeta,
  A2Product,
  CostRecord,
  PriceComparisonItem,
  PriceComparisonList,
  Product,
} from '../types';
import { apiSearchA2Catalog } from '../utils/lanClient';
import { exportComparisonToExcel, exportComparisonToPdf } from '../utils/comparisonExport';
import {
  formatCost,
  generateId,
  getLatestCost,
  normalizeText,
} from '../utils/storage';

interface PriceComparisonViewProps {
  lanBaseUrl: string | null;
  a2Meta: A2CatalogMeta | null;
  a2CatalogVersion: number;
  products: Product[];
  costHistory: CostRecord[];
  comparisons: PriceComparisonList[];
  canUpdateData: boolean;
  onOpenA2Sync: () => void;
  onSaveComparison: (list: PriceComparisonList) => void;
  onUpdateComparison: (
    id: string,
    patch: Partial<Pick<PriceComparisonList, 'title' | 'ourMarketName' | 'competitorName' | 'items' | 'updatedAt'>>
  ) => void;
  onDeleteComparison: (id: string) => void;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

const PAGE_SIZE = 50;

function isRedRow(item: PriceComparisonItem): boolean {
  return item.competitorPrice > 0 && item.ourPrice > item.competitorPrice + 0.0001;
}

function createDefaultList(): PriceComparisonList {
  const now = new Date().toISOString();
  return {
    id: generateId(),
    title: 'VIVERES GENERAL',
    ourMarketName: 'AUTOMERCADO EUROPA',
    competitorName: 'PRECIO TODO MERCADO',
    items: [],
    createdAt: now,
    updatedAt: now,
  };
}

interface PendingProductSelection {
  name: string;
  ourPrice: number;
  ourPriceBase?: number;
  cost: number;
  taxRate?: number;
  isExempt?: boolean;
  categoryName?: string;
  a2Code?: string;
  productId?: string;
}

export const PriceComparisonView: React.FC<PriceComparisonViewProps> = ({
  lanBaseUrl,
  a2Meta,
  a2CatalogVersion,
  products,
  costHistory,
  comparisons,
  canUpdateData,
  onOpenA2Sync,
  onSaveComparison,
  onUpdateComparison,
  onDeleteComparison,
  onNotify,
}) => {
  const [activeListId, setActiveListId] = useState<string>(() => comparisons[0]?.id || '');

  useEffect(() => {
    if (comparisons.length === 0) {
      setActiveListId('');
      return;
    }
    if (!comparisons.some((c) => c.id === activeListId)) {
      setActiveListId(comparisons[0].id);
    }
  }, [comparisons, activeListId]);

  const activeList = useMemo(
    () => comparisons.find((c) => c.id === activeListId) || null,
    [comparisons, activeListId]
  );

  // Header fields draft state
  const [titleDraft, setTitleDraft] = useState('');
  const [ourMarketDraft, setOurMarketDraft] = useState('AUTOMERCADO EUROPA');
  const [competitorDraft, setCompetitorDraft] = useState('PRECIO TODO MERCADO');

  useEffect(() => {
    if (activeList) {
      setTitleDraft(activeList.title);
      setOurMarketDraft(activeList.ourMarketName);
      setCompetitorDraft(activeList.competitorName);
    }
  }, [activeList?.id, activeList?.title, activeList?.ourMarketName, activeList?.competitorName]);

  // Paginated search state (STRICT MAX 50 per page)
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [scope, setScope] = useState<'all' | 'general' | 'verduras'>('all');
  const [categoryCode, setCategoryCode] = useState('all');
  const [page, setPage] = useState(1);

  const [a2Results, setA2Results] = useState<A2Product[]>([]);
  const [totalResults, setTotalResults] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  // Quick-add keyboard workflow
  const [pendingSelection, setPendingSelection] = useState<PendingProductSelection | null>(null);
  const [competitorInput, setCompetitorInput] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const compInputRef = useRef<HTMLInputElement>(null);

  // Manual product form
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualOurPrice, setManualOurPrice] = useState('');
  const [manualCost, setManualCost] = useState('');
  const [manualCompPrice, setManualCompPrice] = useState('');

  // Comparison table filter
  const [tableFilter, setTableFilter] = useState<'all' | 'red' | 'ok'>('all');
  const [tableSearch, setTableSearch] = useState('');
  const [exporting, setExporting] = useState(false);

  // Debounce search text (180ms)
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(searchQuery);
      setPage(1);
    }, 180);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Fetch max 50 items from server on demand
  useEffect(() => {
    if (!lanBaseUrl || !a2Meta) {
      setA2Results([]);
      setTotalResults(0);
      setTotalPages(1);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    setSearchError('');

    apiSearchA2Catalog(
      lanBaseUrl,
      {
        q: debouncedQuery,
        category: categoryCode,
        scope,
        page,
        limit: PAGE_SIZE,
      },
      controller.signal
    )
      .then((res) => {
        setA2Results(res.items || []);
        setTotalResults(res.total || 0);
        setTotalPages(res.totalPages || 1);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setSearchError('No se pudo consultar el catálogo.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setSearching(false);
      });

    return () => controller.abort();
  }, [lanBaseUrl, a2Meta, a2CatalogVersion, debouncedQuery, categoryCode, scope, page]);

  // Fallback local verduras when a2 is not loaded yet
  const localVerduraCandidates = useMemo(() => {
    if (a2Meta) return [];
    const q = normalizeText(debouncedQuery);
    return products
      .filter((p) => !q || normalizeText(p.name).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
      .slice(0, PAGE_SIZE);
  }, [a2Meta, products, debouncedQuery]);

  const ensureActiveList = (): PriceComparisonList => {
    if (activeList) return activeList;
    const created = createDefaultList();
    onSaveComparison(created);
    setActiveListId(created.id);
    return created;
  };

  const commitMetaFields = () => {
    if (!activeList) return;
    const cleanTitle = titleDraft.trim() || 'COMPARACION';
    const cleanOur = ourMarketDraft.trim() || 'AUTOMERCADO EUROPA';
    const cleanComp = competitorDraft.trim() || 'PRECIO COMPETENCIA';
    if (
      cleanTitle === activeList.title &&
      cleanOur === activeList.ourMarketName &&
      cleanComp === activeList.competitorName
    ) {
      return;
    }
    onUpdateComparison(activeList.id, {
      title: cleanTitle,
      ourMarketName: cleanOur,
      competitorName: cleanComp,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCreateNewList = () => {
    const list = createDefaultList();
    const num = comparisons.length + 1;
    list.title = num === 1 ? 'VIVERES GENERAL' : `LISTA ${num}`;
    onSaveComparison(list);
    setActiveListId(list.id);
    onNotify('Nueva lista de comparación creada.');
  };

  const handleDuplicateList = () => {
    if (!activeList) return;
    const now = new Date().toISOString();
    const copy: PriceComparisonList = {
      ...activeList,
      id: generateId(),
      title: `${activeList.title} (COPIA)`,
      items: activeList.items.map((item) => ({ ...item, id: generateId() })),
      createdAt: now,
      updatedAt: now,
    };
    onSaveComparison(copy);
    setActiveListId(copy.id);
    onNotify('Lista duplicada.');
  };

  const handleDeleteList = () => {
    if (!activeList) return;
    if (!window.confirm(`¿Eliminar la lista "${activeList.title}"?`)) return;
    onDeleteComparison(activeList.id);
    onNotify('Lista eliminada.');
  };

  const selectA2Product = (item: A2Product) => {
    setPendingSelection({
      name: item.name,
      ourPrice: item.salePrice,
      ourPriceBase: item.salePriceBase,
      cost: item.cost,
      taxRate: item.taxRate,
      isExempt: item.isExempt,
      categoryName: item.categoryName,
      a2Code: item.code,
    });
    setCompetitorInput('');
    setTimeout(() => compInputRef.current?.focus(), 20);
  };

  const selectLocalVerdura = (p: Product) => {
    const latestCost = getLatestCost(costHistory, p.id);
    const cost = latestCost?.cost || 0;
    const computedSale =
      p.salePrice !== undefined
        ? p.salePrice
        : cost > 0 && p.utilityPercent !== undefined
          ? Number((cost * (1 + p.utilityPercent / 100)).toFixed(2))
          : 0;
    setPendingSelection({
      name: p.name,
      ourPrice: computedSale,
      cost,
      categoryName: p.category,
      a2Code: p.a2Code,
      productId: p.id,
    });
    setCompetitorInput('');
    setTimeout(() => compInputRef.current?.focus(), 20);
  };

  const handleAddPendingToList = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pendingSelection) return;

    const compVal = parseFloat(competitorInput.replace(',', '.'));
    if (competitorInput.trim() !== '' && (Number.isNaN(compVal) || compVal < 0)) {
      onNotify('Ingresa un precio del competidor válido.', 'error');
      return;
    }

    const target = ensureActiveList();
    const now = new Date().toISOString();
    const newItem: PriceComparisonItem = {
      id: generateId(),
      productId: pendingSelection.productId,
      a2Code: pendingSelection.a2Code,
      name: pendingSelection.name,
      categoryName: pendingSelection.categoryName,
      ourPrice: Number(pendingSelection.ourPrice.toFixed(2)),
      cost: Number(pendingSelection.cost.toFixed(2)),
      competitorPrice:
        competitorInput.trim() === '' ? 0 : Number(compVal.toFixed(2)),
      updatedAt: now,
    };

    const existingIdx = target.items.findIndex((x) =>
      newItem.a2Code
        ? x.a2Code === newItem.a2Code
        : normalizeText(x.name) === normalizeText(newItem.name)
    );

    const nextItems =
      existingIdx >= 0
        ? target.items.map((x, idx) =>
            idx === existingIdx
              ? {
                  ...x,
                  ourPrice: newItem.ourPrice,
                  cost: newItem.cost,
                  competitorPrice: newItem.competitorPrice,
                  updatedAt: now,
                }
              : x
          )
        : [newItem, ...target.items];

    onUpdateComparison(target.id, { items: nextItems, updatedAt: now });
    onNotify(
      existingIdx >= 0
        ? `Actualizado en lista: ${newItem.name}`
        : `Agregado a lista: ${newItem.name}`
    );
    setPendingSelection(null);
    setCompetitorInput('');
    setTimeout(() => searchInputRef.current?.focus(), 20);
  };

  const handleAddManualItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = manualName.trim();
    if (!cleanName) return;

    const ourVal = parseFloat(manualOurPrice.replace(',', '.')) || 0;
    const costVal = parseFloat(manualCost.replace(',', '.')) || 0;
    const compVal = parseFloat(manualCompPrice.replace(',', '.')) || 0;

    const target = ensureActiveList();
    const now = new Date().toISOString();
    const newItem: PriceComparisonItem = {
      id: generateId(),
      name: cleanName.toUpperCase(),
      ourPrice: Number(ourVal.toFixed(2)),
      cost: Number(costVal.toFixed(2)),
      competitorPrice: Number(compVal.toFixed(2)),
      updatedAt: now,
    };

    onUpdateComparison(target.id, {
      items: [newItem, ...target.items],
      updatedAt: now,
    });
    setManualName('');
    setManualOurPrice('');
    setManualCost('');
    setManualCompPrice('');
    setShowManualForm(false);
    onNotify(`Producto manual agregado: ${newItem.name}`);
  };

  const handleInlineCompetitorChange = (itemId: string, rawVal: string) => {
    if (!activeList) return;
    const parsed = rawVal.trim() === '' ? 0 : parseFloat(rawVal.replace(',', '.'));
    if (Number.isNaN(parsed) || parsed < 0) return;
    const now = new Date().toISOString();
    const nextItems = activeList.items.map((item) =>
      item.id === itemId
        ? { ...item, competitorPrice: Number(parsed.toFixed(2)), updatedAt: now }
        : item
    );
    onUpdateComparison(activeList.id, { items: nextItems, updatedAt: now });
  };

  const handleRemoveItem = (itemId: string) => {
    if (!activeList) return;
    const nextItems = activeList.items.filter((x) => x.id !== itemId);
    onUpdateComparison(activeList.id, {
      items: nextItems,
      updatedAt: new Date().toISOString(),
    });
  };

  const stats = useMemo(() => {
    const items = activeList?.items || [];
    let red = 0;
    let cheaper = 0;
    let equal = 0;
    for (const item of items) {
      if (!(item.competitorPrice > 0)) continue;
      if (item.ourPrice > item.competitorPrice + 0.0001) red += 1;
      else if (item.ourPrice < item.competitorPrice - 0.0001) cheaper += 1;
      else equal += 1;
    }
    return { total: items.length, red, cheaper, equal };
  }, [activeList?.items]);

  const filteredListItems = useMemo(() => {
    const items = activeList?.items || [];
    const q = normalizeText(tableSearch);
    return items.filter((item) => {
      if (tableFilter === 'red' && !isRedRow(item)) return false;
      if (tableFilter === 'ok' && isRedRow(item)) return false;
      if (q && !normalizeText(item.name).includes(q)) return false;
      return true;
    });
  }, [activeList?.items, tableFilter, tableSearch]);

  const handleExportPdf = async (onlyRed: boolean) => {
    if (!activeList || activeList.items.length === 0) {
      onNotify('Agrega al menos un producto antes de exportar el PDF.', 'error');
      return;
    }
    setExporting(true);
    try {
      const res = await exportComparisonToPdf(activeList, { onlyRed });
      onNotify(`PDF generado: ${res.fileName} (${res.count} filas)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error generando el PDF.';
      onNotify(msg, 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcel = async (onlyRed: boolean) => {
    if (!activeList || activeList.items.length === 0) {
      onNotify('Agrega al menos un producto antes de exportar el Excel.', 'error');
      return;
    }
    setExporting(true);
    try {
      const res = await exportComparisonToExcel(activeList, { onlyRed });
      onNotify(`Excel generado: ${res.fileName} (${res.count} filas)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error generando el Excel.';
      onNotify(msg, 'error');
    } finally {
      setExporting(false);
    }
  };

  const startIdx = totalResults === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(totalResults, page * PAGE_SIZE);

  return (
    <div className="space-y-4 pb-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
            Comparación de Precios
          </h2>
          <p className="text-xs text-slate-500">
            Búsqueda optimizada en servidor (máx. 50 productos por página) · listas sincronizadas por LAN
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {a2Meta && (
            <span className="flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-300">
              <Database className="h-3.5 w-3.5" />
              {a2Meta.totalCount.toLocaleString('es-VE')} productos · 50/pág
            </span>
          )}
          {canUpdateData && (
            <button
              type="button"
              onClick={onOpenA2Sync}
              className="flex items-center gap-1.5 rounded-2xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800"
            >
              <FolderSync className="h-4 w-4" />
              Actualizar data
            </button>
          )}
        </div>
      </div>

      {/* Saved Lists Manager */}
      <div className="glass-card space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeListId}
            onChange={(e) => setActiveListId(e.target.value)}
            className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
          >
            {comparisons.length === 0 ? (
              <option value="">(Sin listas guardadas — crea una nueva)</option>
            ) : (
              comparisons.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} · vs {c.competitorName} ({c.items.length})
                </option>
              ))
            )}
          </select>

          <button
            type="button"
            onClick={handleCreateNewList}
            className="flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:bg-emerald-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Nueva lista
          </button>
          <button
            type="button"
            disabled={!activeList}
            onClick={handleDuplicateList}
            className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
          >
            <Copy className="h-3.5 w-3.5" />
            Duplicar
          </button>
          <button
            type="button"
            disabled={!activeList}
            onClick={handleDeleteList}
            className="flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Eliminar
          </button>
        </div>

        {activeList && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Nuestro Mercado
              </label>
              <input
                type="text"
                value={ourMarketDraft}
                onChange={(e) => setOurMarketDraft(e.target.value)}
                onBlur={commitMetaFields}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Título / Departamento
              </label>
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitMetaFields}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Nombre Competidor
              </label>
              <input
                type="text"
                value={competitorDraft}
                onChange={(e) => setCompetitorDraft(e.target.value)}
                onBlur={commitMetaFields}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>
        )}
      </div>

      {/* Paginated Catalog Search (MAX 50/page) */}
      <div className="glass-card space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Agregar producto desde catálogo (50 por página)
          </h3>
          <button
            type="button"
            onClick={() => setShowManualForm((v) => !v)}
            className="flex items-center gap-1 rounded-xl border border-purple-200 bg-purple-50 px-3 py-1.5 text-[11px] font-bold text-purple-800 hover:bg-purple-100"
          >
            <Plus className="h-3.5 w-3.5" />
            Producto manual
          </button>
        </div>

        {/* Manual Product Form */}
        {showManualForm && (
          <form
            onSubmit={handleAddManualItem}
            className="grid grid-cols-1 gap-2 rounded-2xl border border-purple-200 bg-purple-50/50 p-3 sm:grid-cols-5"
          >
            <input
              type="text"
              required
              placeholder="Nombre del producto"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-purple-600 sm:col-span-2"
            />
            <input
              type="number"
              step="any"
              min="0"
              placeholder="Nuestro $"
              value={manualOurPrice}
              onChange={(e) => setManualOurPrice(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-purple-600"
            />
            <input
              type="number"
              step="any"
              min="0"
              placeholder="Costo $"
              value={manualCost}
              onChange={(e) => setManualCost(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-purple-600"
            />
            <div className="flex gap-1.5">
              <input
                type="number"
                step="any"
                min="0"
                placeholder="Competidor $"
                value={manualCompPrice}
                onChange={(e) => setManualCompPrice(e.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-purple-600"
              />
              <button
                type="submit"
                className="rounded-xl bg-purple-700 px-3 py-2 text-xs font-bold text-white hover:bg-purple-800"
              >
                OK
              </button>
            </div>
          </form>
        )}

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (a2Meta && a2Results.length > 0) {
                    selectA2Product(a2Results[0]);
                  } else if (!a2Meta && localVerduraCandidates.length > 0) {
                    selectLocalVerdura(localVerduraCandidates[0]);
                  }
                }
              }}
              placeholder="Buscar por nombre, código o marca... (Enter elige el 1º)"
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-8 text-xs font-medium outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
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

          {a2Meta && (
            <>
              <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-bold dark:border-white/10 dark:bg-slate-800">
                {(
                  [
                    ['all', 'Todos'],
                    ['general', 'Víveres / Gral'],
                    ['verduras', 'Verduras'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setScope(key);
                      setPage(1);
                    }}
                    className={`rounded-lg px-2.5 py-1.5 transition ${
                      scope === key
                        ? 'bg-white text-emerald-800 shadow-2xs dark:bg-emerald-700 dark:text-white'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <select
                value={categoryCode}
                onChange={(e) => {
                  setCategoryCode(e.target.value);
                  setPage(1);
                }}
                className="max-w-[200px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">Todas las categorías</option>
                {a2Meta.categories.map((cat) => (
                  <option key={cat.code} value={cat.code}>
                    {cat.name} ({cat.count})
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        {/* Quick Keyboard Entry Bar */}
        {pendingSelection && (
          <form
            onSubmit={handleAddPendingToList}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-emerald-500 bg-emerald-50/90 px-4 py-3 dark:bg-emerald-950/50"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-extrabold text-emerald-950 dark:text-emerald-100">
                {pendingSelection.name}
              </p>
              <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                Nuestro Precio: <strong>{formatCost(pendingSelection.ourPrice)}</strong> · Costo s/IVA:{' '}
                <strong>{pendingSelection.cost > 0 ? formatCost(pendingSelection.cost) : '—'}</strong>
                {pendingSelection.isExempt === false && (pendingSelection.taxRate || 0) > 0
                  ? ` (+IVA ${pendingSelection.taxRate}%)`
                  : ''}
                {pendingSelection.cost > 0 && (() => {
                  const baseCompare =
                    pendingSelection.ourPriceBase && pendingSelection.ourPriceBase > 0
                      ? pendingSelection.ourPriceBase
                      : pendingSelection.isExempt === false && (pendingSelection.taxRate || 0) > 0
                        ? pendingSelection.ourPrice / (1 + (pendingSelection.taxRate || 0) / 100)
                        : pendingSelection.ourPrice;
                  return (
                    <>
                      {' '}
                      · Margen base:{' '}
                      <strong>
                        {(((baseCompare - pendingSelection.cost) / pendingSelection.cost) * 100).toFixed(1)}%
                      </strong>
                    </>
                  );
                })()}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={compInputRef}
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                placeholder="Precio competidor ($)"
                value={competitorInput}
                onChange={(e) => setCompetitorInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setPendingSelection(null);
                    searchInputRef.current?.focus();
                  }
                }}
                className="w-40 rounded-xl border border-emerald-400 bg-white px-3 py-2 text-xs font-extrabold text-slate-900 outline-none focus:border-emerald-700"
              />
              <button
                type="submit"
                className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
              >
                Agregar (Enter)
              </button>
              <button
                type="button"
                onClick={() => setPendingSelection(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </form>
        )}

        {/* Paginated Results Grid (STRICT MAX 50) */}
        <div className="space-y-2">
          {searching && (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-700" />
              Buscando en catálogo...
            </div>
          )}

          {searchError && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{searchError}</p>
          )}

          {a2Meta && !searching && (
            <>
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  Mostrando <strong>{startIdx}</strong>–<strong>{endIdx}</strong> de{' '}
                  <strong>{totalResults.toLocaleString('es-VE')}</strong> productos
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Anterior
                  </button>
                  <span className="px-2 font-bold">
                    Pág {page} de {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Siguiente
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="max-h-64 overflow-y-auto rounded-2xl border border-slate-200 dark:border-white/10">
                {a2Results.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-slate-400">
                    No se encontraron productos para esta búsqueda.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
                    {a2Results.map((item) => (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => selectA2Product(item)}
                        className="flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-xs transition hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold text-slate-800 dark:text-slate-100">
                            {item.name}
                          </p>
                          <p className="truncate text-[10px] text-slate-400">
                            {item.categoryName} · Cód: {item.code}
                            {item.reference ? ` · Ref: ${item.reference}` : ''}
                            {!item.isExempt ? ` · Costo s/IVA · +IVA ${item.taxRate}%` : ' · Exento'}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3 text-right tabular-nums">
                          <div>
                            <p className="font-extrabold text-slate-900 dark:text-slate-100">
                              {formatCost(item.salePrice)}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              Costo: {formatCost(item.cost)} · {item.utilityPercent}%
                            </p>
                          </div>
                          <span className="rounded-lg bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-800">
                            Elegir
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {!a2Meta && (
            <div className="space-y-2">
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                Catálogo general aún no cargado. {canUpdateData ? <>Pulsa <strong>&quot;Actualizar data&quot;</strong> para cargar los productos</> : <>Solicita al Servidor que actualice la data</>}, o selecciona una verdura local abajo:
              </div>
              <div className="max-h-52 overflow-y-auto rounded-2xl border border-slate-200 dark:border-white/10">
                <div className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
                  {localVerduraCandidates.map((p) => {
                    const latest = getLatestCost(costHistory, p.id);
                    const cost = latest?.cost || 0;
                    const sale =
                      p.salePrice !== undefined
                        ? p.salePrice
                        : cost > 0 && p.utilityPercent !== undefined
                          ? cost * (1 + p.utilityPercent / 100)
                          : 0;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectLocalVerdura(p)}
                        className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs hover:bg-emerald-50/70"
                      >
                        <div>
                          <p className="font-bold text-slate-800">{p.name}</p>
                          <p className="text-[10px] text-slate-400">
                            {p.category} · Verdura local
                          </p>
                        </div>
                        <div className="text-right tabular-nums">
                          <p className="font-bold text-slate-900">
                            {sale > 0 ? formatCost(sale) : '—'}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            Costo: {cost > 0 ? formatCost(cost) : '—'}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="glass-card rounded-2xl p-3.5">
          <p className="text-[11px] font-semibold text-slate-500">Total en lista</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            {stats.total}
          </p>
        </div>
        <div className="glass-card rounded-2xl border-rose-200 bg-rose-50/70 p-3.5 dark:border-rose-500/30 dark:bg-rose-950/30">
          <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
            ▲ En rojo (Más caros)
          </p>
          <p className="mt-1 text-2xl font-extrabold text-rose-700 dark:text-rose-300">
            {stats.red}
          </p>
        </div>
        <div className="glass-card rounded-2xl border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-500/30 dark:bg-emerald-950/30">
          <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
            Más baratos
          </p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700 dark:text-emerald-300">
            {stats.cheaper}
          </p>
        </div>
        <div className="glass-card rounded-2xl p-3.5">
          <p className="text-[11px] font-semibold text-slate-500">Igualados</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-800 dark:text-slate-100">
            {stats.equal}
          </p>
        </div>
      </div>

      {/* Comparison Table & Export Buttons */}
      <div className="glass-card space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-bold dark:border-white/10 dark:bg-slate-800">
              {(
                [
                  ['all', `Todos (${stats.total})`],
                  ['red', `Solo en rojo (${stats.red})`],
                  ['ok', `OK / Igual`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTableFilter(key)}
                  className={`rounded-lg px-2.5 py-1.5 transition ${
                    tableFilter === key
                      ? key === 'red'
                        ? 'bg-rose-600 text-white'
                        : 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Filtrar lista..."
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                className="w-40 rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting || !activeList || activeList.items.length === 0}
              onClick={() => handleExportPdf(false)}
              className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              <FileDown className="h-3.5 w-3.5" />
              PDF Completo
            </button>
            {stats.red > 0 && (
              <button
                type="button"
                disabled={exporting}
                onClick={() => handleExportPdf(true)}
                className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-40"
              >
                <FileDown className="h-3.5 w-3.5" />
                PDF Solo Rojos ({stats.red})
              </button>
            )}
            <button
              type="button"
              disabled={exporting || !activeList || activeList.items.length === 0}
              onClick={() => handleExportExcel(false)}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="bg-[#1e3a5f] text-[11px] font-bold text-white">
              <tr>
                <th className="px-3 py-2.5">Producto / Descripción</th>
                <th className="px-3 py-2.5 text-right">Nuestro ($)</th>
                <th className="px-3 py-2.5 text-right">Costo ($)</th>
                <th className="px-3 py-2.5 text-right">Utilidad ($)</th>
                <th className="px-3 py-2.5 text-right">% Margen</th>
                <th className="px-3 py-2.5 text-right">
                  {(activeList?.competitorName || 'Competidor').toUpperCase()}
                </th>
                <th className="px-3 py-2.5">Simulador (en pantalla)</th>
                <th className="w-10 px-2 py-2.5 text-center" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
              {filteredListItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-400">
                    {activeList && activeList.items.length > 0
                      ? 'No hay productos en este filtro.'
                      : 'Busca un producto arriba, escribe el precio del otro mercado y pulsa Enter para armar tu lista.'}
                  </td>
                </tr>
              ) : (
                filteredListItems.map((item) => {
                  const hasCost = item.cost > 0;
                  const utility = hasCost ? item.ourPrice - item.cost : 0;
                  const marginPct = hasCost ? (utility / item.cost) * 100 : 0;
                  const red = isRedRow(item);
                  const diff = item.competitorPrice > 0 ? item.ourPrice - item.competitorPrice : 0;
                  const matchMarginPct =
                    hasCost && item.competitorPrice > 0
                      ? ((item.competitorPrice - item.cost) / item.cost) * 100
                      : null;
                  const belowCost = hasCost && item.competitorPrice > 0 && item.competitorPrice < item.cost;

                  return (
                    <tr
                      key={item.id}
                      className={
                        red
                          ? 'bg-rose-100/75 dark:bg-rose-950/35'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td
                        className={`px-3 py-2 font-semibold ${
                          red
                            ? 'font-bold text-rose-800 dark:text-rose-200'
                            : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {item.name}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-bold tabular-nums ${
                          red
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {red ? `▲ ${formatCost(item.ourPrice)}` : formatCost(item.ourPrice)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                        {hasCost ? formatCost(item.cost) : ''}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-700 dark:text-slate-200">
                        {hasCost ? formatCost(utility) : ''}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-700 dark:text-slate-200">
                        {hasCost ? `${marginPct.toFixed(1)}%` : ''}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          defaultValue={item.competitorPrice > 0 ? item.competitorPrice : ''}
                          key={`${item.id}-${item.competitorPrice}`}
                          onBlur={(e) => handleInlineCompetitorChange(item.id, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                          className="w-24 rounded-lg border border-slate-200 bg-white/90 px-2 py-1 text-right text-xs font-bold tabular-nums text-slate-900 outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
                        />
                      </td>
                      <td className="px-3 py-2 text-[11px]">
                        {red ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-rose-700 dark:text-rose-300">
                              +{formatCost(diff)}
                            </span>
                            {matchMarginPct !== null && (
                              <span
                                className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                  belowCost
                                    ? 'bg-rose-700 text-white'
                                    : 'bg-white/90 text-slate-700'
                                }`}
                              >
                                {belowCost && <AlertTriangle className="h-2.5 w-2.5" />}
                                {belowCost
                                  ? `Bajo costo (${matchMarginPct.toFixed(1)}%)`
                                  : `→ ${matchMarginPct.toFixed(1)}%`}
                              </span>
                            )}
                          </div>
                        ) : item.competitorPrice > 0 ? (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                            {diff < -0.0001 ? `${formatCost(diff)}` : 'Igualado'}
                          </span>
                        ) : (
                          <span className="text-slate-400">Sin ref.</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-200/70 hover:text-rose-700"
                          aria-label={`Eliminar ${item.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
