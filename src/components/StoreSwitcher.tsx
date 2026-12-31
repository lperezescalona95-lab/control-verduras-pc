import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Pencil,
  Plus,
  Settings2,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import type { StoreColor, StoreInfo } from '../types';
import { useScrollLock } from '../utils/useScrollLock';

export const STORE_COLOR_STYLES: Record<
  StoreColor,
  { dot: string; pill: string; badge: string; label: string }
> = {
  emerald: {
    dot: 'bg-emerald-500',
    pill: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-200',
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
    label: 'Verde',
  },
  sky: {
    dot: 'bg-sky-500',
    pill: 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-500/40 dark:bg-sky-950/40 dark:text-sky-200',
    badge: 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300',
    label: 'Azul',
  },
  indigo: {
    dot: 'bg-indigo-500',
    pill: 'border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-500/40 dark:bg-indigo-950/40 dark:text-indigo-200',
    badge: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300',
    label: 'Índigo',
  },
  amber: {
    dot: 'bg-amber-500',
    pill: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
    label: 'Ámbar',
  },
  rose: {
    dot: 'bg-rose-500',
    pill: 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200',
    badge: 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300',
    label: 'Rojo',
  },
  violet: {
    dot: 'bg-violet-500',
    pill: 'border-violet-300 bg-violet-50 text-violet-900 dark:border-violet-500/40 dark:bg-violet-950/40 dark:text-violet-200',
    badge: 'bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300',
    label: 'Violeta',
  },
};

const COLOR_KEYS: StoreColor[] = ['emerald', 'sky', 'indigo', 'amber', 'rose', 'violet'];

interface StoreSwitcherProps {
  stores: StoreInfo[];
  activeStore: StoreInfo | null;
  canManageStores: boolean;
  onSelectStore: (storeId: string) => void;
  onCreateStore: (payload: { name: string; shortName?: string; color?: StoreColor }) => Promise<void>;
  onUpdateStore: (
    id: string,
    patch: { name?: string; shortName?: string; color?: StoreColor }
  ) => Promise<void>;
  onDeleteStore: (id: string) => Promise<void>;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

export const StoreSwitcher: React.FC<StoreSwitcherProps> = ({
  stores,
  activeStore,
  canManageStores,
  onSelectStore,
  onCreateStore,
  onUpdateStore,
  onDeleteStore,
  onNotify,
}) => {
  const [open, setOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newShort, setNewShort] = useState('');
  const [newColor, setNewColor] = useState<StoreColor>('indigo');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editShort, setEditShort] = useState('');
  const [editColor, setEditColor] = useState<StoreColor>('emerald');
  const [busy, setBusy] = useState(false);

