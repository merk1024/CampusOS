import { pageUrl } from '../appShell/pageRoutes';

export default function CourseLink({ page = 'courses', courseId, onNavigate, children, ...props }) {
  return <a {...props} href={pageUrl(page, courseId)} onClick={event => {
    event.stopPropagation();
    if (!onNavigate || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(page, { courseId });
  }}>{children}</a>;
}
