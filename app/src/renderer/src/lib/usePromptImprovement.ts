import type { PromptPurpose } from '@purpleflow/core';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { bridge, cleanErr } from './api';

export function usePromptImprovement({
  text,
  setText,
  input,
  purpose,
  scope,
  setError,
  rewrite,
  blocked = false,
  savedOriginal,
}: {
  text: string;
  setText: (value: string) => void;
  input: RefObject<HTMLTextAreaElement | null>;
  purpose: PromptPurpose;
  scope?: string;
  setError: (message: string | null) => void;
  rewrite?: (draft: string, requestId: string) => Promise<string>;
  blocked?: boolean;
  savedOriginal?: [string | null, (original: string | null) => void];
}) {
  const request = useRef<string | null>(null);
  const [improving, setImproving] = useState(false);
  const localOriginal = useState<string | null>(null);
  const [original, setOriginal] = savedOriginal ?? localOriginal;
  // Улучшенный текст, к которому относится original, и original, выставленный самим хуком.
  const improvedText = useRef<string | null>(null);
  const ownOriginal = useRef<string | null>(null);

  // Ответ, пришедший после смены текста или чата, не нужен: агента останавливаем.
  const drop = () => {
    const id = request.current;
    request.current = null;
    if (id) void bridge.core.cancelImprovePrompt(id).catch(() => undefined);
  };
  useLayoutEffect(() => {
    setImproving(false);
    return drop;
  }, [text, purpose, scope, blocked]);
  // original восстановили снаружи (черновик, неудачная отправка) — текст в поле и есть улучшенный.
  useLayoutEffect(() => {
    if (original === null) improvedText.current = null;
    else if (original !== ownOriginal.current) improvedText.current = text;
    ownOriginal.current = original;
    // text читаем только в момент смены original.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [original]);
  // «Вернуть исходный текст» доступно, пока улучшенный текст не правили: иначе откат молча сотрёт правки.
  useLayoutEffect(() => {
    if (original === null) return;
    if (!text.trim() || (improvedText.current !== null && text !== improvedText.current)) setOriginal(null);
  }, [text, original, setOriginal]);

  const cancel = () => {
    drop();
    setImproving(false);
  };

  const improve = async () => {
    if (blocked || !text.trim() || request.current) return;
    if (original !== null) {
      setText(original);
      setOriginal(null);
      input.current?.focus();
      return;
    }

    const focused = input.current?.ownerDocument.activeElement;
    const current = crypto.randomUUID();
    request.current = current;
    setImproving(true);
    setError(null);
    try {
      const improved = await (rewrite ? rewrite(text, current) : bridge.core.improvePrompt(text, purpose, current));
      if (request.current !== current || improved === text) return;
      improvedText.current = improved;
      ownOriginal.current = text;
      setOriginal(text);
      setText(improved);
      const field = input.current;
      const doc = field?.ownerDocument;
      if (doc && (doc.activeElement === focused || doc.activeElement === doc.body)) field.focus();
    } catch (e) {
      if (request.current === current) setError(cleanErr(e));
    } finally {
      if (request.current === current) {
        request.current = null;
        setImproving(false);
      }
    }
  };

  return { improving, original, setOriginal, improve, cancel };
}
