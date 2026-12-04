import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

/**
 * Searchable, keyboard- and mobile-friendly dropdown matching MOTION's aesthetic.
 *
 * options: Array<{ value: string, label: string, sublabel?: string, badge?: string, muted?: boolean }>
 */
export default function SearchableSelect({
  id,
  label,
  required = false,
  disabled = false,
  loading = false,
  placeholder = 'Select an option…',
  searchPlaceholder = 'Search…',
  emptyText = 'No matching locations found.',
  value = '',
  options = [],
  onChange,
  error = '',
  actionLabel = '',
  onAction = null,
}) {
  const autoId = useId();
  const controlId = id || `ss-${autoId}`;
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selectedOption = useMemo(
    () => options.find((o) => String(o.value) === String(value)) || null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q)) ||
        (o.badge && o.badge.toLowerCase().includes(q)),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    const onDocClick = (ev) => {
      if (containerRef.current && !containerRef.current.contains(ev.target)) {
        setOpen(false);
        setQuery('');
      }
    };
    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleSelect = (opt) => {
    onChange?.(opt.value, opt);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label htmlFor={controlId} className="mb-1.5 block text-[0.65rem] uppercase tracking-[0.22em] text-muted">
          {label} {required && '*'}
        </label>
      )}

      <button
        id={controlId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`field flex min-h-11 w-full items-center justify-between gap-2 text-left transition ${
          error ? '!border-red-500' : open ? '!border-white' : ''
        } ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
      >
        <span className={`truncate text-sm ${selectedOption ? 'text-white' : 'text-muted'}`}>
          {loading ? 'Loading locations…' : selectedOption ? selectedOption.label : placeholder}
        </span>

        <span className="flex shrink-0 items-center gap-2">
          {selectedOption?.badge && (
            <span
              className={`border px-1.5 py-0.5 text-[0.58rem] uppercase tracking-wider ${
                selectedOption.muted
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : 'border-line bg-surface text-white'
              }`}
            >
              {selectedOption.badge}
            </span>
          )}
          <ChevronDown className={`h-4 w-4 text-muted transition-transform ${open ? 'rotate-180 text-white' : ''}`} />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-labelledby={controlId}
          className="absolute left-0 right-0 z-50 mt-1 border border-line bg-ink shadow-2xl"
        >
          <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-sm text-white placeholder:text-muted focus:outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="text-muted hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <ul className="max-h-60 overflow-y-auto divide-y divide-line/40">
            {filtered.length === 0 ? (
              <li className="px-3.5 py-3 text-xs text-muted">{emptyText}</li>
            ) : (
              filtered.map((opt) => {
                const isSelected = String(opt.value) === String(value);
                return (
                  <li key={opt.value}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => handleSelect(opt)}
                      className={`flex min-h-10 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition ${
                        isSelected
                          ? 'bg-white text-ink font-medium'
                          : opt.muted
                            ? 'text-muted hover:bg-surface hover:text-white'
                            : 'text-white hover:bg-surface'
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                          <span className="truncate">{opt.label}</span>
                        </span>
                        {opt.sublabel && (
                          <span className={`mt-0.5 block truncate text-[0.65rem] ${isSelected ? 'text-ink/70' : 'text-muted'}`}>
                            {opt.sublabel}
                          </span>
                        )}
                      </span>

                      {opt.badge && (
                        <span
                          className={`shrink-0 border px-1.5 py-0.5 text-[0.58rem] uppercase tracking-wider ${
                            isSelected
                              ? 'border-ink/30 text-ink'
                              : opt.muted
                                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                                : 'border-line bg-surface text-accent'
                          }`}
                        >
                          {opt.badge}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>

          {actionLabel && onAction && (
            <div className="border-t border-line bg-surface p-2">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  const currentQuery = query.trim();
                  setQuery('');
                  onAction(currentQuery);
                }}
                className="w-full border border-dashed border-line px-3 py-2 text-left text-[0.7rem] uppercase tracking-wider text-accent transition hover:border-white hover:text-white"
              >
                {actionLabel}
              </button>
            </div>
          )}
        </div>
      )}

      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
    </div>
  );
}
