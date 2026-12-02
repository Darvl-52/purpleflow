import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatUiField } from '@purpleflow/core';
import {
  donutSlices,
  fileRefParts,
  fmt,
  formAnswer,
  initialValues,
  isAbsPath,
  missing,
  niceScale,
  outOfRange,
  pctText,
  stackTotals,
} from './chatUi';

const fields: ChatUiField[] = [
  { kind: 'text', name: 'name', label: 'Имя', required: true },
  { kind: 'number', name: 'port', label: 'Порт', value: 3000, min: 1, max: 65535 },
  { kind: 'select', name: 'env', label: 'Среда', options: [{ label: 'Разработка', value: 'dev' }, { label: 'Прод' }] },
  { kind: 'checkboxes', name: 'feat', label: 'Что включить', options: [{ label: 'Логи' }, { label: 'Метрики', value: 'metrics' }] },
  { kind: 'checkbox', name: 'ok', label: 'Перезапустить' },
  { kind: 'textarea', name: 'note', label: 'Заметка' },
];

test('форма карточки: начальные значения, обязательные и диапазон, текст агенту', () => {
  const v = initialValues(fields);
  assert.deepEqual(v, { name: '', port: '3000', env: '', feat: [], ok: false, note: '' });
  assert.deepEqual(missing(fields, v), ['Имя']);
  assert.deepEqual(outOfRange(fields, { ...v, port: '70000' }), ['Порт: не больше 65535']);
  assert.deepEqual(outOfRange(fields, { ...v, port: 'abc' }), ['Порт: не число']);
  const text = formAnswer({ title: 'Настройка', blocks: [] }, fields, {
    ...v,
    name: 'api',
    env: 'dev',
    feat: ['Логи', 'metrics'],
    ok: true,
    note: 'строка 1\nстрока 2',
  });
  assert.equal(
    text,
    [
      'Настройка:',
      '- Имя: api',
      '- Порт: 3000',
      '- Среда: Разработка (dev)',
      '- Что включить: Логи, Метрики (metrics)',
      '- Перезапустить: да',
      '- Заметка: ',
      '  строка 1',
      '  строка 2',
    ].join('\n'),
  );
  assert.match(formAnswer({ blocks: [] }, fields, v), /^Форма:\n- Имя: —\n/);
});

test('график карточки: круглая шкала и короткие числа', () => {
  assert.deepEqual(niceScale([3, 17, 9]), { min: 0, max: 20, ticks: [0, 5, 10, 15, 20] });
  assert.deepEqual(niceScale([-4, 6]), { min: -5, max: 7.5, ticks: [-5, -2.5, 0, 2.5, 5, 7.5] });
  assert.deepEqual(niceScale([0, 0]).ticks, [0, 0.25, 0.5, 0.75, 1]);
  assert.equal(fmt(1234), '1 234');
  assert.equal(fmt(25_000), '25 тыс');
  assert.equal(fmt(3_400_000), '3,4 млн');
});

test('карточка: ссылка на файл — подпись и папка; абсолютный путь открывает система', () => {
  assert.deepEqual(fileRefParts({ path: 'src/lib/a.ts', line: 12 }), { name: 'a.ts:12', dir: 'src/lib' });
  assert.deepEqual(fileRefParts({ path: 'b.md', label: 'Описание' }), { name: 'Описание', dir: 'b.md' });
  assert.ok(isAbsPath('/tmp/x.png'));
  assert.ok(isAbsPath('C:\\x\\y.ts'));
  assert.ok(!isAbsPath('src/a.ts'));
});

test('график: суммы для столбцов друг на друге, доли кольца и проценты', () => {
  assert.deepEqual(stackTotals([{ values: [1, -2] }, { values: [3, 4] }], 2), [4, 0, 4, -2]);
  const d = donutSlices([3, 1, 0]);
  assert.equal(d[0].from, 0);
  assert.ok(Math.abs(d[0].to - Math.PI * 1.5) < 1e-9);
  assert.ok(Math.abs(d[1].to - Math.PI * 2) < 1e-9);
  assert.equal(d[2].to - d[2].from, 0);
  assert.deepEqual(
    d.map((x) => pctText(x.pct)),
    ['75%', '25%', '0%'],
  );
  assert.equal(pctText(4.25), '4,3%');
});
