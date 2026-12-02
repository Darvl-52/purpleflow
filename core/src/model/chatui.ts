// Карточка интерфейса в ответе агента (инструмент ui_show): агент описывает её данными из короткого набора блоков,
// окно рисует своими компонентами. Кода от агента нет — только эти блоки. Действие человека (кнопка, форма)
// уходит агенту следующим сообщением чата. Названия — по образцу A2UI (surface, компоненты, действия).

export type ChatUiTone = 'default' | 'primary' | 'danger';

/** Плашка у текста: сведения, успех, внимание, опасность. */
export type ChatUiNote = 'info' | 'success' | 'warning' | 'danger';

/** Ссылка на файл: путь от папки чата (внутри неё) или абсолютный (вне её); line — строка, с 1. */
export interface ChatUiFileRef {
  path: string;
  line?: number;
  label?: string;
}

export interface ChatUiOption {
  label: string;
  /** Что уйдёт агенту; нет — label. */
  value?: string;
}

export type ChatUiField =
  | { kind: 'text' | 'textarea'; name: string; label: string; placeholder?: string; value?: string; required?: boolean }
  | { kind: 'number'; name: string; label: string; placeholder?: string; value?: number; min?: number; max?: number; required?: boolean }
  | { kind: 'select' | 'radio'; name: string; label: string; options: ChatUiOption[]; value?: string; required?: boolean }
  | { kind: 'checkboxes'; name: string; label: string; options: ChatUiOption[]; value?: string[] }
  | { kind: 'checkbox'; name: string; label: string; value?: boolean };

export interface ChatUiSeries {
  name: string;
  values: number[];
}

export type ChatUiBlock =
  | { type: 'text'; text: string; tone?: ChatUiNote }
  | { type: 'stats'; items: { label: string; value: string; hint?: string }[] }
  | { type: 'table'; columns: string[]; rows: string[][] }
  /**
   * bar — столбцы (stacked — друг на друге, horizontal — лёжа, для длинных подписей), line — линии,
   * donut — доли: labels — сектора, один ряд с неотрицательными числами.
   */
  | {
      type: 'chart';
      kind: 'bar' | 'line' | 'donut';
      labels: string[];
      series: ChatUiSeries[];
      unit?: string;
      title?: string;
      stacked?: boolean;
      horizontal?: boolean;
    }
  /** С hint хотя бы у одной — варианты карточками: подпись и пояснение. */
  | { type: 'buttons'; items: (ChatUiOption & { tone?: ChatUiTone; hint?: string })[] }
  | { type: 'files'; items: ChatUiFileRef[] }
  /** file — копия картинки в папке чата (ядро скопировало при показе), url — https-ссылка. */
  | { type: 'image'; file?: string; url?: string; caption?: string }
  | { type: 'form'; fields: ChatUiField[]; submit?: string };

export interface ChatUiSurface {
  title?: string;
  blocks: ChatUiBlock[];
}
