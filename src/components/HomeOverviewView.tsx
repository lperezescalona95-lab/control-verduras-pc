import React, { useMemo } from 'react';
import {
  ArrowRight,
  Banknote,
  Beef,
  CreditCard,
  FolderSync,
  Leaf,
  Network,
  PackageSearch,
  ReceiptText,
  Scale,
  Shield,
  ShoppingBag,
} from 'lucide-react';
import type {
  A2CatalogMeta,
  CashMarket,
  CashMovement,
  MeatReconciliation,
  Movement,
  PriceComparisonList,
  PurchasesHistoryMeta,
  SalesHistoryMeta,
  StoreInfo,
  TabId,
  UserPermissions,
} from '../types';
import { computeMeatSummary } from '../utils/meatExport';
import { formatBs, formatCost, formatDateDisplay, formatQuantity, getTodayISO } from '../utils/storage';

interface HomeOverviewViewProps {
  userName: string;
  userRoleLabel: string;
  permissions: UserPermissions;
  securityEnabled: boolean;
  canUpdateData: boolean;
  connectionLabel: string;
  a2Meta: A2CatalogMeta | null;
  salesMeta: SalesHistoryMeta | null;
  purchasesMeta?: PurchasesHistoryMeta | null;
  activeStore?: StoreInfo | null;
  movements: Movement[];
  comparisons: PriceComparisonList[];
  meatReconciliations: MeatReconciliation[];
  cashMarkets: CashMarket[];
  cashMovements: CashMovement[];
  onNavigate: (tab: TabId) => void;
  onOpenDataSync: () => void;
}

