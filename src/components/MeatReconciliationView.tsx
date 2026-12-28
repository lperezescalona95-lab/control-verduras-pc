import React, { useEffect, useMemo, useState } from 'react';
import {
  Beef,
  Copy,
  Download,
  FileDown,
  FileSpreadsheet,
  Loader2,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  MeatCutLine,
  MeatCutTemplate,
  MeatReceptionEntry,
  MeatReconciliation,
  SalesHistoryMeta,
} from '../types';
import { DEFAULT_COMPANY_HEADER, INITIAL_MEAT_CUTS } from '../data/meatCuts';
import { apiGetSalesByCodes } from '../utils/lanClient';
import { computeMeatSummary, exportMeatToExcel, exportMeatToPdf, getCutSplit } from '../utils/meatExport';
import { generateId, getDaysAgoISO, getTodayISO, normalizeText } from '../utils/storage';

interface MeatReconciliationViewProps {
  lanBaseUrl: string | null;
  salesMeta: SalesHistoryMeta | null;
  reconciliations: MeatReconciliation[];
  cutsCatalog: MeatCutTemplate[];
  onSaveReconciliation: (rec: MeatReconciliation) => Promise<void>;
  onDeleteReconciliation: (id: string) => Promise<void>;
  onSaveCutsCatalog: (cuts: MeatCutTemplate[]) => Promise<void>;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

const fmtKg = (n: number) =>
  `${n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} kg`;
const fmtUsd = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function buildNewReconciliation(
  cutsCatalog: MeatCutTemplate[],
  previous?: MeatReconciliation
): MeatReconciliation {
  const prevSummary = previous ? computeMeatSummary(previous) : null;
  const now = new Date().toISOString();
  const baseCatalog = cutsCatalog.length > 0 ? cutsCatalog : INITIAL_MEAT_CUTS;

  return {
    id: generateId(),
    title: `Cuadre ${getTodayISO()}`,
    startDate: getDaysAgoISO(5),
    endDate: getTodayISO(),
    companyName: previous?.companyName || DEFAULT_COMPANY_HEADER.companyName,
    companyRif: previous?.companyRif || DEFAULT_COMPANY_HEADER.companyRif,
    companyAddress: previous?.companyAddress || DEFAULT_COMPANY_HEADER.companyAddress,
    initialKg: prevSummary ? Number(prevSummary.finalCavaKg.toFixed(3)) : 0,
    initialUsd: prevSummary ? Number(prevSummary.finalCavaUsd.toFixed(2)) : 0,
    mermaKg: 0,
    includeNotas: true,
    receptions: [
      {
        id: generateId(),
        label: 'TORO',
        date: getTodayISO(),
        type: 'canal',
        quantity: 0,
        unitCost: 4.9,
      },
    ],
    cuts: baseCatalog.map((tpl) => ({
      id: generateId(),
      name: tpl.name,
      dataCode: tpl.dataCode,
      countKg: tpl.defaultCountKg,
      unitLabel: tpl.unitLabel,
      cajaQty: 0,
      notaQty: 0,
      soldQty: 0,
      price: tpl.defaultPrice,
      cost: tpl.defaultCost ?? 0,
      finalCavaQty: 0,
    })),
    createdAt: now,
    updatedAt: now,
  };
}

export const MeatReconciliationView: React.FC<MeatReconciliationViewProps> = ({
  lanBaseUrl,
  salesMeta,
  reconciliations,
  cutsCatalog,
  onSaveReconciliation,
  onDeleteReconciliation,
  onSaveCutsCatalog,
  onNotify,
}) => {
  const [selectedId, setSelectedId] = useState<string>(() => reconciliations[0]?.id || '');
  const [draft, setDraft] = useState<MeatReconciliation>(() =>
    reconciliations[0]
      ? structuredClone(reconciliations[0])
      : buildNewReconciliation(cutsCatalog)
  );
  const [subTab, setSubTab] = useState<'recepcion' | 'ventas' | 'cava'>('recepcion');
  const [cutSearch, setCutSearch] = useState('');
  const [loadingSales, setLoadingSales] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!selectedId && reconciliations.length > 0) {
      setSelectedId(reconciliations[0].id);
      setDraft(structuredClone(reconciliations[0]));
      setDirty(false);
    }
  }, [reconciliations, selectedId]);

  const handleSelectRec = (id: string) => {
    const found = reconciliations.find((r) => r.id === id);
    if (!found) return;
    setSelectedId(id);
    setDraft(structuredClone(found));
    setDirty(false);
  };

  const updateDraft = (updater: (prev: MeatReconciliation) => MeatReconciliation) => {
    setDraft((prev) => updater(prev));
    setDirty(true);
  };

  const summary = useMemo(() => computeMeatSummary(draft), [draft]);

  const handleCreateNew = () => {
    const latest = reconciliations[0];
    const next = buildNewReconciliation(cutsCatalog, latest);
    setSelectedId(next.id);
    setDraft(next);
    setDirty(true);
    if (latest) {
      const s = computeMeatSummary(latest);
      onNotify(
        `Nuevo cuadre creado. Inv. Inicial arrastrado: ${fmtKg(s.finalCavaKg)} (${fmtUsd(s.finalCavaUsd)}).`
      );
    }
  };

  const handleDuplicate = () => {
    const now = new Date().toISOString();
    const copy: MeatReconciliation = {
      ...structuredClone(draft),
      id: generateId(),
      title: `${draft.title} (Copia)`,
      createdAt: now,
      updatedAt: now,
    };
    setSelectedId(copy.id);
    setDraft(copy);
    setDirty(true);
    onNotify('Cuadre duplicado (pulsa Guardar para registrarlo).');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const toSave: MeatReconciliation = {
        ...draft,
        title:
          draft.title.trim() ||
          `Cuadre ${draft.startDate} al ${draft.endDate}`,
        updatedAt: new Date().toISOString(),
      };
      await onSaveReconciliation(toSave);
      setSelectedId(toSave.id);
      setDraft(toSave);
      setDirty(false);
      // Guardar precios vigentes en el catalogo editable de cortes
      const nextCatalog: MeatCutTemplate[] = toSave.cuts.map((c) => ({
        id: c.dataCode ? `cut-${c.dataCode}` : c.id,
        name: c.name,
        dataCode: c.dataCode,
        defaultPrice: c.price,
        defaultCost: Number(c.cost) || 0,
        defaultCountKg: c.countKg,
        unitLabel: c.unitLabel,
      }));
      await onSaveCutsCatalog(nextCatalog);
      onNotify('Cuadre de carne guardado.');
    } catch {
      onNotify('No se pudo guardar el cuadre de carne.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    const exists = reconciliations.some((r) => r.id === draft.id);
    if (!exists) {
      handleCreateNew();
      return;
    }
    if (!window.confirm(`¿Eliminar el cuadre "${draft.title}"?`)) return;
    await onDeleteReconciliation(draft.id);
    const remaining = reconciliations.filter((r) => r.id !== draft.id);
    if (remaining.length > 0) {
      setSelectedId(remaining[0].id);
      setDraft(structuredClone(remaining[0]));
    } else {
      const fresh = buildNewReconciliation(cutsCatalog);
      setSelectedId(fresh.id);
      setDraft(fresh);
    }
    setDirty(false);
    onNotify('Cuadre eliminado.');
  };

  const handleLoadSalesFromData = async () => {
    if (!lanBaseUrl) {
      onNotify('Conecta con el servidor para cargar ventas de la data.', 'error');
      return;
    }
    const codes = draft.cuts.map((c) => c.dataCode).filter((x): x is string => Boolean(x));
    if (codes.length === 0) {
      onNotify('No hay cortes vinculados con código de producto.', 'error');
      return;
    }
    setLoadingSales(true);
    try {
      const map = await apiGetSalesByCodes(lanBaseUrl, {
        startDate: draft.startDate,
        endDate: draft.endDate,
        codes,
        includeNotas: draft.includeNotas,
      });
      let updatedCount = 0;
      updateDraft((prev) => ({
        ...prev,
        cuts: prev.cuts.map((c) => {
          if (!c.dataCode) return c;
          const entry = map[c.dataCode];
          if (!entry) return c;
          updatedCount += 1;
          const nextCaja = Number(entry.caja) || 0;
          const nextNota = Number(entry.nota) || 0;
          return {
            ...c,
            cajaQty: nextCaja,
            notaQty: nextNota,
            soldQty: prev.includeNotas ? nextCaja + nextNota : nextCaja,
            price: entry.salePrice > 0 ? entry.salePrice : c.price,
            cost:
              entry.notaUnitCost && entry.notaUnitCost > 0
                ? entry.notaUnitCost
                : entry.cost > 0
                  ? entry.cost
                  : Number(c.cost) || 0,
          };
        }),
      }));
      onNotify(
        `Ventas y precios cargados para ${updatedCount} cortes (${draft.startDate} al ${draft.endDate}).`
      );
    } catch {
      onNotify('Error cargando ventas desde la data.', 'error');
    } finally {
      setLoadingSales(false);
    }
  };

  const handleAddReception = () => {
    const newEntry: MeatReceptionEntry = {
      id: generateId(),
      label: 'TORO / VACA',
      date: draft.endDate,
      type: 'canal',
      quantity: 0,
      unitCost: 4.9,
    };
    updateDraft((prev) => ({ ...prev, receptions: [...prev.receptions, newEntry] }));
  };

  const handleAddCut = () => {
    const newCut: MeatCutLine = {
      id: generateId(),
      name: 'NUEVO CORTE KG',
      countKg: true,
      unitLabel: 'Kg',
      cajaQty: 0,
      notaQty: 0,
      soldQty: 0,
      price: 0,
      cost: 0,
      finalCavaQty: 0,
    };
    updateDraft((prev) => ({ ...prev, cuts: [...prev.cuts, newCut] }));
    setSubTab('ventas');
  };

  const filteredCuts = useMemo(() => {
    const q = normalizeText(cutSearch);
    if (!q) return draft.cuts;
    return draft.cuts.filter(
      (c) => normalizeText(c.name).includes(q) || normalizeText(c.dataCode || '').includes(q)
    );
  }, [draft.cuts, cutSearch]);

  const handleExport = async (kind: 'pdf' | 'excel') => {
    setExporting(true);
    try {
      if (kind === 'pdf') {
        const res = await exportMeatToPdf(draft);
        onNotify(`PDF generado: ${res.fileName}`);
      } else {
        const res = await exportMeatToExcel(draft);
        onNotify(`Excel generado: ${res.fileName}`);
      }
    } catch {
      onNotify('Error exportando el cuadre de carne.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const healthyThreshold = summary.totalCuadrarKg * 0.03;
  const isHealthy = summary.totalCuadrarKg > 0 && Math.abs(summary.diffKg) <= healthyThreshold;

  return (
    <div className="space-y-4 pb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-rose-500/12 text-rose-700">
            <Beef className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Cuadre de Carne
            </h2>
            <p className="text-xs text-slate-500">
              Recepción, ventas por corte, merma, cava y balance financiero corregido
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('pdf')}
            className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <FileDown className="h-3.5 w-3.5" />
            PDF
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('excel')}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition ${
              dirty
                ? 'bg-purple-700 hover:bg-purple-800'
                : 'bg-emerald-700 hover:bg-emerald-800'
            }`}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {dirty ? 'Guardar cambios *' : 'Guardado'}
          </button>
        </div>
      </div>

      {/* Selector de cuadres guardados */}
      <div className="glass-card flex flex-wrap items-center gap-2 rounded-2xl p-3">
        <select
          value={reconciliations.some((r) => r.id === selectedId) ? selectedId : ''}
          onChange={(e) => handleSelectRec(e.target.value)}
          className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
        >
          {reconciliations.length === 0 ? (
            <option value="">(Cuadre nuevo sin guardar)</option>
          ) : (
            reconciliations.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title} ({r.startDate} al {r.endDate})
              </option>
            ))
          )}
        </select>

        <input
          type="text"
          value={draft.title}
          onChange={(e) => updateDraft((p) => ({ ...p, title: e.target.value }))}
          placeholder="Nombre del cuadre"
          className="w-44 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
        />

        <button
          type="button"
          onClick={handleCreateNew}
          className="flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
        >
          <Plus className="h-3.5 w-3.5" />
          Nuevo cuadre
        </button>
        <button
          type="button"
          onClick={handleDuplicate}
          className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
        >
          <Copy className="h-3.5 w-3.5" />
          Duplicar
        </button>
        <button
          type="button"
          onClick={handleDelete}
          className="rounded-xl border border-rose-200 bg-rose-50 p-2 text-rose-700 hover:bg-rose-100"
          aria-label="Eliminar cuadre"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {/* 4 tarjetas superiores */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="glass-card rounded-2xl p-3.5">
          <p className="text-[11px] font-bold text-slate-500">Período del Cuadre</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <input
              type="date"
              value={draft.startDate}
              onChange={(e) => updateDraft((p) => ({ ...p, startDate: e.target.value }))}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold outline-none dark:border-white/10 dark:bg-slate-800"
            />
            <input
              type="date"
              value={draft.endDate}
              onChange={(e) => updateDraft((p) => ({ ...p, endDate: e.target.value }))}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold outline-none dark:border-white/10 dark:bg-slate-800"
            />
          </div>
          <p className="mt-1 text-[10px] text-slate-400">RIF {draft.companyRif}</p>
        </div>

        <div className="glass-card rounded-2xl p-3.5">
          <label className="text-[11px] font-bold text-slate-500">
            1. Inv. Inicial (Carne Anterior Kg)
          </label>
          <input
            type="number"
            step="any"
            min="0"
            value={draft.initialKg || ''}
            placeholder="0.000"
            onChange={(e) =>
              updateDraft((p) => ({ ...p, initialKg: parseFloat(e.target.value) || 0 }))
            }
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-extrabold tabular-nums outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
          />
        </div>

        <div className="glass-card rounded-2xl p-3.5">
          <label className="text-[11px] font-bold text-slate-500">
            Valor Inv. Inicial ($)
          </label>
          <input
            type="number"
            step="any"
            min="0"
            value={draft.initialUsd || ''}
            placeholder="0.00"
            onChange={(e) =>
              updateDraft((p) => ({ ...p, initialUsd: parseFloat(e.target.value) || 0 }))
            }
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-extrabold tabular-nums outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
          />
          <p className="mt-1 text-[10px] text-slate-400">Se arrastra solo del cierre anterior</p>
        </div>

        <div className="glass-card rounded-2xl p-3.5">
          <label className="text-[11px] font-bold text-slate-500">
            Merma (Huesos, Pellejos, Grasa Kg)
          </label>
          <input
            type="number"
            step="any"
            min="0"
            value={draft.mermaKg || ''}
            placeholder="0.000"
            onChange={(e) =>
              updateDraft((p) => ({ ...p, mermaKg: parseFloat(e.target.value) || 0 }))
            }
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-extrabold tabular-nums outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
          />
          <p className="mt-1 text-[10px] font-bold text-amber-700">
            {summary.mermaPct.toFixed(1)}% del total a cuadrar
          </p>
        </div>
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left 8 cols */}
        <div className="space-y-3 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['recepcion', '2. Recepción'],
                  ['ventas', '3. Ventas por Corte'],
                  ['cava', '4. Inv. Final Cava'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSubTab(key)}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    subTab === key
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {subTab === 'ventas' && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                  <input
                    type="checkbox"
                    checked={draft.includeNotas}
                    onChange={(e) => {
                      const nextInclude = e.target.checked;
                      updateDraft((p) => ({
                        ...p,
                        includeNotas: nextInclude,
                        cuts: p.cuts.map((c) => {
                          const { caja, effTotal } = getCutSplit(c, nextInclude);
                          return {
                            ...c,
                            cajaQty: c.cajaQty !== undefined ? c.cajaQty : caja,
                            notaQty: c.notaQty !== undefined ? c.notaQty : 0,
                            soldQty: effTotal,
                          };
                        }),
                      }));
                    }}
                    className="h-3.5 w-3.5 accent-emerald-700"
                  />
                  Incluir Notas Entrega
                </label>
                <button
                  type="button"
                  disabled={loadingSales || !salesMeta || salesMeta.totalDays === 0}
                  onClick={handleLoadSalesFromData}
                  className="flex items-center gap-1.5 rounded-xl bg-sky-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-800 disabled:opacity-40"
                >
                  {loadingSales ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Cargar ventas de la data
                </button>
              </div>
            )}
          </div>

          {/* Panel Recepcion */}
          {subTab === 'recepcion' && (
            <div className="glass-card space-y-3 rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-500">
                  Las canales (Toro/Vaca) suman kilos al cuadre; los Trastes suman solo inversión en $.
                </p>
                <button
                  type="button"
                  onClick={handleAddReception}
                  className="flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar entrada
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[580px] text-left text-xs">
                  <thead className="border-b border-slate-200 text-[11px] text-slate-500">
                    <tr>
                      <th className="py-2 pr-2">Descripción</th>
                      <th className="py-2 px-2">Fecha</th>
                      <th className="py-2 px-2">Tipo</th>
                      <th className="py-2 px-2 text-right">Kg / Und</th>
                      <th className="py-2 px-2 text-right">Costo ($)</th>
                      <th className="py-2 pl-2 text-right">Total ($)</th>
                      <th className="w-8 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draft.receptions.map((r) => (
                      <tr key={r.id}>
                        <td className="py-1.5 pr-2">
                          <input
                            type="text"
                            value={r.label}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                receptions: p.receptions.map((x) =>
                                  x.id === r.id ? { ...x, label: e.target.value } : x
                                ),
                              }))
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold outline-none dark:border-white/10 dark:bg-slate-800"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="date"
                            value={r.date}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                receptions: p.receptions.map((x) =>
                                  x.id === r.id ? { ...x, date: e.target.value } : x
                                ),
                              }))
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] outline-none dark:border-white/10 dark:bg-slate-800"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={r.type}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                receptions: p.receptions.map((x) =>
                                  x.id === r.id
                                    ? { ...x, type: e.target.value as 'canal' | 'traste' }
                                    : x
                                ),
                              }))
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold dark:border-white/10 dark:bg-slate-800"
                          >
                            <option value="canal">Canal (Kg)</option>
                            <option value="traste">Traste (Und)</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={r.quantity || ''}
                            placeholder="0"
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                receptions: p.receptions.map((x) =>
                                  x.id === r.id
                                    ? { ...x, quantity: parseFloat(e.target.value) || 0 }
                                    : x
                                ),
                              }))
                            }
                            className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-bold tabular-nums outline-none dark:border-white/10 dark:bg-slate-800"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={r.unitCost || ''}
                            placeholder="0"
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                receptions: p.receptions.map((x) =>
                                  x.id === r.id
                                    ? { ...x, unitCost: parseFloat(e.target.value) || 0 }
                                    : x
                                ),
                              }))
                            }
                            className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-bold tabular-nums outline-none dark:border-white/10 dark:bg-slate-800"
                          />
                        </td>
                        <td className="py-1.5 pl-2 text-right font-extrabold tabular-nums">
                          {fmtUsd(r.quantity * r.unitCost)}
                        </td>
                        <td className="py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft((p) => ({
                                ...p,
                                receptions: p.receptions.filter((x) => x.id !== r.id),
                              }))
                            }
                            className="rounded p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Panel Ventas por Corte */}
          {subTab === 'ventas' && (
            <div className="glass-card space-y-3 rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Buscar corte..."
                    value={cutSearch}
                    onChange={(e) => setCutSearch(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none dark:border-white/10 dark:bg-slate-800"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddCut}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar corte
                </button>
              </div>

              <p className="text-[11px] font-medium text-slate-500">
                Caja a Precio Venta ($) · Notas de Entrega a Costo ($)
              </p>

              <div className="max-h-[460px] overflow-auto">
                <table className="w-full min-w-[830px] text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <tr>
                      <th className="px-2 py-2">Corte / Subproducto</th>
                      <th className="px-2 py-2 text-center">Suma Kg</th>
                      <th className="px-2 py-2 text-right text-emerald-700 dark:text-emerald-300">Caja</th>
                      <th className="px-2 py-2 text-right text-purple-700 dark:text-purple-300">Notas Ent.</th>
                      <th className="px-2 py-2 text-right">Total Vend</th>
                      <th className="px-2 py-2 text-right">Precio ($)</th>
                      <th className="px-2 py-2 text-right text-purple-700 dark:text-purple-300">Costo ($)</th>
                      <th className="px-2 py-2 text-right">Total ($)</th>
                      <th className="w-8 px-1 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCuts.map((c) => {
                      const { caja, nota, effTotal } = getCutSplit(c, draft.includeNotas);
                      const costVal = Number(c.cost) || 0;
                      const effNota = draft.includeNotas ? nota : 0;
                      const missingNotaCost = draft.includeNotas && nota > 0 && !(costVal > 0);
                      return (
                        <tr key={c.id} className="hover:bg-slate-50/70">
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={c.name}
                              onChange={(e) =>
                                updateDraft((p) => ({
                                  ...p,
                                  cuts: p.cuts.map((x) =>
                                    x.id === c.id ? { ...x, name: e.target.value } : x
                                  ),
                                }))
                              }
                              className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-bold hover:border-slate-200 focus:border-emerald-600 focus:bg-white focus:outline-none dark:focus:bg-slate-800"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={c.countKg}
                              onChange={(e) =>
                                updateDraft((p) => ({
                                  ...p,
                                  cuts: p.cuts.map((x) =>
                                    x.id === c.id ? { ...x, countKg: e.target.checked } : x
                                  ),
                                }))
                              }
                              className="h-4 w-4 accent-emerald-700"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={caja || ''}
                              placeholder="0"
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                updateDraft((p) => ({
                                  ...p,
                                  cuts: p.cuts.map((x) => {
                                    if (x.id !== c.id) return x;
                                    const n = Number(x.notaQty) || 0;
                                    return {
                                      ...x,
                                      cajaQty: val,
                                      notaQty: n,
                                      soldQty: p.includeNotas ? val + n : val,
                                    };
                                  }),
                                }));
                              }}
                              className="w-20 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-right text-xs font-bold tabular-nums outline-none focus:border-emerald-600 dark:border-emerald-500/30 dark:bg-slate-800"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={nota || ''}
                              placeholder="0"
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                updateDraft((p) => ({
                                  ...p,
                                  cuts: p.cuts.map((x) => {
                                    if (x.id !== c.id) return x;
                                    const cj = x.cajaQty !== undefined ? Number(x.cajaQty) || 0 : Number(x.soldQty) || 0;
                                    return {
                                      ...x,
                                      cajaQty: cj,
                                      notaQty: val,
                                      soldQty: p.includeNotas ? cj + val : cj,
                                    };
                                  }),
                                }));
                              }}
                              className={`w-20 rounded-lg border border-purple-200 bg-white px-2 py-1 text-right text-xs font-bold tabular-nums outline-none focus:border-purple-600 dark:border-purple-500/30 dark:bg-slate-800 ${
                                !draft.includeNotas ? 'opacity-45' : ''
                              }`}
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                            {effTotal.toFixed(3)}
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={c.price || ''}
                              placeholder="0"
                              onChange={(e) =>
                                updateDraft((p) => ({
                                  ...p,
                                  cuts: p.cuts.map((x) =>
                                    x.id === c.id
                                      ? { ...x, price: parseFloat(e.target.value) || 0 }
                                      : x
                                  ),
                                }))
                              }
                              className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-bold tabular-nums outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={c.cost || ''}
                              placeholder="0"
                              title={
                                missingNotaCost
                                  ? 'Este corte tiene Notas de Entrega pero no tiene costo asignado.'
                                  : 'Costo por kg/und para Notas de Entrega'
                              }
                              onChange={(e) =>
                                updateDraft((p) => ({
                                  ...p,
                                  cuts: p.cuts.map((x) =>
                                    x.id === c.id
                                      ? { ...x, cost: parseFloat(e.target.value) || 0 }
                                      : x
                                  ),
                                }))
                              }
                              className={`w-20 rounded-lg border bg-white px-2 py-1 text-right text-xs font-bold tabular-nums outline-none dark:bg-slate-800 ${
                                missingNotaCost
                                  ? 'border-amber-400 bg-amber-50/70 focus:border-amber-600 dark:border-amber-500/60 dark:bg-amber-950/30'
                                  : 'border-purple-200 focus:border-purple-600 dark:border-purple-500/30'
                              }`}
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right font-extrabold tabular-nums">
                            {fmtUsd(caja * c.price + effNota * costVal)}
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft((p) => ({
                                  ...p,
                                  cuts: p.cuts.filter((x) => x.id !== c.id),
                                }))
                              }
                              className="rounded p-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Panel Inv. Final Cava */}
          {subTab === 'cava' && (
            <div className="glass-card space-y-3 rounded-2xl p-4">
              <p className="text-xs text-slate-500">
                Usa automáticamente el mismo precio vigente de cada corte. Al crear el próximo cuadre, este sobrante se arrastra como Inventario Inicial.
              </p>
              <div className="max-h-[460px] overflow-auto">
                <table className="w-full min-w-[480px] text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <tr>
                      <th className="px-2 py-2">Corte en Cava</th>
                      <th className="px-2 py-2 text-right">Peso Final (Kg)</th>
                      <th className="px-2 py-2 text-right">Precio Vigente ($)</th>
                      <th className="px-2 py-2 text-right">Valor en Cava ($)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draft.cuts
                      .filter((c) => c.countKg || c.finalCavaQty > 0)
                      .map((c) => (
                        <tr key={c.id}>
                          <td className="px-2 py-1.5 font-bold">{c.name}</td>
                          <td className="px-2 py-1.5 text-right">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={c.finalCavaQty || ''}
                              placeholder="0"
                              onChange={(e) =>
                                updateDraft((p) => ({
                                  ...p,
                                  cuts: p.cuts.map((x) =>
                                    x.id === c.id
                                      ? { ...x, finalCavaQty: parseFloat(e.target.value) || 0 }
                                      : x
                                  ),
                                }))
                              }
                              className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-bold tabular-nums outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums text-slate-500">
                            {fmtUsd(c.price)}
                          </td>
                          <td className="px-2 py-1.5 text-right font-extrabold tabular-nums">
                            {fmtUsd(c.finalCavaQty * c.price)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Right 4 cols: Live Summary */}
        <div className="space-y-4 lg:col-span-4">
          <div className="glass-card space-y-3 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold">Balance de Kilos (Canal)</h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  summary.totalCuadrarKg === 0
                    ? 'bg-slate-100 text-slate-500'
                    : isHealthy
                      ? 'bg-emerald-100 text-emerald-800'
                      : summary.diffKg < 0
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-amber-100 text-amber-800'
                }`}
              >
                {summary.totalCuadrarKg === 0
                  ? 'Sin canales'
                  : isHealthy
                    ? 'Cuadre sano'
                    : summary.diffKg < 0
                      ? 'Faltante'
                      : 'Sobrante'}
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Inv. Inicial</span>
                <span className="font-bold tabular-nums">{fmtKg(summary.initialKg)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">+ Canales recibidas</span>
                <span className="font-bold tabular-nums">{fmtKg(summary.recCanalKg)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-extrabold">
                <span>Total a Cuadrar</span>
                <span className="tabular-nums">{fmtKg(summary.totalCuadrarKg)}</span>
              </div>
            </div>

            <div className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
              <div className="flex justify-between">
                <span className="text-slate-500">Vendidos en Caja</span>
                <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {fmtKg(summary.soldCajaCanalKg)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Vendidos en Notas Ent.</span>
                <span className="font-bold tabular-nums text-purple-700 dark:text-purple-300">
                  {fmtKg(summary.soldNotaCanalKg)}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200/70 pt-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Total Vendidos (canal)</span>
                <span className="font-extrabold tabular-nums">{fmtKg(summary.soldCanalKg)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">+ Inv. Final en Cava</span>
                <span className="font-bold tabular-nums">{fmtKg(summary.finalCavaKg)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">+ Merma</span>
                <span className="font-bold tabular-nums">{fmtKg(summary.mermaKg)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5 font-extrabold">
                <span>Total Justificado</span>
                <span className="tabular-nums">{fmtKg(summary.totalJustificadoKg)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3 dark:border-white/10">
              <div>
                <p className="text-[11px] font-bold text-slate-500">Diferencia / Descuadre</p>
                <p className="text-[11px] text-slate-400">
                  Rendimiento: {summary.rendimientoPct.toFixed(1)}%
                </p>
              </div>
              <p
                className={`text-lg font-extrabold tabular-nums ${
                  isHealthy ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {summary.diffKg >= 0 ? '+' : ''}
                {fmtKg(summary.diffKg)}
              </p>
            </div>
          </div>

          <div className="glass-card space-y-3 rounded-2xl p-4">
            <h3 className="text-sm font-extrabold">Resultado Financiero ($)</h3>

            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Total Inversión</span>
                <span className="font-bold tabular-nums">{fmtUsd(summary.totalInversionUsd)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Ventas en Caja ($)</span>
                <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {fmtUsd(summary.soldCajaUsd)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Notas de Entrega a Costo ($)</span>
                <span className="font-bold tabular-nums text-purple-700 dark:text-purple-300">
                  {fmtUsd(summary.soldNotaUsd)}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200/70 pt-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Total Ventas ($)</span>
                <span className="font-extrabold tabular-nums text-emerald-700">
                  {fmtUsd(summary.totalSalesUsd)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Valor en Cava (Inv. Final)</span>
                <span className="font-bold tabular-nums">{fmtUsd(summary.finalCavaUsd)}</span>
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-2.5">
              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                <div>
                  <p className="text-xs font-bold">1. Ganancia en Caja</p>
                  <p className="text-[10px] text-slate-400">Ventas - Inversión</p>
                </div>
                <p className="text-base font-extrabold tabular-nums text-emerald-700">
                  {fmtUsd(summary.cashProfit)}
                </p>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-emerald-300 bg-emerald-50/80 px-3 py-2.5 dark:border-emerald-500/30 dark:bg-emerald-950/30">
                <div>
                  <p className="text-xs font-extrabold text-emerald-950 dark:text-emerald-100">
                    2. Ganancia Real del Período
                  </p>
                  <p className="text-[10px] text-emerald-700 dark:text-emerald-300">
                    Caja + (Inv. Final - Inv. Inicial)
                  </p>
                </div>
                <p className="text-lg font-extrabold tabular-nums text-emerald-800 dark:text-emerald-200">
                  {fmtUsd(summary.realProfit)}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
