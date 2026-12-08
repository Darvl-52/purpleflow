// Вкладка «Система»: токены макета (цвета, числа, шрифты), темы и стили текста. Меняешь значение —
// меняется весь макет; правки — операциями, одна правка — один ⌘Z.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ChevronRight,
  Component,
  FolderOpen,
  FileCode,
  LayoutGrid,
  Library,
  Link2,
  List,
  Moon,
  Plus,
  Search,
  Trash2,
  Type,
  Wand2,
  X,
} from 'lucide-react';
import type { DesignOp, PenNode, RawPen } from '@purpleflow/design';
import { pathOf } from '../lib/designDoc';
import { groupComponents, matchesQuery } from '../lib/designComponents';
import { Button } from '../components/ui';
import {
  cleanName,
  deleteToken,
  freeName,
  renameToken,
  repairRefs,
  retarget,
  tokenValue,
  styleFromText,
  styleOfVars,
  textStyles,
  tokensOf,
  usages,
  valueForTheme,
  withThemeValue,
  type Token,
  type TokenType,
} from '../lib/designTokens';
import { ColorField, NumField, TextField } from './DesignInspector';
import { DesignLint } from './DesignLint';

/** Компонент для списка: id в своём файле, ref — как на него ссылается макет («ds:id» у системы). */
export interface ComponentItem {
  id: string;
  ref: string;
  name: string;
  /** Экземпляров в этом макете. */
  used: number;
}

const DEFAULTS: Record<TokenType, unknown> = { color: '#8A74EE', number: 16, string: 'Inter', boolean: true };
const GROUPS: { type: TokenType; title: string; add: string; base: string }[] = [
  { type: 'color', title: 'Цвета', add: 'Цвет', base: 'color' },
  { type: 'number', title: 'Числа', add: 'Число', base: 'size' },
  { type: 'string', title: 'Шрифты и строки', add: 'Строка', base: 'font' },
];

/**
 * Набор токенов одного файла: макета или его общей системы (alias — её псевдоним в макете). Правки токенов —
 * в этот файл (commit); ссылки из макета на системные токены — в макет (commitMock).
 */
