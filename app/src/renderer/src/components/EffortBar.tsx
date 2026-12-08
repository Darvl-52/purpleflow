// Уровень рассуждений одной строкой кнопок: «как в CLI», low, medium, high… Один и тот же выбор везде — в меню модели
// чата (и бокового чата «Дизайна») и в карточках ролей в настройках.
import { Brain } from 'lucide-react';
import type { AgentKind } from '@purpleflow/core';
import { EFFORT_LEVELS, effortOf, effortOptions } from '../lib/effort';

export function EffortBar({
  agent,
  value,
  disabled,
  ariaLabel = 'Уровень рассуждений',
  onChange,
}: {
  agent: AgentKind;
  /** Уровень как сохранён; незнакомый агенту — как «как в CLI». */
  value: string | undefined;
  disabled?: boolean;
  ariaLabel?: string;
  onChange: (effort: string) => void;
}) {
  if (!EFFORT_LEVELS[agent].length) return null;
  const cur = effortOf(agent, value);
  return (
    <div className="effort-bar" role="radiogroup" aria-label={ariaLabel}>
      <span className="effort-bar-head" title="Уровень рассуждений (effort): выше — дольше и дороже, но тщательнее">
        <Brain size={13} /> Рассуждения
      </span>
      <span className="effort-bar-opts">
        {effortOptions(agent).map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={cur === o.value}
            className={`effort-bar-opt ${cur === o.value ? 'is-on' : ''} ${o.value ? '' : 'is-default'}`}
            title={typeof o.hint === 'string' ? o.hint : undefined}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => cur !== o.value && onChange(o.value)}
          >
            {o.value ? o.label : 'CLI'}
          </button>
        ))}
      </span>
    </div>
  );
}
