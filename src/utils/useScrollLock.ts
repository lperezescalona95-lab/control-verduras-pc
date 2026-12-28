import { useEffect } from 'react';

let lockCount = 0;
let prevHtmlOverflow = '';
let prevBodyOverflow = '';
let prevMainOverflow = '';

export function useScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;

    const mainEl = document.querySelector('main') as HTMLElement | null;

    if (lockCount === 0) {
      prevHtmlOverflow = document.documentElement.style.overflow;
      prevBodyOverflow = document.body.style.overflow;
      prevMainOverflow = mainEl ? mainEl.style.overflow : '';

      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      if (mainEl) mainEl.style.overflow = 'hidden';
    }
    lockCount += 1;

    return () => {
      lockCount = Math.max(0, lockCount - 1);
      if (lockCount === 0) {
        document.documentElement.style.overflow = prevHtmlOverflow;
        document.body.style.overflow = prevBodyOverflow;
        const currentMain = document.querySelector('main') as HTMLElement | null;
        if (currentMain) currentMain.style.overflow = prevMainOverflow;
      }
    };
  }, [locked]);
}
