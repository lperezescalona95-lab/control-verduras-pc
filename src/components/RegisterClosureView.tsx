import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CreditCard,
  FileDown,
  FileSpreadsheet,
  FolderSync,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  RegisterClosureSummary,
  RegisterClosuresResponse,
  RegisterManualTicket,
  RegisterSystemPayment,
} from '../types';
import {
  apiDeleteRegisterReconciliation,
  apiGetRegisterClosures,
  apiGetRegisterTickets,
  apiSavePaymentMethodLabels,
  apiSaveRegisterReconciliation,
} from '../utils/lanClient';
import {
  exportDayClosuresToExcel,
  exportDayClosuresToPdf,
  exportRegisterClosureToExcel,
  exportRegisterClosureToPdf,
  exportTicketReconciliationToExcel,
  exportTicketReconciliationToPdf,
  matchRegisterTickets,
} from '../utils/registerClosureExport';
import { formatBs, formatCost, formatDateDisplay, generateId } from '../utils/storage';
import { useScrollLock } from '../utils/useScrollLock';

interface RegisterClosureViewProps {
  lanBaseUrl: string | null;
  canUpdateData: boolean;
  userName?: string;
  salesVersion: number;
  onOpenDataSync: () => void;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function typeBadge(type: 'Z' | 'X' | 'LIVE') {
  if (type === 'Z') {
    return (
      <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-800">
        Z
      </span>
    );
  }
  if (type === 'X') {
    return (
      <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[9px] font-extrabold text-sky-800">
        X
      </span>
    );
  }
  return (
    <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-800">
      VIVO
    </span>
  );
}

export const RegisterClosureView: React.FC<RegisterClosureViewProps> = ({
  lanBaseUrl,
  canUpdateData,
  userName = 'Usuario',
  salesVersion,
  onOpenDataSync,
  onNotify,
}) => {
  const [selectedDate, setSelectedDate] = useState('');
  const [mode, setMode] = useState<'all' | 'Z' | 'X' | 'LIVE'>('all');
  const [data, setData] = useState<RegisterClosuresResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const [selectedKey, setSelectedKey] = useState('');
  const [countedDraft, setCountedDraft] = useState<Record<string, string>>({});
  const [notesDraft, setNotesDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Modal de etiquetas personalizadas de medios de pago
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [labelsDraft, setLabelsDraft] = useState<Record<string, string>>({});
  const [savingLabels, setSavingLabels] = useState(false);

  // Modal de Conciliador de Tickets
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [ticketMethods, setTicketMethods] = useState<string[]>([]);
  const [ticketSystemPayments, setTicketSystemPayments] = useState<RegisterSystemPayment[]>([]);
  const [ticketManualList, setTicketManualList] = useState<RegisterManualTicket[]>([]);
  const [ticketLoading, setTicketLoading] = useState(false);
  const [ticketAmountInput, setTicketAmountInput] = useState('');
  const [ticketRefInput, setTicketRefInput] = useState('');
  const [ticketFilter, setTicketFilter] = useState<'all' | 'diff' | 'ok'>('all');
  const ticketInputRef = useRef<HTMLInputElement>(null);

  useScrollLock(labelsOpen);
  useScrollLock(ticketModalOpen);

  useEffect(() => {
    if (!lanBaseUrl) return;
    const controller = new AbortController();
    setLoading(true);
    apiGetRegisterClosures(lanBaseUrl, { date: selectedDate, mode }, controller.signal)
      .then((res) => {
        setData(res);
        if (!selectedDate && res.date) {
          setSelectedDate(res.date);
        }
        if (res.closures.length > 0) {
          setSelectedKey((prev) =>
            prev && res.closures.some((c) => c.key === prev) ? prev : res.closures[0].key
          );
        } else {
          setSelectedKey('');
        }
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        onNotify('No se pudieron cargar los cierres de caja.', 'error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [lanBaseUrl, selectedDate, mode, salesVersion, refreshNonce, onNotify]);

  const activeClosure: RegisterClosureSummary | null = useMemo(() => {
    if (!data) return null;
    return data.closures.find((c) => c.key === selectedKey) || data.closures[0] || null;
  }, [data, selectedKey]);

  // Sincronizar borradores al cambiar de caja seleccionada
  useEffect(() => {
    if (!activeClosure) {
      setCountedDraft({});
      setNotesDraft('');
      setDirty(false);
      return;
    }
    const nextDraft: Record<string, string> = {};
    for (const m of activeClosure.methods) {
      if (m.countedNative !== null && m.countedNative !== undefined) {
        nextDraft[m.key] = String(m.countedNative);
      } else {
        nextDraft[m.key] = '';
      }
    }
    setCountedDraft(nextDraft);
    setNotesDraft(activeClosure.reconciliation?.notes || '');
    setDirty(false);
  }, [activeClosure?.key, activeClosure?.reconciliation?.updatedAt]);

  // Cálculos en vivo con lo que el usuario está tipeando
  const liveCalc = useMemo(() => {
    if (!activeClosure || !data) {
      return { byMethod: {}, totalCountedBs: 0, totalDiffBs: 0, hasAny: false, status: 'pending' as const };
    }
    const rate = data.exchangeRate || 0;
    const byMethod: Record<
      string,
      { isCounted: boolean; countedNative: number; diffNative: number; countedBs: number; diffBs: number }
    > = {};
    let hasAny = false;
    let totalCountedBs = 0;
    let totalDiffBs = 0;

    for (const m of activeClosure.methods) {
      const raw = (countedDraft[m.key] ?? '').trim().replace(',', '.');
      if (raw === '') {
        byMethod[m.key] = { isCounted: false, countedNative: 0, diffNative: 0, countedBs: 0, diffBs: 0 };
        continue;
      }
      const num = Number.parseFloat(raw);
      if (!Number.isFinite(num) || num < 0) {
        byMethod[m.key] = { isCounted: false, countedNative: 0, diffNative: 0, countedBs: 0, diffBs: 0 };
        continue;
      }
      hasAny = true;
      const diffNative = round2(num - m.expectedNative);
      const countedBs = m.currency === 'USD' && rate > 0 ? round2(num * rate) : round2(num);
      const diffBs = m.currency === 'USD' && rate > 0 ? round2(diffNative * rate) : diffNative;
      totalCountedBs += countedBs;
      totalDiffBs += diffBs;
      byMethod[m.key] = { isCounted: true, countedNative: num, diffNative, countedBs, diffBs };
    }

    const status = !hasAny
      ? ('pending' as const)
      : Math.abs(totalDiffBs) <= 1.0
        ? ('balanced' as const)
        : ('diff' as const);

    return {
      byMethod,
      totalCountedBs: round2(totalCountedBs),
      totalDiffBs: round2(totalDiffBs),
      hasAny,
      status,
    };
  }, [activeClosure, data, countedDraft]);

  const handleSaveReconciliation = async () => {
    if (!lanBaseUrl || !activeClosure) return;
    setSaving(true);
    try {
      const countedByMethod: Record<string, number | null> = {};
      for (const m of activeClosure.methods) {
        const raw = (countedDraft[m.key] ?? '').trim().replace(',', '.');
        if (raw === '') {
          countedByMethod[m.key] = null;
        } else {
          const num = Number.parseFloat(raw);
          countedByMethod[m.key] = Number.isFinite(num) && num >= 0 ? round2(num) : null;
        }
      }
      await apiSaveRegisterReconciliation(lanBaseUrl, activeClosure.key, {
        countedByMethod,
        notes: notesDraft.trim(),
        updatedBy: userName,
      });
      setDirty(false);
      setRefreshNonce((n) => n + 1);
      onNotify(`Cuadre guardado para ${activeClosure.machineName}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error guardando el cuadre.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleClearReconciliation = async () => {
    if (!lanBaseUrl || !activeClosure) return;
    if (!window.confirm(`¿Limpiar los montos contados y tickets de ${activeClosure.machineName}?`)) return;
    try {
      await apiDeleteRegisterReconciliation(lanBaseUrl, activeClosure.key);
      setRefreshNonce((n) => n + 1);
      onNotify(`Cuadre de ${activeClosure.machineName} limpiado.`);
    } catch {
      onNotify('No se pudo limpiar el cuadre.', 'error');
    }
  };

  const openLabelsModal = () => {
    const next: Record<string, string> = {};
    if (activeClosure) {
      for (const m of activeClosure.methods) next[m.key] = m.label;
    }
    if (data?.paymentMethodLabels) {
      for (const [k, v] of Object.entries(data.paymentMethodLabels)) next[k] = v;
    }
    setLabelsDraft(next);
    setLabelsOpen(true);
  };

  const handleSaveLabels = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lanBaseUrl) return;
    setSavingLabels(true);
    try {
      await apiSavePaymentMethodLabels(lanBaseUrl, labelsDraft);
      setLabelsOpen(false);
      setRefreshNonce((n) => n + 1);
      onNotify('Nombres de medios de pago actualizados.');
    } catch {
      onNotify('No se pudieron guardar las etiquetas.', 'error');
    } finally {
      setSavingLabels(false);
    }
  };

  // Cargar tickets para el Conciliador
  const loadTicketsForMethods = async (closureKey: string, methods: string[]) => {
    if (!lanBaseUrl || methods.length === 0) return;
    setTicketLoading(true);
    try {
      const res = await apiGetRegisterTickets(lanBaseUrl, closureKey, methods);
      setTicketSystemPayments(res.systemPayments || []);
      setTicketManualList(res.manualTickets || []);
    } catch {
      onNotify('No se pudieron cargar los pagos de esta caja.', 'error');
    } finally {
      setTicketLoading(false);
    }
  };

  const openTicketModal = (initialMethodKey: string) => {
    if (!activeClosure) return;
    const initMethods = [initialMethodKey];
    setTicketMethods(initMethods);
    setTicketAmountInput('');
    setTicketRefInput('');
    setTicketFilter('all');
    setTicketModalOpen(true);
    loadTicketsForMethods(activeClosure.key, initMethods);
    setTimeout(() => ticketInputRef.current?.focus(), 80);
  };

  const handleToggleTicketMethod = (methodKey: string) => {
    if (!activeClosure) return;
    setTicketMethods((prev) => {
      const exists = prev.includes(methodKey);
      const next = exists ? prev.filter((k) => k !== methodKey) : [...prev, methodKey];
      if (next.length === 0) return prev;
      loadTicketsForMethods(activeClosure.key, next);
      return next;
    });
  };

  const handleAddManualTicket = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number.parseFloat(ticketAmountInput.trim().replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) {
      onNotify('Ingresa un monto de ticket válido.', 'error');
      return;
    }
    const primaryMethod = ticketMethods[0] || 'debito';
    const newTicket: RegisterManualTicket = {
      id: generateId(),
      amount: round2(num),
      ref: ticketRefInput.trim() || undefined,
      methodKey: primaryMethod,
      createdAt: new Date().toISOString(),
    };
    setTicketManualList((prev) => [...prev, newTicket]);
    setTicketAmountInput('');
    setTicketRefInput('');
    ticketInputRef.current?.focus();
  };

  const handleRemoveManualTicket = (id: string) => {
    setTicketManualList((prev) => prev.filter((t) => t.id !== id));
  };

  const ticketMatch = useMemo(
    () => matchRegisterTickets(ticketSystemPayments, ticketManualList),
    [ticketSystemPayments, ticketManualList]
  );

  const visibleMatchRows = useMemo(() => {
    if (ticketFilter === 'diff') return ticketMatch.rows.filter((r) => r.status !== 'matched');
    if (ticketFilter === 'ok') return ticketMatch.rows.filter((r) => r.status === 'matched' || r.status === 'matched_tol');
    return ticketMatch.rows;
  }, [ticketMatch.rows, ticketFilter]);

  const ticketCurrency: 'BS' | 'USD' = useMemo(() => {
    if (!activeClosure || ticketMethods.length === 0) return 'BS';
    const first = activeClosure.methods.find((m) => m.key === ticketMethods[0]);
    return first?.currency === 'USD' && ticketMethods.length === 1 ? 'USD' : 'BS';
  }, [activeClosure, ticketMethods]);

  const ticketMethodsLabel = useMemo(() => {
    if (!activeClosure) return 'Tickets';
    return ticketMethods
      .map((mk) => activeClosure.methods.find((m) => m.key === mk)?.label || mk)
      .join(' + ');
  }, [activeClosure, ticketMethods]);

  const handleApplyTicketsToClosure = async () => {
    if (!lanBaseUrl || !activeClosure) return;
    setSaving(true);
    try {
      const prevTicketsByMethod = { ...(activeClosure.reconciliation?.ticketsByMethod || {}) };
      const primaryKey = ticketMethods[0];
      for (const mk of ticketMethods) {
        prevTicketsByMethod[mk] = ticketManualList.filter(
          (t) => (t.methodKey || primaryKey) === mk
        );
      }

      const prevCounted = { ...(activeClosure.reconciliation?.countedByMethod || {}) };
      for (const m of activeClosure.methods) {
        const raw = (countedDraft[m.key] ?? '').trim().replace(',', '.');
        if (raw !== '' && Number.isFinite(Number.parseFloat(raw))) {
          prevCounted[m.key] = round2(Number.parseFloat(raw));
        }
      }
      // Si se concilio un solo medio, aplicar la suma de tickets directamente a ese medio
      if (ticketMethods.length === 1) {
        prevCounted[primaryKey] = ticketMatch.stats.ticketsTotal;
      }

      await apiSaveRegisterReconciliation(lanBaseUrl, activeClosure.key, {
        countedByMethod: prevCounted,
        ticketsByMethod: prevTicketsByMethod,
        notes: notesDraft.trim(),
        updatedBy: userName,
      });
      setRefreshNonce((n) => n + 1);
      setTicketModalOpen(false);
      onNotify(
        ticketMethods.length === 1
          ? `Tickets guardados y suma (${ticketCurrency === 'USD' ? formatCost(ticketMatch.stats.ticketsTotal) : formatBs(ticketMatch.stats.ticketsTotal)}) aplicada al cuadre.`
          : 'Tickets combinados guardados en el cuadre.'
      );
    } catch {
      onNotify('Error guardando la conciliación de tickets.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportClosure = async (kind: 'pdf' | 'excel') => {
    if (!activeClosure || !data) return;
    setExporting(true);
    try {
      const res =
        kind === 'pdf'
          ? await exportRegisterClosureToPdf(activeClosure, data.exchangeRate)
          : await exportRegisterClosureToExcel(activeClosure, data.exchangeRate);
      onNotify(`${kind.toUpperCase()} generado: ${res.fileName}`);
    } catch {
      onNotify('Error exportando el cuadre de caja.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportDay = async (kind: 'pdf' | 'excel') => {
    if (!data || data.closures.length === 0) return;
    setExporting(true);
    try {
      const res =
        kind === 'pdf'
          ? await exportDayClosuresToPdf(data)
          : await exportDayClosuresToExcel(data);
      onNotify(`${kind.toUpperCase()} del día generado: ${res.fileName}`);
    } catch {
      onNotify('Error exportando el resumen del día.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const fmtMethod = (currency: 'BS' | 'USD', val: number) =>
    currency === 'USD' ? formatCost(val) : formatBs(val);

  return (
    <div className="space-y-4 pb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-cyan-500/12 text-cyan-700 dark:text-cyan-300">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Cuadre de Cajas y Puntos de Venta
            </h2>
            <p className="text-xs text-slate-500">
              Cortes X, Cierres Z, medios de pago de A2 y conciliador de tickets físicos
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openLabelsModal}
            className="flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Nombres medios
          </button>
          <button
            type="button"
            disabled={exporting || !data || data.closures.length === 0}
            onClick={() => handleExportDay('pdf')}
            className="flex items-center gap-1.5 rounded-2xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <FileDown className="h-3.5 w-3.5" />
            PDF Día
          </button>
          <button
            type="button"
            disabled={exporting || !data || data.closures.length === 0}
            onClick={() => handleExportDay('excel')}
            className="flex items-center gap-1.5 rounded-2xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel Día
          </button>
          {canUpdateData && (
            <button
              type="button"
              onClick={onOpenDataSync}
              className="flex items-center gap-1.5 rounded-2xl bg-cyan-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-cyan-800"
            >
              <FolderSync className="h-4 w-4" />
              Actualizar data
            </button>
          )}
        </div>
      </div>

      {/* Filters Bar */}
      <div className="glass-card flex flex-wrap items-end justify-between gap-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
              Fecha
            </label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold outline-none focus:border-cyan-600 dark:border-white/10 dark:bg-slate-800"
            />
          </div>

          {data && data.availableDates.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {data.availableDates.slice(0, 5).map((dt) => (
                <button
                  key={dt}
                  type="button"
                  onClick={() => setSelectedDate(dt)}
                  className={`flex items-center gap-1 rounded-xl border px-2.5 py-2 text-[11px] font-bold transition ${
                    selectedDate === dt
                      ? 'border-cyan-700 bg-cyan-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <Calendar className="h-3 w-3" />
                  {formatDateDisplay(dt)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-bold dark:border-white/10 dark:bg-slate-800">
          {(
            [
              ['all', 'Todos'],
              ['Z', 'Cierres Z'],
              ['X', 'Cortes X'],
              ['LIVE', 'En Vivo'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setMode(k)}
              className={`rounded-lg px-2.5 py-1.5 transition ${
                mode === k
                  ? 'bg-white text-cyan-800 shadow-2xs dark:bg-cyan-700 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Warning banner when BLOBs haven't been copied yet */}
      {data && !data.hasPaymentBlobs && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300/80 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p>
            <strong>Faltan archivos de pagos de A2 para el desglose ticket por ticket.</strong>{' '}
            Copia también <code>SOperacionInv.blb</code> (o <code>.bbk</code>),{' '}
            <code>SCierresCaja.dat</code> y <code>SFormasPago.dat</code> (y opcionales{' '}
            <code>SInstitucion.dat</code> / <code>Susuarios.dat</code>) desde{' '}
            <code>Empre001\Data</code> y pulsa <strong>&quot;Actualizar data&quot;</strong>.
          </p>
        </div>
      )}

      {/* Day Summary KPIs */}
      {data && data.closures.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Cajas / Turnos</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-slate-100">
              {data.summary.closuresCount}
            </p>
            <p className="mt-0.5 text-[10px] text-slate-500">
              Z: {data.summary.zCount} · X: {data.summary.xCount} · Vivo: {data.summary.liveCount}
            </p>
          </div>
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Total Sistema A2</p>
            <p className="mt-1 text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
              {formatBs(data.summary.totalSystemBs)}
            </p>
            <p className="mt-0.5 text-[10px] text-slate-500">
              {data.summary.totalInvoices.toLocaleString('es-VE')} facturas
            </p>
          </div>
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Progreso de Cuadres</p>
            <p className="mt-1 text-base font-extrabold text-emerald-700 dark:text-emerald-300">
              {data.summary.balancedCount} ok ·{' '}
              <span className="text-rose-600">{data.summary.diffCount} dif.</span> ·{' '}
              <span className="text-slate-500">{data.summary.pendingCount} pend.</span>
            </p>
          </div>
          <div className="glass-card rounded-2xl p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Diferencia Neta Día</p>
            <p
              className={`mt-1 text-lg font-extrabold tabular-nums ${
                Math.abs(data.summary.totalDiffBs) <= 1
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : data.summary.totalDiffBs < 0
                    ? 'text-rose-600'
                    : 'text-amber-600'
              }`}
            >
              {formatBs(data.summary.totalDiffBs)}
            </p>
          </div>
        </div>
      )}

      {/* Main Master-Detail */}
      {loading && !data ? (
        <div className="glass-card flex items-center justify-center gap-2 rounded-2xl py-16 text-xs text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-cyan-700" />
          Cargando cierres de caja...
        </div>
      ) : !data || data.closures.length === 0 ? (
        <div className="glass-card flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 py-14 text-center dark:border-white/10">
          <CreditCard className="h-10 w-10 text-slate-300" />
          <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">
            No hay cierres ni facturas de caja para esta fecha
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            Selecciona otra fecha o actualiza la data desde la carpeta de A2.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left list of registers */}
          <div className="glass-card space-y-2 rounded-2xl p-3 lg:col-span-4 xl:col-span-3">
            <p className="px-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
              Cajas del {formatDateDisplay(data.date)} ({data.closures.length})
            </p>
            <div className="max-h-[600px] space-y-1.5 overflow-y-auto pr-1">
              {data.closures.map((c) => {
                const isSelected = activeClosure?.key === c.key;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setSelectedKey(c.key)}
                    className={`w-full rounded-xl border p-2.5 text-left transition ${
                      isSelected
                        ? 'border-cyan-600 bg-cyan-50/90 shadow-2xs dark:border-cyan-500/60 dark:bg-cyan-950/40'
                        : 'border-slate-200/80 bg-white hover:bg-slate-50 dark:border-white/10 dark:bg-slate-900 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {typeBadge(c.type)}
                        <span className="truncate text-xs font-extrabold text-slate-900 dark:text-slate-100">
                          {c.machineName}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ${
                          c.status === 'balanced'
                            ? 'bg-emerald-100 text-emerald-800'
                            : c.status === 'diff'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {c.status === 'balanced'
                          ? 'Cuadrada'
                          : c.status === 'diff'
                            ? formatBs(c.totalDiffBs)
                            : 'Pendiente'}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-[10px] text-slate-500">
                      {c.userName} · {c.invoicesCount} fac · {formatBs(c.systemTotalBs)}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right detail panel */}
          {activeClosure && (
            <div className="glass-card space-y-4 rounded-2xl p-4 lg:col-span-8 xl:col-span-9">
              {/* Closure Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/80 pb-3 dark:border-white/10">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {typeBadge(activeClosure.type)}
                    <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                      {activeClosure.machineName}
                    </h3>
                    {activeClosure.cierreFiscal > 0 && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        Fiscal #{activeClosure.cierreFiscal}
                      </span>
                    )}
                    {activeClosure.excludedDocsCount > 0 && (
                      <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        {activeClosure.excludedDocsCount} excluidas en Auditoría
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Cajero: <strong>{activeClosure.userName}</strong> · Horario:{' '}
                    {activeClosure.startTime || '—'} a {activeClosure.endTime || '—'} · Facturas:{' '}
                    <strong>{activeClosure.invoicesCount}</strong> (#{activeClosure.docStart} → #
                    {activeClosure.docEnd})
                    {data.exchangeRate > 0 && ` · Tasa: ${formatBs(data.exchangeRate)}/$`}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => handleExportClosure('pdf')}
                    className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    PDF Caja
                  </button>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => handleExportClosure('excel')}
                    className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Excel Caja
                  </button>
                </div>
              </div>

              {/* Live Totals */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-slate-800/40">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Total Sistema A2</p>
                  <p className="mt-0.5 text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatBs(activeClosure.systemTotalBs)}
                  </p>
                </div>
                <div className="rounded-2xl border border-cyan-200 bg-cyan-50/70 p-3 dark:border-cyan-500/30 dark:bg-cyan-950/30">
                  <p className="text-[10px] font-bold uppercase text-cyan-700 dark:text-cyan-300">
                    Total Contado / Lotes
                  </p>
                  <p className="mt-0.5 text-lg font-extrabold tabular-nums text-cyan-900 dark:text-cyan-100">
                    {liveCalc.hasAny ? formatBs(liveCalc.totalCountedBs) : '—'}
                  </p>
                </div>
                <div
                  className={`rounded-2xl border p-3 ${
                    liveCalc.status === 'balanced'
                      ? 'border-emerald-300 bg-emerald-50/80 dark:border-emerald-500/30 dark:bg-emerald-950/30'
                      : liveCalc.status === 'diff'
                        ? liveCalc.totalDiffBs < 0
                          ? 'border-rose-300 bg-rose-50/80 dark:border-rose-500/30 dark:bg-rose-950/30'
                          : 'border-amber-300 bg-amber-50/80 dark:border-amber-500/30 dark:bg-amber-950/30'
                        : 'border-slate-200 bg-slate-50/70 dark:border-white/10 dark:bg-slate-800/40'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">
                    {liveCalc.status === 'balanced'
                      ? 'CUADRADA'
                      : liveCalc.status === 'diff'
                        ? liveCalc.totalDiffBs < 0
                          ? 'FALTANTE'
                          : 'SOBRANTE'
                        : 'Pendiente de conteo'}
                  </p>
                  <p
                    className={`mt-0.5 text-lg font-extrabold tabular-nums ${
                      liveCalc.status === 'balanced'
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : liveCalc.status === 'diff'
                          ? liveCalc.totalDiffBs < 0
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-amber-700 dark:text-amber-300'
                          : 'text-slate-400'
                    }`}
                  >
                    {liveCalc.hasAny ? formatBs(liveCalc.totalDiffBs) : '—'}
                  </p>
                </div>
              </div>

              {/* Payment Methods Table */}
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10">
                <table className="w-full min-w-[740px] text-left text-xs">
                  <thead className="bg-[#1e3a5f] text-[11px] font-bold text-white">
                    <tr>
                      <th className="px-3 py-2.5">Medio de Pago</th>
                      <th className="px-3 py-2.5 text-center">Pagos</th>
                      <th className="px-3 py-2.5 text-right">Sistema A2</th>
                      <th className="px-3 py-2.5 text-right">Contado / Lote</th>
                      <th className="px-3 py-2.5 text-right">Diferencia</th>
                      <th className="px-3 py-2.5 text-center">Tickets</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
                    {activeClosure.methods.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">
                          No hay detalle de medios de pago cargado para esta caja. Copia{' '}
                          <code>SOperacionInv.blb</code> y actualiza la data.
                        </td>
                      </tr>
                    ) : (
                      activeClosure.methods.map((m) => {
                        const live = liveCalc.byMethod[m.key];
                        const isOk = live?.isCounted && Math.abs(live.diffBs) <= 1.0;
                        const isShort = live?.isCounted && live.diffBs < -1.0;
                        const isOver = live?.isCounted && live.diffBs > 1.0;

                        return (
                          <tr key={m.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="px-3 py-2.5">
                              <p className="font-bold text-slate-800 dark:text-slate-100">
                                {m.label}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                {m.currency === 'USD' ? 'En Dólares ($)' : 'En Bolívares (Bs.)'}
                                {m.bankNames.length > 0 ? ` · ${m.bankNames.join(', ')}` : ''}
                                {m.vueltoBs > 0 ? ` · Vuelto restado: ${formatBs(m.vueltoBs)}` : ''}
                                {m.igtfUsd > 0 ? ` · Incl. IGTF: ${formatCost(m.igtfUsd)}` : ''}
                              </p>
                            </td>
                            <td className="px-3 py-2.5 text-center font-semibold tabular-nums text-slate-600">
                              {m.count > 0 ? m.count : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              <p className="font-extrabold text-slate-900 dark:text-slate-100">
                                {fmtMethod(m.currency, m.expectedNative)}
                              </p>
                              {m.currency === 'USD' && (
                                <p className="text-[10px] text-slate-400">{formatBs(m.expectedBs)}</p>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                placeholder={m.currency === 'USD' ? '0.00 $' : '0.00 Bs'}
                                value={countedDraft[m.key] ?? ''}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setCountedDraft((prev) => ({ ...prev, [m.key]: v }));
                                  setDirty(true);
                                }}
                                className="w-36 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-right text-xs font-extrabold tabular-nums outline-none focus:border-cyan-600 focus:bg-white dark:border-white/10 dark:bg-slate-800"
                              />
                            </td>
                            <td className="px-3 py-2.5 text-right font-extrabold tabular-nums">
                              {live?.isCounted ? (
                                <span
                                  className={
                                    isOk
                                      ? 'text-emerald-700'
                                      : isShort
                                        ? 'text-rose-600'
                                        : isOver
                                          ? 'text-amber-600'
                                          : ''
                                  }
                                >
                                  {fmtMethod(m.currency, live.diffNative)}
                                </span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              {m.hasTicketDetail ? (
                                <button
                                  type="button"
                                  onClick={() => openTicketModal(m.key)}
                                  className="inline-flex items-center gap-1 rounded-xl border border-cyan-300 bg-cyan-50 px-2.5 py-1.5 text-[10px] font-bold text-cyan-800 hover:bg-cyan-100 dark:border-cyan-500/30 dark:bg-cyan-950/40 dark:text-cyan-200"
                                >
                                  <Search className="h-3 w-3" />
                                  Conciliar ({m.count})
                                  {m.ticketsCount > 0 && (
                                    <span className="rounded bg-cyan-700 px-1 text-[9px] text-white">
                                      {m.ticketsCount}
                                    </span>
                                  )}
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-400">Sin .blb</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Notes & Save */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="flex-1">
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Nota del supervisor / observación
                  </label>
                  <input
                    type="text"
                    value={notesDraft}
                    onChange={(e) => {
                      setNotesDraft(e.target.value);
                      setDirty(true);
                    }}
                    placeholder="Ej. Faltó 1 voucher en punto débito, se verificó en lote..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-cyan-600 dark:border-white/10 dark:bg-slate-800"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeClosure.reconciliation && (
                    <button
                      type="button"
                      onClick={handleClearReconciliation}
                      className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-rose-50 hover:text-rose-700 dark:border-white/10 dark:bg-slate-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Limpiar
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveReconciliation}
                    className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition disabled:opacity-50 ${
                      dirty ? 'bg-cyan-700 hover:bg-cyan-800' : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                  >
                    <Save className="h-4 w-4" />
                    {saving ? 'Guardando...' : dirty ? 'Guardar Cuadre *' : 'Guardar Cuadre'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal Conciliador de Tickets */}
      {ticketModalOpen && activeClosure && (
        <div
          onClick={() => setTicketModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/60 p-3 backdrop-blur-xs md:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-card flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden overscroll-contain rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-white/10">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Conciliador de Tickets — {activeClosure.machineName}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {ticketMethodsLabel} · Carga los montos de tus tickets físicos (Enter) para
                  cruzarlos 1-a-1 contra A2.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTicketModalOpen(false)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
              {/* Selector de uno o varios medios (útil si Biopago/Pago Móvil se mezclan) */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase text-slate-400">Medios:</span>
                {activeClosure.methods
                  .filter((m) => m.hasTicketDetail)
                  .map((m) => {
                    const checked = ticketMethods.includes(m.key);
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => handleToggleTicketMethod(m.key)}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                          checked
                            ? 'border-cyan-700 bg-cyan-700 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {m.label} ({m.count})
                      </button>
                    );
                  })}
              </div>

              {/* Quick ticket entry form */}
              <form
                onSubmit={handleAddManualTicket}
                className="flex flex-wrap items-end gap-2 rounded-2xl border border-cyan-200 bg-cyan-50/70 p-3 dark:border-cyan-500/30 dark:bg-cyan-950/30"
              >
                <div className="min-w-[160px] flex-1">
                  <label className="mb-1 block text-[10px] font-bold uppercase text-cyan-900 dark:text-cyan-200">
                    Monto del ticket ({ticketCurrency === 'USD' ? '$' : 'Bs.'})
                  </label>
                  <input
                    ref={ticketInputRef}
                    type="number"
                    step="any"
                    min="0.01"
                    required
                    placeholder="Ej. 1429.97"
                    value={ticketAmountInput}
                    onChange={(e) => setTicketAmountInput(e.target.value)}
                    className="w-full rounded-xl border border-cyan-300 bg-white px-3 py-2 text-sm font-extrabold tabular-nums outline-none focus:border-cyan-700 dark:bg-slate-900"
                  />
                </div>
                <div className="w-40">
                  <label className="mb-1 block text-[10px] font-bold uppercase text-cyan-900 dark:text-cyan-200">
                    Ref. / Lote (opc.)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. 004521"
                    value={ticketRefInput}
                    onChange={(e) => setTicketRefInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-cyan-700 dark:border-white/10 dark:bg-slate-900"
                  />
                </div>
                <button
                  type="submit"
                  className="flex items-center gap-1.5 rounded-xl bg-cyan-700 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-800"
                >
                  <Plus className="h-4 w-4" />
                  Agregar (Enter)
                </button>
              </form>

              {/* Match KPIs */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-center">
                  <p className="text-[10px] font-bold text-emerald-800">Cuadrados</p>
                  <p className="text-base font-extrabold text-emerald-900">
                    {ticketMatch.stats.matchedCount + ticketMatch.stats.matchedTolCount}
                  </p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-center">
                  <p className="text-[10px] font-bold text-rose-800">En A2 sin ticket</p>
                  <p className="text-base font-extrabold text-rose-900">
                    {ticketMatch.stats.missingTicketCount} ·{' '}
                    {fmtMethod(ticketCurrency, ticketMatch.stats.missingTicketTotal)}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-center">
                  <p className="text-[10px] font-bold text-amber-800">Voucher sin A2</p>
                  <p className="text-base font-extrabold text-amber-900">
                    {ticketMatch.stats.extraTicketCount} ·{' '}
                    {fmtMethod(ticketCurrency, ticketMatch.stats.extraTicketTotal)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-center">
                  <p className="text-[10px] font-bold text-slate-600">Diferencia Neta</p>
                  <p
                    className={`text-base font-extrabold tabular-nums ${
                      Math.abs(ticketMatch.stats.netDiff) <= 0.5
                        ? 'text-emerald-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {fmtMethod(ticketCurrency, ticketMatch.stats.netDiff)}
                  </p>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex gap-1">
                  {(
                    [
                      ['all', `Todos (${ticketMatch.rows.length})`],
                      [
                        'diff',
                        `Solo diferencias (${ticketMatch.stats.missingTicketCount + ticketMatch.stats.extraTicketCount})`,
                      ],
                      [
                        'ok',
                        `Cuadrados (${ticketMatch.stats.matchedCount + ticketMatch.stats.matchedTolCount})`,
                      ],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setTicketFilter(k)}
                      className={`rounded-lg border px-2.5 py-1 font-bold ${
                        ticketFilter === k
                          ? 'border-slate-800 bg-slate-800 text-white'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <span className="font-bold text-slate-600">
                  A2: {fmtMethod(ticketCurrency, ticketMatch.stats.systemTotal)} | Tickets:{' '}
                  {fmtMethod(ticketCurrency, ticketMatch.stats.ticketsTotal)}
                </span>
              </div>

              {/* Results Table */}
              <div className="max-h-72 overflow-auto rounded-2xl border border-slate-200 dark:border-white/10">
                {ticketLoading ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    <Loader2 className="mx-auto mb-1 h-4 w-4 animate-spin text-cyan-700" />
                    Cargando pagos de A2...
                  </div>
                ) : (
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead className="sticky top-0 bg-[#1e3a5f] text-[10px] font-bold text-white">
                      <tr>
                        <th className="px-3 py-2">Estado</th>
                        <th className="px-3 py-2">Factura A2</th>
                        <th className="px-3 py-2">Hora</th>
                        <th className="px-3 py-2">Medio / Ref.</th>
                        <th className="px-3 py-2 text-right">Monto A2</th>
                        <th className="px-3 py-2 text-right">Ticket Físico</th>
                        <th className="px-3 py-2 text-right">Dif.</th>
                        <th className="w-10 px-2 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
                      {visibleMatchRows.map((row) => (
                        <tr
                          key={row.id}
                          className={
                            row.status === 'missing_ticket'
                              ? 'bg-rose-50/70 dark:bg-rose-950/25'
                              : row.status === 'extra_ticket'
                                ? 'bg-amber-50/70 dark:bg-amber-950/25'
                                : ''
                          }
                        >
                          <td className="px-3 py-2">
                            {row.status === 'matched' || row.status === 'matched_tol' ? (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                <CheckCircle2 className="h-3 w-3" />
                                {row.status === 'matched_tol' ? 'Redondeo' : 'Cuadrado'}
                              </span>
                            ) : row.status === 'missing_ticket' ? (
                              <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                Sin ticket
                              </span>
                            ) : (
                              <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                Sin factura
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-extrabold">
                            {row.system ? `#${row.system.docNumber}` : '—'}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-slate-500">
                            {row.system?.timeStr || '—'}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-slate-600">
                            {row.system?.methodLabel || ''}
                            {row.manual?.ref ? ` (Ref: ${row.manual.ref})` : ''}
                          </td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums">
                            {row.system ? fmtMethod(ticketCurrency, row.system.physicalAmount) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums">
                            {row.manual ? fmtMethod(ticketCurrency, row.manual.amount) : '—'}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-extrabold tabular-nums ${
                              Math.abs(row.diff) <= 0.5 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {fmtMethod(ticketCurrency, row.diff)}
                          </td>
                          <td className="px-2 py-2 text-center">
                            {row.manual && (
                              <button
                                type="button"
                                onClick={() => handleRemoveManualTicket(row.manual!.id)}
                                className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600"
                                title="Quitar ticket cargado"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 px-5 py-3.5 dark:border-white/10">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportTicketReconciliationToPdf({
                      closure: activeClosure,
                      methodLabel: ticketMethodsLabel,
                      currency: ticketCurrency,
                      match: ticketMatch,
                    })
                      .then((r) => onNotify(`PDF generado: ${r.fileName}`))
                      .catch(() => onNotify('Error exportando PDF.', 'error'))
                  }
                  className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  PDF Tickets
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportTicketReconciliationToExcel({
                      closure: activeClosure,
                      methodLabel: ticketMethodsLabel,
                      currency: ticketCurrency,
                      match: ticketMatch,
                    })
                      .then((r) => onNotify(`Excel generado: ${r.fileName}`))
                      .catch(() => onNotify('Error exportando Excel.', 'error'))
                  }
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Excel Tickets
                </button>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={handleApplyTicketsToClosure}
                className="flex items-center gap-1.5 rounded-xl bg-cyan-700 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-800 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {ticketMethods.length === 1
                  ? 'Aplicar suma al Cuadre y Guardar'
                  : 'Guardar Tickets'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Editar Nombres de Medios de Pago */}
      {labelsOpen && (
        <div
          onClick={() => setLabelsOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/55 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={handleSaveLabels}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Nombres de medios de pago
                </h3>
                <p className="text-[11px] text-slate-500">
                  Personaliza cómo se muestran los medios en el Cuadre de Cajas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLabelsOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {Object.entries(labelsDraft).map(([k, val]) => (
                <div key={k}>
                  <label className="mb-0.5 block text-[10px] font-bold text-slate-400">{k}</label>
                  <input
                    type="text"
                    value={val}
                    onChange={(e) => setLabelsDraft((prev) => ({ ...prev, [k]: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold outline-none focus:border-cyan-600 focus:bg-white dark:border-white/10 dark:bg-slate-800"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLabelsOpen(false)}
                className="rounded-xl px-3.5 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingLabels}
                className="rounded-xl bg-cyan-700 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-800 disabled:opacity-50"
              >
                {savingLabels ? 'Guardando...' : 'Guardar nombres'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
