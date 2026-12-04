// Справка по горячим клавишам (⌘/): общие сочетания из реестра и клавиши отдельных экранов.
import { X } from 'lucide-react';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { bridge } from '../lib/api';
import { comboLabel, CONTEXT_SHORTCUTS, PANE_SHORTCUTS, paneLabel, SHORTCUTS, type Shortcut } from '../lib/shortcuts';
import { useDialogClose } from '../lib/useDialogClose';

export function ShortcutsHelp({ onClose: closeNow }: { onClose: () => void }) {
  const { closing, close } = useDialogClose(closeNow);
  const mac = bridge.platform === 'darwin';
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  const groups = new Map<Shortcut['group'], Shortcut[]>();
  for (const s of SHORTCUTS) groups.set(s.group, [...(groups.get(s.group) ?? []), s]);

  return createPortal(
    <div className={`qs-scrim ${closing ? 'is-closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="qs keys-help" role="dialog" aria-modal aria-labelledby="keys-help-title">
        <header className="qs-head">
          <h2 id="keys-help-title">Горячие клавиши</h2>
          <button className="qs-close" aria-label="Закрыть" onClick={() => close()} autoFocus>
            <X size={16} />
          </button>
        </header>
        <div className="keys-grid">
          {[...groups].map(([group, list]) => (
            <section key={group} className="keys-section" aria-label={group}>
              <h3>{group}</h3>
              <dl>
                {list.map((s) => (
                  <div key={s.id} className="keys-row">
                    <dt>{s.title}</dt>
                    <dd>
                      {s.combos.map((c) => (
                        <kbd key={c.code + String(c.shift)}>{comboLabel(c, mac)}</kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <section className="keys-section" aria-label="Панель чата">
            <h3>Панель чата</h3>
            <dl>
              {PANE_SHORTCUTS.map((s) => (
                <div key={s.pane} className="keys-row">
                  <dt>{s.title}</dt>
                  <dd>
                    <kbd>{paneLabel(s.pane, mac)}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="keys-section keys-context" aria-label="На экранах">
            <h3>На экранах</h3>
            <dl>
              {CONTEXT_SHORTCUTS.map((s) => (
                <div key={s.title} className="keys-row">
                  <dt>
                    {s.title} <span className="muted">· {s.where}</span>
                  </dt>
                  <dd>
                    <kbd>{s.keys(mac)}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
        <p className="keys-foot muted">
          Сочетания с буквами работают в любой раскладке.{' '}
          {mac
            ? 'В редакторе кода ⌘K и ⌘/ остаются редактору, Ctrl-сочетания в терминале — шеллу.'
            : 'В редакторе кода Ctrl+K и Ctrl+/ остаются редактору, в терминале все Ctrl-сочетания — шеллу.'}
        </p>
      </div>
    </div>,
    document.body,
  );
}