export const HomeOverviewView: React.FC<HomeOverviewViewProps> = ({
  userName,
  userRoleLabel,
  permissions,
  securityEnabled,
  canUpdateData,
  connectionLabel,
  a2Meta,
  salesMeta,
  purchasesMeta,
  activeStore,
  movements,
  comparisons,
  meatReconciliations,
  cashMarkets,
  cashMovements,
  onNavigate,
  onOpenDataSync,
}) => {
  const can = (k: keyof UserPermissions) => !securityEnabled || Boolean(permissions[k]);

  const today = getTodayISO();

  const verdurasToday = useMemo(() => {
    let rec = 0;
    let merma = 0;
    for (const m of movements) {
      if (m.date !== today) continue;
      if (m.type === 'recepcion') rec += m.quantity;
      else merma += m.quantity;
    }
    return { rec, merma };
  }, [movements, today]);

  const cashSplit = useMemo(() => {
    let juridico = 0;
    let personal = 0;
    for (const mv of cashMovements) {
      const sign = mv.type === 'add' ? 1 : -1;
      const hasSplit = mv.juridicoAmount !== undefined || mv.personalAmount !== undefined;
      const jur = hasSplit ? Number(mv.juridicoAmount) || 0 : 0;
      const per = hasSplit ? Number(mv.personalAmount) || 0 : Number(mv.amount) || 0;
      juridico += sign * jur;
      personal += sign * per;
    }
    return {
      juridico,
      personal,
      total: juridico + personal,
    };
  }, [cashMovements]);

  const latestMeat = useMemo(() => {
    const first = meatReconciliations[0];
    if (!first) return null;
    return { rec: first, summary: computeMeatSummary(first) };
  }, [meatReconciliations]);

  const redPricesCount = useMemo(() => {
    const list = comparisons[0];
    if (!list) return 0;
    return list.items.filter(
      (i) => i.competitorPrice > 0 && i.ourPrice > i.competitorPrice + 0.0001
    ).length;
  }, [comparisons]);

  const showVerdurasCard =
    can('verdurasResumen') || can('merma') || can('recepcion');

  const quickActions: {
    tab: TabId;
    perm: keyof UserPermissions;
    title: string;
    desc: string;
    icon: React.ReactNode;
    accent: string;
  }[] = [
    {
      tab: can('verdurasResumen') ? 'verduras_resumen' : can('merma') ? 'merma' : 'recepcion',
      perm: can('verdurasResumen') ? 'verdurasResumen' : can('merma') ? 'merma' : 'recepcion',
      title: 'Control Verduras',
      desc: 'Resumen, merma, recepción y Excel',
      icon: <Leaf className="h-5 w-5" />,
      accent: 'bg-emerald-500/12 text-emerald-700',
    },
    {
      tab: 'comparacion',
      perm: 'comparacion',
      title: 'Comparar Precios',
      desc: 'Listas vs competencia y PDF',
      icon: <Scale className="h-5 w-5" />,
      accent: 'bg-sky-500/12 text-sky-700',
    },
    {
      tab: 'carne',
      perm: 'carne',
      title: 'Cuadre de Carne',
      desc: 'Recepción, ventas, merma y cava',
      icon: <Beef className="h-5 w-5" />,
      accent: 'bg-rose-500/12 text-rose-700',
    },
    {
      tab: 'ventas',
      perm: 'ventas',
      title: 'Registro de Ventas',
      desc: 'Por producto, factura y cliente',
      icon: <ReceiptText className="h-5 w-5" />,
      accent: 'bg-indigo-500/12 text-indigo-700',
    },
    {
      tab: 'cuadre_caja',
      perm: 'cuadreCaja',
      title: 'Cuadre de Cajas',
      desc: 'Cortes X/Z, puntos y tickets',
      icon: <CreditCard className="h-5 w-5" />,
      accent: 'bg-cyan-500/12 text-cyan-700',
    },
    {
      tab: 'compras',
      perm: 'compras',
      title: 'Compras e Ingresos',
      desc: purchasesMeta
        ? `${purchasesMeta.totalInvoices} fact. · ${purchasesMeta.activeSuppliersCount} prov.`
        : 'Facturas, costos y alertas PVP',
      icon: <ShoppingBag className="h-5 w-5" />,
      accent: 'bg-teal-500/12 text-teal-700',
    },
    {
      tab: 'productos',
      perm: 'productos',
      title: 'Maestro de Productos',
      desc: 'Historial de costos y ficha 360°',
      icon: <PackageSearch className="h-5 w-5" />,
      accent: 'bg-violet-500/12 text-violet-700',
    },
    {
      tab: 'efectivo',
      perm: 'efectivo',
      title: 'Control de Efectivo',
      desc: 'Global (compartido entre tiendas)',
      icon: <Banknote className="h-5 w-5" />,
      accent: 'bg-teal-500/12 text-teal-700',
    },
    {
      tab: 'usuarios',
      perm: 'usuarios',
      title: 'Usuarios y Permisos',
      desc: 'Cuentas, claves y ventanas',
      icon: <Shield className="h-5 w-5" />,
      accent: 'bg-amber-500/12 text-amber-700',
    },
    {
      tab: 'red',
      perm: 'red',
      title: 'Red LAN',
      desc: 'Equipos conectados en vivo',
      icon: <Network className="h-5 w-5" />,
      accent: 'bg-slate-500/12 text-slate-700',
    },
  ];

  const allowedActions = quickActions.filter((a) => can(a.perm));

  return (
    <div className="space-y-5 pb-6">
      {/* Bienvenida */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-4 rounded-3xl p-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
            {userRoleLabel} · {connectionLabel}
            {activeStore ? ` · ${activeStore.name}` : ''}
          </p>
          <h2 className="mt-0.5 text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            Hola, {userName || 'Usuario'}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {a2Meta?.importedAt
              ? `Última data cargada: ${new Date(a2Meta.importedAt).toLocaleString('es-VE')} (${a2Meta.totalCount.toLocaleString('es-VE')} productos)`
              : 'Aquí tienes el resumen de los módulos habilitados para tu usuario.'}
          </p>
        </div>

        {canUpdateData && (
          <button
            type="button"
            onClick={onOpenDataSync}
            className="flex items-center gap-2 rounded-2xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800"
          >
            <FolderSync className="h-4 w-4" />
            Actualizar data
          </button>
        )}
      </div>

      {/* KPIs adaptables por permiso */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {can('efectivo') && (
          <button
            type="button"
            onClick={() => onNavigate('efectivo')}
            className="glass-card rounded-2xl p-4 text-left transition hover:border-emerald-400"
          >
            <p className="text-xs font-semibold text-slate-500">Efectivo en Mercados (Bs. · Global)</p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
              {formatBs(cashSplit.total)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Jur: {formatBs(cashSplit.juridico)} · Per: {formatBs(cashSplit.personal)}
            </p>
            <p className="mt-0.5 text-[10px] text-slate-400">
              {cashMarkets.length} mercado{cashMarkets.length === 1 ? '' : 's'} registrado{cashMarkets.length === 1 ? '' : 's'}
            </p>
          </button>
        )}

        {showVerdurasCard && (
          <button
            type="button"
            onClick={() =>
              onNavigate(can('verdurasResumen') ? 'verduras_resumen' : 'recepcion')
            }
            className="glass-card rounded-2xl p-4 text-left transition hover:border-emerald-400"
          >
            <p className="text-xs font-semibold text-slate-500">Verduras hoy</p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
              {formatQuantity(verdurasToday.rec)} rec.
            </p>
            <p className="mt-1 text-[11px] text-purple-600">
              Merma hoy: {formatQuantity(verdurasToday.merma)}
            </p>
          </button>
        )}

        {can('carne') && (
          <button
            type="button"
            onClick={() => onNavigate('carne')}
            className="glass-card rounded-2xl p-4 text-left transition hover:border-rose-400"
          >
            <p className="text-xs font-semibold text-slate-500">Último Cuadre de Carne</p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
              {latestMeat ? formatCost(latestMeat.summary.realProfit) : '—'}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {latestMeat
                ? `${formatDateDisplay(latestMeat.rec.startDate)} al ${formatDateDisplay(
                    latestMeat.rec.endDate
                  )} · Descuadre: ${latestMeat.summary.diffKg.toFixed(1)} kg`
                : 'Sin cuadres guardados aún'}
            </p>
          </button>
        )}

        {can('ventas') && (
          <button
            type="button"
            onClick={() => onNavigate('ventas')}
            className="glass-card rounded-2xl p-4 text-left transition hover:border-indigo-400"
          >
            <p className="text-xs font-semibold text-slate-500">Registro de Ventas</p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-indigo-700 dark:text-indigo-300">
              {salesMeta ? `${salesMeta.totalDays} días` : 'Sin datos'}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {salesMeta?.totalDocs
                ? `${salesMeta.totalDocs.toLocaleString('es-VE')} facturas y notas`
                : salesMeta?.maxDate
                  ? `Hasta ${formatDateDisplay(salesMeta.maxDate)}`
                  : 'Carga la data para consultar'}
            </p>
          </button>
        )}

        {can('comparacion') && (
          <button
            type="button"
            onClick={() => onNavigate('comparacion')}
            className="glass-card rounded-2xl p-4 text-left transition hover:border-sky-400"
          >
            <p className="text-xs font-semibold text-slate-500">Comparador de Precios</p>
            <p
              className={`mt-1 text-2xl font-extrabold tabular-nums ${
                redPricesCount > 0 ? 'text-rose-600' : 'text-emerald-700'
              }`}
            >
              {comparisons.length > 0 ? `${redPricesCount} en rojo` : '0 listas'}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {comparisons[0]
                ? `Última lista: ${comparisons[0].title}`
                : 'Crea tu primera comparación'}
            </p>
          </button>
        )}
      </div>

      {/* Accesos rapidos */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
          Accesos rápidos
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {allowedActions.map((act) => (
            <button
              key={act.title}
              type="button"
              onClick={() => onNavigate(act.tab)}
              className="glass-card group flex items-center justify-between gap-3 rounded-2xl p-4 text-left transition hover:border-emerald-400/70"
            >
              <div className="flex items-center gap-3">
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${act.accent}`}>
                  {act.icon}
                </div>
                <div>
                  <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    {act.title}
                  </p>
                  <p className="text-[11px] text-slate-500">{act.desc}</p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-emerald-600" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
