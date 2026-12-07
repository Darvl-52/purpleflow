import { LoaderCircle, Undo2, WandSparkles } from 'lucide-react';
import { useRef, useState, type ComponentProps, type RefObject } from 'react';
import { usePromptImprovement } from '../lib/usePromptImprovement';
import { TextArea } from './ui';

type Improvement = Pick<ReturnType<typeof usePromptImprovement>, 'improving' | 'original' | 'improve'>;

export function PromptImproveButton({ disabled, improvement }: { disabled: boolean; improvement: Improvement }) {
  const { improving, original, improve } = improvement;
  const label = improving ? 'Улучшаем запрос…' : original !== null ? 'Вернуть исходный текст' : 'Улучшить запрос';
  return (
    <button
      type="button"
      className="dictation-btn improve-prompt"
      disabled={disabled || improving}
      aria-label={label}
      aria-busy={improving}
      title={label}
      onClick={() => void improve()}
    >
      {improving ? (
        <LoaderCircle size={16} className="spin" aria-hidden />
      ) : original !== null ? (
        <Undo2 size={16} aria-hidden />
      ) : (
        <WandSparkles size={16} aria-hidden />
      )}
    </button>
  );
}

export function PromptTextArea({
  value,
  setText,
  className,
  inputRef,
  locked,
  savedOriginal,
  ...props
}: Omit<ComponentProps<typeof TextArea>, 'ref' | 'onChange' | 'value'> & {
  value: string;
  setText: (text: string) => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  locked?: boolean;
  savedOriginal?: Parameters<typeof usePromptImprovement>[0]['savedOriginal'];
}) {
  const localInput = useRef<HTMLTextAreaElement>(null);
  const input = inputRef ?? localInput;
  const [error, setError] = useState<string | null>(null);
  const improvement = usePromptImprovement({
    text: value,
    setText,
    input,
    purpose: 'feedback',
    setError,
    blocked: locked,
    savedOriginal,
  });
  return (
    <div className="prompt-text-area">
      <TextArea {...props} className={className} ref={input} value={value} onChange={(e) => setText(e.currentTarget.value)} />
      <div className="prompt-text-actions">
        {error && (
          <span className="actionbar-error" role="alert">
            {error}
          </span>
        )}
        <PromptImproveButton improvement={improvement} disabled={Boolean(locked || props.disabled) || !value.trim()} />
      </div>
    </div>
  );
}
