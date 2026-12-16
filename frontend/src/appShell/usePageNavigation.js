import { useSyncExternalStore } from 'react';
import { requestedCourseFromUrl, requestedPageFromUrl, writePageUrl } from './pageRoutes';

function subscribe(onChange) {
  window.addEventListener('popstate', onChange);
  window.addEventListener('campusos:navigate', onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener('campusos:navigate', onChange);
  };
}

const getSnapshot = () => window.location.pathname + window.location.search;

export default function usePageNavigation(defaultPage) {
  const locationKey = useSyncExternalStore(subscribe, getSnapshot, () => '/');
  const url = new URL(locationKey, 'http://campusos.local');
  const activePage = requestedPageFromUrl(url) || defaultPage;
  return { activePage, setActivePage: writePageUrl, locationKey, courseId: requestedCourseFromUrl(url) };
}
