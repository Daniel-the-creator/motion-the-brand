import { useEffect, useRef } from 'react';

/**
 * Invokes `onReturn` whenever the browser restores this page from bfcache (Back button)
 * or regains focus/visibility after an external redirect (e.g. cancelling on Paystack).
 */
export function usePageReturn(onReturn) {
  const cbRef = useRef(onReturn);
  cbRef.current = onReturn;

  useEffect(() => {
    const reset = () => cbRef.current?.();
    const onPageShow = (e) => {
      if (e.persisted) reset();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') reset();
    };
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('popstate', reset);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('popstate', reset);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
}
