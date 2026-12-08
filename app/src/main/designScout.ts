// Стоп разведки: агент в сессии дизайна десятками вызовов изучал макет и не правил его — просьба «хватит изучать» в
// системном промпте к середине хода тонет в контексте. Напоминание в ответе инструмента он видит прямо сейчас.

/** Инструменты, которыми агент изучает макет. Код, токены, сверка и поиск повторов — уже работа, не разведка. */
const SCOUT = new Set([
  'design_overview',
  'design_tree',
  'design_node',
  'design_find',
  'design_style',
  'design_screenshot',
  'design_execute',
]);

/** Сколько вызовов разведки подряд без правок — норма; дальше — напоминание, и снова каждые EVERY. */
export const SCOUT_LIMIT = 15;
const EVERY = 5;

/**
 * Счётчик по ходу: вызовы разведки с последней правки макета. Возвращает напоминание, когда пора начинать
 * рисовать, иначе null. Правка (write) обнуляет счёт.
 */
export class ScoutWatch {
  private runs = new Map<string, number>();

  note(turn: string, tool: string, write: boolean): string | null {
    if (write) {
      this.runs.delete(turn);
      return null;
    }
    if (!SCOUT.has(tool)) return null;
    const n = (this.runs.get(turn) ?? 0) + 1;
    this.runs.set(turn, n);
    // Старые ходы — не копить: хватит последних.
    if (this.runs.size > 200) this.runs.delete(this.runs.keys().next().value!);
    if (n < SCOUT_LIMIT || (n - SCOUT_LIMIT) % EVERY) return null;
    return `\n\n[PurpleFlow] Это ${n}-й вызов разведки в этом ходе без единой правки макета. Хватит изучать: начни править сейчас — design_execute: Copy похожего экрана с новыми текстами, правки, Check и TakeScreenshot одним скриптом. Недостающее досмотришь по ходу на скриншоте результата.`;
  }
}
