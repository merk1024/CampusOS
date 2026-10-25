const { test } = require('node:test');
const assert = require('node:assert/strict');

test('page routes round-trip, accept legacy links and reject arbitrary destinations', async () => {
  const { PAGE_PATHS, requestedPageFromUrl } = await import('../../frontend/src/appShell/pageRoutes.js');
  const parse = path => requestedPageFromUrl(new URL(path, 'http://campusos.test'));
  for (const [page, path] of Object.entries(PAGE_PATHS)) {
    assert.equal(parse(path), page);
    assert.equal(parse(`${path}/`), page);
  }
  assert.equal(parse('/'), '');
  assert.equal(parse('/?page=grades'), 'grades');
  assert.equal(parse('/schedule?page=security'), 'schedule');
  assert.equal(parse('/not-a-page'), 'dashboard');
  assert.equal(parse('/admin/security'), 'dashboard');
  assert.equal(parse('/%73chedule'), 'dashboard');
});
