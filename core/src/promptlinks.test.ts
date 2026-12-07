import assert from 'node:assert/strict';
import { test } from 'node:test';
import { promptLinks } from './services/projects.js';

const links = (text: string) => [...promptLinks(text)];

test('ссылки в запросе: знаки препинания после ссылки в неё не входят', () => {
  assert.deepEqual(links('посмотри https://a.ru/x, там ошибка'), ['https://a.ru/x']);
  assert.deepEqual(links('вот https://a.ru/x; и https://b.ru/y: тоже'), ['https://a.ru/x', 'https://b.ru/y']);
  assert.deepEqual(links('Это https://a.ru/x. Дальше'), ['https://a.ru/x']);
  assert.deepEqual(links('Работает? https://a.ru/x!'), ['https://a.ru/x']);
});

test('ссылки в запросе: Markdown-скобки снаружи, парные скобки URL внутри', () => {
  assert.deepEqual(links('[док](https://a.ru/x).'), ['https://a.ru/x']);
  assert.deepEqual(links('(см. https://a.ru/x.)'), ['https://a.ru/x']);
  assert.deepEqual(links('https://ru.wikipedia.org/wiki/Go_(язык)'), ['https://ru.wikipedia.org/wiki/Go_(язык)']);
  assert.deepEqual(links('<https://a.ru/x.>'), ['https://a.ru/x.']);
});
