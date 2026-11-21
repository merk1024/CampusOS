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

test('only valid course ids survive in course and assignment URLs', async () => {
  const { pageUrl, requestedCourseFromUrl } = await import('../../frontend/src/appShell/pageRoutes.js');
  const parse = path => requestedCourseFromUrl(new URL(path, 'http://campusos.test'));
  assert.equal(pageUrl('courses', 42), '/courses?course=42');
  assert.equal(pageUrl('assignments', '42'), '/assignments?course=42');
  assert.equal(parse('/?page=courses&course=42'), '42');
  assert.equal(parse('/schedule?course=42'), '');
  assert.equal(pageUrl('security', '42'), '/security');
  for (const id of ['0', '-2', '1e2', '01', '1&course=2', '9007199254740992']) {
    assert.equal(pageUrl('courses', id), '/courses');
  }
});
