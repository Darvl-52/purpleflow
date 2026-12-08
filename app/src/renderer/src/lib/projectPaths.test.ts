import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexProjects } from './projectPaths';

test('точный путь проекта важнее ссылки на общий корень', () => {
  const direct = { path: '/work/suite' };
  const nested = { path: '/work/suite/main', root: direct.path };
  for (const projects of [
    [direct, nested],
    [nested, direct],
  ]) {
    const index = indexProjects(projects);
    assert.equal(index.get(direct.path), direct);
    assert.equal(index.get(nested.path), nested);
  }
  assert.equal(indexProjects([nested]).get(direct.path), nested);
});
