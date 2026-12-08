// Старт: действия с выбранным проектом или без проекта.
import { ArrowRight, ChevronRight, FolderOpen, MessageSquare, PenTool, Workflow } from 'lucide-react';
import { type ReactNode } from 'react';
import { shortcutLabel } from '../lib/shortcuts';
import { triggerShortcut } from '../lib/shortcutBus';
import { bridge } from '../lib/api';
import { shortPath, when } from '../lib/format';
import { MODES } from '../lib/stages';
import { useStore } from '../lib/store';
import { ChatTitleText } from '../components/ChatTitle';
import { projectName } from './projects/common';

const ACTIONS = [
  {
    name: 'chat',
    label: 'Новый чат',
    description: 'Задать вопрос по коду или попросить небольшую правку',
    icon: MessageSquare,
    shortcut: 'newChat',
  },
  {
    name: 'new',
    label: 'Создать задачу',
    description: 'Поручить агентам работу с планом и проверками',
    icon: Workflow,
    shortcut: 'newTask',
  },
  { name: 'design', label: 'Новый макет', description: 'Открыть холст и собрать дизайн', icon: PenTool, shortcut: 'newDesign' },
] as const;

function ActionRow({
  icon,
  title,
  description,
  shortcut,
  onOpen,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  shortcut: string;
  onOpen: () => void;
}) {
  return (
    <li>
      <button type="button" className="home-action" onClick={onOpen}>
        <span className="home-action-icon">{icon}</span>
        <span className="home-action-text">
          <strong>{title}</strong>
          <span>{description}</span>
        </span>
        <kbd aria-hidden>{shortcut}</kbd>
      </button>
    </li>
  );
}

export function HomeScreen() {
  const { state, go } = useStore();
  const { project, projectLabel } = state.view.name === 'home' ? state.view : {};
  const mac = bridge.platform === 'darwin';

  const waiting = state.runs.filter((r) => r.status === 'waiting');
  // «Продолжить» — последние прогоны и чаты вместе, свежие сверху.
  const recent = [
    ...state.runs.map((r) => ({
      kind: 'run' as const,
      id: r.id,
      title: r.title,
      at: r.updatedAt,
      project: r.projectPath,
      mode: r.mode,
      titling: false,
    })),
    ...state.chats.map((c) => ({
      kind: 'chat' as const,
      id: c.id,
      title: c.title,
      at: c.updatedAt,
      project: c.projectPath,
      mode: undefined,
      titling: c.titling,
    })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 3);
  return (
    <div className="screen home">
      <div className="home-inner">
        <div className="home-intro">
          {project && (
            <button
              type="button"
              className="home-context"
              title={`Обзор проекта · ${shortPath(project)}`}
              onClick={() => go({ name: 'project', path: project })}
            >
              <FolderOpen size={16} aria-hidden /> <span>{projectLabel ?? projectName(project)}</span>{' '}
              <ChevronRight size={13} aria-hidden />
            </button>
          )}
          <h1 className="home-title">Что делаем?</h1>
          <p>{project ? 'Выберите, что создать в этом проекте.' : 'Можно начать без проекта и выбрать папку, когда она понадобится.'}</p>
        </div>
        <ul className="home-actions" aria-label="Создать">
          {ACTIONS.map(({ name, label, description, icon: Icon, shortcut }) => (
            <ActionRow
              key={name}
              title={label}
              description={description}
              icon={<Icon size={19} aria-hidden />}
              shortcut={shortcutLabel(shortcut, mac)}
              onOpen={() => go({ name, project })}
            />
          ))}
        </ul>
        {!project && waiting.length > 0 && (
          <button type="button" className="home-waiting" onClick={() => go({ name: 'run', runId: waiting[0].id })}>
            <span className="home-waiting-dot" />
            {waiting.length === 1 ? `Ждёт вашего решения: ${waiting[0].title}` : `Ждут вашего решения: ${waiting.length}`}
            <ArrowRight size={14} />
          </button>
        )}
        {!project && recent.length > 0 && (
          <section className="home-recent" aria-label="Продолжить">
            <h2>Продолжить</h2>
            <ul>
              {recent.map((it) => (
                <li key={`${it.kind}:${it.id}`}>
                  <button
                    type="button"
                    onClick={() => go(it.kind === 'run' ? { name: 'run', runId: it.id } : { name: 'chat', chatId: it.id })}
                  >
                    <span className={`home-recent-kind is-${it.kind}`}>
                      {it.kind === 'run' ? <Workflow size={14} /> : <MessageSquare size={14} />}
                    </span>
                    <ChatTitleText className="home-recent-title" title={it.title} titling={it.titling} />
                    <span className="home-recent-sub">
                      {it.project ? projectName(it.project) : 'без проекта'} ·{' '}
                      {it.kind === 'run' ? (MODES.find((m) => m.id === (it.mode ?? 'task'))?.title ?? 'Задача') : 'Чат'} · {when(it.at)}
                    </span>
                    <ChevronRight size={14} className="home-recent-go" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="home-keys">
          <button type="button" className="link" onClick={() => triggerShortcut('palette')}>
            <kbd>{shortcutLabel('palette', bridge.platform === 'darwin')}</kbd> команды и поиск
          </button>
          <button type="button" className="link" onClick={() => triggerShortcut('help')}>
            <kbd>{shortcutLabel('help', bridge.platform === 'darwin')}</kbd> все горячие клавиши
          </button>
        </p>
      </div>
    </div>
  );
}
