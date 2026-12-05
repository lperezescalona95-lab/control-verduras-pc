import React from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  ListChecks,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { Movement, TabId } from '../types';
import { formatCost, formatDateDisplay, formatQuantity, getTodayISO } from '../utils/storage';

interface DashboardViewProps {
  movements: Movement[];
  productCount: number;
  onNavigate: (tab: TabId) => void;
  onEditMovement: (m: Movement) => void;
  onDeleteMovement: (id: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  movements,
  productCount,
  onNavigate,
  onEditMovement,
  onDeleteMovement,
}) => {
  const today = getTodayISO();
  const todayMovements = movements.filter((m) => m.date === today);

  const todayMermaCount = todayMovements.filter((m) => m.type === 'merma').length;
  const todayRecepcionCount = todayMovements.filter((m) => m.type === 'recepcion').length;

  const todayMermaKg = todayMovements
    .filter((m) => m.type === 'merma' && m.unit === 'Kg')
    .reduce((sum, m) => sum + m.quantity, 0);

  const todayRecepcionKg = todayMovements
    .filter((m) => m.type === 'recepcion' && m.unit === 'Kg')
    .reduce((sum, m) => sum + m.quantity, 0);

  const recentMovements = [...movements]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 8);

  return (
    <div className="space-y-5 pb-4">
      {/* Today's summary strip */}
      <div className="rounded-3xl bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-700 p-5 text-white shadow-lg">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-emerald-100">
              Resumen de hoy
            </p>
            <h2 className="mt-0.5 text-lg font-bold">{formatDateDisplay(today)}</h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('historial')}
            className="flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm transition hover:bg-white/25"
          >
            <Clock className="h-3.5 w-3.5" />
            Historial / PDF
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-white/12 p-3.5 backdrop-blur-sm">
            <p className="text-xs text-emerald-100">Recepción hoy</p>
            <p className="mt-1 text-2xl font-extrabold">{todayRecepcionCount}</p>
            <p className="text-[11px] text-emerald-100/90">
              {todayRecepcionKg > 0 ? `${formatQuantity(todayRecepcionKg)} Kg recibidos` : 'registros'}
            </p>
          </div>
          <div className="rounded-2xl bg-white/12 p-3.5 backdrop-blur-sm">
            <p className="text-xs text-rose-100">Merma hoy</p>
            <p className="mt-1 text-2xl font-extrabold">{todayMermaCount}</p>
            <p className="text-[11px] text-rose-100/90">
              {todayMermaKg > 0 ? `${formatQuantity(todayMermaKg)} Kg perdidos` : 'registros'}
            </p>
          </div>
          <div className="hidden rounded-2xl bg-white/12 p-3.5 backdrop-blur-sm sm:block">
            <p className="text-xs text-emerald-100">Total registros</p>
            <p className="mt-1 text-2xl font-extrabold">{movements.length}</p>
            <p className="text-[11px] text-emerald-100/90">en base de datos</p>
          </div>
          <div className="hidden rounded-2xl bg-white/12 p-3.5 backdrop-blur-sm sm:block">
            <p className="text-xs text-emerald-100">Catálogo</p>
            <p className="mt-1 text-2xl font-extrabold">{productCount}</p>
            <p className="text-[11px] text-emerald-100/90">productos activos</p>
          </div>
        </div>
      </div>

      {/* Main actions */}
      <div>
        <h3 className="mb-2.5 px-1 text-xs font-bold uppercase tracking-wider text-slate-500">
          Operaciones principales
        </h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <button
            type="button"
            onClick={() => onNavigate('merma')}
            className="group flex items-center justify-between rounded-3xl border border-rose-200 bg-white p-4 text-left shadow-sm transition hover:border-rose-300 hover:shadow-md active:scale-[0.99]"
          >
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 transition group-hover:bg-rose-600 group-hover:text-white">
                <ArrowDownCircle className="h-8 w-8" />
              </div>
              <div>
                <h4 className="text-lg font-bold text-slate-900">Cargar Merma</h4>
                <p className="text-xs text-slate-500">
                  Merma general de verduras dañadas o perdidas
                </p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-rose-600" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('recepcion')}
            className="group flex items-center justify-between rounded-3xl border border-emerald-200 bg-white p-4 text-left shadow-sm transition hover:border-emerald-300 hover:shadow-md active:scale-[0.99]"
          >
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 transition group-hover:bg-emerald-700 group-hover:text-white">
                <ArrowUpCircle className="h-8 w-8" />
              </div>
              <div>
                <h4 className="text-lg font-bold text-slate-900">Recepción de Mercancía</h4>
                <p className="text-xs text-slate-500">
                  Timote (recibido + factura) o Valencia + costos
                </p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-emerald-700" />
          </button>
        </div>
      </div>

      {/* Secondary shortcuts */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate('excel')}
          className="flex flex-col items-start rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-emerald-300 active:scale-[0.99]"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <span className="mt-2.5 text-sm font-bold text-slate-900">Exportar Excel</span>
          <span className="text-[11px] text-slate-500">Con fórmulas listas</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('catalogo')}
          className="flex flex-col items-start rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-emerald-300 active:scale-[0.99]"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <ListChecks className="h-5 w-5" />
          </div>
          <span className="mt-2.5 text-sm font-bold text-slate-900">Lista y Costos</span>
          <span className="text-[11px] text-slate-500">{productCount} productos</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('historial')}
          className="col-span-2 flex flex-col items-start rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-emerald-300 active:scale-[0.99] md:col-span-1"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
            <Clock className="h-5 w-5" />
          </div>
          <span className="mt-2.5 text-sm font-bold text-slate-900">Historial y PDF</span>
          <span className="text-[11px] text-slate-500">Detalle por usuario y fecha</span>
        </button>
      </div>

      {/* Recent movements */}
      <div>
        <div className="mb-2.5 flex items-center justify-between px-1">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Últimos movimientos
          </h3>
          {movements.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('historial')}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Ver todos ({movements.length})
            </button>
          )}
        </div>

        {recentMovements.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center">
            <p className="text-sm font-semibold text-slate-600">
              Aún no hay movimientos registrados
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Toca &ldquo;Cargar Merma&rdquo; o &ldquo;Recepción de Mercancía&rdquo; para comenzar.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {recentMovements.map((m) => {
              const isMerma = m.type === 'merma';
              const isTimote = m.supplier === 'timote';
              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3 shadow-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                          isMerma ? 'bg-rose-500' : isTimote ? 'bg-indigo-600' : 'bg-emerald-600'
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
                          ? 'bg-rose-50 text-rose-700'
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
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      aria-label="Editar"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteMovement(m.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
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
    </div>
  );
};
