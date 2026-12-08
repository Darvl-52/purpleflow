import {
  Folder,
  FolderPlus,
  House,
  Keyboard,
  LayoutGrid,
  PanelLeft,
  MessageSquare,
  PenTool,
  Search,
  Settings,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ProjectListItem } from '@purpleflow/core';
import { indexProjects } from '../lib/projectPaths';
import { bridge } from '../lib/api';
import { shortPath, when, whenCompact } from '../lib/format';
import { contextProject, matchesQuery, matchShortcut, shortcutLabel, type ShortcutId } from '../lib/shortcuts';
import type { View } from '../lib/reducer';
import { useStore } from '../lib/store';
import { projectName } from '../screens/projects/common';

type Result = {
  key: string;
  title: string;
  context?: string;
  detail?: string;
  at?: string;
  icon: LucideIcon;
  view?: View;
  action?: ShortcutId;
  shortcut?: ShortcutId;
  keywords?: string;
};
const SEARCH_LIMIT = 30;
const RECENT_LIMIT = 12;
const LIST = 'global-search-results';
const optionId = (result: Result) => `${LIST}-${encodeURIComponent(result.key)}`;

function actions(project: string | undefined): Result[] {
  return [
    {
      key: 'chat',
      shortcut: 'newChat',
      title: 'Новый чат',
      icon: MessageSquare,
      view: { name: 'chat', project },
      keywords: 'создать разговор',
    },
    { key: 'new', shortcut: 'newTask', title: 'Создать задачу', icon: Workflow, view: { name: 'new', project }, keywords: 'новая задача' },
    {
      key: 'design',
      shortcut: 'newDesign',
      title: 'Новый макет',
      icon: PenTool,
      view: { name: 'design', project },
      keywords: 'создать дизайн холст',
    },
    { key: 'add', title: 'Добавить проект', icon: FolderPlus, view: { name: 'addProject' }, keywords: 'новый проект подключить папку' },
    { key: 'home', title: 'На старт', icon: House, view: { name: 'home' }, keywords: 'главная' },
    { key: 'projects', title: 'Все проекты', icon: LayoutGrid, view: { name: 'projects' } },
    { key: 'search', title: 'Поиск по истории', icon: Search, action: 'search' },
    { key: 'toggle', title: 'Скрыть или показать панель', icon: PanelLeft, action: 'toggleSidebar' },
    { key: 'help', title: 'Горячие клавиши', icon: Keyboard, action: 'help' },
    { key: 'settings', title: 'Настройки', icon: Settings, view: { name: 'settings' } },
    { key: 'account', title: 'Настройки: Аккаунт', icon: Settings, view: { name: 'settings', tab: 'account' } },
    { key: 'models', title: 'Настройки: Модели', icon: Settings, view: { name: 'settings', tab: 'models' } },
    { key: 'tools', title: 'Настройки: Инструменты', icon: Settings, view: { name: 'settings', tab: 'tools' } },
    { key: 'stats', title: 'Настройки: Статистика', icon: Settings, view: { name: 'settings', tab: 'stats' } },
    { key: 'window', title: 'Настройки: Приложение', icon: Settings, view: { name: 'settings', tab: 'window' } },
  ];
}

