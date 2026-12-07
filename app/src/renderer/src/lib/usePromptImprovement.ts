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
  rewrite?: (draft: string) => Promise<string>;
  blocked?: boolean;
  savedOriginal?: [string | null, (original: string | null) => void];
}) {
  const request = useRef<object | null>(null);
  const [improving, setImproving] = useState(false);
  const localOriginal = useState<string | null>(null);
  const [original, setOriginal] = savedOriginal ?? localOriginal;

  useLayoutEffect(() => {
    setImproving(false);
    return () => {
      request.current = null;
    };
  }, [text, purpose, scope, blocked]);
  useLayoutEffect(() => {
    if (!text.trim()) setOriginal(null);
  }, [text, setOriginal]);

  const cancel = () => {
    request.current = null;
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
    const current = {};
    request.current = current;
    setImproving(true);
    setError(null);
    try {
      const improved = await (rewrite ? rewrite(text) : bridge.core.improvePrompt(text, purpose));
      if (request.current !== current || improved === text) return;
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
