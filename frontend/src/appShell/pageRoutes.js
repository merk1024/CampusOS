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

export function writePageUrl(page, { replace = false } = {}) {
  const pathname = Object.hasOwn(PAGE_PATHS, page) ? PAGE_PATHS[page] : PAGE_PATHS.dashboard;
  if (window.location.pathname === pathname && !window.location.search) return;
  window.history[replace ? 'replaceState' : 'pushState'](null, '', pathname);
  window.dispatchEvent(new Event('campusos:navigate'));
}
