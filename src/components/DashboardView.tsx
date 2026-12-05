import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Layers,
  ListChecks,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Movement, TabId } from '../types';
import {
  formatCost,
  formatDateDisplay,
  formatQuantity,
  getDaysAgoISO,
  getTodayISO,
} from '../utils/storage';

interface DashboardViewProps {
  movements: Movement[];
  productCount: number;
  onNavigate: (tab: TabId) => void;
  onEditMovement: (m: Movement) => void;
  onDeleteMovement: (id: string) => void;
}

interface ChartPoint {
  date: string;
  label: string;
  fullDate: string;
  recepcion: number;
  merma: number;
}

const SHORT_DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const staggerContainer = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.05,
    },
  },
};

const staggerItem = {
  hidden: { opacity: 0, y: 10 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] as const },
  },
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  movements,
  productCount,
  onNavigate,
  onEditMovement,
  onDeleteMovement,
}) => {
  const today = getTodayISO();
  const weekStart = getDaysAgoISO(6);

  const todayMovements = useMemo(
    () => movements.filter((m) => m.date === today),
    [movements, today]
  );

  const weekMovements = useMemo(
    () => movements.filter((m) => m.date >= weekStart && m.date <= today),
    [movements, weekStart, today]
  );

  const todayMermaCount = todayMovements.filter((m) => m.type === 'merma').length;
  const todayRecepcionCount = todayMovements.filter((m) => m.type === 'recepcion').length;

  const todayMermaTotal = todayMovements
    .filter((m) => m.type === 'merma')
    .reduce((sum, m) => sum + m.quantity, 0);

  const todayRecepcionTotal = todayMovements
    .filter((m) => m.type === 'recepcion')
    .reduce((sum, m) => sum + m.quantity, 0);

  // Build 7-day chart series
  const chartData: ChartPoint[] = useMemo(() => {
    const points: ChartPoint[] = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const iso = getDaysAgoISO(offset);
      const [y, m, d] = iso.split('-').map(Number);
      const dateObj = new Date(y, (m || 1) - 1, d || 1);
      const dayLabel = SHORT_DAYS[dateObj.getDay()] ?? iso.slice(5);

      const dayRecep = movements
        .filter((mv) => mv.date === iso && mv.type === 'recepcion')
        .reduce((s, mv) => s + mv.quantity, 0);
      const dayMerma = movements
        .filter((mv) => mv.date === iso && mv.type === 'merma')
        .reduce((s, mv) => s + mv.quantity, 0);

      points.push({
        date: iso,
        label: offset === 0 ? 'Hoy' : dayLabel,
        fullDate: formatDateDisplay(iso),
        recepcion: Number(dayRecep.toFixed(2)),
        merma: Number(dayMerma.toFixed(2)),
      });
    }
    return points;
  }, [movements]);

  const recentMovements = useMemo(
    () => [...movements].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6),
    [movements]
  );

  return (
    <motion.div
      variants={staggerContainer}
      initial="hidden"
      animate="show"
      className="space-y-5 pb-4"
    >
      {/* Top Row: 4 Frosted Glass KPI Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {/* KPI 1: Recepción Hoy */}
        <motion.div
          variants={staggerItem}
          whileHover={{ y: -2 }}
          className="glass-card glass-tint-emerald rounded-3xl p-4 transition-colors hover:border-emerald-300/60"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">Recepción Hoy</span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
              {todayRecepcionCount} {todayRecepcionCount === 1 ? 'carga' : 'cargas'}
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            {formatQuantity(todayRecepcionTotal)}{' '}
            <span className="text-sm font-bold text-slate-500">Kg/Und</span>
          </p>
        </motion.div>

        {/* KPI 2: Merma Hoy (Soft Purple) */}
        <motion.div
          variants={staggerItem}
          whileHover={{ y: -2 }}
          className="glass-card glass-tint-purple rounded-3xl p-4 transition-colors hover:border-purple-300/60"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">Merma Hoy</span>
            <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-bold text-purple-700">
              {todayMermaCount} {todayMermaCount === 1 ? 'reg.' : 'regs.'}
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            {formatQuantity(todayMermaTotal)}{' '}
            <span className="text-sm font-bold text-slate-500">Kg/Und</span>
          </p>
        </motion.div>

        {/* KPI 3: Cargas Semana */}
        <motion.div
          variants={staggerItem}
          whileHover={{ y: -2 }}
          className="glass-card glass-tint-emerald rounded-3xl p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">Movimientos (7 días)</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Layers className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            {weekMovements.length}
          </p>
        </motion.div>

        {/* KPI 4: Catálogo Activo */}
        <motion.div
          variants={staggerItem}
          whileHover={{ y: -2 }}
          className="glass-card glass-tint-purple rounded-3xl p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">Catálogo Activo</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
              <ListChecks className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            {productCount}
          </p>
        </motion.div>
      </div>

      {/* Middle Row: 7-Day Interactive Recharts Chart */}
      <motion.div variants={staggerItem} className="glass-card rounded-3xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Recepción vs. Merma{' '}
              <span className="font-medium text-slate-500">(Últimos 7 días)</span>
            </h2>
            <p className="text-xs text-slate-500">
              Comparativa diaria del flujo de mercancía ({formatDateDisplay(weekStart)} –{' '}
              {formatDateDisplay(today)})
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-3 text-xs font-semibold">
              <span className="flex items-center gap-1.5 text-slate-700">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                Recepción
              </span>
              <span className="flex items-center gap-1.5 text-slate-700">
                <span className="h-2.5 w-2.5 rounded-full bg-purple-500" />
                Merma
              </span>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('historial')}
              className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-purple-300 hover:text-purple-700"
            >
              <Clock className="h-3.5 w-3.5" />
              Historial / PDF
            </button>
          </div>
        </div>

        <div className="h-56 w-full sm:h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="emeraldGlassFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="purpleGlassFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#a855f7" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#a855f7" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.14} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#94a3b8', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={48}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const point = payload[0]?.payload as ChartPoint | undefined;
                  if (!point) return null;
                  return (
                    <div className="glass-card rounded-2xl px-3.5 py-2.5 text-xs shadow-xl">
                      <p className="mb-1 font-bold text-slate-900">
                        {point.label} ({point.fullDate})
                      </p>
                      <p className="flex items-center gap-1.5 font-semibold text-emerald-700">
                        <span className="h-2 w-2 rounded-full bg-emerald-500" />
                        Recepción: {formatQuantity(point.recepcion)}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 font-semibold text-purple-700">
                        <span className="h-2 w-2 rounded-full bg-purple-500" />
                        Merma: {formatQuantity(point.merma)}
                      </p>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="recepcion"
                stroke="#10b981"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#emeraldGlassFill)"
                activeDot={{ r: 5, strokeWidth: 0, fill: '#10b981' }}
              />
              <Area
                type="monotone"
                dataKey="merma"
                stroke="#a855f7"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#purpleGlassFill)"
                activeDot={{ r: 5, strokeWidth: 0, fill: '#a855f7' }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </motion.div>

      {/* Bottom Row: Quick Actions + Recent Movements */}
      <motion.div variants={staggerItem} className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Action cards & shortcuts */}
        <div className="space-y-3 lg:col-span-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.99 }}
              onClick={() => onNavigate('merma')}
              className="glass-card glass-tint-purple group flex items-center justify-between rounded-3xl p-4 text-left transition-colors hover:border-purple-300/70"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-purple-100 text-purple-700 transition group-hover:bg-purple-600 group-hover:text-white">
                  <ArrowDownCircle className="h-7 w-7" />
                </div>
                <div>
                  <h4 className="text-base font-bold text-slate-900">Cargar Merma</h4>
                  <p className="text-xs text-slate-500">Registrar pérdida general</p>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-purple-600" />
            </motion.button>

            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.99 }}
              onClick={() => onNavigate('recepcion')}
              className="glass-card glass-tint-emerald group flex items-center justify-between rounded-3xl p-4 text-left transition-colors hover:border-emerald-300/70"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 transition group-hover:bg-emerald-600 group-hover:text-white">
                  <ArrowUpCircle className="h-7 w-7" />
                </div>
                <div>
                  <h4 className="text-base font-bold text-slate-900">Recepción de Mercancía</h4>
                  <p className="text-xs text-slate-500">Timote, Valencia y costos</p>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-emerald-600" />
            </motion.button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.99 }}
              onClick={() => onNavigate('excel')}
              className="glass-card flex flex-col items-start rounded-2xl p-3.5 text-left transition-colors hover:border-emerald-300/70"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <span className="mt-2 text-sm font-bold text-slate-900">Exportar Excel</span>
              <span className="text-[11px] text-slate-500">Con fórmulas listas</span>
            </motion.button>

            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.99 }}
              onClick={() => onNavigate('catalogo')}
              className="glass-card flex flex-col items-start rounded-2xl p-3.5 text-left transition-colors hover:border-purple-300/70"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
                <ListChecks className="h-5 w-5" />
              </div>
              <span className="mt-2 text-sm font-bold text-slate-900">Lista y Costos</span>
              <span className="text-[11px] text-slate-500">{productCount} productos</span>
            </motion.button>
          </div>
        </div>

        {/* Right: Recent movements glass card */}
        <div className="glass-card rounded-3xl p-4 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between px-1">
            <h3 className="text-sm font-extrabold text-slate-900">Últimos Movimientos</h3>
            {movements.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('historial')}
                className="text-xs font-bold text-emerald-700 hover:underline"
              >
                Ver todos ({movements.length})
              </button>
            )}
          </div>

          {recentMovements.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300/80 py-10 text-center">
              <p className="text-sm font-semibold text-slate-600">
                Aún no hay movimientos registrados
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Toca &ldquo;Cargar Merma&rdquo; o &ldquo;Recepción de Mercancía&rdquo; para comenzar.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {recentMovements.map((m) => {
                const isMerma = m.type === 'merma';
                const isTimote = m.supplier === 'timote';
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/70 bg-slate-50/60 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                            isMerma
                              ? 'bg-purple-500'
                              : isTimote
                                ? 'bg-indigo-500'
                                : 'bg-emerald-500'
                          }`}
                        />
                        <p className="truncate text-sm font-bold text-slate-900">
                          {m.productName}
                        </p>
                        {!isMerma && m.supplier && (
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${
                              isTimote
                                ? 'bg-indigo-100 text-indigo-700'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {m.supplier}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">
                        {isMerma ? 'Merma' : 'Recepción'} · {formatDateDisplay(m.date)}
                        {m.createdBy ? ` · Por: ${m.createdBy}` : ''}
                        {m.cost !== undefined ? ` · ${formatCost(m.cost)}` : ''}
                        {m.note ? ` · ${m.note}` : ''}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <span
                        className={`rounded-xl px-2 py-1 text-[11px] font-bold ${
                          isMerma
                            ? 'bg-purple-50 text-purple-700'
                            : isTimote
                              ? 'bg-indigo-50 text-indigo-700'
                              : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {isTimote && m.billedQuantity !== undefined
                          ? `R:${formatQuantity(m.quantity)} P:${formatQuantity(m.billedQuantity)}`
                          : `${isMerma ? '-' : '+'}${formatQuantity(m.quantity)} ${m.unit}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => onEditMovement(m)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
                        aria-label="Editar"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteMovement(m.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-purple-50 hover:text-purple-700"
                        aria-label="Eliminar"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
