// Баланс PurpleSchool одним запросом на окно: его читают полоска в подвале панели и плашка над полем ввода.
import { useEffect, useState } from 'react';
import type { AccountOverview } from '../../../shared/ipc';
import type { CtaPlace, CtaReason } from '../../../shared/usage-events';
import { bridge } from './api';
import { useStore } from './store';

let current: AccountOverview | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function load() {
  loading ??= bridge.account
    .overview()
    .then((r) => {
      current = r.ok ? (r.data ?? null) : current;
      for (const f of listeners) f();
    })
    .catch(() => {})
    .finally(() => (loading = null));
}

/** Перечитать баланс сейчас: после хода агента, возврата в окно, покупки. */
export const refreshBalance = load;

/** Обзор аккаунта, если вошли через PurpleSchool; иначе null. Обновляется после хода, при возврате в окно и раз в минуту. */
export function useBalance(): AccountOverview | null {
  const { state } = useStore();
  const signedIn = Boolean(state.settings?.account);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!signedIn) {
      current = null;
      return;
    }
    const f = () => setTick((t) => t + 1);
    listeners.add(f);
    if (listeners.size === 1 || !current) load();
    const off = bridge.onEvent((e) => e.type === 'limits.updated' && load());
    const t = window.setInterval(load, 60_000);
    window.addEventListener('focus', load);
    return () => {
      listeners.delete(f);
      off();
      window.clearInterval(t);
      window.removeEventListener('focus', load);
    };
  }, [signedIn]);
  return signedIn ? current : null;
}

const shown = new Set<string>();

/** Статистика предложений: показ — один раз на ключ за запуск окна, клик — каждый. Ошибка статистики не мешает работе. */
export function trackCta(action: 'shown' | 'click', place: CtaPlace, reason: CtaReason, key = '') {
  const id = `${place}:${reason}:${key}`;
  if (action === 'shown') {
    if (shown.has(id)) return;
    shown.add(id);
  }
  try {
    bridge.ctaUsage(action, place, reason);
  } catch {
    /* статистика не должна мешать */
  }
}
