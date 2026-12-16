export const PAGE_PATHS = {
  dashboard: '/dashboard', courses: '/courses', schedule: '/schedule', exams: '/exams',
  grades: '/grades', assignments: '/assignments', attendance: '/attendance',
  messages: '/messages', profile: '/profile', settings: '/settings', privacy: '/privacy',
  terms: '/terms', support: '/support', security: '/security', userManagement: '/users',
  integrations: '/integrations'
};

export function requestedPageFromUrl(url) {
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  if (pathname === '/') return url.searchParams.get('page') || '';
  return Object.entries(PAGE_PATHS).find(([, path]) => path === pathname)?.[0] || 'dashboard';
}

export function normalizeCourseId(value) {
  const id = String(value ?? '');
  return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : '';
}

export function requestedCourseFromUrl(url) {
  const page = requestedPageFromUrl(url);
  return page === 'courses' || page === 'assignments' ? normalizeCourseId(url.searchParams.get('course')) : '';
}

export function pageUrl(page, courseId) {
  const pathname = Object.hasOwn(PAGE_PATHS, page) ? PAGE_PATHS[page] : PAGE_PATHS.dashboard;
  const id = page === 'courses' || page === 'assignments' ? normalizeCourseId(courseId) : '';
  return id ? `${pathname}?course=${id}` : pathname;
}

export function writePageUrl(page, { replace = false, courseId } = {}) {
  const path = pageUrl(page, courseId);
  if (window.location.pathname + window.location.search === path) return;
  window.history[replace ? 'replaceState' : 'pushState'](null, '', path);
  window.dispatchEvent(new Event('campusos:navigate'));
}
