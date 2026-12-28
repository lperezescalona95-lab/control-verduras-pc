import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { normalizeText } from '../utils/storage';

export interface SearchablePickerOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string | number;
  keywords?: string;
}

interface SearchablePickerProps {
  value: string;
  options: SearchablePickerOption[];
  placeholder: string;
  emptyText?: string;
  allLabel?: string;
  icon?: React.ReactNode;
  accent?: 'sky' | 'emerald' | 'indigo' | 'purple';
  className?: string;
  onChange: (value: string) => void;
}

const ACCENT_STYLES: Record<
  NonNullable<SearchablePickerProps['accent']>,
  { ring: string; badge: string; activeRow: string; chip: string }
> = {
  sky: {
    ring: 'border-sky-500 ring-2 ring-sky-500/20',
    badge: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
    activeRow: 'bg-sky-50 text-sky-900 dark:bg-sky-950/50 dark:text-sky-100',
    chip: 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-500/40 dark:bg-sky-950/40 dark:text-sky-100',
  },
  emerald: {
    ring: 'border-emerald-600 ring-2 ring-emerald-500/20',
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
    activeRow: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100',
    chip: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-100',
  },
  indigo: {
    ring: 'border-indigo-500 ring-2 ring-indigo-500/20',
    badge: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200',
    activeRow: 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-100',
    chip: 'border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-500/40 dark:bg-indigo-950/40 dark:text-indigo-100',
  },
  purple: {
    ring: 'border-purple-500 ring-2 ring-purple-500/20',
    badge: 'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-200',
    activeRow: 'bg-purple-50 text-purple-900 dark:bg-purple-950/50 dark:text-purple-100',
    chip: 'border-purple-300 bg-purple-50 text-purple-900 dark:border-purple-500/40 dark:bg-purple-950/40 dark:text-purple-100',
  },
};

export const SearchablePicker: React.FC<SearchablePickerProps> = ({
  value,
  options,
  placeholder,
  emptyText = 'Sin coincidencias',
  allLabel,
  icon,
  accent = 'sky',
  className = '',
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedOption = useMemo(
    () => (value && value !== 'all' ? options.find((o) => o.value === value) : undefined),
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return options.slice(0, 60);
    const tokens = q.split(/\s+/).filter(Boolean);
    const matches: SearchablePickerOption[] = [];
    for (let i = 0; i < options.length; i += 1) {
      const opt = options[i];
      const hay = normalizeText(`${opt.label} ${opt.sublabel || ''} ${opt.keywords || ''}`);
      let ok = true;
      for (let t = 0; t < tokens.length; t += 1) {
        if (!hay.includes(tokens[t])) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matches.push(opt);
        if (matches.length >= 80) break;
      }
    }
    return matches;
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const styles = ACCENT_STYLES[accent];
  const hasSelection = Boolean(value && value !== 'all');

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div
        onClick={() => {
          setOpen(true);
          setTimeout(() => inputRef.current?.focus(), 10);
        }}
        className={`flex min-h-[38px] cursor-text items-center gap-2 rounded-xl border bg-white px-2.5 py-1.5 text-xs transition dark:bg-slate-800 ${
          open
            ? styles.ring
            : hasSelection
              ? styles.chip
              : 'border-slate-200 hover:border-slate-300 dark:border-white/10 dark:hover:border-white/20'
        }`}
      >
        <span className="shrink-0 text-slate-400">
          {icon || <Search className="h-3.5 w-3.5" />}
        </span>

        {!open && hasSelection ? (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="truncate font-bold">
              {selectedOption?.label || value}
            </span>
            {selectedOption?.badge !== undefined && (
              <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${styles.badge}`}>
                {selectedOption.badge}
              </span>
            )}
          </div>
        ) : (
          <input
            ref={inputRef}
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!open) setOpen(true);
            }}
            placeholder={
              hasSelection && selectedOption
                ? selectedOption.label
                : placeholder
            }
            className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-slate-800 outline-none placeholder:font-medium placeholder:text-slate-400 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        )}

        {hasSelection ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('all');
              setQuery('');
              setOpen(false);
            }}
            className="shrink-0 rounded-md p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
            title="Quitar filtro"
            aria-label="Quitar filtro"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
              open ? 'rotate-180' : ''
            }`}
          />
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1.5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-white/15 dark:bg-slate-900">
          <div className="max-h-64 overflow-y-auto overscroll-contain p-1.5">
            {allLabel && (
              <button
                type="button"
                onClick={() => handleSelect('all')}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold transition ${
                  !hasSelection
                    ? styles.activeRow
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span>{allLabel}</span>
                <span className="text-[10px] font-semibold text-slate-400">
                  {options.length}
                </span>
              </button>
            )}

            {filtered.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs font-medium text-slate-400">
                {emptyText}
              </p>
            ) : (
              filtered.map((opt) => {
                const isActive = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleSelect(opt.value)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                      isActive
                        ? `${styles.activeRow} font-bold`
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{opt.label}</p>
                      {opt.sublabel && (
                        <p className="truncate text-[10px] font-medium text-slate-400">
                          {opt.sublabel}
                        </p>
                      )}
                    </div>
                    {opt.badge !== undefined && (
                      <span
                        className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${styles.badge}`}
                      >
                        {opt.badge}
                      </span>
                    )}
                  </button>
                );
              })
            )}
            {options.length > 60 && !query.trim() && (
              <p className="px-3 py-2 text-center text-[10px] font-medium text-slate-400">
                Escribe para buscar entre los {options.length.toLocaleString('es-VE')} registros
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
