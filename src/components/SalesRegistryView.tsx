import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  DollarSign,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  FolderSync,
  Loader2,
  ReceiptText,
  RotateCcw,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type {
  A2CatalogMeta,
  ExchangeRatesPayload,
  SalesAuditResponse,
  SalesClientSummary,
  SalesDocDetail,
  SalesDocSummary,
  SalesDocsTotals,
  SalesHistoryMeta,
  SalesSummaryItem,
  SalesSummaryTotals,
} from '../types';
import {
  apiBulkExcludeSalesDocs,
  apiDeleteExchangeRate,
  apiExcludeSalesDoc,
  apiGetExchangeRates,
  apiGetSalesAudit,
  apiGetSalesClients,
  apiGetSalesDocDetail,
  apiGetSalesDocs,
  apiGetSalesExport,
  apiGetSalesSummary,
  apiRestoreSalesDoc,
  apiSaveExchangeRate,
} from '../utils/lanClient';
import {
  exportSalesAuditToExcel,
  exportSalesAuditToPdf,
  exportSalesDocToExcel,
  exportSalesDocToPdf,
  exportSalesToExcel,
  exportSalesToPdf,
} from '../utils/salesExport';
import {
  formatBs,
  formatCost,
  formatDateDisplay,
  formatQuantity,
  getTodayISO,
} from '../utils/storage';
import { useScrollLock } from '../utils/useScrollLock';
import { SearchablePicker } from './SearchablePicker';