export function CommandPalette({
  open,
  actions: shortcutActions,
  onClose,
  onNavigate,
}: {
  open: boolean;
  actions: Record<ShortcutId, () => void>;
  onClose: () => void;
  onNavigate: (view: View) => void;
}) {
  const { state } = useStore();
  // Не меняем содержимое при затухании окна и не пересчитываем результаты, пока оно закрыто.
  const [resultsState, setResultsState] = useState<typeof state | null>(null);
  if (open && resultsState !== state) setResultsState(state);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string>();
  const [projectLoad, setProjectLoad] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [projects, setProjects] = useState<ProjectListItem[]>([]);

  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (!open) {
      if (el.open) el.close();
      return;
    }
    setQuery('');
    setSelectedKey(undefined);
    if (!el.open) el.showModal();
    input.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setProjectLoad('loading');
    let live = true;
    void bridge.core
      .listProjects()
      .then((items) => {
        if (!live) return;
        setProjects(items);
        setProjectLoad('ready');
      })
      .catch(() => {
        if (live) setProjectLoad('failed');
      });
    return () => {
      live = false;
    };
  }, [open]);

  const groups = useMemo<{ title: string; items: Result[] }[]>(() => {
    if (!resultsState) return [];
    const paths = indexProjects(projects);
    const byPath = new Map<string, Result>();
    for (const { path, root } of projects) {
      const folder: Result = {
        key: `folder:${path}`,
        title: projectName(root ?? path),
        icon: Folder,
        view: { name: 'project', path },
        detail: shortPath(root ?? path),
        keywords: `${root ?? ''} ${path}`,
      };
      byPath.set(path, folder);
    }
    const context = (path?: string) => (path ? (byPath.get(paths.get(path)?.path ?? path)?.title ?? projectName(path)) : 'Без проекта');
    const toProject = (path?: string) => {
      if (path && !paths.has(path) && !byPath.has(path))
        byPath.set(path, {
          key: `folder:${path}`,
          title: projectName(path),
          icon: Folder,
          view: { name: 'project', path },
          detail: shortPath(path),
          keywords: path,
        });
    };
    const sessions = [
      ...resultsState.runs
        .filter((run) => !run.missing)
        .map((run) => {
          toProject(run.projectPath);
          return {
            key: `task:${run.id}`,
            title: run.title,
            context: context(run.projectPath),
            icon: Workflow,
            view: { name: 'run', runId: run.id },
            at: run.updatedAt,
            detail: shortPath(run.projectPath),
            keywords: `задача ${run.projectPath}`,
          } satisfies Result & { at: string };
        }),
      ...resultsState.chats.map((chat) => {
        toProject(chat.projectPath);
        return {
          key: `session:${chat.id}`,
          title: chat.title || 'Без названия',
          context: context(chat.projectPath),
          icon: chat.design ? PenTool : MessageSquare,
          view: { name: chat.design ? 'design' : 'chat', chatId: chat.id },
          at: chat.updatedAt,
          detail: chat.design?.file ? shortPath(chat.design.file) : chat.projectPath && shortPath(chat.projectPath),
          keywords: `${chat.design ? 'макет дизайн' : 'чат'} ${chat.projectPath ?? ''} ${chat.design?.file ?? ''}`,
        } satisfies Result & { at: string };
      }),
    ];
    sessions.sort((a, b) => b.at.localeCompare(a.at));
    const searching = Boolean(query.trim());
    const matches = (item: Result) => matchesQuery(`${item.title} ${item.context ?? ''} ${item.keywords ?? ''}`, query);
    return [
      {
        title: searching ? 'Записи' : 'Недавние записи',
        items: sessions.filter(matches).slice(0, searching ? SEARCH_LIMIT : RECENT_LIMIT),
      },
      { title: 'Проекты', items: [...byPath.values()].filter(matches).slice(0, searching ? SEARCH_LIMIT : RECENT_LIMIT) },
      { title: 'Действия', items: actions(contextProject(resultsState.view, resultsState.chats, resultsState.runs)).filter(matches) },
    ].filter((group) => group.items.length > 0);
  }, [projects, query, resultsState]);
  const results = groups.flatMap((group) => group.items);
  const active = results.find((result) => result.key === selectedKey) ?? results[0];
  const activeId = active && optionId(active);
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const dismiss = (action?: ShortcutId) => {
    dialog.current?.close();
    onClose();
    if (action) shortcutActions[action]();
  };
  const choose = (result: Result) => {
    dismiss(result.action);
    if (result.view) onNavigate(result.view);
  };
  const navigate = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || !results.length) return;
    if (event.key === 'Enter' && active) {
      event.preventDefault();
      choose(active);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const current = results.indexOf(active);
      const next = results[(current + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length];
      setSelectedKey(next.key);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="command-palette"
      inert={!open}
      aria-labelledby="global-search-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onKeyDown={(event) => {
        // Не передаём клавиши диалога обработчикам фонового экрана.
        event.stopPropagation();
        // В поле на macOS Ctrl+B и другие Ctrl-сочетания остаются клавишами редактирования текста.
        if (bridge.platform === 'darwin' && event.ctrlKey && !event.metaKey && event.target === input.current) return;
        const shortcut = matchShortcut(event.nativeEvent);
        if (shortcut) {
          event.preventDefault();
          dismiss(shortcut === 'palette' ? undefined : shortcut);
        }
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div className="command-palette-body">
        <header className="command-palette-head">
          <h2 id="global-search-title">Быстрый переход</h2>
          <button type="button" className="side-icon" aria-label="Закрыть быстрый переход" onClick={() => dismiss()}>
            <X size={15} aria-hidden />
          </button>
          <label className="command-palette-field">
            <Search size={17} aria-hidden />
            <input
              ref={input}
              role="combobox"
              aria-label="Поиск по записям, проектам и действиям"
              aria-autocomplete="list"
              aria-expanded
              aria-controls={LIST}
              aria-activedescendant={activeId}
              placeholder="Чат, задача, макет, проект или действие…"
              value={query}
              spellCheck={false}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelectedKey(undefined);
              }}
              onKeyDown={navigate}
            />
          </label>
        </header>
        <div id={LIST} className="command-palette-results" role="listbox" aria-label="Результаты поиска">
          {groups.map(({ title, items }, group) => (
            <div role="group" key={title} aria-labelledby={`${LIST}-group-${group}`}>
              <div id={`${LIST}-group-${group}`} className="command-palette-group">
                {title}
              </div>
              {items.map((result) => (
                <div
                  id={optionId(result)}
                  key={result.key}
                  role="option"
                  aria-selected={result === active}
                  className="command-palette-option"
                  title={[result.title, result.detail, result.at && when(result.at)].filter(Boolean).join(' · ')}
                  onMouseMove={() => setSelectedKey(result.key)}
                  onClick={() => choose(result)}
                >
                  <result.icon size={16} aria-hidden />
                  <span className="command-palette-title">{result.title}</span>
                  {result.context && <span className="command-palette-context">{result.context}</span>}
                  {!result.at && result.detail && (
                    <span className="command-palette-context" aria-hidden>
                      {result.detail}
                    </span>
                  )}
                  {result.at && (
                    <time className="command-palette-date" dateTime={result.at}>
                      {whenCompact(result.at)}
                    </time>
                  )}
                  {(result.shortcut || result.action) && (
                    <kbd className="command-palette-context" aria-hidden>
                      {shortcutLabel((result.shortcut ?? result.action)!, bridge.platform === 'darwin')}
                    </kbd>
                  )}
                  <span className="command-palette-enter" aria-hidden>
                    ↵
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
        {(projectLoad !== 'ready' || !results.length) && (
          <p className="command-palette-empty" role="status">
            {projectLoad === 'loading'
              ? 'Загружаем проекты…'
              : projectLoad === 'failed'
                ? 'Не удалось загрузить список проектов.'
                : 'Ничего не нашлось. Попробуйте другое название.'}
          </p>
        )}
        <footer className="command-palette-help">
          <span>
            <kbd>↑ ↓</kbd> выбрать
          </span>
          <span>
            <kbd>Enter</kbd> открыть
          </span>
          <span>
            <kbd>Esc</kbd> закрыть
          </span>
        </footer>
      </div>
    </dialog>
  );
}
