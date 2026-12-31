import React, { useState } from 'react';
import {
  Check,
  KeyRound,
  Lock,
  Plus,
  Shield,
  ShieldOff,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { AppUser, SecuritySettings, StoreInfo, UserPermissions } from '../types';

interface UsersPermissionsViewProps {
  canManageSecurity: boolean;
  security: SecuritySettings;
  stores?: StoreInfo[];
  onToggleEnabled: (enabled: boolean) => Promise<void>;
  onCreateUser: (payload: {
    username: string;
    displayName: string;
    password: string;
    role: 'admin' | 'operator';
    allowedStoreIds?: string[];
    permissions: UserPermissions;
  }) => Promise<void>;
  onUpdateUser: (
    id: string,
    patch: {
      displayName?: string;
      password?: string;
      role?: 'admin' | 'operator';
      active?: boolean;
      allowedStoreIds?: string[];
      permissions?: UserPermissions;
    }
  ) => Promise<void>;
  onDeleteUser: (id: string) => Promise<void>;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
}

const PERMISSION_GROUPS: {
  title: string;
  items: { key: keyof UserPermissions; label: string }[];
}[] = [
  {
    title: 'Ventanas principales',
    items: [
      { key: 'inicio', label: 'Inicio (Panel Principal)' },
      { key: 'comparacion', label: 'Comparar Precios' },
      { key: 'carne', label: 'Cuadre de Carne' },
      { key: 'ventas', label: 'Registro de Ventas' },
      { key: 'auditoriaVentas', label: 'Auditoría A2 y Duplicadas' },
      { key: 'cuadreCaja', label: 'Cuadre de Cajas / Puntos' },
      { key: 'compras', label: 'Compras e Ingresos' },
      { key: 'productos', label: 'Maestro de Productos (360°)' },
      { key: 'efectivo', label: 'Control de Efectivo' },
      { key: 'red', label: 'Red LAN' },
    ],
  },
  {
    title: 'Submenú Control Verduras',
    items: [
      { key: 'verdurasResumen', label: 'Resumen Verduras' },
      { key: 'merma', label: 'Cargar Merma' },
      { key: 'recepcion', label: 'Recepción' },
      { key: 'excel', label: 'Exportar Excel' },
      { key: 'historial', label: 'Historial y PDF' },
      { key: 'catalogo', label: 'Lista y Costos' },
    ],
  },
  {
    title: 'Administración (Servidor)',
    items: [
      { key: 'actualizarData', label: 'Actualizar Data' },
      { key: 'usuarios', label: 'Usuarios y Permisos' },
    ],
  },
];

const PERMISSION_LABELS = PERMISSION_GROUPS.flatMap((g) => g.items);

const DEFAULT_OP_PERMS: UserPermissions = {
  inicio: true,
  verdurasResumen: true,
  merma: true,
  recepcion: true,
  excel: true,
  historial: true,
  catalogo: true,
  comparacion: true,
  carne: false,
  ventas: false,
  auditoriaVentas: false,
  cuadreCaja: false,
  compras: false,
  productos: false,
  efectivo: false,
  usuarios: false,
  red: true,
  actualizarData: false,
};

const ALL_ADMIN_PERMS: UserPermissions = {
  inicio: true,
  verdurasResumen: true,
  merma: true,
  recepcion: true,
  excel: true,
  historial: true,
  catalogo: true,
  comparacion: true,
  carne: true,
  ventas: true,
  auditoriaVentas: true,
  cuadreCaja: true,
  compras: true,
  productos: true,
  efectivo: true,
  usuarios: true,
  red: true,
  actualizarData: true,
};

const ONLY_VERDURAS_PERMS: UserPermissions = {
  inicio: true,
  verdurasResumen: true,
  merma: true,
  recepcion: true,
  excel: true,
  historial: true,
  catalogo: true,
  comparacion: false,
  carne: false,
  ventas: false,
  auditoriaVentas: false,
  cuadreCaja: false,
  compras: false,
  productos: false,
  efectivo: false,
  usuarios: false,
  red: true,
  actualizarData: false,
};

const ONLY_CARNE_PERMS: UserPermissions = {
  inicio: true,
  verdurasResumen: false,
  merma: false,
  recepcion: false,
  excel: false,
  historial: false,
  catalogo: false,
  comparacion: false,
  carne: true,
  ventas: false,
  auditoriaVentas: false,
  cuadreCaja: false,
  compras: false,
  productos: false,
  efectivo: false,
  usuarios: false,
  red: true,
  actualizarData: false,
};

const ONLY_CAJAS_PERMS: UserPermissions = {
  inicio: true,
  verdurasResumen: false,
  merma: false,
  recepcion: false,
  excel: false,
  historial: false,
  catalogo: false,
  comparacion: false,
  carne: false,
  ventas: true,
  auditoriaVentas: true,
  cuadreCaja: true,
  compras: false,
  productos: false,
  efectivo: false,
  usuarios: false,
  red: true,
  actualizarData: false,
};

const ONLY_COMPRAS_PERMS: UserPermissions = {
  inicio: true,
  verdurasResumen: false,
  merma: false,
  recepcion: false,
  excel: false,
  historial: false,
  catalogo: false,
  comparacion: false,
  carne: false,
  ventas: false,
  auditoriaVentas: false,
  cuadreCaja: false,
  compras: true,
  productos: true,
  efectivo: false,
  usuarios: false,
  red: true,
  actualizarData: false,
};

export const UsersPermissionsView: React.FC<UsersPermissionsViewProps> = ({
  canManageSecurity,
  security,
  stores = [],
  onToggleEnabled,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
  onNotify,
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'operator'>('operator');
  const [allowedStores, setAllowedStores] = useState<string[]>([]);
  const [perms, setPerms] = useState<UserPermissions>({ ...DEFAULT_OP_PERMS });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPass, setEditPass] = useState('');
  const [editPerms, setEditPerms] = useState<UserPermissions>({ ...DEFAULT_OP_PERMS });
  const [editRole, setEditRole] = useState<'admin' | 'operator'>('operator');
  const [editAllowedStores, setEditAllowedStores] = useState<string[]>([]);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [busy, setBusy] = useState(false);

  const handleToggle = async () => {
    if (!canManageSecurity) return;
    if (!security.enabled) {
      const ok = window.confirm(
        '¿Activar el control de acceso con usuario y contraseña?\n\nDe momento se recomienda dejarlo desactivado hasta terminar de configurar tus usuarios y contraseñas (admin / admin123 por defecto).'
      );
      if (!ok) return;
    }
    setBusy(true);
    try {
      await onToggleEnabled(!security.enabled);
      onNotify(
        !security.enabled
          ? 'Control de acceso activado.'
          : 'Control de acceso desactivado (modo abierto).'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error cambiando estado.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onCreateUser({
        username: username.trim(),
        displayName: displayName.trim() || username.trim(),
        password,
        role,
        allowedStoreIds: role === 'admin' ? [] : allowedStores,
        permissions: perms,
      });
      setUsername('');
      setDisplayName('');
      setPassword('');
      setRole('operator');
      setAllowedStores([]);
      setPerms({ ...DEFAULT_OP_PERMS });
      setShowCreate(false);
      onNotify('Usuario creado correctamente.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error creando usuario.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (u: AppUser) => {
    setEditingId(u.id);
    setEditDisplayName(u.displayName);
    setEditRole(u.role);
    setEditAllowedStores(Array.isArray(u.allowedStoreIds) ? [...u.allowedStoreIds] : []);
    setEditPerms({ ...u.permissions });
    setEditPass('');
  };

  const saveEdit = async (u: AppUser) => {
    setBusy(true);
    try {
      await onUpdateUser(u.id, {
        displayName: editDisplayName.trim() || u.displayName,
        role: editRole,
        allowedStoreIds: editRole === 'admin' ? [] : editAllowedStores,
        permissions: editPerms,
        ...(editPass.length > 0 ? { password: editPass } : {}),
      });
      setEditingId(null);
      setEditPass('');
      onNotify(`Usuario "${u.username}" actualizado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error actualizando usuario.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
            Usuarios y Permisos
          </h2>
          <p className="text-xs text-slate-500">
            Base de cuentas con contraseñas cifradas y permisos por módulo
          </p>
        </div>

        {canManageSecurity && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="flex items-center gap-1.5 rounded-2xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Nuevo usuario
          </button>
        )}
      </div>

      {/* Status Banner */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
          security.enabled
            ? 'border-emerald-200 bg-emerald-50/80 dark:border-emerald-500/30 dark:bg-emerald-950/30'
            : 'border-amber-200 bg-amber-50/80 dark:border-amber-500/30 dark:bg-amber-950/25'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              security.enabled
                ? 'bg-emerald-600 text-white'
                : 'bg-amber-500 text-white'
            }`}
          >
            {security.enabled ? <Shield className="h-5 w-5" /> : <ShieldOff className="h-5 w-5" />}
          </div>
          <div>
            <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              {security.enabled
                ? 'Control de acceso ACTIVADO'
                : 'Control de acceso DESACTIVADO (modo abierto)'}
            </p>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              {security.enabled
                ? 'El sistema tiene el esquema de usuarios y permisos marcado como activo.'
                : 'Actualmente no se pide contraseña ni se bloquean módulos. Puedes ir creando tus usuarios y permisos para activarlo cuando estés listo.'}
            </p>
          </div>
        </div>

        {canManageSecurity && (
          <button
            type="button"
            disabled={busy}
            onClick={handleToggle}
            className={`rounded-xl px-4 py-2 text-xs font-bold text-white transition disabled:opacity-50 ${
              security.enabled
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-slate-800 hover:bg-slate-900'
            }`}
          >
            {security.enabled ? 'Desactivar' : 'Activar control'}
          </button>
        )}
      </div>

      {!canManageSecurity && (
        <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/80 p-3 text-xs text-slate-600 dark:border-white/10 dark:bg-slate-900">
          <Lock className="h-4 w-4 text-slate-400" />
          La creación y edición de usuarios y permisos solo está permitida desde la{' '}
          <strong>PC Principal (Servidor)</strong>.
        </div>
      )}

      {/* Create User Form */}
      {canManageSecurity && showCreate && (
        <form onSubmit={handleCreate} className="glass-card space-y-4 rounded-2xl p-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Crear nuevo usuario
          </h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">Usuario</label>
              <input
                type="text"
                required
                minLength={2}
                placeholder="ej. carlos"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                Nombre completo
              </label>
              <input
                type="text"
                placeholder="ej. Carlos Pérez"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                Contraseña (mín. 4)
              </label>
              <input
                type="password"
                required
                minLength={4}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600">Rol</label>
              <select
                value={role}
                onChange={(e) => {
                  const r = e.target.value as 'admin' | 'operator';
                  setRole(r);
                  setPerms(r === 'admin' ? { ...ALL_ADMIN_PERMS } : { ...DEFAULT_OP_PERMS });
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold outline-none dark:border-white/10 dark:bg-slate-800"
              >
                <option value="operator">Operador</option>
                <option value="admin">Administrador</option>
              </select>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-slate-600">
                Ventanas visibles para este usuario
              </p>
              <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setPerms({ ...ALL_ADMIN_PERMS })}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 hover:bg-slate-50"
                >
                  Todas
                </button>
                <button
                  type="button"
                  onClick={() => setPerms({ ...ONLY_VERDURAS_PERMS })}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-emerald-800 hover:bg-emerald-100"
                >
                  Solo Verduras
                </button>
                <button
                  type="button"
                  onClick={() => setPerms({ ...ONLY_CARNE_PERMS })}
                  className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-rose-800 hover:bg-rose-100"
                >
                  Solo Carne
                </button>
                <button
                  type="button"
                  onClick={() => setPerms({ ...ONLY_CAJAS_PERMS })}
                  className="rounded-lg border border-cyan-200 bg-cyan-50 px-2 py-1 text-cyan-800 hover:bg-cyan-100"
                >
                  Solo Cajas
                </button>
                <button
                  type="button"
                  onClick={() => setPerms({ ...ONLY_COMPRAS_PERMS })}
                  className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-teal-800 hover:bg-teal-100"
                >
                  Solo Compras
                </button>
              </div>
            </div>
            {PERMISSION_GROUPS.map((group) => (
              <div key={group.title} className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  {group.title}
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {group.items.map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(perms[item.key])}
                        onChange={(e) =>
                          setPerms((prev) => ({ ...prev, [item.key]: e.target.checked }))
                        }
                        className="h-4 w-4 accent-emerald-700"
                      />
                      {item.label}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {role === 'operator' && stores.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-slate-800/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Acceso a Tiendas
                </p>
                <button
                  type="button"
                  onClick={() => setAllowedStores([])}
                  className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                    allowedStores.length === 0
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  Todas las tiendas
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {stores.map((st) => {
                  const checked = allowedStores.includes(st.id);
                  return (
                    <label
                      key={st.id}
                      className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold dark:border-white/10 dark:bg-slate-900"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setAllowedStores((prev) =>
                            e.target.checked
                              ? [...prev, st.id]
                              : prev.filter((x) => x !== st.id)
                          )
                        }
                        className="h-4 w-4 accent-emerald-700"
                      />
                      {st.name}
                    </label>
                  );
                })}
              </div>
              <p className="text-[10px] text-slate-500">
                Si no marcas ninguna tienda específica, el usuario podrá ver todas.
              </p>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-xl px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              Guardar usuario
            </button>
          </div>
        </form>
      )}

      {/* Users List */}
      <div className="space-y-2.5">
        {security.users.map((u) => {
          const isEditing = editingId === u.id;
          const activePermCount = Object.values(u.permissions || {}).filter(Boolean).length;

          return (
            <div key={u.id} className="glass-card rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-700">
                    <UserCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                        {u.displayName}
                      </p>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        @{u.username}
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          u.role === 'admin'
                            ? 'bg-purple-100 text-purple-800'
                            : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {u.role === 'admin' ? 'Administrador' : 'Operador'}
                      </span>
                      {!u.active && (
                        <span className="rounded-md bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                          Inactivo
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {activePermCount} de {PERMISSION_LABELS.length} permisos habilitados
                      {stores.length > 0 && (
                        <span className="ml-2 font-semibold text-teal-700 dark:text-teal-300">
                          · Tiendas:{' '}
                          {u.role === 'admin' || !u.allowedStoreIds || u.allowedStoreIds.length === 0
                            ? 'Todas'
                            : u.allowedStoreIds
                                .map((sid) => stores.find((st) => st.id === sid)?.shortName || sid)
                                .join(', ')}
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                {canManageSecurity && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingId(null) : openEdit(u))}
                      className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {isEditing ? 'Cerrar' : 'Permisos / Clave'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateUser(u.id, { active: !u.active }).catch((err) =>
                          onNotify(err instanceof Error ? err.message : 'Error', 'error')
                        )
                      }
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {u.active ? 'Desactivar' : 'Activar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`¿Eliminar al usuario "${u.username}"?`)) {
                          onDeleteUser(u.id).catch((err) =>
                            onNotify(err instanceof Error ? err.message : 'Error', 'error')
                          );
                        }
                      }}
                      className="rounded-xl p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={`Eliminar ${u.username}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {isEditing && canManageSecurity && (
                <div className="mt-4 space-y-3 border-t border-slate-200/70 pt-3 dark:border-white/10">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                        Nombre
                      </label>
                      <input
                        type="text"
                        value={editDisplayName}
                        onChange={(e) => setEditDisplayName(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold outline-none dark:border-white/10 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                        Rol
                      </label>
                      <select
                        value={editRole}
                        onChange={(e) => setEditRole(e.target.value as 'admin' | 'operator')}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold outline-none dark:border-white/10 dark:bg-slate-800"
                      >
                        <option value="operator">Operador</option>
                        <option value="admin">Administrador</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                        Nueva contraseña (opcional)
                      </label>
                      <input
                        type="password"
                        placeholder="Dejar vacío para no cambiar"
                        value={editPass}
                        onChange={(e) => setEditPass(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold outline-none dark:border-white/10 dark:bg-slate-800"
                      />
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={() => setEditPerms({ ...ALL_ADMIN_PERMS })}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 hover:bg-slate-50"
                      >
                        Todas
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditPerms({ ...ONLY_VERDURAS_PERMS })}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-emerald-800 hover:bg-emerald-100"
                      >
                        Solo Verduras
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditPerms({ ...ONLY_CARNE_PERMS })}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-rose-800 hover:bg-rose-100"
                      >
                        Solo Carne
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditPerms({ ...ONLY_CAJAS_PERMS })}
                        className="rounded-lg border border-cyan-200 bg-cyan-50 px-2 py-1 text-cyan-800 hover:bg-cyan-100"
                      >
                        Solo Cajas
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditPerms({ ...ONLY_COMPRAS_PERMS })}
                        className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-teal-800 hover:bg-teal-100"
                      >
                        Solo Compras
                      </button>
                    </div>
                    {PERMISSION_GROUPS.map((group) => (
                      <div key={group.title} className="space-y-1">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                          {group.title}
                        </p>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {group.items.map((item) => (
                            <label
                              key={item.key}
                              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(editPerms[item.key])}
                                onChange={(e) =>
                                  setEditPerms((prev) => ({
                                    ...prev,
                                    [item.key]: e.target.checked,
                                  }))
                                }
                                className="h-4 w-4 accent-emerald-700"
                              />
                              {item.label}
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {editRole === 'operator' && stores.length > 0 && (
                    <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-slate-800/50">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          Acceso a Tiendas
                        </p>
                        <button
                          type="button"
                          onClick={() => setEditAllowedStores([])}
                          className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                            editAllowedStores.length === 0
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          Todas las tiendas
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {stores.map((st) => {
                          const checked = editAllowedStores.includes(st.id);
                          return (
                            <label
                              key={st.id}
                              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold dark:border-white/10 dark:bg-slate-900"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setEditAllowedStores((prev) =>
                                    e.target.checked
                                      ? [...prev, st.id]
                                      : prev.filter((x) => x !== st.id)
                                  )
                                }
                                className="h-4 w-4 accent-emerald-700"
                              />
                              {st.name}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => saveEdit(u)}
                      className="flex items-center gap-1 rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Guardar cambios
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
