import React, { useState } from 'react';
import { Eye, EyeOff, Leaf, Loader2, Lock } from 'lucide-react';
import type { AppUser } from '../types';
import { apiVerifyLogin } from '../utils/lanClient';

interface LoginScreenProps {
  lanBaseUrl: string | null;
  onLoginSuccess: (user: AppUser) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  lanBaseUrl,
  onLoginSuccess,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lanBaseUrl) {
      setError('No hay conexión con el servidor LAN todavía.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiVerifyLogin(lanBaseUrl, username.trim(), password);
      if (res.ok && res.user) {
        onLoginSuccess(res.user);
      } else {
        setError(res.error || 'Usuario o contraseña incorrectos.');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo verificar el usuario. Revisa la conexión con el servidor.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="glass-app-bg flex min-h-dvh items-center justify-center p-4">
      <div className="glass-card w-full max-w-sm rounded-3xl border border-slate-200/80 p-6 shadow-xl dark:border-white/10">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md">
            <Leaf className="h-7 w-7" />
          </div>
          <h1 className="mt-3 text-xl font-extrabold text-slate-900 dark:text-slate-100">
            MINI SISTEMA
          </h1>
          <p className="mt-1 flex items-center gap-1 text-xs font-medium text-slate-500">
            <Lock className="h-3.5 w-3.5 text-emerald-600" />
            Inicia sesión para continuar
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
              Usuario
            </label>
            <input
              type="text"
              autoFocus
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Ej. admin"
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
              Contraseña
            </label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-3.5 pr-10 text-sm font-semibold outline-none focus:border-emerald-600 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                tabIndex={-1}
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Verificando...
              </>
            ) : (
              'Entrar'
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