  const menuRef = useRef<HTMLDivElement | null>(null);
  useScrollLock(manageOpen);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const currentStyle = STORE_COLOR_STYLES[activeStore?.color || 'emerald'] || STORE_COLOR_STYLES.emerald;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    try {
      await onCreateStore({
        name: newName.trim(),
        shortName: newShort.trim() || undefined,
        color: newColor,
      });
      setNewName('');
      setNewShort('');
      setNewColor('indigo');
      onNotify('Tienda creada correctamente.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo crear la tienda.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    if (!editName.trim()) return;
    setBusy(true);
    try {
      await onUpdateStore(id, {
        name: editName.trim(),
        shortName: editShort.trim() || editName.trim(),
        color: editColor,
      });
      setEditingId(null);
      onNotify('Tienda actualizada.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo actualizar la tienda.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (s: StoreInfo) => {
    const ok = window.confirm(
      `¿Eliminar "${s.name}" del selector de tiendas?\n\nNota: sus archivos de respaldo en disco no se borran automáticamente.`
    );
    if (!ok) return;
    setBusy(true);
    try {
      await onDeleteStore(s.id);
      onNotify('Tienda eliminada del selector.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo eliminar la tienda.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-extrabold transition hover:opacity-90 ${currentStyle.pill}`}
          title="Cambiar tienda activa"
        >
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${currentStyle.dot}`} />
          <Store className="h-3.5 w-3.5 shrink-0" />
          <span className="max-w-[140px] truncate sm:max-w-[210px]">
            {activeStore?.name || 'Tienda'}
          </span>
          <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>

        {open && (
          <div className="absolute right-0 top-full z-40 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Seleccionar tienda
              </p>
            </div>
            <div className="max-h-72 overflow-y-auto p-1.5">
              {stores.map((s) => {
                const st = STORE_COLOR_STYLES[s.color || 'emerald'] || STORE_COLOR_STYLES.emerald;
                const isActive = s.id === activeStore?.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      if (!isActive) onSelectStore(s.id);
                    }}
                    className={`flex w-full items-start justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition ${
                      isActive
                        ? 'bg-slate-100 dark:bg-slate-800'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${st.dot}`} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                          {s.name}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {s.stats && (s.stats.productsCount > 0 || s.stats.salesDays > 0 || s.stats.purchaseInvoices > 0)
                            ? `${s.stats.productsCount.toLocaleString('es-VE')} prod. · ${s.stats.salesDays} días vtas · ${s.stats.purchaseInvoices} comp.`
                            : 'Sin data cargada todavía'}
                        </p>
                      </div>
                    </div>
                    {isActive && <Check className="mt-1 h-4 w-4 shrink-0 text-emerald-600" />}
                  </button>
                );
              })}
            </div>
            {canManageStores && (
              <div className="border-t border-slate-100 p-1.5 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setManageOpen(true);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  Administrar tiendas
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal de Administración de Tiendas */}
      {manageOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setManageOpen(false)}
        >
          <div
            className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl dark:bg-slate-900 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-700">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Administrar Tiendas
                </h3>
                <p className="text-xs text-slate-500">
                  Cada tienda mantiene sus propios archivos, compras, ventas, cajas e historial de costos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManageOpen(false)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="space-y-2">
                {stores.map((s) => {
                  const st = STORE_COLOR_STYLES[s.color || 'emerald'] || STORE_COLOR_STYLES.emerald;
                  const isEditing = editingId === s.id;
                  return (
                    <div
                      key={s.id}
                      className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700"
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            placeholder="Nombre completo"
                            className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                          />
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={editShort}
                              onChange={(e) => setEditShort(e.target.value)}
                              placeholder="Nombre corto"
                              className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                            />
                            <div className="flex items-center gap-1">
                              {COLOR_KEYS.map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() => setEditColor(c)}
                                  className={`h-6 w-6 rounded-full ${STORE_COLOR_STYLES[c].dot} ${
                                    editColor === c ? 'ring-2 ring-slate-900 ring-offset-1 dark:ring-white' : 'opacity-60'
                                  }`}
                                />
                              ))}
                            </div>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSaveEdit(s.id)}
                              className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              Guardar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className={`h-3 w-3 shrink-0 rounded-full ${st.dot}`} />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                                {s.name}
                                {s.isDefault && (
                                  <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                    Principal
                                  </span>
                                )}
                              </p>
                              <p className="truncate text-[10px] text-slate-500">
                                ID: {s.id}
                                {s.lastA2Folder ? ` · Carpeta: ${s.lastA2Folder}` : ' · Sin carpeta a2 asignada'}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(s.id);
                                setEditName(s.name);
                                setEditShort(s.shortName || s.name);
                                setEditColor(s.color || 'emerald');
                              }}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800"
                              title="Editar"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            {!s.isDefault && s.id !== 'europa' && stores.length > 1 && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDelete(s)}
                                className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                                title="Eliminar"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <form onSubmit={handleCreate} className="space-y-2.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800/50">
                <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                  Agregar nueva tienda
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Nombre completo (ej. SUPERMERCADO...)"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    value={newShort}
                    onChange={(e) => setNewShort(e.target.value)}
                    placeholder="Nombre corto (opcional)"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-500">Color:</span>
                    {COLOR_KEYS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewColor(c)}
                        className={`h-6 w-6 rounded-full ${STORE_COLOR_STYLES[c].dot} ${
                          newColor === c ? 'ring-2 ring-slate-900 ring-offset-1 dark:ring-white' : 'opacity-60'
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    type="submit"
                    disabled={busy || !newName.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Crear tienda
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
