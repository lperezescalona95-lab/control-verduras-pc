import React, { useMemo, useState } from 'react';
import { Banknote, FileSpreadsheet, Plus, Trash2, X } from 'lucide-react';
import type { CashMarket, CashMovement } from '../types';
import { exportCashToExcel, getMovementSplit } from '../utils/cashExport';
import { formatBs, generateId } from '../utils/storage';

interface CashControlViewProps {
  markets: CashMarket[];
  movements: CashMovement[];
  userName: string;
  onAddMarket: (market: CashMarket) => Promise<void>;
  onDeleteMarket: (id: string) => Promise<void>;
  onAddMovement: (movement: CashMovement) => Promise<void>;
  onDeleteMovement: (id: string) => Promise<void>;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

function formatShortDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${day}/${month} ${hh}:${mm}`;
  } catch {
    return iso;
  }
}

export const CashControlView: React.FC<CashControlViewProps> = ({
  markets,
  movements,
  userName,
  onAddMarket,
  onDeleteMarket,
  onAddMovement,
  onDeleteMovement,
  onNotify,
}) => {
  const [selectedId, setSelectedId] = useState<string>(() => markets[0]?.id || '');
  const [showAddMarket, setShowAddMarket] = useState(false);
  const [newMarketName, setNewMarketName] = useState('');

  const [mode, setMode] = useState<'add' | 'sub'>('add');
  const [juridicoStr, setJuridicoStr] = useState('');
  const [personalStr, setPersonalStr] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  const activeMarket = useMemo(
    () => markets.find((m) => m.id === selectedId) || markets[0] || null,
    [markets, selectedId]
  );

  const balances = useMemo(() => {
    const map = new Map<string, { juridico: number; personal: number; total: number }>();
    let grandJur = 0;
    let grandPer = 0;
    for (const m of markets) map.set(m.id, { juridico: 0, personal: 0, total: 0 });
    for (const mv of movements) {
      const sign = mv.type === 'add' ? 1 : -1;
      const { juridico, personal, total } = getMovementSplit(mv);
      const curr = map.get(mv.marketId) || { juridico: 0, personal: 0, total: 0 };
      curr.juridico += sign * juridico;
      curr.personal += sign * personal;
      curr.total += sign * total;
      map.set(mv.marketId, curr);
      grandJur += sign * juridico;
      grandPer += sign * personal;
    }
    return { byMarket: map, grandJur, grandPer, grand: grandJur + grandPer };
  }, [markets, movements]);

  const activeHistory = useMemo(
    () =>
      activeMarket
        ? movements.filter((mv) => mv.marketId === activeMarket.id).slice(0, 60)
        : [],
    [movements, activeMarket]
  );

  const previewJur = Math.max(0, parseFloat(juridicoStr.replace(',', '.')) || 0);
  const previewPer = Math.max(0, parseFloat(personalStr.replace(',', '.')) || 0);
  const previewTotal = Math.round((previewJur + previewPer) * 100) / 100;

  const handleCreateMarket = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newMarketName.trim();
    if (!clean) return;
    setBusy(true);
    try {
      const market: CashMarket = {
        id: generateId(),
        name: clean,
        createdAt: new Date().toISOString(),
      };
      await onAddMarket(market);
      setSelectedId(market.id);
      setNewMarketName('');
      setShowAddMarket(false);
      onNotify(`Mercado "${clean}" agregado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo crear el mercado.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMarket) {
      onNotify('Primero agrega y selecciona un mercado.', 'error');
      return;
    }
    const jur = Math.max(0, parseFloat(juridicoStr.replace(',', '.')) || 0);
    const per = Math.max(0, parseFloat(personalStr.replace(',', '.')) || 0);
    const total = Math.round((jur + per) * 100) / 100;
    if (!Number.isFinite(total) || total <= 0) {
      onNotify('Ingresa un monto jurídico o personal mayor a 0.', 'error');
      return;
    }
    setBusy(true);
    try {
      const mv: CashMovement = {
        id: generateId(),
        marketId: activeMarket.id,
        type: mode,
        amount: total,
        juridicoAmount: Math.round(jur * 100) / 100,
        personalAmount: Math.round(per * 100) / 100,
        reason: reason.trim() || (mode === 'add' ? 'Entrada de efectivo' : 'Salida de efectivo'),
        createdBy: userName.trim() || undefined,
        createdAt: new Date().toISOString(),
      };
      await onAddMovement(mv);
      setJuridicoStr('');
      setPersonalStr('');
      setReason('');
      onNotify(
        mode === 'add'
          ? `Sumados ${formatBs(mv.amount)} a ${activeMarket.name}.`
          : `Restados ${formatBs(mv.amount)} de ${activeMarket.name}.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo guardar el movimiento.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMarket = async (m: CashMarket) => {
    if (!window.confirm(`¿Eliminar "${m.name}" y todos sus movimientos de efectivo?`)) return;
    try {
      await onDeleteMarket(m.id);
      if (selectedId === m.id) setSelectedId('');
      onNotify(`Mercado "${m.name}" eliminado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error eliminando mercado.', 'error');
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const res = await exportCashToExcel({ markets, movements });
      onNotify(`Excel generado: ${res.fileName}`);
    } catch {
      onNotify('No se pudo exportar el Excel de efectivo.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-6">
      {/* Encabezado limpio con totales en Bs. */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-700">
            <Banknote className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Control de Efectivo (Bs.)
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-extrabold tabular-nums text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                Total: {formatBs(balances.grand)}
              </span>
              <span className="rounded-lg bg-indigo-50 px-2 py-0.5 font-bold tabular-nums text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
                Jurídico: {formatBs(balances.grandJur)}
              </span>
              <span className="rounded-lg bg-sky-50 px-2 py-0.5 font-bold tabular-nums text-sky-800 dark:bg-sky-950/50 dark:text-sky-200">
                Personal: {formatBs(balances.grandPer)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting || (markets.length === 0 && movements.length === 0)}
            onClick={handleExportExcel}
            className="flex items-center gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-40 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={() => setShowAddMarket((v) => !v)}
            className="flex items-center gap-1.5 rounded-2xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Agregar mercado
          </button>
        </div>
      </div>

      {/* Formulario inline para agregar mercado */}
      {showAddMarket && (
        <form
          onSubmit={handleCreateMarket}
          className="glass-card flex flex-wrap items-center gap-2 rounded-2xl p-3.5"
        >
          <input
            type="text"
            autoFocus
            required
            value={newMarketName}
            onChange={(e) => setNewMarketName(e.target.value)}
            placeholder="Nombre del mercado (ej. Automercado Europa Calabozo)"
            className="min-w-[220px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            Crear
          </button>
          <button
            type="button"
            onClick={() => setShowAddMarket(false)}
            className="rounded-xl px-3 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100"
          >
            Cancelar
          </button>
        </form>
      )}

      {/* Tarjetas de mercados con Total + Jurídico + Personal */}
      {markets.length === 0 ? (
        <div className="glass-card flex flex-col items-center justify-center rounded-2xl border-dashed py-12 text-center">
          <Banknote className="h-9 w-9 text-slate-300" />
          <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">
            Aún no hay mercados agregados
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Pulsa <strong>Agregar mercado</strong> arriba para crear tu primer cuadro de efectivo.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {markets.map((m) => {
              const bal = balances.byMarket.get(m.id) || { juridico: 0, personal: 0, total: 0 };
              const isSelected = activeMarket?.id === m.id;
              return (
                <div
                  key={m.id}
                  onClick={() => setSelectedId(m.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedId(m.id);
                  }}
                  className={`glass-card group relative flex cursor-pointer flex-col justify-between gap-3 rounded-2xl border p-4 text-left transition ${
                    isSelected
                      ? 'border-emerald-600 ring-2 ring-emerald-500/25'
                      : 'border-slate-200/80 hover:border-emerald-400/60 dark:border-white/10'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-extrabold leading-snug text-slate-800 dark:text-slate-100">
                      {m.name}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteMarket(m);
                      }}
                      className="rounded-lg p-1 text-slate-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                      title="Eliminar mercado"
                      aria-label={`Eliminar ${m.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div>
                    <p className="text-[11px] text-slate-500">Total efectivo</p>
                    <p
                      className={`mt-0.5 text-xl font-extrabold tabular-nums ${
                        bal.total < 0
                          ? 'text-rose-600'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {formatBs(bal.total)}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5 dark:border-white/10">
                    <div className="rounded-xl bg-indigo-50/70 px-2.5 py-1.5 dark:bg-indigo-950/30">
                      <p className="text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-300">
                        Jurídico
                      </p>
                      <p className="text-xs font-extrabold tabular-nums text-indigo-950 dark:text-indigo-100">
                        {formatBs(bal.juridico)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-sky-50/70 px-2.5 py-1.5 dark:bg-sky-950/30">
                      <p className="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-300">
                        Personal
                      </p>
                      <p className="text-xs font-extrabold tabular-nums text-sky-950 dark:text-sky-100">
                        {formatBs(bal.personal)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Panel de suma/resta dividido en Jurídico y Personal */}
          {activeMarket && (
            <form
              onSubmit={handleSubmitMovement}
              className="glass-card space-y-4 rounded-2xl p-4 md:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">Mercado seleccionado</p>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                    {activeMarket.name}
                  </h3>
                </div>

                <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs font-bold dark:border-white/10 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setMode('add')}
                    className={`rounded-lg px-3.5 py-1.5 transition ${
                      mode === 'add'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    + Sumar
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('sub')}
                    className={`rounded-lg px-3.5 py-1.5 transition ${
                      mode === 'sub'
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    − Restar
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                    Monto Jurídico (Bs.)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={juridicoStr}
                    onChange={(e) => setJuridicoStr(e.target.value)}
                    placeholder="0,00"
                    className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-2.5 text-sm font-extrabold tabular-nums outline-none focus:border-indigo-600 dark:border-indigo-500/30 dark:bg-slate-800"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-bold text-sky-700 dark:text-sky-300">
                    Monto Personal (Bs.)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={personalStr}
                    onChange={(e) => setPersonalStr(e.target.value)}
                    placeholder="0,00"
                    className="w-full rounded-xl border border-sky-200 bg-white px-3 py-2.5 text-sm font-extrabold tabular-nums outline-none focus:border-sky-600 dark:border-sky-500/30 dark:bg-slate-800"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="mb-1 block text-[11px] font-bold text-slate-500">
                    Motivo
                  </label>
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Ej. Cierre de caja, gasto, pago..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
                  />
                </div>
                <div className="flex items-end sm:col-span-2">
                  <button
                    type="submit"
                    disabled={busy || previewTotal <= 0}
                    className={`w-full rounded-xl px-4 py-2.5 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-45 ${
                      mode === 'add'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                  >
                    {mode === 'add' ? 'Sumar' : 'Restar'}
                  </button>
                </div>
              </div>

              {previewTotal > 0 && (
                <p className="text-[11px] font-semibold text-slate-500">
                  Total de este movimiento:{' '}
                  <strong className={mode === 'add' ? 'text-emerald-700' : 'text-rose-600'}>
                    {mode === 'add' ? '+' : '−'}
                    {formatBs(previewTotal)}
                  </strong>
                </p>
              )}
            </form>
          )}

          {/* Historial reciente compacto */}
          <div className="glass-card space-y-2 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Movimientos recientes
              </h3>
              <span className="text-[11px] text-slate-400">
                {activeHistory.length} registro{activeHistory.length === 1 ? '' : 's'}
              </span>
            </div>

            {activeHistory.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Sin movimientos todavía para este mercado.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/5">
                {activeHistory.map((h) => {
                  const isAdd = h.type === 'add';
                  const { juridico, personal, total } = getMovementSplit(h);
                  return (
                    <div
                      key={h.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold text-slate-800 dark:text-slate-100">
                          {h.reason}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                          <span>
                            {formatShortDateTime(h.createdAt)}
                            {h.createdBy ? ` · ${h.createdBy}` : ''}
                          </span>
                          {juridico > 0 && (
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-bold text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                              Jur: {formatBs(juridico)}
                            </span>
                          )}
                          {personal > 0 && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 font-bold text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                              Per: {formatBs(personal)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <span
                          className={`text-sm font-extrabold tabular-nums ${
                            isAdd ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {isAdd ? '+' : '−'}
                          {formatBs(total)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm('¿Eliminar este movimiento de efectivo?')) {
                              onDeleteMovement(h.id).catch((err) =>
                                onNotify(err instanceof Error ? err.message : 'Error', 'error')
                              );
                            }
                          }}
                          className="rounded-lg p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                          aria-label="Eliminar movimiento"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