interface SalesRegistryViewProps {
  lanBaseUrl: string | null;
  canUpdateData: boolean;
  canAuditSales?: boolean;
  userName?: string;
  a2Meta: A2CatalogMeta | null;
  salesMeta: SalesHistoryMeta | null;
  salesVersion: number;
  onOpenDataSync: () => void;
  onOpenProductProfile?: (code: string) => void;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

const PAGE_SIZE = 50;

function subtractDaysISO(isoDate: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const ms = Date.parse(`${isoDate}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms - days * 86_400_000).toISOString().slice(0, 10);
}

interface ExcludeDialogTarget {
  key: string;
  docNumber: string;
  date: string;
  totalBs: number;
  defaultReason: string;
}

export const SalesRegistryView: React.FC<SalesRegistryViewProps> = ({
  lanBaseUrl,
  canUpdateData,
  canAuditSales = true,
  userName = 'Usuario',
  a2Meta,
  salesMeta,
  salesVersion,
  onOpenDataSync,
  onOpenProductProfile,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<'productos' | 'documentos' | 'auditoria'>('productos');
  const [auditSubTab, setAuditSubTab] = useState<'duplicadas' | 'incompletas' | 'excluidas'>(
    'duplicadas'
  );
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const lastMaxDateRef = useRef<string>('');
  const [channel, setChannel] = useState<'all' | 'caja' | 'nota'>('all');
  const [category, setCategory] = useState('all');
  const [includeExcluded, setIncludeExcluded] = useState(true);

  // Filtros separados para Empresas vs Clientes
  const [selectedEmpresa, setSelectedEmpresa] = useState('all');
  const [selectedCliente, setSelectedCliente] = useState('all');
  const [clients, setClients] = useState<SalesClientSummary[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);

  // Tasas de cambio por fecha
  const [rates, setRates] = useState<ExchangeRatesPayload>({
    manual: {},
    auto: {},
    effective: {},
  });
  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [rateDateInput, setRateDateInput] = useState(() => getTodayISO());
  const [rateValueInput, setRateValueInput] = useState('');
  const [savingRate, setSavingRate] = useState(false);

  // Estado vista Por Producto
  const [items, setItems] = useState<SalesSummaryItem[]>([]);
  const [totals, setTotals] = useState<SalesSummaryTotals>({
    productsCount: 0,
    cajaQty: 0,
    notaQty: 0,
    totalQty: 0,
    estimatedUsd: 0,
    estimatedBs: 0,
  });

  // Estado vista Por Facturas / Notas
  const [docs, setDocs] = useState<SalesDocSummary[]>([]);
  const [docsTotals, setDocsTotals] = useState<SalesDocsTotals>({
    docsCount: 0,
    facturasCount: 0,
    notasCount: 0,
    totalQty: 0,
    totalUsd: 0,
    totalBs: 0,
  });

  // Estado vista Auditoría y Duplicadas
  const [auditData, setAuditData] = useState<SalesAuditResponse | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditRefreshNonce, setAuditRefreshNonce] = useState(0);
  const [bulkExcluding, setBulkExcluding] = useState(false);

  // Modal de detalle y modal de exclusión
  const [docDetail, setDocDetail] = useState<SalesDocDetail | null>(null);
  const [loadingDocDetail, setLoadingDocDetail] = useState(false);
  const [excludeTarget, setExcludeTarget] = useState<ExcludeDialogTarget | null>(null);
  const [excludeReason, setExcludeReason] = useState('');
  const [savingExclusion, setSavingExclusion] = useState(false);

  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Bloquear scroll del fondo cuando hay modales abiertos
  useScrollLock(Boolean(loadingDocDetail || docDetail));
  useScrollLock(rateModalOpen);
  useScrollLock(Boolean(excludeTarget));

  useEffect(() => {
    if (!docDetail && !loadingDocDetail && !rateModalOpen && !excludeTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (excludeTarget) setExcludeTarget(null);
        else if (rateModalOpen) setRateModalOpen(false);
        else {
          setDocDetail(null);
          setLoadingDocDetail(false);
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [docDetail, loadingDocDetail, rateModalOpen, excludeTarget]);

  useEffect(() => {
    if (!salesMeta?.maxDate) return;
    const prevMax = lastMaxDateRef.current;
    lastMaxDateRef.current = salesMeta.maxDate;

    if (!endDate) {
      setStartDate(salesMeta.maxDate);
      setEndDate(salesMeta.maxDate);
      return;
    }

    if (prevMax && salesMeta.maxDate > prevMax && endDate === prevMax) {
      setEndDate(salesMeta.maxDate);
      if (startDate === prevMax) {
        setStartDate(salesMeta.maxDate);
      }
    }
  }, [salesMeta?.maxDate, startDate, endDate]);

  useEffect(() => {
    if (!lanBaseUrl) return;
    apiGetExchangeRates(lanBaseUrl)
      .then((res) => {
        if (res && typeof res === 'object') {
          setRates({
            manual: res.manual || {},
            auto: res.auto || {},
            effective: res.effective || {},
          });
        }
      })
      .catch(() => {
        // opcional
      });
  }, [lanBaseUrl, salesVersion]);

  useEffect(() => {
    if (!lanBaseUrl || !salesMeta?.totalDays) return;
    apiGetSalesClients(lanBaseUrl)
      .then((res) => setClients(Array.isArray(res) ? res : []))
      .catch(() => {
        // opcional
      });
  }, [lanBaseUrl, salesMeta?.totalDays, salesVersion]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(searchQuery);
      setPage(1);
    }, 180);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const activeClientFilter =
    selectedEmpresa !== 'all'
      ? selectedEmpresa
      : selectedCliente !== 'all'
        ? selectedCliente
        : 'all';

  const empresaOptions = useMemo(
    () =>
      clients
        .filter((c) => c.entityType === 'empresa')
        .map((c) => ({
          value: c.name,
          label: c.name,
          sublabel: c.rif || (c.notasCount > 0 ? `${c.notasCount} notas` : undefined),
          badge: c.count,
          keywords: `${c.rif} empresa`,
        })),
    [clients]
  );

  const clienteOptions = useMemo(
    () =>
      clients
        .filter((c) => c.entityType !== 'empresa')
        .map((c) => ({
          value: c.name,
          label: c.name,
          sublabel: c.rif || undefined,
          badge: c.count,
          keywords: `${c.rif} cliente`,
        })),
    [clients]
  );

  const categoryOptions = useMemo(
    () =>
      (a2Meta?.categories || []).map((cat) => ({
        value: cat.code,
        label: cat.name,
        badge: cat.count,
        keywords: cat.code,
      })),
    [a2Meta?.categories]
  );

  // Tasa inteligente para el día/rango consultado (evita confundir tasa de hoy con días anteriores)
  const displayedRateInfo = useMemo(() => {
    const eff = rates.effective || {};
    const keys = Object.keys(eff).sort();
    if (keys.length === 0) return { label: 'Definir tasa Bs/$', targetDate: endDate || getTodayISO() };

    const resolveClosestRate = (dt: string) => {
      if (eff[dt]) return { date: dt, rate: eff[dt], exact: true };
      let prior = '';
      for (const k of keys) {
        if (k <= dt) prior = k;
        else break;
      }
      if (prior) return { date: prior, rate: eff[prior], exact: false };
      return { date: keys[0], rate: eff[keys[0]], exact: false };
    };

    if (startDate && endDate && startDate === endDate) {
      const info = resolveClosestRate(startDate);
      const shortDt = `${startDate.slice(8, 10)}/${startDate.slice(5, 7)}`;
      return {
        label: `Tasa ${shortDt}: ${formatBs(info.rate)}/$`,
        targetDate: startDate,
      };
    }

    if (startDate && endDate) {
      const inRange = keys.filter((k) => k >= startDate && k <= endDate).map((k) => eff[k]);
      if (inRange.length > 0) {
        const minR = Math.min(...inRange);
        const maxR = Math.max(...inRange);
        if (Math.abs(maxR - minR) < 0.01) {
          return {
            label: `Tasa período: ${formatBs(maxR)}/$`,
            targetDate: endDate,
          };
        }
        return {
          label: `Tasas: ${minR.toLocaleString('es-VE', { maximumFractionDigits: 2 })}–${maxR.toLocaleString('es-VE', { maximumFractionDigits: 2 })} Bs/$`,
          targetDate: endDate,
        };
      }
    }

    const last = keys[keys.length - 1];
    return {
      label: `Tasa: ${formatBs(eff[last])}/$`,
      targetDate: last,
    };
  }, [rates, startDate, endDate]);

  const rateHistoryRows = useMemo(() => {
    const keys = Object.keys(rates.effective || {}).sort((a, b) => b.localeCompare(a));
    return keys.map((dt) => ({
      date: dt,
      rate: rates.effective[dt],
      isManual: Boolean(rates.manual[dt]),
      autoRate: rates.auto[dt] || 0,
    }));
  }, [rates]);

  // Fetch Auditoría y Duplicadas (siempre se refresca para mantener badge contador exacto)
  useEffect(() => {
    if (!lanBaseUrl || !salesMeta || !salesMeta.totalDays) {
      setAuditData(null);
      return;
    }
    const controller = new AbortController();
    setAuditLoading(true);
    apiGetSalesAudit(lanBaseUrl, { startDate, endDate, channel }, controller.signal)
      .then((res) => setAuditData(res))
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        if (viewMode === 'auditoria') {
          onNotify('No se pudo cargar la auditoría de facturas.', 'error');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setAuditLoading(false);
      });
    return () => controller.abort();
  }, [
    lanBaseUrl,
    salesMeta,
    salesVersion,
    auditRefreshNonce,
    startDate,
    endDate,
    channel,
    viewMode,
    onNotify,
  ]);

  // Fetch Por Producto
  useEffect(() => {
    if (viewMode !== 'productos') return;
    if (!lanBaseUrl || !salesMeta || !salesMeta.totalDays) {
      setItems([]);
      setTotalRows(0);
      setTotalPages(1);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    apiGetSalesSummary(
      lanBaseUrl,
      {
        startDate,
        endDate,
        channel,
        category,
        client: activeClientFilter,
        q: debouncedQuery,
        page,
        limit: PAGE_SIZE,
      },
      controller.signal
    )
      .then((res) => {
        setItems(res.items || []);
        setTotals(
          res.totals || {
            productsCount: 0,
            cajaQty: 0,
            notaQty: 0,
            totalQty: 0,
            estimatedUsd: 0,
            estimatedBs: 0,
          }
        );
        setTotalRows(res.total || 0);
        setTotalPages(res.totalPages || 1);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        onNotify('No se pudo cargar el registro de ventas.', 'error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [
    viewMode,
    lanBaseUrl,
    salesMeta,
    salesVersion,
    auditRefreshNonce,
    startDate,
    endDate,
    channel,
    category,
    activeClientFilter,
    debouncedQuery,
    page,
    onNotify,
  ]);

  // Fetch Por Facturas y Notas
  useEffect(() => {
    if (viewMode !== 'documentos') return;
    if (!lanBaseUrl || !salesMeta || !salesMeta.totalDays) {
      setDocs([]);
      setTotalRows(0);
      setTotalPages(1);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    apiGetSalesDocs(
      lanBaseUrl,
      {
        startDate,
        endDate,
        channel,
        client: activeClientFilter,
        q: debouncedQuery,
        includeExcluded,
        page,
        limit: PAGE_SIZE,
      },
      controller.signal
    )
      .then((res) => {
        setDocs(res.items || []);
        setDocsTotals(
          res.totals || {
            docsCount: 0,
            facturasCount: 0,
            notasCount: 0,
            totalQty: 0,
            totalUsd: 0,
            totalBs: 0,
          }
        );
        setTotalRows(res.total || 0);
        setTotalPages(res.totalPages || 1);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        onNotify('No se pudieron cargar las facturas y notas.', 'error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [
    viewMode,
    lanBaseUrl,
    salesMeta,
    salesVersion,
    auditRefreshNonce,
    startDate,
    endDate,
    channel,
    activeClientFilter,
    debouncedQuery,
    includeExcluded,
    page,
    onNotify,
  ]);

  const auditAlertsCount = useMemo(() => {
    if (!auditData) return 0;
    const s = auditData.summary;
    return s.duplicateGroupsCount + s.emptyDetailCount + s.partialDetailCount;
  }, [auditData]);

  const pendingHighDupItems = useMemo(() => {
    if (!auditData) return [];
    const list: Array<{ key: string; docNumber: string; date: string; reason: string }> = [];
    for (const g of auditData.duplicateGroups) {
      if (g.confidence !== 'alta') continue;
      for (const d of g.docs) {
        if (!d.isKeeper && !d.isExcluded) {
          list.push({
            key: d.key,
            docNumber: d.docNumber,
            date: d.date,
            reason: `Duplicada de #${g.keeperDocNumber} (${g.reason})`,
          });
        }
      }
    }
    return list;
  }, [auditData]);

  const todayIso = getTodayISO();
  const yesterdayIso = subtractDaysISO(todayIso, 1);

  const setQuickRange = (range: 'today' | 'yesterday' | 7 | 30 | 'all') => {
    if (range === 'today') {
      const t = getTodayISO();
      setStartDate(t);
      setEndDate(t);
      setPage(1);
      return;
    }
    if (range === 'yesterday') {
      const y = subtractDaysISO(getTodayISO(), 1);
      setStartDate(y);
      setEndDate(y);
      setPage(1);
      return;
    }
    if (!salesMeta?.maxDate) return;
    if (range === 'all') {
      setStartDate(salesMeta.minDate || '');
      setEndDate(salesMeta.maxDate || '');
    } else {
      const end = salesMeta.maxDate;
      const startCand = subtractDaysISO(end, range - 1);
      setEndDate(end);
      setStartDate(
        salesMeta.minDate && startCand < salesMeta.minDate ? salesMeta.minDate : startCand
      );
    }
    setPage(1);
  };

  const range7Start = salesMeta?.maxDate
    ? (() => {
        const cand = subtractDaysISO(salesMeta.maxDate, 6);
        return salesMeta.minDate && cand < salesMeta.minDate ? salesMeta.minDate : cand;
      })()
    : '';
  const range30Start = salesMeta?.maxDate
    ? (() => {
        const cand = subtractDaysISO(salesMeta.maxDate, 29);
        return salesMeta.minDate && cand < salesMeta.minDate ? salesMeta.minDate : cand;
      })()
    : '';

  const activeRangeBtn = (key: 'today' | 'yesterday' | 7 | 30 | 'all') => {
    if (key === 'today') return startDate === todayIso && endDate === todayIso;
    if (key === 'yesterday') return startDate === yesterdayIso && endDate === yesterdayIso;
    if (!salesMeta?.maxDate) return false;
    if (key === 'all')
      return startDate === (salesMeta.minDate || '') && endDate === salesMeta.maxDate;
    if (key === 7)
      return (
        startDate === range7Start &&
        endDate === salesMeta.maxDate &&
        range7Start !== salesMeta.maxDate
      );
    if (key === 30)
      return (
        startDate === range30Start &&
        endDate === salesMeta.maxDate &&
        range30Start !== range7Start
      );
    return false;
  };

  const quickBtnClass = (active: boolean) =>
    active
      ? 'rounded-xl border border-sky-700 bg-sky-700 px-2.5 py-2 text-[11px] font-bold text-white shadow-2xs transition'
      : 'rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200';

  const periodLabel =
    startDate && endDate
      ? startDate === endDate
        ? formatDateDisplay(startDate)
        : `${formatDateDisplay(startDate)} al ${formatDateDisplay(endDate)}`
      : startDate
        ? `Desde ${formatDateDisplay(startDate)}`
        : endDate
          ? `Hasta ${formatDateDisplay(endDate)}`
          : 'Todo';

  const handleOpenDoc = async (key: string) => {
    if (!lanBaseUrl) return;
    setLoadingDocDetail(true);
    try {
      const detail = await apiGetSalesDocDetail(lanBaseUrl, key);
      setDocDetail(detail);
    } catch {
      onNotify('No se pudo abrir el detalle del documento.', 'error');
    } finally {
      setLoadingDocDetail(false);
    }
  };

  const openExcludeModal = (target: ExcludeDialogTarget) => {
    setExcludeTarget(target);
    setExcludeReason(target.defaultReason);
  };

  const handleConfirmExclude = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lanBaseUrl || !excludeTarget) return;
    setSavingExclusion(true);
    try {
      await apiExcludeSalesDoc(lanBaseUrl, {
        key: excludeTarget.key,
        docNumber: excludeTarget.docNumber,
        date: excludeTarget.date,
        reason: excludeReason.trim() || 'Excluida del cierre',
        excludedBy: userName,
      });
      onNotify(`Documento #${excludeTarget.docNumber} excluido del cierre.`);
      setExcludeTarget(null);
      setAuditRefreshNonce((n) => n + 1);
      if (docDetail?.key === excludeTarget.key) {
        const refreshed = await apiGetSalesDocDetail(lanBaseUrl, excludeTarget.key);
        setDocDetail(refreshed);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error excluyendo documento.', 'error');
    } finally {
      setSavingExclusion(false);
    }
  };

  const handleRestoreDoc = async (key: string, docNumber: string) => {
    if (!lanBaseUrl) return;
    try {
      await apiRestoreSalesDoc(lanBaseUrl, key);
      onNotify(`Documento #${docNumber} restaurado al cierre.`);
      setAuditRefreshNonce((n) => n + 1);
      if (docDetail?.key === key) {
        const refreshed = await apiGetSalesDocDetail(lanBaseUrl, key);
        setDocDetail(refreshed);
      }
    } catch {
      onNotify('No se pudo restaurar el documento.', 'error');
    }
  };

  const handleBulkExcludeHigh = async () => {
    if (!lanBaseUrl || pendingHighDupItems.length === 0) return;
    setBulkExcluding(true);
    try {
      const res = await apiBulkExcludeSalesDocs(lanBaseUrl, {
        items: pendingHighDupItems,
        excludedBy: userName,
      });
      onNotify(`${res.added} facturas duplicadas (alta certeza) excluidas del cierre.`);
      setAuditRefreshNonce((n) => n + 1);
    } catch {
      onNotify('No se pudieron excluir las duplicadas.', 'error');
    } finally {
      setBulkExcluding(false);
    }
  };

  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lanBaseUrl) {
      onNotify('Conecta con el servidor para guardar la tasa.', 'error');
      return;
    }
    const num = parseFloat(rateValueInput.replace(',', '.'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rateDateInput) || !Number.isFinite(num) || num <= 0) {
      onNotify('Ingresa una fecha y tasa válidas (mayor a 0).', 'error');
      return;
    }
    setSavingRate(true);
    try {
      const next = await apiSaveExchangeRate(lanBaseUrl, rateDateInput, num);
      setRates(next);
      setRateValueInput('');
      setAuditRefreshNonce((n) => n + 1);
      onNotify(`Tasa del ${formatDateDisplay(rateDateInput)} guardada: ${formatBs(num)} / $`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error guardando la tasa.', 'error');
    } finally {
      setSavingRate(false);
    }
  };

  const handleDeleteManualRate = async (dateKey: string) => {
    if (!lanBaseUrl) return;
    try {
      const next = await apiDeleteExchangeRate(lanBaseUrl, dateKey);
      setRates(next);
      setAuditRefreshNonce((n) => n + 1);
      onNotify(`Tasa manual del ${formatDateDisplay(dateKey)} eliminada.`);
    } catch {
      onNotify('No se pudo eliminar la tasa.', 'error');
    }
  };

  const handleExportSummary = async (kind: 'pdf' | 'excel') => {
    if (!lanBaseUrl || !salesMeta) return;
    setExporting(true);
    try {
      const data = await apiGetSalesExport(lanBaseUrl, {
        startDate,
        endDate,
        channel,
        category,
        client: activeClientFilter,
        q: debouncedQuery,
      });
      if (!data.items || data.items.length === 0) {
        onNotify('No hay ventas para exportar con este filtro.', 'error');
        return;
      }
      if (kind === 'pdf') {
        const res = await exportSalesToPdf({
          items: data.items,
          totals: data.totals,
          startDate,
          endDate,
          channel,
        });
        onNotify(`PDF generado: ${res.fileName}`);
      } else {
        const res = await exportSalesToExcel({
          items: data.items,
          totals: data.totals,
          startDate,
          endDate,
          channel,
        });
        onNotify(`Excel generado: ${res.fileName}`);
      }
    } catch {
      onNotify('Error exportando el registro de ventas.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportAudit = async (kind: 'pdf' | 'excel') => {
    if (!auditData) return;
    setExporting(true);
    try {
      if (kind === 'pdf') {
        const res = await exportSalesAuditToPdf({
          audit: auditData,
          startDate,
          endDate,
          channel,
        });
        onNotify(`PDF de auditoría generado: ${res.fileName}`);
      } else {
        const res = await exportSalesAuditToExcel({
          audit: auditData,
          startDate,
          endDate,
          channel,
        });
        onNotify(`Excel de auditoría generado: ${res.fileName}`);
      }
    } catch {
      onNotify('Error exportando el informe de auditoría.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const startIdx = totalRows === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(totalRows, page * PAGE_SIZE);
  const prodRec = totals.reconciliation;

  return (
    <div className="space-y-4 pb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
            Registro de Ventas
          </h2>
          <p className="text-xs text-slate-500">
            Ventas por producto, facturas/notas con IVA e IGTF desglosados y auditoría de duplicadas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const dt = displayedRateInfo.targetDate || endDate || getTodayISO();
              setRateDateInput(dt);
              setRateValueInput(rates.effective[dt] ? String(rates.effective[dt]) : '');
              setRateModalOpen(true);
            }}
            title="Ver o editar la tasa Bs/$ por cada fecha"
            className="flex items-center gap-1.5 rounded-2xl border border-amber-300/80 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <DollarSign className="h-3.5 w-3.5" />
            {displayedRateInfo.label}
          </button>

          {salesMeta && salesMeta.totalDays > 0 && (
            <span className="flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] font-bold text-sky-800 dark:border-sky-500/30 dark:bg-sky-950/40 dark:text-sky-300">
              <Calendar className="h-3.5 w-3.5" />
              {salesMeta.totalDays} días
              {salesMeta.totalDocs
                ? ` · ${salesMeta.totalDocs.toLocaleString('es-VE')} docs`
                : ''}
            </span>
          )}
          {canUpdateData && (
            <button
              type="button"
              onClick={onOpenDataSync}
              className="flex items-center gap-1.5 rounded-2xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800"
            >
              <FolderSync className="h-4 w-4" />
              Actualizar data
            </button>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setViewMode('productos');
            setPage(1);
          }}
          className={`flex items-center gap-2 rounded-2xl border px-4 py-2 text-xs font-bold transition ${
            viewMode === 'productos'
              ? 'border-sky-700 bg-sky-700 text-white shadow-xs'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
          }`}
        >
          <ReceiptText className="h-4 w-4" />
          Por Producto
        </button>
        <button
          type="button"
          onClick={() => {
            setViewMode('documentos');
            setPage(1);
          }}
          className={`flex items-center gap-2 rounded-2xl border px-4 py-2 text-xs font-bold transition ${
            viewMode === 'documentos'
              ? 'border-sky-700 bg-sky-700 text-white shadow-xs'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
          }`}
        >
          <FileText className="h-4 w-4" />
          Por Facturas y Notas de Entrega
        </button>
        {canAuditSales && (
          <button
            type="button"
            onClick={() => setViewMode('auditoria')}
            className={`flex items-center gap-2 rounded-2xl border px-4 py-2 text-xs font-bold transition ${
              viewMode === 'auditoria'
                ? 'border-amber-600 bg-amber-600 text-white shadow-xs'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            <ShieldAlert className="h-4 w-4" />
            Auditoría y Duplicadas
            {auditAlertsCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                  viewMode === 'auditoria'
                    ? 'bg-white text-amber-700'
                    : 'bg-rose-600 text-white'
                }`}
              >
                {auditAlertsCount}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Filters Card */}
      <div className="glass-card space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
              Desde
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
              Hasta
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setQuickRange('today')} className={quickBtnClass(activeRangeBtn('today'))}>
              Hoy
            </button>
            <button type="button" onClick={() => setQuickRange('yesterday')} className={quickBtnClass(activeRangeBtn('yesterday'))}>
              Ayer
            </button>
            <button type="button" onClick={() => setQuickRange(7)} className={quickBtnClass(activeRangeBtn(7))}>
              Últimos 7 días
            </button>
            <button type="button" onClick={() => setQuickRange(30)} className={quickBtnClass(activeRangeBtn(30))}>
              Últimos 30 días
            </button>
            <button type="button" onClick={() => setQuickRange('all')} className={quickBtnClass(activeRangeBtn('all'))}>
              Todo el historial
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode !== 'auditoria' && (
            <div className="relative min-w-[210px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  viewMode === 'documentos'
                    ? 'Buscar N° factura/nota, caja, cliente, RIF o producto...'
                    : 'Buscar producto o código...'
                }
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-8 text-xs font-medium outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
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
          )}

          <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-bold dark:border-white/10 dark:bg-slate-800">
            {(
              [
                ['all', 'Todos'],
                ['caja', 'Facturas / Caja'],
                ['nota', 'Notas Entrega'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setChannel(key);
                  setPage(1);
                }}
                className={`rounded-lg px-2.5 py-1.5 transition ${
                  channel === key
                    ? 'bg-white text-sky-800 shadow-2xs dark:bg-sky-700 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {viewMode === 'documentos' && (
            <button
              type="button"
              onClick={() => {
                setIncludeExcluded((v) => !v);
                setPage(1);
              }}
              className={`rounded-xl border px-3 py-1.5 text-[11px] font-bold transition ${
                includeExcluded
                  ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200'
                  : 'border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {includeExcluded ? 'Mostrando excluidas' : 'Ocultando excluidas'}
            </button>
          )}
        </div>

        {viewMode !== 'auditoria' && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <SearchablePicker
              value={selectedEmpresa}
              options={empresaOptions}
              placeholder="Buscar empresa..."
              allLabel="Todas las empresas"
              emptyText="No se encontraron empresas"
              icon={<Building2 className="h-3.5 w-3.5" />}
              accent="purple"
              onChange={(val) => {
                setSelectedEmpresa(val);
                if (val !== 'all') setSelectedCliente('all');
                setPage(1);
              }}
            />

            <SearchablePicker
              value={selectedCliente}
              options={clienteOptions}
              placeholder="Buscar cliente..."
              allLabel="Todos los clientes"
              emptyText="No se encontraron clientes"
              icon={<UserRound className="h-3.5 w-3.5" />}
              accent="sky"
              onChange={(val) => {
                setSelectedCliente(val);
                if (val !== 'all') setSelectedEmpresa('all');
                setPage(1);
              }}
            />

            {viewMode === 'productos' && (
              <SearchablePicker
                value={category}
                options={categoryOptions}
                placeholder="Buscar categoría..."
                allLabel="Todas las categorías"
                emptyText="No se encontraron categorías"
                icon={<Tag className="h-3.5 w-3.5" />}
                accent="emerald"
                onChange={(val) => {
                  setCategory(val);
                  setPage(1);
                }}
              />
            )}
          </div>
        )}
      </div>

      {/* ============= VISTA POR PRODUCTO ============= */}
      {viewMode === 'productos' && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="glass-card rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">Productos</p>
              <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-slate-100">
                {totals.productsCount.toLocaleString('es-VE')}
              </p>
            </div>
            <div className="glass-card rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">Vendido en Caja</p>
              <p className="mt-1 text-xl font-extrabold text-emerald-700 dark:text-emerald-300">
                {formatQuantity(totals.cajaQty)}
              </p>
              {(totals.cajaIvaBs || 0) > 0 && (
                <p className="mt-0.5 text-[10px] font-semibold tabular-nums text-slate-500">
                  Base {formatBs(totals.cajaBaseBs || 0)} · IVA {formatBs(totals.cajaIvaBs || 0)}
                </p>
              )}
            </div>
            <div className="glass-card rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">Notas de Entrega (s/IVA)</p>
              <p className="mt-1 text-xl font-extrabold text-purple-700 dark:text-purple-300">
                {formatQuantity(totals.notaQty)}
              </p>
              {(totals.notaIvaUsd || 0) > 0 && (
                <p className="mt-0.5 text-[10px] font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                  IVA desgl. (no sumado): {formatCost(totals.notaIvaUsd || 0)}
                </p>
              )}
            </div>
            <div className="glass-card rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">
                {channel === 'nota'
                  ? 'Notas Costo s/IVA ($)'
                  : channel === 'caja'
                    ? 'Total Venta Caja ($)'
                    : 'Total ($)'}
              </p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-sky-700 dark:text-sky-300">
                {formatCost(totals.estimatedUsd)}
              </p>
              {channel === 'all' && (totals.cajaUsd || 0) > 0 && (totals.notaBaseUsd || 0) > 0 && (
                <p className="mt-0.5 text-[10px] font-semibold tabular-nums text-slate-500">
                  Caja {formatCost(totals.cajaUsd || 0)} · Notas s/IVA {formatCost(totals.notaBaseUsd || 0)}
                </p>
              )}
            </div>
            <div className="glass-card col-span-2 rounded-2xl p-3.5 lg:col-span-1">
              <p className="text-[11px] font-semibold text-slate-500">
                {channel === 'nota' ? 'Notas Costo s/IVA (Bs.)' : 'Total Por Producto (Bs.)'}
              </p>
              <p className="mt-1 text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                {totals.estimatedBs > 0 ? formatBs(totals.estimatedBs) : '—'}
              </p>
              {(totals.ivaBs || 0) > 0 && channel !== 'nota' && (
                <p className="mt-0.5 text-[10px] font-semibold tabular-nums text-slate-500">
                  Incluye IVA {formatBs(totals.cajaIvaBs || 0)}
                </p>
              )}
            </div>
          </div>

          {prodRec &&
            (prodRec.missingDetailTotalBs > 0 ||
              prodRec.excludedCount > 0 ||
              prodRec.duplicateGroupsCount > 0 ||
              (channel !== 'nota' && prodRec.a2IgtfBs > 0)) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300/80 bg-amber-50/90 px-4 py-2.5 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-100">
                <div className="flex flex-wrap items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    <strong>Cuadre contra A2:</strong> Total A2{' '}
                    <strong className="tabular-nums">{formatBs(prodRec.a2TotalBs)}</strong>
                    {channel !== 'nota' && prodRec.a2IgtfBs > 0 && (
                      <> (incl. IGTF {formatBs(prodRec.a2IgtfBs)})</>
                    )}
                    {prodRec.excludedCount > 0 && (
                      <> · − Excluidas: {prodRec.excludedCount} ({formatBs(prodRec.excludedBs)})</>
                    )}
                    {prodRec.missingDetailTotalBs > 0 && (
                      <>
                        {' '}
                        · Faltan <strong className="tabular-nums">{formatBs(prodRec.missingDetailTotalBs)}</strong> en{' '}
                        <code>SDetalleVenta</code> ({prodRec.emptyDetailCount} vacías /{' '}
                        {prodRec.partialDetailCount} parciales)
                      </>
                    )}
                    {prodRec.duplicateGroupsCount > 0 && (
                      <> · <strong>{prodRec.duplicateGroupsCount} grupos de posibles duplicadas</strong></>
                    )}
                  </span>
                </div>
                {canAuditSales && (
                  <button
                    type="button"
                    onClick={() => setViewMode('auditoria')}
                    className="shrink-0 rounded-xl bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
                  >
                    Ver en Auditoría A2 →
                  </button>
                )}
              </div>
            )}

          <div className="glass-card space-y-3 rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span>
                  Mostrando <strong>{startIdx}</strong>–<strong>{endIdx}</strong> de{' '}
                  <strong>{totalRows.toLocaleString('es-VE')}</strong> productos
                </span>
                <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold text-sky-800 dark:border-sky-500/30 dark:bg-sky-950/40 dark:text-sky-300">
                  Período: {periodLabel}
                </span>
                <span className="rounded-full border border-purple-200 bg-purple-50 px-2.5 py-0.5 text-[10px] font-bold text-purple-800 dark:border-purple-500/30 dark:bg-purple-950/40 dark:text-purple-300">
                  Caja: Precio Venta · Notas: Costo Base SIN IVA
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exporting || totalRows === 0}
                  onClick={() => handleExportSummary('pdf')}
                  className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  PDF
                </button>
                <button
                  type="button"
                  disabled={exporting || totalRows === 0}
                  onClick={() => handleExportSummary('excel')}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Excel
                </button>
              </div>
            </div>

            {!salesMeta || salesMeta.totalDays === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 py-12 text-center dark:border-white/10">
                <ReceiptText className="h-9 w-9 text-slate-300" />
                <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                  Aún no hay ventas registradas
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  {canUpdateData
                    ? 'Copia los archivos de ventas y operaciones junto a los de catálogo, y pulsa "Actualizar data".'
                    : 'Solicita al Servidor que actualice la data.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10">
                <table className="w-full min-w-[960px] text-left text-xs">
                  <thead className="bg-[#1e3a5f] text-[11px] font-bold text-white">
                    <tr>
                      <th className="px-3 py-2.5">Producto</th>
                      <th className="px-3 py-2.5">Categoría</th>
                      <th className="px-3 py-2.5 text-right">Caja</th>
                      <th className="px-3 py-2.5 text-right">Notas</th>
                      <th className="px-3 py-2.5 text-right">Total</th>
                      <th className="px-3 py-2.5 text-right">Precio $</th>
                      <th className="px-3 py-2.5 text-right">Costo s/IVA</th>
                      <th className="px-3 py-2.5 text-right">IVA Desgl.</th>
                      <th className="px-3 py-2.5 text-right">Total $</th>
                      <th className="px-3 py-2.5 text-right">Total Bs.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
                    {loading ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-8 text-center text-xs text-slate-500">
                          <Loader2 className="mx-auto mb-1 h-4 w-4 animate-spin text-emerald-700" />
                          Consultando ventas...
                        </td>
                      </tr>
                    ) : items.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-8 text-center text-xs text-slate-400">
                          No se encontraron ventas en este rango o filtro.
                        </td>
                      </tr>
                    ) : (
                      items.map((item) => (
                        <tr key={item.code} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {onOpenProductProfile ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenProductProfile(item.code)}
                                  title="Ver Ficha 360° e historial de costos por proveedor"
                                  className="text-left font-bold text-slate-800 transition hover:text-violet-700 hover:underline dark:text-slate-100 dark:hover:text-violet-300"
                                >
                                  {item.name}
                                </button>
                              ) : (
                                <p className="font-bold text-slate-800 dark:text-slate-100">
                                  {item.name}
                                </p>
                              )}
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                  item.isExempt === false
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                }`}
                              >
                                {item.isExempt === false ? `IVA ${item.taxRate || 16}%` : 'Exento'}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-400">Cód: {item.code}</p>
                          </td>
                          <td className="px-3 py-2 text-[11px] text-slate-500">{item.categoryName}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                            {formatQuantity(item.cajaQty)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-purple-700 dark:text-purple-300">
                            {formatQuantity(item.notaQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatQuantity(item.totalQty)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                            {item.salePrice > 0 ? formatCost(item.salePrice) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-purple-700 dark:text-purple-300">
                            {item.cost > 0 ? formatCost(item.cost) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-amber-700 dark:text-amber-300">
                            {(item.ivaBs || 0) > 0 || (item.ivaUsd || 0) > 0 ? (
                              <div>
                                <p className="text-[11px] font-bold">
                                  {(item.ivaUsd || 0) > 0 ? formatCost(item.ivaUsd || 0) : '—'}
                                </p>
                                {(item.notaIvaUsd || 0) > 0 && (
                                  <p className="text-[9px] text-amber-600">no sumado</p>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums text-sky-700 dark:text-sky-300">
                            {item.estimatedUsd > 0 ? formatCost(item.estimatedUsd) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-800 dark:text-slate-100">
                            {item.estimatedBs > 0 ? formatBs(item.estimatedBs) : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {salesMeta && salesMeta.totalDays > 0 && (
              <div className="flex items-center justify-end gap-1.5 text-[11px]">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Anterior
                </button>
                <span className="px-2 font-bold text-slate-600 dark:text-slate-300">
                  Pág {page} de {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                >
                  Siguiente
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* ============= VISTA POR FACTURAS Y NOTAS ============= */}
      {viewMode === 'documentos' && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="glass-card rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">Facturas Cierre</p>
              <p className="mt-1 text-xl font-extrabold text-emerald-700 dark:text-emerald-300">
                {docsTotals.facturasCount.toLocaleString('es-VE')}
              </p>
              {(docsTotals.excludedCount || 0) > 0 && (
                <p className="mt-0.5 text-[10px] font-semibold text-amber-700">
                  A2 bruto: {docsTotals.a2FacturasCount} · Excl: {docsTotals.excludedCount}
                </p>
              )}
            </div>
            <div className="glass-card rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">Notas Entrega</p>
              <p className="mt-1 text-xl font-extrabold text-purple-700 dark:text-purple-300">
                {docsTotals.notasCount.toLocaleString('es-VE')}
              </p>
              {(docsTotals.a2NotasIvaUsd || 0) > 0 && (
                <p className="mt-0.5 text-[10px] font-semibold text-amber-700">
                  IVA desgl.: {formatCost(docsTotals.a2NotasIvaUsd || 0)}
                </p>
              )}
            </div>
            <div className="glass-card rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">IVA + IGTF (Bs.)</p>
              <p className="mt-1 text-sm font-extrabold tabular-nums text-amber-700 dark:text-amber-300">
                {formatBs(docsTotals.ivaBs || 0)}
              </p>
              {(docsTotals.igtfBs || 0) > 0 && (
                <p className="mt-0.5 text-[10px] font-semibold tabular-nums text-slate-500">
                  IGTF 3%: {formatBs(docsTotals.igtfBs || 0)}
                </p>
              )}
            </div>
            <div className="glass-card rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">
                {(docsTotals.excludedCount || 0) > 0 ? 'Cierre Real (Bs.)' : 'Total A2 (Bs.)'}
              </p>
              <p className="mt-1 text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                {formatBs(docsTotals.totalBs)}
              </p>
              {(docsTotals.excludedCount || 0) > 0 ? (
                <p className="mt-0.5 text-[10px] font-semibold tabular-nums text-amber-700">
                  A2 bruto: {formatBs(docsTotals.a2TotalBs || 0)}
                </p>
              ) : (
                <p className="mt-0.5 text-[10px] font-semibold tabular-nums text-slate-500">
                  Base: {formatBs(docsTotals.baseBs || 0)}
                </p>
              )}
            </div>
            <div className="glass-card col-span-2 rounded-2xl p-3.5 lg:col-span-1">
              <p className="text-[11px] font-semibold text-slate-500">
                {channel === 'nota' ? 'Total Notas s/IVA ($)' : 'Total ($)'}
              </p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-sky-700 dark:text-sky-300">
                {formatCost(docsTotals.totalUsd)}
              </p>
            </div>
          </div>

          <div className="glass-card space-y-3 rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span>
                  Mostrando <strong>{startIdx}</strong>–<strong>{endIdx}</strong> de{' '}
                  <strong>{totalRows.toLocaleString('es-VE')}</strong> documentos
                </span>
                <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold text-sky-800">
                  Período: {periodLabel}
                </span>
              </div>
              {canAuditSales && auditAlertsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setViewMode('auditoria')}
                  className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {auditAlertsCount} alertas de Auditoría A2
                </button>
              )}
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead className="bg-[#1e3a5f] text-[11px] font-bold text-white">
                  <tr>
                    <th className="px-3 py-2.5">Fecha / Hora</th>
                    <th className="px-3 py-2.5">Tipo / Estado</th>
                    <th className="px-3 py-2.5">Documento</th>
                    <th className="px-3 py-2.5">Cliente / Empresa destino</th>
                    <th className="px-3 py-2.5 text-right">Ítems</th>
                    <th className="px-3 py-2.5 text-right">Base Bs.</th>
                    <th className="px-3 py-2.5 text-right">IVA / IGTF</th>
                    <th className="px-3 py-2.5 text-right">Total Bs.</th>
                    <th className="px-3 py-2.5 text-right">Total $</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
                  {loading ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-xs text-slate-500">
                        <Loader2 className="mx-auto mb-1 h-4 w-4 animate-spin text-emerald-700" />
                        Consultando documentos...
                      </td>
                    </tr>
                  ) : docs.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-xs text-slate-400">
                        {salesMeta?.totalDocs
                          ? 'No se encontraron facturas o notas con este filtro.'
                          : 'No hay documentos cargados aún. Copia también el archivo SOperacionInv junto al resto y pulsa "Actualizar data".'}
                      </td>
                    </tr>
                  ) : (
                    docs.map((d) => (
                      <tr
                        key={d.key}
                        onClick={() => handleOpenDoc(d.key)}
                        className={`cursor-pointer transition hover:bg-sky-50/70 dark:hover:bg-sky-950/30 ${
                          d.isExcluded ? 'bg-amber-50/50 opacity-75 dark:bg-amber-950/20' : ''
                        }`}
                      >
                        <td className="px-3 py-2 tabular-nums">
                          <p className="font-semibold">{formatDateDisplay(d.date)}</p>
                          <p className="text-[10px] text-slate-400">
                            {d.timeStr || '—'}
                            {d.machineName || d.serie ? ` · ${d.serie || d.machineName}` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                d.channel === 'nota'
                                  ? 'bg-purple-100 text-purple-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {d.channel === 'nota' ? 'Nota · s/IVA' : 'Factura'}
                            </span>
                            {d.isExcluded && (
                              <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                Excluida
                              </span>
                            )}
                            {d.isSuspectedDuplicate && !d.isExcluded && (
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                                Dup. {d.duplicateConfidence}
                              </span>
                            )}
                            {d.detailStatus === 'empty' && (
                              <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold text-rose-800">
                                Sin detalle A2
                              </span>
                            )}
                            {d.detailStatus === 'partial' && (
                              <span className="rounded-md bg-orange-100 px-1.5 py-0.5 text-[9px] font-bold text-orange-800">
                                Parcial
                              </span>
                            )}
                          </div>
                        </td>
                        <td
                          className={`px-3 py-2 font-extrabold text-slate-800 dark:text-slate-100 ${
                            d.isExcluded ? 'line-through' : ''
                          }`}
                        >
                          #{d.docNumber}
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-bold text-slate-800 dark:text-slate-100">
                            {d.clientName}
                          </p>
                          {d.clientRif && (
                            <p className="text-[10px] text-slate-400">{d.clientRif}</p>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                          {d.expectedItems && d.expectedItems !== d.itemsCount ? (
                            <span className="font-bold text-rose-600">
                              {d.itemsCount}/{d.expectedItems}
                            </span>
                          ) : (
                            d.itemsCount
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-700 dark:text-slate-200">
                          {formatBs(d.baseBs ?? d.totalBs)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-[11px] text-amber-700 dark:text-amber-300">
                          {(d.ivaBs || 0) > 0 || (d.igtfBs || 0) > 0 ? (
                            <div>
                              {(d.ivaBs || 0) > 0 && (
                                <p>
                                  IVA {d.channel === 'nota' ? formatCost(d.ivaUsd || 0) : formatBs(d.ivaBs || 0)}
                                </p>
                              )}
                              {(d.igtfBs || 0) > 0 && (
                                <p className="text-[9px] text-slate-500">
                                  IGTF {formatBs(d.igtfBs || 0)}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-extrabold tabular-nums text-slate-900 dark:text-slate-100 ${
                            d.isExcluded ? 'line-through' : ''
                          }`}
                        >
                          {formatBs(d.totalBs)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-extrabold tabular-nums text-sky-700 dark:text-sky-300 ${
                            d.isExcluded ? 'line-through' : ''
                          }`}
                        >
                          {formatCost(d.totalUsd)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {salesMeta && salesMeta.totalDays > 0 && (
              <div className="flex items-center justify-end gap-1.5 text-[11px]">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Anterior
                </button>
                <span className="px-2 font-bold text-slate-600 dark:text-slate-300">
                  Pág {page} de {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                >
                  Siguiente
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* ============= VISTA AUDITORÍA Y DUPLICADAS ============= */}
      {canAuditSales && viewMode === 'auditoria' && (
        <div className="space-y-4">
          {auditLoading && !auditData ? (
            <div className="glass-card flex items-center justify-center gap-2 rounded-2xl py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
              Analizando duplicadas e integridad de A2...
            </div>
          ) : !auditData ? (
            <div className="glass-card rounded-2xl py-12 text-center text-xs text-slate-400">
              Carga datos de ventas primero para ejecutar la auditoría.
            </div>
          ) : (
            <>
              {/* Bridge KPI Cards */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="glass-card rounded-2xl p-3.5">
                  <p className="text-[11px] font-semibold text-slate-500">Total según A2 (Bruto)</p>
                  <p className="mt-1 text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatBs(auditData.summary.a2TotalBs)}
                  </p>
                  <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                    {auditData.summary.a2DocsCount} docs · IGTF {formatBs(auditData.summary.a2IgtfBs)}
                  </p>
                </div>
                <div className="glass-card rounded-2xl border-amber-200 bg-amber-50/70 p-3.5 dark:border-amber-500/30 dark:bg-amber-950/30">
                  <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                    − Excluidas del Cierre
                  </p>
                  <p className="mt-1 text-lg font-extrabold tabular-nums text-amber-900 dark:text-amber-100">
                    {formatBs(auditData.summary.excludedBs)}
                  </p>
                  <p className="mt-0.5 text-[10px] font-semibold text-amber-700">
                    {auditData.summary.excludedCount} facturas (no borradas)
                  </p>
                </div>
                <div className="glass-card rounded-2xl border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-500/30 dark:bg-emerald-950/30">
                  <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                    = Cierre Real Ajustado
                  </p>
                  <p className="mt-1 text-lg font-extrabold tabular-nums text-emerald-900 dark:text-emerald-100">
                    {formatBs(auditData.summary.realTotalBs)}
                  </p>
                  <p className="mt-0.5 text-[10px] font-semibold text-emerald-700">
                    {auditData.summary.realDocsCount} docs · {formatCost(auditData.summary.realTotalUsd)}
                  </p>
                </div>
                <div className="glass-card rounded-2xl border-rose-200 bg-rose-50/70 p-3.5 dark:border-rose-500/30 dark:bg-rose-950/30">
                  <p className="text-[11px] font-bold text-rose-800 dark:text-rose-300">
                    Alertas detectadas
                  </p>
                  <p className="mt-1 text-lg font-extrabold tabular-nums text-rose-900 dark:text-rose-100">
                    {auditData.summary.duplicateGroupsCount} dup. ·{' '}
                    {auditData.summary.emptyDetailCount + auditData.summary.partialDetailCount} inc.
                  </p>
                  <p className="mt-0.5 text-[10px] font-semibold text-rose-700">
                    Faltan {formatBs(auditData.summary.missingDetailTotalBs)} en SDetalleVenta
                  </p>
                </div>
              </div>

              {/* Subtabs + Export */}
              <div className="glass-card space-y-3 rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAuditSubTab('duplicadas')}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        auditSubTab === 'duplicadas'
                          ? 'border-amber-600 bg-amber-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      Posibles Duplicadas ({auditData.duplicateGroups.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuditSubTab('incompletas')}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        auditSubTab === 'incompletas'
                          ? 'border-rose-600 bg-rose-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      Sin detalle / Incompletas A2 ({auditData.incompleteDocs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuditSubTab('excluidas')}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        auditSubTab === 'excluidas'
                          ? 'border-slate-800 bg-slate-800 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      Excluidas del Cierre ({auditData.excludedDocs.length})
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {auditSubTab === 'duplicadas' && pendingHighDupItems.length > 0 && (
                      <button
                        type="button"
                        disabled={bulkExcluding}
                        onClick={handleBulkExcludeHigh}
                        className="flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        {bulkExcluding
                          ? 'Excluyendo...'
                          : `Excluir sugeridas Alta (${pendingHighDupItems.length})`}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => handleExportAudit('pdf')}
                      className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      PDF Auditoría
                    </button>
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => handleExportAudit('excel')}
                      className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Excel Auditoría
                    </button>
                  </div>
                </div>

                {/* Subtab 1: Posibles Duplicadas */}
                {auditSubTab === 'duplicadas' && (
                  <div className="space-y-3">
                    {auditData.duplicateGroups.length === 0 ? (
                      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-emerald-200 py-10 text-center">
                        <CheckCircle2 className="h-8 w-8 text-emerald-500" />
                        <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                          Sin facturas duplicadas sospechosas en {periodLabel}
                        </p>
                      </div>
                    ) : (
                      auditData.duplicateGroups.map((g) => (
                        <div
                          key={g.id}
                          className={`overflow-hidden rounded-2xl border ${
                            g.confidence === 'alta'
                              ? 'border-rose-300 bg-rose-50/40 dark:border-rose-500/30 dark:bg-rose-950/20'
                              : 'border-amber-300 bg-amber-50/40 dark:border-amber-500/30 dark:bg-amber-950/20'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 px-4 py-2.5 dark:border-white/10">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span
                                className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                                  g.confidence === 'alta'
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-amber-500 text-white'
                                }`}
                              >
                                Certeza {g.confidence}
                              </span>
                              <span className="font-extrabold text-slate-900 dark:text-slate-100">
                                {formatDateDisplay(g.date)} · {g.machineName}
                              </span>
                              <span className="text-slate-600 dark:text-slate-300">
                                {g.expectedItems} ítems · {formatBs(g.amountBs)}
                              </span>
                            </div>
                            <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                              Posible exceso: {g.extraDocsCount} doc(s) · {formatBs(g.extraBs)}
                            </span>
                          </div>
                          <p className="px-4 pt-2 text-[11px] text-slate-600 dark:text-slate-300">
                            {g.reason}
                          </p>
                          <div className="overflow-x-auto p-3">
                            <table className="w-full min-w-[740px] text-left text-xs">
                              <thead className="text-[10px] font-bold uppercase text-slate-500">
                                <tr>
                                  <th className="px-2 py-1.5">Hora</th>
                                  <th className="px-2 py-1.5">Documento</th>
                                  <th className="px-2 py-1.5">Cliente</th>
                                  <th className="px-2 py-1.5 text-center">Detalle A2</th>
                                  <th className="px-2 py-1.5 text-right">Total Bs.</th>
                                  <th className="px-2 py-1.5 text-center">Sugerencia</th>
                                  <th className="px-2 py-1.5 text-right">Acciones</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/60 bg-white dark:divide-white/5 dark:bg-slate-900">
                                {g.docs.map((d) => (
                                  <tr
                                    key={d.key}
                                    className={d.isExcluded ? 'opacity-65' : ''}
                                  >
                                    <td className="px-2 py-2 font-semibold tabular-nums">
                                      <span className="flex items-center gap-1">
                                        <Clock className="h-3 w-3 text-slate-400" />
                                        {d.timeStr || '—'}
                                      </span>
                                    </td>
                                    <td
                                      className={`px-2 py-2 font-extrabold ${
                                        d.isExcluded ? 'line-through' : ''
                                      }`}
                                    >
                                      #{d.docNumber}
                                    </td>
                                    <td className="px-2 py-2">{d.clientName}</td>
                                    <td className="px-2 py-2 text-center">
                                      <span
                                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                          d.detailStatus === 'empty'
                                            ? 'bg-rose-100 text-rose-800'
                                            : d.detailStatus === 'partial'
                                              ? 'bg-orange-100 text-orange-800'
                                              : 'bg-emerald-100 text-emerald-800'
                                        }`}
                                      >
                                        {d.itemsCount}/{d.expectedItems || d.itemsCount}{' '}
                                        {d.detailStatus === 'empty'
                                          ? 'vacía'
                                          : d.detailStatus === 'partial'
                                            ? 'parcial'
                                            : 'ok'}
                                      </span>
                                    </td>
                                    <td className="px-2 py-2 text-right font-bold tabular-nums">
                                      {formatBs(d.totalBs)}
                                    </td>
                                    <td className="px-2 py-2 text-center">
                                      {d.isExcluded ? (
                                        <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-white">
                                          Excluida
                                        </span>
                                      ) : d.isKeeper ? (
                                        <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                          Conservar
                                        </span>
                                      ) : (
                                        <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                          Sugerida excluir
                                        </span>
                                      )}
                                    </td>
                                    <td className="px-2 py-2">
                                      <div className="flex items-center justify-end gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => handleOpenDoc(d.key)}
                                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                                        >
                                          <Eye className="h-3.5 w-3.5" />
                                        </button>
                                        {d.isExcluded ? (
                                          <button
                                            type="button"
                                            onClick={() => handleRestoreDoc(d.key, d.docNumber)}
                                            className="flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-800"
                                          >
                                            <RotateCcw className="h-3 w-3" />
                                            Restaurar
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              openExcludeModal({
                                                key: d.key,
                                                docNumber: d.docNumber,
                                                date: d.date,
                                                totalBs: d.totalBs,
                                                defaultReason: `Duplicada de #${g.keeperDocNumber} (${g.reason})`,
                                              })
                                            }
                                            className="flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-rose-700"
                                          >
                                            <Ban className="h-3 w-3" />
                                            Excluir
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Subtab 2: Sin detalle / Incompletas A2 */}
                {auditSubTab === 'incompletas' && (
                  <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10">
                    <table className="w-full min-w-[820px] text-left text-xs">
                      <thead className="bg-rose-900 text-[11px] font-bold text-white">
                        <tr>
                          <th className="px-3 py-2.5">Fecha / Hora</th>
                          <th className="px-3 py-2.5">Caja</th>
                          <th className="px-3 py-2.5">Documento</th>
                          <th className="px-3 py-2.5">Cliente</th>
                          <th className="px-3 py-2.5 text-center">Falla A2</th>
                          <th className="px-3 py-2.5 text-right">Total A2 Bs.</th>
                          <th className="px-3 py-2.5 text-right">Faltante Det.</th>
                          <th className="px-3 py-2.5 text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
                        {auditData.incompleteDocs.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-4 py-8 text-center text-xs text-emerald-700">
                              Todas las facturas de este período tienen detalle completo en SDetalleVenta.
                            </td>
                          </tr>
                        ) : (
                          auditData.incompleteDocs.map((d) => (
                            <tr key={d.key} className={d.isExcluded ? 'opacity-60' : ''}>
                              <td className="px-3 py-2 tabular-nums">
                                <p className="font-semibold">{formatDateDisplay(d.date)}</p>
                                <p className="text-[10px] text-slate-400">{d.timeStr || '—'}</p>
                              </td>
                              <td className="px-3 py-2 text-[11px]">{d.machineName || d.serie || '—'}</td>
                              <td className={`px-3 py-2 font-extrabold ${d.isExcluded ? 'line-through' : ''}`}>
                                #{d.docNumber}
                              </td>
                              <td className="px-3 py-2">{d.clientName}</td>
                              <td className="px-3 py-2 text-center">
                                <span
                                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                    d.detailStatus === 'empty'
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-orange-100 text-orange-800'
                                  }`}
                                >
                                  {d.detailStatus === 'empty' ? 'Vacía' : 'Parcial'} ({d.itemsCount}/
                                  {d.expectedItems || d.itemsCount})
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right font-bold tabular-nums">
                                {formatBs(d.totalBs)}
                              </td>
                              <td className="px-3 py-2 text-right font-bold tabular-nums text-rose-700">
                                {formatBs(d.missingDetailBs || 0)}
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenDoc(d.key)}
                                    className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold hover:bg-slate-50 dark:border-white/10"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                  </button>
                                  {d.isExcluded ? (
                                    <button
                                      type="button"
                                      onClick={() => handleRestoreDoc(d.key, d.docNumber)}
                                      className="rounded-lg bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-800"
                                    >
                                      Restaurar
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openExcludeModal({
                                          key: d.key,
                                          docNumber: d.docNumber,
                                          date: d.date,
                                          totalBs: d.totalBs,
                                          defaultReason:
                                            d.detailStatus === 'empty'
                                              ? 'Factura sin detalle en A2 (intento fallido)'
                                              : 'Factura incompleta en A2',
                                        })
                                      }
                                      className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-700"
                                    >
                                      Excluir
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Subtab 3: Excluidas del Cierre */}
                {auditSubTab === 'excluidas' && (
                  <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead className="bg-slate-800 text-[11px] font-bold text-white">
                        <tr>
                          <th className="px-3 py-2.5">Fecha</th>
                          <th className="px-3 py-2.5">Documento</th>
                          <th className="px-3 py-2.5">Cliente</th>
                          <th className="px-3 py-2.5">Motivo / Registrado por</th>
                          <th className="px-3 py-2.5 text-right">Total Bs.</th>
                          <th className="px-3 py-2.5 text-right">Total $</th>
                          <th className="px-3 py-2.5 text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white dark:divide-white/5 dark:bg-slate-900">
                        {auditData.excludedDocs.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-400">
                              No has excluido ninguna factura en este período.
                            </td>
                          </tr>
                        ) : (
                          auditData.excludedDocs.map((d) => (
                            <tr key={d.key}>
                              <td className="px-3 py-2 tabular-nums">
                                {formatDateDisplay(d.date)} {d.timeStr ? `· ${d.timeStr}` : ''}
                              </td>
                              <td className="px-3 py-2 font-extrabold line-through">#{d.docNumber}</td>
                              <td className="px-3 py-2">{d.clientName}</td>
                              <td className="px-3 py-2">
                                <p className="font-semibold text-slate-800 dark:text-slate-100">
                                  {d.exclusion?.reason || 'Excluida del cierre'}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                  Por {d.exclusion?.excludedBy || 'Usuario'} ·{' '}
                                  {d.exclusion?.excludedAt
                                    ? new Date(d.exclusion.excludedAt).toLocaleString('es-VE')
                                    : ''}
                                </p>
                              </td>
                              <td className="px-3 py-2 text-right font-bold tabular-nums">
                                {formatBs(d.totalBs)}
                              </td>
                              <td className="px-3 py-2 text-right font-bold tabular-nums text-sky-700">
                                {formatCost(d.totalUsd)}
                              </td>
                              <td className="px-3 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRestoreDoc(d.key, d.docNumber)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-800"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Restaurar al cierre
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Modal detalle de Factura / Nota de Entrega */}
      {(loadingDocDetail || docDetail) && (
        <div
          onClick={() => {
            setDocDetail(null);
            setLoadingDocDetail(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/55 p-3 backdrop-blur-xs md:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-card flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden overscroll-contain rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-white/10">
              {docDetail ? (
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        docDetail.channel === 'nota'
                          ? 'bg-purple-100 text-purple-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {docDetail.channel === 'nota'
                        ? 'Nota de Entrega (Costo Base SIN IVA)'
                        : 'Factura de Caja'}
                    </span>
                    <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                      #{docDetail.docNumber}
                    </h3>
                    {docDetail.isExcluded && (
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-white">
                        Excluida del cierre
                      </span>
                    )}
                    {docDetail.detailStatus === 'empty' && (
                      <span className="rounded-md bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                        Sin detalle en A2
                      </span>
                    )}
                    {docDetail.detailStatus === 'partial' && (
                      <span className="rounded-md bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">
                        Detalle parcial ({docDetail.itemsCount}/{docDetail.expectedItems})
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs font-bold text-slate-700 dark:text-slate-200">
                    {docDetail.clientName}
                    {docDetail.clientRif ? ` · ${docDetail.clientRif}` : ''}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Fecha: {formatDateDisplay(docDetail.date)}
                    {docDetail.timeStr ? ` ${docDetail.timeStr}` : ''}
                    {docDetail.machineName ? ` · Caja: ${docDetail.machineName}` : ''} ·{' '}
                    {docDetail.itemsCount}
                    {docDetail.expectedItems ? `/${docDetail.expectedItems}` : ''} productos
                    {docDetail.exchangeRate > 0
                      ? ` · Tasa: ${formatBs(docDetail.exchangeRate)} / $`
                      : ''}
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-sm font-bold text-slate-600">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-700" />
                  Cargando detalle...
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setDocDetail(null);
                  setLoadingDocDetail(false);
                }}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {docDetail && (
              <>
                <div className="flex-1 overflow-auto overscroll-contain p-4">
                  {docDetail.lines.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-2xl border border-rose-200 bg-rose-50/70 px-6 py-10 text-center">
                      <AlertTriangle className="h-8 w-8 text-rose-600" />
                      <p className="mt-2 text-sm font-bold text-rose-900">
                        A2 no guardó líneas de productos para esta factura
                      </p>
                      <p className="mt-1 max-w-lg text-xs text-rose-800">
                        El encabezado sí existe en <code>SOperacionInv.dat</code> (por eso suma al
                        total de A2), pero <code>SDetalleVenta.dat</code> no recibió los{' '}
                        <strong>{docDetail.expectedItems || 0}</strong> ítems. Abajo tienes el
                        resumen fiscal exacto del encabezado.
                      </p>
                    </div>
                  ) : (
                    <table className="w-full min-w-[820px] text-left text-xs">
                      <thead className="sticky top-0 bg-[#1e3a5f] text-[11px] font-bold text-white">
                        <tr>
                          <th className="px-3 py-2">Código</th>
                          <th className="px-3 py-2">Producto</th>
                          <th className="px-3 py-2 text-center">IVA</th>
                          <th className="px-3 py-2 text-right">Cant.</th>
                          <th className="px-3 py-2 text-right">
                            {docDetail.channel === 'nota' ? 'Costo $ (s/IVA)' : 'Base $'}
                          </th>
                          <th className="px-3 py-2 text-right">
                            {docDetail.channel === 'nota' ? 'Costo Bs.' : 'Base Bs.'}
                          </th>
                          <th className="px-3 py-2 text-right">IVA $</th>
                          <th className="px-3 py-2 text-right">Subtotal Base $</th>
                          <th className="px-3 py-2 text-right">Subtotal Base Bs.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                        {docDetail.lines.map((l, idx) => (
                          <tr key={`${l.code}-${idx}`}>
                            <td className="px-3 py-2 text-[11px] text-slate-400">{l.code}</td>
                            <td className="px-3 py-2">
                              {onOpenProductProfile ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenProductProfile(l.code)}
                                  title="Ver Ficha 360° e historial de costos por proveedor"
                                  className="text-left font-bold text-slate-800 transition hover:text-violet-700 hover:underline dark:text-slate-100 dark:hover:text-violet-300"
                                >
                                  {l.name}
                                </button>
                              ) : (
                                <p className="font-bold text-slate-800 dark:text-slate-100">{l.name}</p>
                              )}
                              <p className="text-[10px] text-slate-400">{l.categoryName}</p>
                            </td>
                            <td className="px-3 py-2 text-center">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                  l.isExempt === false
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {l.isExempt === false ? `${l.taxRate || 16}%` : 'Exento'}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums">
                              {formatQuantity(l.qty)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-sky-700 dark:text-sky-300">
                              {formatCost(l.unitBaseUsd ?? l.unitPriceUsd)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                              {formatBs(l.unitBaseBs ?? l.unitPriceBs)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-amber-700">
                              {(l.subtotalIvaUsd || 0) > 0 ? formatCost(l.subtotalIvaUsd || 0) : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-bold tabular-nums text-sky-700 dark:text-sky-300">
                              {formatCost(l.subtotalBaseUsd ?? l.subtotalUsd)}
                            </td>
                            <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-900 dark:text-slate-100">
                              {formatBs(l.subtotalBaseBs ?? l.subtotalBs)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                {/* Fiscal breakdown footer */}
                <div className="space-y-3 border-t border-slate-200/80 bg-slate-50/70 px-5 py-3.5 dark:border-white/10 dark:bg-slate-800/40">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <div className="flex flex-wrap gap-3">
                      <span>
                        Exento: <strong>{docDetail.channel === 'nota' ? formatCost(docDetail.exemptUsd || 0) : formatBs(docDetail.exemptBs || 0)}</strong>
                      </span>
                      <span>
                        Base Imp.: <strong>{docDetail.channel === 'nota' ? formatCost(docDetail.taxableBaseUsd || 0) : formatBs(docDetail.taxableBaseBs || 0)}</strong>
                      </span>
                      <span className="text-amber-800 dark:text-amber-300">
                        {docDetail.channel === 'nota' ? 'IVA desgl. (NO sumado): ' : 'IVA: '}
                        <strong>
                          {docDetail.channel === 'nota'
                            ? formatCost(docDetail.ivaUsd || 0)
                            : formatBs(docDetail.ivaBs || 0)}
                        </strong>
                      </span>
                      {docDetail.channel === 'caja' && (docDetail.igtfBs || 0) > 0 && (
                        <span className="text-slate-800 dark:text-slate-100">
                          IGTF 3%: <strong>{formatBs(docDetail.igtfBs || 0)}</strong>
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <span>
                        {docDetail.channel === 'nota' ? 'Total Costo s/IVA Bs.: ' : 'Total A2 Bs.: '}
                        <strong className="text-slate-900 dark:text-slate-100">
                          {formatBs(docDetail.totalBs)}
                        </strong>
                      </span>
                      <span>
                        {docDetail.channel === 'nota' ? 'Total Costo s/IVA $: ' : 'Total $: '}
                        <strong className="text-sky-700 dark:text-sky-300">
                          {formatCost(docDetail.totalUsd)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      {canAuditSales &&
                        (docDetail.isExcluded ? (
                          <button
                            type="button"
                            onClick={() => handleRestoreDoc(docDetail.key, docDetail.docNumber)}
                            className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Restaurar al cierre
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              openExcludeModal({
                                key: docDetail.key,
                                docNumber: docDetail.docNumber,
                                date: docDetail.date,
                                totalBs: docDetail.totalBs,
                                defaultReason: 'Factura duplicada / error en A2',
                              })
                            }
                            className="flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Excluir del cierre
                          </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          exportSalesDocToPdf(docDetail)
                            .then((r) => onNotify(`PDF generado: ${r.fileName}`))
                            .catch(() => onNotify('Error exportando PDF.', 'error'))
                        }
                        className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportSalesDocToExcel(docDetail)
                            .then((r) => onNotify(`Excel generado: ${r.fileName}`))
                            .catch(() => onNotify('Error exportando Excel.', 'error'))
                        }
                        className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        Excel
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal confirmar exclusión (sin window.prompt) */}
      {excludeTarget && (
        <div
          onClick={() => setExcludeTarget(null)}
          className="fixed inset-0 z-[60] flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={handleConfirmExclude}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Excluir factura #{excludeTarget.docNumber}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {formatDateDisplay(excludeTarget.date)} · {formatBs(excludeTarget.totalBs)} — No se
                  borrará; podrás verla, exportarla y restaurarla cuando quieras.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExcludeTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Motivo (opcional)
              </label>
              <input
                type="text"
                autoFocus
                value={excludeReason}
                onChange={(e) => setExcludeReason(e.target.value)}
                placeholder="Ej. Duplicada por error de A2"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium outline-none focus:border-rose-500 focus:bg-white dark:border-white/10 dark:bg-slate-800"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setExcludeTarget(null)}
                className="rounded-xl px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingExclusion}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {savingExclusion ? 'Excluyendo...' : 'Excluir del cierre'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Tasas de Cambio por Fecha */}
      {rateModalOpen && (
        <div
          onClick={() => setRateModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden overscroll-contain bg-slate-900/55 p-3 backdrop-blur-xs md:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-card flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden overscroll-contain rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-white/10">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Tasas de Cambio (Bs / $)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Cada día conserva su propia tasa y los Bs. nativos de Caja nunca se alteran.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRateModalOpen(false)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveRate}
              className="grid grid-cols-1 gap-2.5 border-b border-slate-200/70 bg-slate-50/70 p-4 sm:grid-cols-12 dark:border-white/10 dark:bg-slate-800/40"
            >
              <div className="sm:col-span-5">
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Fecha
                </label>
                <input
                  type="date"
                  required
                  value={rateDateInput}
                  onChange={(e) => setRateDateInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Bs. por 1 $
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  placeholder="Ej. 949.22"
                  value={rateValueInput}
                  onChange={(e) => setRateValueInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-extrabold tabular-nums outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
                />
              </div>
              <div className="flex items-end sm:col-span-3">
                <button
                  type="submit"
                  disabled={savingRate}
                  className="w-full rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {savingRate ? 'Guardando...' : 'Guardar'}
                </button>
              </div>
            </form>

            <div className="flex-1 overflow-y-auto overscroll-contain p-4">
              {rateHistoryRows.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  No hay tasas registradas todavía. Guarda la tasa del día arriba o actualiza la data desde a2.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500 dark:border-white/10">
                    <tr>
                      <th className="py-2">Fecha</th>
                      <th className="py-2 text-right">Tasa</th>
                      <th className="py-2 text-center">Origen</th>
                      <th className="w-9 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {rateHistoryRows.map((row) => (
                      <tr key={row.date}>
                        <td className="py-2 font-bold tabular-nums">
                          {formatDateDisplay(row.date)}
                        </td>
                        <td className="py-2 text-right font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatBs(row.rate)}
                        </td>
                        <td className="py-2 text-center">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                              row.isManual
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-sky-100 text-sky-800'
                            }`}
                          >
                            {row.isManual ? 'Manual' : 'Auto a2'}
                          </span>
                        </td>
                        <td className="py-2 text-right">
                          {row.isManual && (
                            <button
                              type="button"
                              onClick={() => handleDeleteManualRate(row.date)}
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Eliminar tasa manual"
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
        </div>
      )}
    </div>
  );
};
