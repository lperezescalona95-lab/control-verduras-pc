import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  DownloadCloud,
  Laptop,
  Network,
  RefreshCw,
  Server,
  User,
  Users,
  Wifi,
} from 'lucide-react';
import type {
  ConnectedLanUser,
  LanConfig,
  LanRole,
  NetworkInfo,
  UpdateStatus,
} from '../types';
import { testLanConnection, type LanConnectionStatus } from '../utils/lanClient';

interface LanSettingsViewProps {
  isElectron: boolean;
  config: LanConfig | null;
  networkInfo: NetworkInfo | null;
  connectionStatus: LanConnectionStatus;
  clientsCount: number;
  connectedUsers: ConnectedLanUser[];
  pendingQueueCount: number;
  isSyncingQueue: boolean;
  userName: string;
  updateStatus: UpdateStatus;
  onUserNameChange: (name: string) => void;
  onSaveLanConfig: (next: LanConfig) => Promise<void>;
  onManualSync: () => void;
  onCheckUpdates: () => void;
  onInstallUpdate: () => void;
  onNotify: (msg: string, variant?: 'success' | 'error') => void;
}

export const LanSettingsView: React.FC<LanSettingsViewProps> = ({
  isElectron,
  config,
  networkInfo,
  connectionStatus,
  clientsCount,
  connectedUsers,
  pendingQueueCount,
  isSyncingQueue,
  userName,
  updateStatus,
  onUserNameChange,
  onSaveLanConfig,
  onManualSync,
  onCheckUpdates,
  onInstallUpdate,
  onNotify,
}) => {
  const [nameInput, setNameInput] = useState(userName);
  const [role, setRole] = useState<LanRole>(config?.role ?? 'host');
  const [hostIp, setHostIp] = useState(config?.hostIp ?? '');
  const [port, setPort] = useState(String(config?.port ?? 4789));
  const [minimizeToTray, setMinimizeToTray] = useState<boolean>(
    config?.minimizeToTray !== false
  );
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedIp, setCopiedIp] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    setNameInput(userName);
  }, [userName]);

  useEffect(() => {
    if (!config) return;
    setRole(config.role);
    setHostIp(config.hostIp);
    setPort(String(config.port || 4789));
    setMinimizeToTray(config.minimizeToTray !== false);
  }, [config]);

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIp(text);
      setTimeout(() => setCopiedIp(null), 2000);
      onNotify(`Copiado: ${text}`);
    } catch {
      onNotify('No se pudo copiar al portapapeles.', 'error');
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testLanConnection(hostIp, Number(port) || 4789);
    setTesting(false);
    if (res.ok) {
      setTestResult({
        ok: true,
        msg: `Conectado a "${res.hostName || 'PC Principal'}" (v${res.version || '1.0.0'})`,
      });
    } else {
      setTestResult({ ok: false, msg: res.error || 'Error de conexión.' });
    }
  };

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameInput.trim();
    if (!clean) {
      onNotify('El nombre no puede estar vacío.', 'error');
      return;
    }
    onUserNameChange(clean);
    onNotify(`Usuario actualizado a "${clean}".`);
  };

  const handleSaveNetwork = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = nameInput.trim() || userName || 'PC';
    const cleanIp = hostIp.trim().replace(/^https?:\/\//i, '').split(':')[0];
    if (role === 'client' && !cleanIp) {
      onNotify('Ingresa la IP de la PC Principal.', 'error');
      return;
    }
    setSaving(true);
    try {
      await onSaveLanConfig({
        role,
        hostIp: cleanIp,
        port: Number(port) || 4789,
        userName: cleanUser,
        configured: true,
        minimizeToTray,
      });
      onNotify('Configuración de red LAN aplicada.');
    } catch {
      onNotify('Error al guardar la configuración LAN.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const statusBadge = {
    connected: {
      label: role === 'host' ? 'Servidor LAN Activo' : 'Conectado por LAN',
      cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    },
    connecting: {
      label: 'Conectando...',
      cls: 'bg-amber-100 text-amber-800 border-amber-200',
    },
    reconnecting: {
      label: 'Reconectando...',
      cls: 'bg-rose-100 text-rose-800 border-rose-200',
    },
    local: {
      label: 'Modo Local (este dispositivo)',
      cls: 'bg-slate-100 text-slate-700 border-slate-200',
    },
  }[connectionStatus];

  return (
    <div className="space-y-5 pb-4">
      {/* Header banner */}
      <div className="rounded-3xl bg-gradient-to-r from-slate-800 to-slate-900 p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15">
              <Network className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Red LAN, Usuario y Actualizaciones</h2>
              <p className="text-xs text-slate-300">
                Sincronización en tiempo real entre computadoras
              </p>
            </div>
          </div>

          <span className={`rounded-full border px-3 py-1 text-xs font-bold ${statusBadge.cls}`}>
            {statusBadge.label}
          </span>
        </div>

        {connectionStatus === 'connected' && (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-200">
            <span>
              Equipos conectados en vivo: <strong>{clientsCount}</strong>
            </span>
            {networkInfo?.hostName && (
              <span>
                · Equipo: <strong>{networkInfo.hostName}</strong>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Connected LAN Users card */}
      {connectionStatus === 'connected' && (
        <div className="glass-card rounded-2xl p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
              <Users className="h-4 w-4 text-emerald-700" />
              Usuarios conectados en vivo
            </div>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              {connectedUsers.length > 0 ? connectedUsers.length : clientsCount}{' '}
              {(connectedUsers.length > 0 ? connectedUsers.length : clientsCount) === 1
                ? 'usuario'
                : 'usuarios'}
            </span>
          </div>

          {connectedUsers.length === 0 ? (
            <p className="text-xs text-slate-500">
              Conectado a la red LAN ({clientsCount}{' '}
              {clientsCount === 1 ? 'equipo activo' : 'equipos activos'}).
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {connectedUsers.map((u) => {
                const roleLabel =
                  u.role === 'host'
                    ? 'PC Principal'
                    : u.role === 'web'
                      ? 'Web / Móvil'
                      : 'Cliente PC';
                const roleCls =
                  u.role === 'host'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                    : u.role === 'web'
                      ? 'bg-purple-100 text-purple-800 border-purple-200'
                      : 'bg-indigo-100 text-indigo-800 border-indigo-200';
                return (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/70 px-3 py-2.5 dark:border-white/10 dark:bg-slate-800/60"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">{u.name}</p>
                        <p className="truncate text-[10px] text-slate-500">
                          {u.ip || 'LAN'}
                          {u.hostName ? ` · ${u.hostName}` : ''}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${roleCls}`}
                    >
                      {roleLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Offline Queue Banner (when client has pending mutations) */}
      {pendingQueueCount > 0 && (
        <div className="glass-card glass-tint-purple flex flex-wrap items-center justify-between gap-3 rounded-2xl border-purple-200 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-100 text-purple-700">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">
                {pendingQueueCount}{' '}
                {pendingQueueCount === 1
                  ? 'cambio pendiente por sincronizar'
                  : 'cambios pendientes por sincronizar'}
              </p>
              <p className="text-xs text-slate-500">
                Se guardaron localmente y se enviarán automáticamente apenas responda la PC
                Principal.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSyncingQueue}
            onClick={onManualSync}
            className="flex items-center gap-1.5 rounded-xl bg-purple-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-purple-700 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncingQueue ? 'animate-spin' : ''}`} />
            {isSyncingQueue ? 'Sincronizando...' : 'Sincronizar ahora'}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* User name card */}
        <form
          onSubmit={handleSaveName}
          className="glass-card rounded-2xl p-5"
        >
          <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            <User className="h-4 w-4 text-emerald-700" />
            Usuario / Estación actual
          </div>
          <p className="mb-3 text-xs text-slate-500">
            Se guarda en cada carga o merma para el Historial y el PDF (no aparece en el Excel).
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Ej. Luis, Caja 1..."
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-600 focus:bg-white"
            />
            <button
              type="submit"
              className="rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800"
            >
              Guardar
            </button>
          </div>
        </form>

        {/* Auto-update card */}
        <div className="glass-card rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
              <DownloadCloud className="h-4 w-4 text-indigo-700" />
              Actualizaciones automáticas
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
              v{networkInfo?.version || '1.0.0'}
            </span>
          </div>

          <p className="text-xs text-slate-500">
            Repositorio configurado:{' '}
            <span className="font-mono font-semibold text-slate-700">
              lperezescalona95-lab/control-verduras-pc
            </span>
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {isElectron ? (
              <>
                <button
                  type="button"
                  onClick={onCheckUpdates}
                  disabled={updateStatus.status === 'checking' || updateStatus.status === 'downloading'}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      updateStatus.status === 'checking' ? 'animate-spin' : ''
                    }`}
                  />
                  {updateStatus.status === 'checking'
                    ? 'Buscando...'
                    : 'Buscar actualizaciones'}
                </button>

                {updateStatus.status === 'downloaded' && (
                  <button
                    type="button"
                    onClick={onInstallUpdate}
                    className="rounded-xl bg-indigo-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-800"
                  >
                    Reiniciar y actualizar (v{updateStatus.version})
                  </button>
                )}

                {updateStatus.status === 'downloading' && (
                  <span className="text-xs font-semibold text-indigo-700">
                    Descargando: {updateStatus.percent ?? 0}%
                  </span>
                )}
                {updateStatus.status === 'not-available' && (
                  <span className="text-xs font-semibold text-emerald-700">
                    Tienes la última versión.
                  </span>
                )}
                {updateStatus.status === 'offline' && (
                  <span className="text-xs text-slate-500">
                    Sin conexión a internet o sin releases publicados aún.
                  </span>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-400">
                Disponible en la aplicación instalada de Windows (.exe).
              </p>
            )}
          </div>
        </div>
      </div>

      {/* LAN Role configuration (Electron only) */}
      {isElectron && config && (
        <form
          onSubmit={handleSaveNetwork}
          className="glass-card space-y-4 rounded-2xl p-5"
        >
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            <Server className="h-4 w-4 text-emerald-700" />
            Modo de Red LAN en esta PC
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setRole('host')}
              className={`rounded-2xl border-2 p-4 text-left transition ${
                role === 'host'
                  ? 'border-emerald-700 bg-emerald-50 text-emerald-950'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <div className="flex items-center gap-2">
                <Server className="h-5 w-5 text-emerald-700" />
                <span className="text-sm font-extrabold">PC Principal (Servidor)</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Guarda los datos localmente y permite que otras PCs se conecten a ella.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setRole('client')}
              className={`rounded-2xl border-2 p-4 text-left transition ${
                role === 'client'
                  ? 'border-indigo-700 bg-indigo-50 text-indigo-950'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <div className="flex items-center gap-2">
                <Laptop className="h-5 w-5 text-indigo-700" />
                <span className="text-sm font-extrabold">Cliente LAN (Otra PC)</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Conecta esta computadora a la IP de la PC Principal.
              </p>
            </button>
          </div>

          {role === 'host' ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
              <p className="text-xs font-bold text-emerald-900">
                Direcciones para conectar otras computadoras en tu red LAN:
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {(networkInfo?.ips?.length ? networkInfo.ips : ['127.0.0.1']).map((ip) => {
                  const full = `${ip}:${port || '4789'}`;
                  return (
                    <button
                      key={ip}
                      type="button"
                      onClick={() => handleCopy(ip)}
                      className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-white px-3 py-2 font-mono text-xs font-bold text-emerald-800 shadow-2xs hover:bg-emerald-50"
                    >
                      <span>{full}</span>
                      {copiedIp === ip ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-slate-400" />
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-emerald-800">
                También pueden abrir <strong>http://{networkInfo?.ips?.[0] || 'IP-PC-PRINCIPAL'}:{port || '4789'}</strong> en cualquier navegador o tablet del mismo Wi-Fi.
              </p>

              <label className="mt-3.5 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-emerald-200/80 bg-white/80 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-bold text-slate-800">
                    Minimizar a la bandeja del reloj al cerrar (mantener servidor LAN activo)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Al tocar la X, el programa sigue activo junto al reloj para no desconectar a las
                    demás PCs.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={minimizeToTray}
                  onChange={(e) => setMinimizeToTray(e.target.checked)}
                  className="h-4 w-4 accent-emerald-600"
                />
              </label>
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    IP de la PC Principal
                  </label>
                  <input
                    type="text"
                    value={hostIp}
                    onChange={(e) => {
                      setHostIp(e.target.value);
                      setTestResult(null);
                    }}
                    placeholder="Ej. 192.168.100.33"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm font-semibold text-slate-900 outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Puerto</label>
                  <input
                    type="number"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm font-semibold text-slate-900 outline-none focus:border-indigo-600"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={handleTest}
                  className="flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
                >
                  <Wifi className="h-3.5 w-3.5" />
                  {testing ? 'Probando...' : 'Probar conexión'}
                </button>
                {testResult && (
                  <span
                    className={`flex items-center gap-1 text-xs font-semibold ${
                      testResult.ok ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {testResult.ok && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                    {testResult.msg}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded-2xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
            >
              {saving ? 'Aplicando...' : 'Aplicar configuración LAN'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
