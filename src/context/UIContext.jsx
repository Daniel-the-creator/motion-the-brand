import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

const UIContext = createContext(null);

/** Global UI state: search overlay, size guide modal, quick view modal, toasts. */
export function UIProvider({ children }) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const [quickViewProduct, setQuickViewProduct] = useState(null);
  const [toasts, setToasts] = useState([]);

  const toast = useCallback((message, type = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);

  const value = useMemo(() => ({
    searchOpen, openSearch: () => setSearchOpen(true), closeSearch: () => setSearchOpen(false),
    sizeGuideOpen, openSizeGuide: () => setSizeGuideOpen(true), closeSizeGuide: () => setSizeGuideOpen(false),
    quickViewProduct, openQuickView: (product) => setQuickViewProduct(product), closeQuickView: () => setQuickViewProduct(null),
    toast,
    notify: toast,
  }), [searchOpen, sizeGuideOpen, quickViewProduct, toast]);

  return (
    <UIContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-5 left-1/2 z-[100] flex w-[92vw] max-w-md -translate-x-1/2 flex-col items-center gap-2" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => {
            const Icon = t.type === 'error' ? AlertCircle : t.type === 'info' ? Info : CheckCircle2;
            const tone = t.type === 'error'
              ? 'border-red-500/50 bg-red-950/95 text-red-100'
              : 'border-white/25 bg-card/95 text-white';
            return (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: 12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                className={`pointer-events-auto flex items-center gap-2.5 border px-4 py-3 text-xs uppercase tracking-widest shadow-2xl backdrop-blur-md ${tone}`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${t.type === 'error' ? 'text-red-400' : 'text-emerald-400'}`} />
                <span>{t.message}</span>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </UIContext.Provider>
  );
}

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI must be used within UIProvider');
  return ctx;
}
