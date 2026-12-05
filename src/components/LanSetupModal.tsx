import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Laptop, Network, Server, User, Wifi } from 'lucide-react';
import type { LanConfig, LanRole, NetworkInfo } from '../types';
import { testLanConnection } from '../utils/lanClient';

interface LanSetupModalProps {
  isOpen: boolean;
  initialConfig: LanConfig;
  networkInfo: NetworkInfo | null;
  onComplete: (config: LanConfig) => Promise<void>;
}

export const LanSetupModal: React.FC<LanSetupModalProps> = ({
  isOpen,
  initialConfig,
  networkInfo,
  onComplete,
}) => {
  const [userName, setUserName] = useState(initialConfig.userName || '');
  const [role, setRole] = useState<LanRole>(initialConfig.role || 'host');
  const [hostIp, setHostIp] = useState(initialConfig.hostIp || '');
  const [port, setPort] = useState(String(initialConfig.port || 4789));
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [error, setError] = useState('');

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    setError('');
    const res = await testLanConnection(hostIp, Number(port) || 4789);
    setTesting(false);
    if (res.ok) {
      setTestResult({
        ok: true,
        msg: `Conectado a "${res.hostName || 'PC Principal'}" (v${res.version || '1.0.0'})`,
      });
    } else {
      setTestResult({ ok: false, msg: res.error || 'No se pudo conectar.' });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = userName.trim();
    if (!cleanUser) {
      setError('Ingresa tu nombre o el nombre de esta PC (ej. Luis, Caja 1).');
      return;
    }

    const parsedPort = Number(port) || 4789;
    const cleanIp = hostIp.trim().replace(/^https?:\/\//i, '').split(':')[0];

    if (role === 'client' && !cleanIp) {
      setError('Ingresa la IP de la PC Principal para conectar por red LAN.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onComplete({
        role,
        hostIp: cleanIp,
        port: parsedPort,
        userName: cleanUser,
        configured: true,
        minimizeToTray: true,
      });
    } catch {
      setError('No se pudo guardar la configuración.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="setup-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <motion.div
            key="setup-modal-panel"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            className="glass-card w-full max-w-lg rounded-3xl p-6 shadow-2xl"
          >
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-sm">
            <Network className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">
              Configuración Inicial (Red LAN)
            </h2>
            <p className="text-xs text-slate-500">
              Configura esta PC una sola vez. Luego puedes cambiarlo en &ldquo;Red LAN&rdquo;.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* User / Station name */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
              <User className="h-3.5 w-3.5 text-emerald-700" />
              Tu nombre o estación (para Historial y PDF)
            </label>
            <input
              type="text"
              value={userName}
              onChange={(e) => {
                setUserName(e.target.value);
                setError('');
              }}
              placeholder="Ej. Luis, María, Caja 1, Depósito..."
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-600 focus:bg-white"
            />
          </div>

          {/* Role selection */}
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600">
              ¿Cómo trabajará esta computadora?
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setRole('host');
                  setError('');
                }}
                className={`rounded-2xl border-2 p-3.5 text-left transition ${
                  role === 'host'
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-950 shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Server className="h-5 w-5 text-emerald-700" />
                  <span className="text-sm font-extrabold">PC Principal (Servidor)</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Guarda la base de datos aquí y comparte en red LAN con las demás PCs.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRole('client');
                  setError('');
                }}
                className={`rounded-2xl border-2 p-3.5 text-left transition ${
                  role === 'client'
                    ? 'border-indigo-700 bg-indigo-50 text-indigo-950 shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Laptop className="h-5 w-5 text-indigo-700" />
                  <span className="text-sm font-extrabold">Conectar por LAN (Cliente)</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Se conecta en tiempo real a la PC Principal mediante la red local.
                </p>
              </button>
            </div>
          </div>

          {role === 'host' ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900">
              <p className="font-bold">IP local de esta PC para conectar otras computadoras:</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {(networkInfo?.ips?.length ? networkInfo.ips : ['127.0.0.1']).map((ip) => (
                  <span
                    key={ip}
                    className="rounded-lg bg-white px-2.5 py-1 font-mono text-xs font-bold text-emerald-800 shadow-2xs"
                  >
                    {ip}:{port || '4789'}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-3.5">
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    IP de la PC Principal
                  </label>
                  <input
                    type="text"
                    value={hostIp}
                    onChange={(e) => {
                      setHostIp(e.target.value);
                      setTestResult(null);
                      setError('');
                    }}
                    placeholder="Ej. 192.168.100.33"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm font-semibold text-slate-900 outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">Puerto</label>
                  <input
                    type="number"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm font-semibold text-slate-900 outline-none focus:border-indigo-600"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={handleTest}
                  className="flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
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

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-2xl bg-emerald-700 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-emerald-800 active:scale-[0.99] disabled:opacity-60"
          >
            {saving ? 'Guardando...' : 'Guardar y Entrar'}
          </button>
        </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
