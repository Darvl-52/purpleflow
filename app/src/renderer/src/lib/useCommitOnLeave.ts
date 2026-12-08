import { useEffect, useRef } from 'react';

/**
 * Поле сохраняется по уходу фокуса, но при закрытии окна или уходе с экрана blur не приходит.
 * Тогда подтверждаем набранное сами — commit вызывается, только если поле сейчас в фокусе.
 */
export function useCommitOnLeave(commit: () => void) {
  const focused = useRef(false);
  const latest = useRef(commit);
  latest.current = commit;
  useEffect(() => {
    const leave = () => {
      if (!focused.current) return;
      focused.current = false;
      latest.current();
    };
    window.addEventListener('beforeunload', leave);
    return () => {
      window.removeEventListener('beforeunload', leave);
      leave();
    };
  }, []);
  return {
    onFocus: () => {
      focused.current = true;
    },
    onBlur: () => {
      focused.current = false;
    },
  };
}
