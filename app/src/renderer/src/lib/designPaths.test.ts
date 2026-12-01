import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localImagePath } from './designPaths';

test('localImagePath: хвосты «?v=2» и «#…» не часть имени файла, file:// и %-коды — прочь', () => {
  assert.equal(localImagePath('purpleflow/v3/run-timeline.png?v=2'), 'purpleflow/v3/run-timeline.png');
  assert.equal(localImagePath('img/a.png#frag'), 'img/a.png');
  assert.equal(localImagePath('file://m.assets/%D1%84%D0%BE%D1%82%D0%BE.png'), 'm.assets/фото.png');
  assert.equal(localImagePath('m.assets/50%.png'), 'm.assets/50%.png');
});