function TokenSet({
  raw,
  version,
  selected,
  commit,
  alias,
  mock,
  commitMock,
  themesHere = true,
}: {
  raw: RawPen | null;
  /** Меняется с каждой правкой: пересчитать токены и их использование. */
  version: unknown;
  selected: PenNode | null;
  commit: (ops: DesignOp[]) => void;
  alias?: string;
  mock?: RawPen | null;
  commitMock?: (ops: DesignOp[]) => void;
  /** Показывать темы этого файла (у токенов макета при общей системе — не нужно). */
  themesHere?: boolean;
}) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- raw меняется на месте, version — признак правки
  const tokens = useMemo(() => tokensOf(raw), [raw, version]);
  const used = useMemo(() => {
    const own = usages(raw);
    if (!alias || !mock) return own;
    // Системные токены используются в макете — «$ds:имя».
    for (const [k, n] of usages(mock))
      if (k.startsWith(`${alias}:`)) own.set(k.slice(alias.length + 1), (own.get(k.slice(alias.length + 1)) ?? 0) + n);
    return own;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, mock, alias, version]);
  const styles = useMemo(() => textStyles(tokens), [tokens]);
  const themes = (raw?.themes ?? {}) as Record<string, string[]>;
  const axis = Object.keys(themes)[0] ?? null;
  const values = axis ? themes[axis] : [];
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [styleName, setStyleName] = useState<string | null>(null);

  if (!raw) return null;
  const setValue = (t: Token, themeValue: string | null, v: unknown) =>
    commit([{ op: 'var', name: t.name, value: { type: t.type, value: withThemeValue(t, axis, values, themeValue, v) } }]);
  const add = (type: TokenType, base: string) => {
    const name = freeName(raw, base);
    commit([{ op: 'var', name, value: { type, value: DEFAULTS[type] } }]);
    setEditing(name);
  };
  const rename = (t: Token, to: string) => {
    setEditing(null);
    const name = cleanName(to);
    if (!name || name === t.name) return;
    if (raw.variables && name in raw.variables) return;
    commit(renameToken(raw, t, name));
    if (alias && mock && commitMock) commitMock(retarget(mock, `${alias}:${t.name}`, `$${alias}:${name}`));
  };
  const remove = (t: Token) => {
    setDeleting(null);
    commit(deleteToken(raw, t));
    if (alias && mock && commitMock) commitMock(retarget(mock, `${alias}:${t.name}`, tokenValue(t)));
  };
  const text = selected?.type === 'text' ? selected : null;

  return (
    <>
      {themesHere && (
        <DsGroup
          title="Темы"
          action={
            axis ? null : (
              <button
                type="button"
                className="insp-icon-btn"
                aria-label="Добавить тёмную тему"
                title="Добавить тёмную тему"
                onClick={() => commit([{ op: 'themes', value: { mode: ['light', 'dark'] } }])}
              >
                <Moon size={14} />
              </button>
            )
          }
        >
          {axis ? (
            <>
              <p className="ds-note">
                У цветов — значение для каждой темы. Тему фрейма выбирают в его свойствах; по умолчанию —{' '}
                {(THEME_NAMES[values[0]] ?? values[0]).toLowerCase()}.
              </p>
              <div className="ds-theme">
                {values.map((v) => (
                  <span key={v} className="ds-chip">
                    {THEME_NAMES[v] ?? v}
                  </span>
                ))}
                <button type="button" className="ds-link" onClick={() => commit([{ op: 'themes', value: null }])}>
                  Убрать темы
                </button>
              </div>
            </>
          ) : (
            <p className="ds-note">Одна тема. Тёмная — кнопкой справа: у цветов появится второе значение.</p>
          )}
        </DsGroup>
      )}

      {GROUPS.map((g) => {
        const list = tokens.filter((t) => t.type === g.type && !/^text-.+-(family|size|weight|line|tracking)$/.test(t.name));
        return (
          <DsGroup
            key={g.type}
            title={`${g.title}${list.length ? ` · ${list.length}` : ''}`}
            action={
              <button
                type="button"
                className="insp-icon-btn"
                aria-label={`Добавить: ${g.add.toLowerCase()}`}
                title={`Добавить: ${g.add.toLowerCase()}`}
                onClick={() => add(g.type, g.base)}
              >
                <Plus size={14} />
              </button>
            }
          >
            {!list.length && <p className="ds-note">Пока нет.</p>}
            {g.type === 'color' && axis && list.length > 0 && (
              <div className="ds-theme-cols" aria-hidden>
                {values.map((v) => (
                  <span key={v}>{THEME_NAMES[v] ?? v}</span>
                ))}
              </div>
            )}
            <ul className="ds-list" aria-label={g.title}>
              {list.map((t) => (
                <li key={t.name} className="ds-row">
                  {editing === t.name ? (
                    <input
                      className="ds-name-edit"
                      aria-label="Имя токена"
                      autoFocus
                      defaultValue={t.name}
                      onFocus={(e) => e.target.select()}
                      onBlur={(e) => rename(t, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') setEditing(null);
                      }}
                    />
                  ) : (
                    <button type="button" className="ds-name" title="Переименовать" onClick={() => setEditing(t.name)}>
                      ${t.name}
                    </button>
                  )}
                  <span className="ds-uses" title="Сколько раз используется">
                    {used.get(t.name) ?? 0}
                  </span>
                  <div className="ds-values">
                    {(g.type === 'color' && axis ? values : [null]).map((tv) => (
                      <TokenValue key={tv ?? '-'} token={t} theme={tv} axis={axis} onCommit={(v) => setValue(t, tv, v)} />
                    ))}
                  </div>
                  {deleting === t.name ? (
                    <span className="ds-confirm">
                      <button type="button" className="ds-link is-danger" onClick={() => remove(t)}>
                        Удалить
                      </button>
                      <button type="button" className="insp-icon-btn" aria-label="Не удалять" onClick={() => setDeleting(null)}>
                        <X size={13} />
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="insp-icon-btn ds-del"
                      aria-label={`Удалить $${t.name}`}
                      title={used.get(t.name) ? 'Удалить — там, где он стоял, останется его значение' : 'Удалить'}
                      onClick={() => setDeleting(t.name)}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </DsGroup>
        );
      })}

      <DsGroup title={`Стили текста${styles.length ? ` · ${styles.length}` : ''}`}>
        {!styles.length && <p className="ds-note">Стиль — набор токенов текста: шрифт, кегль, начертание, интерлиньяж.</p>}
        <ul className="ds-list" aria-label="Стили текста">
          {styles.map((s) => {
            const val = (prop: string) => {
              const t = tokens.find((x) => x.name === s.props[prop]);
              return t ? valueForTheme(t, null, null) : undefined;
            };
            const size = Number(val('fontSize') ?? 14);
            return (
              <li key={s.name} className="ds-row ds-style">
                <span
                  className="ds-style-sample"
                  style={{
                    fontFamily: String(val('fontFamily') ?? 'inherit'),
                    fontWeight: String(val('fontWeight') ?? 400),
                    fontSize: Math.min(22, Math.max(11, size)),
                  }}
                >
                  Aa
                </span>
                <span className="ds-style-name">{s.name}</span>
                <span className="ds-uses">
                  {size}
                  {val('lineHeight') ? ` / ${String(val('lineHeight'))}` : ''}
                  {val('fontWeight') ? ` · ${String(val('fontWeight'))}` : ''}
                </span>
              </li>
            );
          })}
        </ul>
        {text && !styleOfVars(text.$.vars) && (
          <div className="ds-new-style">
            {styleName === null ? (
              <button type="button" className="insp-add" onClick={() => setStyleName('')}>
                <Type size={13} /> Стиль из выделенного текста
              </button>
            ) : (
              <TextField
                label="Имя стиля"
                glyph={<Type size={12} />}
                value={styleName}
                placeholder="h1, body, caption…"
                onCommit={(v) => {
                  const name = cleanName(v);
                  setStyleName(null);
                  if (!name) return;
                  const st = styleFromText(pathOf(text), name, text, alias);
                  if (alias && commitMock) {
                    commit(st.vars);
                    commitMock(st.bind);
                  } else commit([...st.vars, ...st.bind]);
                }}
              />
            )}
          </div>
        )}
      </DsGroup>
    </>
  );
}

/**
 * Вкладка «Система». Есть общая система (библиотека .lib.pen рядом с макетом) — она сверху, для всех макетов
 * папки; свои токены макета — ниже, их можно перенести в общую. Нет — токены макета и кнопка создать общую.
 */
export function DesignSystem({
  mock,
  version,
  selected,
  commit,
  library,
  missing,
  candidates,
  onCreate,
  onConnect,
  onPick,
  onDetach,
  onExtract,
  imports,
  frame,
  onSelect,
  onExportTokens,
  onBuild,
  components,
}: {
  /** Попросить агента собрать систему: токены, компоненты из повторов, экземпляры вместо копий. Нет — кнопки нет; busy — агент занят. */
  onBuild?: { run: () => void; busy: boolean };
  /** Компоненты общей системы и макета: превью, вставка экземпляра, перенос в систему. */
  components?: {
    system: ComponentItem[];
    local: ComponentItem[];
    version: unknown;
    thumb: (c: ComponentItem, fromSystem: boolean) => Promise<Uint8Array | null>;
    insert: (ref: string) => void;
    toSystem: (id: string) => void;
    /** Файл макета — у каждого свои свёрнутые группы. */
    scope: string;
  };
  /** Выгрузить токены для кода (CSS-переменные, тема Tailwind, JSON). */
  onExportTokens: (format: 'css' | 'tailwind' | 'json') => void;
  /** Библиотеки макета по псевдониму — для проверки. */
  imports: Record<string, RawPen>;
  /** Фрейм верхнего уровня выделенного — проверить его одного, задать строгость. */
  frame: PenNode | null;
  onSelect: (path: string) => void;
  mock: RawPen | null;
  version: unknown;
  selected: PenNode | null;
  commit: (ops: DesignOp[]) => void;
  library: { alias: string; file: string; raw: RawPen; commit: (ops: DesignOp[]) => void } | null;
  missing: string[];
  candidates: string[];
  onCreate: () => void;
  onConnect: (file: string) => void;
  /** Подключить систему из любого файла .pen (другая папка, общий репозиторий дизайна). */
  onPick: () => void;
  /** Отключить общую систему: ссылки на её токены станут значениями. */
  onDetach: () => void;
  onExtract: () => void;
}) {
  if (!mock) return null;
  const local = Object.keys(mock.variables ?? {}).length + Object.keys((mock.themes as object) ?? {}).length;
  const base = (f: string) => f.split(/[\\/]/).pop() ?? f;
  return (
    <div className="ds-panel">
      {library ? (
        <>
          <LibraryRow file={library.file} onDetach={onDetach} />
          <BrokenRefs mock={mock} lib={library.raw} alias={library.alias} version={version} commit={commit} />
        </>
      ) : (
        <div className="ds-lib is-empty">
          <Library size={15} />
          <div>
            <strong>Общая система</strong>
            <span>
              {missing.length
                ? `Не найдена: ${missing.map(decodeURIComponent).join(', ')}`
                : 'Токены, темы и стили — одни на все макеты папки. Хранится рядом с макетом, Pen её тоже понимает.'}
            </span>
            {candidates.length ? (
              candidates.map((f) => (
                <button key={f} type="button" className="insp-add" onClick={() => onConnect(f)}>
                  <Link2 size={13} /> Подключить {base(f)}
                </button>
              ))
            ) : (
              <button type="button" className="insp-add" onClick={onCreate}>
                <Plus size={13} /> {local ? 'Создать из токенов этого макета' : 'Создать общую систему'}
              </button>
            )}
            <button type="button" className="insp-add" onClick={onPick}>
              <FolderOpen size={13} /> Подключить из файла…
            </button>
          </div>
        </div>
      )}
      {components && (library || components.local.length > 0) && (
        <ComponentList
          title={library ? 'Компоненты системы' : 'Компоненты макета'}
          items={library ? components.system : components.local}
          fromSystem={Boolean(library)}
          api={components}
          library={library}
          scope={library ? library.file : components.scope}
          onSelect={onSelect}
        />
      )}
      {components && library && components.local.length > 0 && (
        <ComponentList
          title="Компоненты только этого макета"
          items={components.local}
          fromSystem={false}
          api={components}
          library={library}
          scope={components.scope}
          onSelect={onSelect}
        />
      )}
      <TokensExport onExport={onExportTokens} />
      {onBuild && (
        <div className="ds-lint">
          <Button
            tone="quiet"
            icon={<Wand2 size={14} />}
            disabled={onBuild.busy}
            onClick={onBuild.run}
            title="Агент заведёт токены, сделает компонентами повторяющиеся блоки и заменит их копии экземплярами"
          >
            Собрать дизайн-систему
          </Button>
        </div>
      )}
      <DesignLint mock={mock} imports={imports} version={version} frame={frame} commit={commit} library={library} onSelect={onSelect} />
      {library && (
        <TokenSet
          raw={library.raw}
          version={version}
          selected={selected}
          commit={library.commit}
          alias={library.alias}
          mock={mock}
          commitMock={commit}
        />
      )}
      {(!library || local > 0) && (
        <>
          {library && (
            <div className="ds-local-head">
              <h4>Только в этом макете</h4>
              <button type="button" className="ds-link" onClick={onExtract}>
                Перенести в общую систему
              </button>
            </div>
          )}
          <TokenSet raw={mock} version={version} selected={library ? null : selected} commit={commit} themesHere={!library} />
        </>
      )}
    </div>
  );
}

const THEME_NAMES: Record<string, string> = { light: 'Светлая', dark: 'Тёмная' };

function DsGroup({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="ds-group">
      <header className="ds-group-head">
        <h4>{title}</h4>
        {action}
      </header>
      {children}
    </section>
  );
}

/** Значение токена (для темы, если она есть): цвет — образцом и hex, число и строка — полем. */
function TokenValue({
  token,
  theme,
  axis,
  onCommit,
}: {
  token: Token;
  theme: string | null;
  axis: string | null;
  onCommit: (v: unknown) => void;
}) {
  const v = valueForTheme(token, axis, theme);
  const label = `$${token.name}${theme ? ` (${THEME_NAMES[theme] ?? theme})` : ''}`;
  if (token.type === 'color')
    return <ColorField label={label} value={typeof v === 'string' ? v : '#000000'} onCommit={(x) => x && onCommit(x)} bare />;
  if (token.type === 'number')
    return (
      <NumField
        label={label}
        glyph="#"
        value={typeof v === 'number' ? v : Number(v) || 0}
        step={Number.isInteger(v) ? 1 : 0.1}
        onCommit={onCommit}
      />
    );
  return <TextField label={label} value={String(v ?? '')} onCommit={(x) => onCommit(x)} />;
}

/** «Токены для кода»: выгрузить в проект CSS-переменные, тему Tailwind или JSON — в макете и в коде одни имена. */
function TokensExport({ onExport }: { onExport: (format: 'css' | 'tailwind' | 'json') => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ds-export">
      <button type="button" className="insp-add" aria-expanded={open} onClick={() => setOpen(!open)}>
        <FileCode size={13} /> Токены для кода…
      </button>
      {open && (
        <div className="ds-export-row">
          {(
            [
              ['css', 'CSS-переменные'],
              ['tailwind', 'Тема Tailwind'],
              ['json', 'JSON'],
            ] as const
          ).map(([f, label]) => (
            <button
              key={f}
              type="button"
              className="ds-chip is-btn"
              onClick={() => {
                setOpen(false);
                onExport(f);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Ссылки на токены, потерянные при переносе в общую систему (до 0.12): сколько их и кнопка вернуть — одним ⌘Z. */
function BrokenRefs({
  mock,
  lib,
  alias,
  version,
  commit,
}: {
  mock: RawPen;
  lib: RawPen;
  alias: string;
  version: unknown;
  commit: (ops: DesignOp[]) => void;
}) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- макет меняется на месте, признак правки — version
  const broken = useMemo(() => repairRefs(mock, lib, alias), [mock, lib, alias, version]);
  if (!broken.ops.length) return null;
  return (
    <div className="ds-lib is-empty" role="status">
      <Link2 size={15} />
      <div>
        <strong>Потерянные ссылки: {broken.count}</strong>
        <span>Токены уже в общей системе, а макет ссылается на них по-старому — отступы и размеры там пропали.</span>
        <button type="button" className="insp-add" onClick={() => commit(broken.ops)}>
          Вернуть ссылки
        </button>
      </div>
    </div>
  );
}

/** Подключённая общая система — строкой: какая, и «Отключить» (с вопросом: ссылки на её токены станут значениями). */
function LibraryRow({ file, onDetach }: { file: string; onDetach: () => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <div className="ds-lib-row">
      <Library size={14} />
      <span className="ds-lib-name" title={file}>
        Общая система: <strong>{file.split(/[\\/]/).pop() ?? file}</strong>
      </span>
      {ask ? (
        <span className="ds-lib-ask" role="group" aria-label="Отключить общую систему">
          <button type="button" className="ds-link is-danger" onClick={() => (setAsk(false), onDetach())}>
            Отключить
          </button>
          <button type="button" className="ds-link" onClick={() => setAsk(false)}>
            Нет
          </button>
        </span>
      ) : (
        <button
          type="button"
          className="ds-link"
          title="Токены системы в макете станут обычными значениями — вид не изменится"
          onClick={() => setAsk(true)}
        >
          Отключить
        </button>
      )}
    </div>
  );
}

/**
 * Превью компонента: рисуется по запросу, с каждой правкой — заново. Подложка тёмная, как всё окно: светлая
 * плашка среди тёмного интерфейса слепит. Светлая — только тёмному компоненту (чёрный текст, тёмная иконка), иначе его не видно. Очень широкий (логотип с подписью) вписывается
 * по высоте и обрезается справа, иначе от него остаётся точка.
 */
function ComponentThumb({ make, version }: { make: () => Promise<Uint8Array | null>; version: unknown }) {
  const [shot, setShot] = useState<{ url: string; dark: boolean; wide: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    void make()
      .then(async (data) => {
        if (!alive || !data) return;
        const blob = new Blob([data as BlobPart], { type: 'image/png' });
        const look = await thumbLook(blob).catch(() => ({ dark: false, wide: false }));
        if (!alive) return;
        made = URL.createObjectURL(blob);
        setShot({ url: made, ...look });
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- перерисовываем по признаку правки, а не по новой функции
  }, [version]);
  return (
    <span className={`ds-comp-thumb${shot?.dark ? ' is-light' : ''}${shot?.wide ? ' is-wide' : ''}`}>
      {shot ? <img src={shot.url} alt="" draggable={false} /> : <Component size={16} />}
    </span>
  );
}

/** Средняя яркость непрозрачных пикселей и пропорции: тёмному компоненту — светлая подложка. */
async function thumbLook(blob: Blob): Promise<{ dark: boolean; wide: boolean }> {
  const bmp = await createImageBitmap(blob);
  const wide = bmp.width / Math.max(1, bmp.height) > 3.5;
  const w = Math.min(64, bmp.width);
  const h = Math.max(1, Math.round((bmp.height * w) / Math.max(1, bmp.width)));
  const ctx = new OffscreenCanvas(w, h).getContext('2d');
  if (!ctx) return { dark: false, wide };
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const px = ctx.getImageData(0, 0, w, h).data;
  let sum = 0;
  let weight = 0;
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3] / 255;
    if (a < 0.1) continue;
    sum += a * (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]);
    weight += a;
  }
  return { dark: weight > 0 && sum / weight / 255 < 0.3, wide };
}

/** Свёрнутые группы — свои у каждого файла; кто их не трогал, видит длинный список свёрнутым. */
function useOpenGroups(scope: string, total: number): [(name: string) => boolean, (name: string) => void] {
  const key = `pf.design.componentGroups:${scope}`;
  const read = (): Record<string, boolean> => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, boolean>;
    } catch {
      return {};
    }
  };
  const [state, setState] = useState(read);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- другой файл — его состояние
  useEffect(() => setState(read()), [key]);
  const isOpen = (name: string) => state[name] ?? total <= 12;
  const toggle = (name: string) => {
    const next = { ...state, [name]: !isOpen(name) };
    setState(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* нет места — просто не запомним */
    }
  };
  return [isOpen, toggle];
}

/** Список или сетка — своё у каждого файла. */
function useGridView(scope: string): [boolean, (grid: boolean) => void] {
  const key = `pf.design.componentView:${scope}`;
  const read = () => {
    try {
      return localStorage.getItem(key) === 'grid';
    } catch {
      return false;
    }
  };
  const [grid, setGrid] = useState(read);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- другой файл — его вид
  useEffect(() => setGrid(read()), [key]);
  return [
    grid,
    (next) => {
      setGrid(next);
      try {
        localStorage.setItem(key, next ? 'grid' : 'list');
      } catch {
        /* нет места — просто не запомним */
      }
    },
  ];
}

/**
 * Компоненты файла: превью, имя, сколько экземпляров в макете. Вставить экземпляр — на холст; у компонента макета —
 * ещё «В систему»; у компонента системы — переименовать и удалить (с вопросом: его экземпляры во всех макетах опустеют).
 * Компоненты с общим префиксом имени («Icon tool · Чат») собраны в сворачиваемые группы; от восьми — поиск.
 */
function ComponentList({
  title,
  items,
  fromSystem,
  api,
  library,
  scope,
  onSelect,
}: {
  title: string;
  items: ComponentItem[];
  fromSystem: boolean;
  api: NonNullable<Parameters<typeof DesignSystem>[0]['components']>;
  library: { commit: (ops: DesignOp[]) => void } | null;
  scope: string;
  onSelect: (path: string) => void;
}) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [isOpen, toggle] = useOpenGroups(scope, items.length);
  const [grid, setGrid] = useGridView(scope);
  const entries = useMemo(() => groupComponents(items), [items]);
  const found = query.trim() ? items.filter((c) => matchesQuery(c.name, query)) : null;
  const row = (c: ComponentItem, short = c.name) => (
    <li key={c.ref} className="ds-comp">
      <ComponentThumb make={() => api.thumb(c, fromSystem)} version={api.version} />
      <div className="ds-comp-main">
        {fromSystem ? (
          <TextField
            label={`Имя компонента ${c.name}`}
            value={short}
            onCommit={(v) => {
              // В группе правим короткое имя, префикс группы остаётся.
              const name = c.name.trimEnd().slice(0, c.name.trimEnd().length - short.length) + v.trim();
              if (v.trim() && name !== c.name) library?.commit([{ op: 'set', path: c.id, props: { name } }]);
            }}
          />
        ) : (
          <button type="button" className="ds-comp-name" title={`${c.name} — показать на холсте`} onClick={() => onSelect(c.id)}>
            {short}
          </button>
        )}
        <span className="ds-comp-used">{c.used ? `В макете: ${c.used}` : 'Не используется'}</span>
      </div>
      <div className="ds-comp-actions">
        <button type="button" className="ds-link" aria-label={`Вставить ${c.name}`} onClick={() => api.insert(c.ref)}>
          Вставить
        </button>
        {!fromSystem && library && (
          <button type="button" className="ds-link" aria-label={`В систему: ${c.name}`} onClick={() => api.toSystem(c.id)}>
            В систему
          </button>
        )}
        {fromSystem &&
          (deleting === c.ref ? (
            <span className="ds-lib-ask" role="group" aria-label={`Удалить компонент ${c.name}`}>
              <button
                type="button"
                className="ds-link is-danger"
                title="Экземпляры во всех макетах, где он стоит, станут пустыми рамками"
                onClick={() => {
                  setDeleting(null);
                  library?.commit([{ op: 'remove', path: c.id }]);
                }}
              >
                Удалить
              </button>
              <button type="button" className="ds-link" onClick={() => setDeleting(null)}>
                Нет
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="insp-icon-btn"
              aria-label={`Удалить компонент ${c.name}`}
              title={c.used ? `В этом макете экземпляров: ${c.used} — они станут пустыми рамками` : 'Удалить компонент'}
              onClick={() => setDeleting(c.ref)}
            >
              <Trash2 size={13} />
            </button>
          ))}
      </div>
    </li>
  );
  // Сеткой — только превью и имя: щелчок вставляет экземпляр. Переименовать, удалить, перенести — в списке.
  const tile = (c: ComponentItem, short = c.name) => (
    <li key={c.ref} className="ds-comp-tile">
      <button
        type="button"
        aria-label={`Вставить ${c.name}`}
        title={`${c.name} — вставить · ${c.used ? `в макете: ${c.used}` : 'не используется'}`}
        onClick={() => api.insert(c.ref)}
      >
        <ComponentThumb make={() => api.thumb(c, fromSystem)} version={api.version} />
        <span className="ds-comp-tile-name">{short}</span>
      </button>
    </li>
  );
  const item = grid ? tile : row;
  const listClass = `ds-comps${grid ? ' is-grid' : ''}`;
  return (
    <DsGroup
      title={`${title}${items.length ? ` · ${items.length}` : ''}`}
      action={
        items.length > 0 && (
          <button
            type="button"
            className="insp-icon-btn"
            aria-label={grid ? `Списком: ${title}` : `Сеткой: ${title}`}
            title={grid ? 'Списком — с переименованием и удалением' : 'Сеткой — плотнее, для иконок'}
            onClick={() => setGrid(!grid)}
          >
            {grid ? <List size={13} /> : <LayoutGrid size={13} />}
          </button>
        )
      }
    >
      {items.length === 0 ? (
        <p className="ds-note">
          Пока нет. Выберите блок на холсте и в свойствах нажмите «В общую систему» — он станет компонентом для всех макетов папки.
        </p>
      ) : (
        <>
          {items.length >= 8 && (
            <label className="insp-input ds-comp-search">
              <Search size={13} aria-hidden />
              <input
                type="search"
                value={query}
                placeholder="Найти компонент"
                aria-label={`Найти: ${title}`}
                spellCheck={false}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
              />
            </label>
          )}
          {found ? (
            found.length ? (
              <ul className={listClass}>{found.map((c) => item(c))}</ul>
            ) : (
              <p className="ds-note">Ничего не нашлось.</p>
            )
          ) : (
            <ul className={listClass}>
              {entries.map((e) =>
                e.kind === 'item' ? (
                  item(e.item)
                ) : (
                  <li key={`group:${e.name}`} className="ds-comp-group">
                    <button type="button" className="ds-comp-group-head" aria-expanded={isOpen(e.name)} onClick={() => toggle(e.name)}>
                      <ChevronRight size={13} className="ds-comp-chevron" aria-hidden />
                      <span>{e.name}</span>
                      <span className="ds-comp-count">{e.items.length}</span>
                    </button>
                    {isOpen(e.name) && <ul className={listClass}>{e.items.map((g) => item(g.item, g.short))}</ul>}
                  </li>
                ),
              )}
            </ul>
          )}
        </>
      )}
    </DsGroup>
  );
}
